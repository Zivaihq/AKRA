// renderer/modules/task-manager.js
// Per-widget memory/CPU monitor and Task Manager view

const TASK_MANAGER_KEY = 'wb:v1:task-manager-config';

let taskManagerConfig = {
  memoryCapMB: 512,
  warnThreshold: 0.8,
  autoSuspend: false,
  sampleIntervalMs: 5000,
};

let widgetMetrics = new Map(); // widgetId -> { cpu, memory, samples[] }
let monitoringInterval = null;
let appMetricsCache = null;

export async function initTaskManager() {
  await loadConfig();
  startMonitoring();
  
  // Expose API
  window.taskManager = {
    getMetrics: getWidgetMetrics,
    getConfig: () => ({ ...taskManagerConfig }),
    setConfig: setConfig,
    suspendWidget: suspendWidget,
    reloadWidget: reloadWidget,
    killWidget: killWidget,
    openTaskManager: openTaskManager,
  };
  
  // Register palette command
  if (window.commandPaletteModule?.commandPalette) {
    window.commandPaletteModule.commandPalette.onAction?.((action) => {
      if (action.type === 'task-manager') {
        openTaskManager();
      }
    });
  }
}

async function loadConfig() {
  try {
    const stored = localStorage.getItem(TASK_MANAGER_KEY);
    if (stored) {
      taskManagerConfig = { ...taskManagerConfig, ...JSON.parse(stored) };
    }
  } catch (_) {}
}

async function saveConfig() {
  localStorage.setItem(TASK_MANAGER_KEY, JSON.stringify(taskManagerConfig));
}

function setConfig(config) {
  taskManagerConfig = { ...taskManagerConfig, ...config };
  saveConfig();
  
  if (config.sampleIntervalMs) {
    restartMonitoring();
  }
}

function startMonitoring() {
  if (monitoringInterval) clearInterval(monitoringInterval);
  
  monitoringInterval = setInterval(async () => {
    await sampleMetrics();
    checkThresholds();
  }, taskManagerConfig.sampleIntervalMs);
  
  // Initial sample
  sampleMetrics();
}

function restartMonitoring() {
  startMonitoring();
}

async function sampleMetrics() {
  try {
    // Get app-level metrics
    if (window.electronAPI?.invoke) {
      appMetricsCache = await window.electronAPI.invoke('app:get-metrics');
    }
    
    // Sample each widget's webContents
    if (window.widgets && window.electronAPI?.invoke) {
      for (const [widgetId, widget] of Object.entries(window.widgets)) {
        if (!widget.frameId) continue;
        
        try {
          const metrics = await window.electronAPI.invoke('widget:get-metrics', widgetId);
          if (metrics) {
            updateWidgetMetrics(widgetId, metrics);
          }
        } catch (e) {
          // Widget might not have metrics available
        }
      }
    }
  } catch (e) {
    console.warn('Metrics sampling failed:', e);
  }
}

function updateWidgetMetrics(widgetId, metrics) {
  const existing = widgetMetrics.get(widgetId) || { 
    cpu: 0, 
    memory: 0, 
    samples: [],
    status: 'running',
    kind: window.widgets?.[widgetId]?.kind || 'unknown',
    name: window.widgets?.[widgetId]?.name || widgetId,
  };
  
  existing.cpu = metrics.cpu || 0;
  existing.memory = metrics.memory || 0;
  existing.status = metrics.status || 'running';
  existing.lastSample = Date.now();
  
  // Keep rolling window of samples
  existing.samples.push({ 
    cpu: existing.cpu, 
    memory: existing.memory, 
    time: Date.now() 
  });
  if (existing.samples.length > 60) existing.samples.shift(); // 5 min at 5s interval
  
  widgetMetrics.set(widgetId, existing);
}

function checkThresholds() {
  const capBytes = taskManagerConfig.memoryCapMB * 1024 * 1024;
  const warnBytes = capBytes * taskManagerConfig.warnThreshold;
  
  for (const [widgetId, metrics] of widgetMetrics) {
    // Widgets must stay on while AKRA runs. Warn on high memory, never suspend.
    if (metrics.memory >= capBytes) {
      showMemoryWarning(widgetId);
    } else if (metrics.memory >= warnBytes && !metrics.warned) {
      metrics.warned = true;
      showMemoryWarning(widgetId);
    } else if (metrics.memory < warnBytes) {
      metrics.warned = false;
    }
  }
}

async function autoSuspendWidget(widgetId, reason) {
  const metrics = widgetMetrics.get(widgetId);
  if (!metrics || metrics.status === 'suspended') return;
  
  metrics.status = 'suspended';
  metrics.suspendReason = reason;
  
  try {
    if (window.electronAPI?.invoke) {
      await window.electronAPI.invoke('widget:suspend', widgetId);
    }
    if (window.orbToast) {
      window.orbToast(`Widget "${metrics.name}" suspended: ${reason}`, 'Reload', () => {
        reloadWidget(widgetId);
      });
    }
  } catch (e) {
    console.error('Auto-suspend failed:', e);
  }
}

function showMemoryWarning(widgetId) {
  const metrics = widgetMetrics.get(widgetId);
  if (!metrics) return;
  
  if (window.orbToast) {
    window.orbToast(`Widget "${metrics.name}" using ${formatBytes(metrics.memory)} (${Math.round(metrics.memory / (1024*1024*1024) * 1000) / 10} GB)`, 'Task Manager', () => {
      openTaskManager();
    });
  }
}

function getWidgetMetrics() {
  const result = {};
  for (const [id, metrics] of widgetMetrics) {
    result[id] = {
      cpu: metrics.cpu,
      memory: metrics.memory,
      memoryFormatted: formatBytes(metrics.memory),
      cpuFormatted: metrics.cpu.toFixed(1) + '%',
      status: metrics.status,
      kind: metrics.kind,
      name: metrics.name,
      samples: metrics.samples.slice(-20), // Last 20 samples for sparkline
      suspendReason: metrics.suspendReason,
      warned: metrics.warned,
    };
  }
  return result;
}

// Widget actions
async function suspendWidget(widgetId) {
  try {
    await window.electronAPI?.invoke('widget:suspend', widgetId);
    const metrics = widgetMetrics.get(widgetId);
    if (metrics) metrics.status = 'suspended';
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

async function reloadWidget(widgetId) {
  try {
    await window.electronAPI?.invoke('widget:reload', widgetId);
    const metrics = widgetMetrics.get(widgetId);
    if (metrics) {
      metrics.status = 'running';
      metrics.suspendReason = null;
    }
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

async function killWidget(widgetId) {
  try {
    await window.electronAPI?.invoke('widget:kill', widgetId);
    widgetMetrics.delete(widgetId);
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// Task Manager UI
export function openTaskManager() {
  if (document.getElementById('task-manager-modal')) return;
  
  const modal = document.createElement('div');
  modal.id = 'task-manager-modal';
  modal.className = 'task-manager-modal';
  modal.innerHTML = `
    <div class="task-manager-backdrop"></div>
    <div class="task-manager-window">
      <div class="tm-header">
        <h2>Task Manager</h2>
        <div class="tm-stats">
          <span id="tm-total-cpu">Total CPU: --%</span>
          <span id="tm-total-mem">Total Memory: --</span>
          <span id="tm-widget-count">Widgets: --</span>
        </div>
        <button class="tm-close" aria-label="Close">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
        </button>
      </div>
      <div class="tm-toolbar">
        <input type="text" class="tm-search" placeholder="Filter widgets...">
        <select class="tm-filter-status">
          <option value="all">All Status</option>
          <option value="running">Running</option>
          <option value="suspended">Suspended</option>
          <option value="error">Error</option>
        </select>
        <button class="tm-refresh" title="Refresh"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"></polyline><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path></svg></button>
      </div>
      <div class="tm-table-container">
        <table class="tm-table">
          <thead>
            <tr>
              <th>Widget</th>
              <th>Kind</th>
              <th>CPU</th>
              <th>Memory</th>
              <th>Status</th>
              <th>Trend</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody id="tm-tbody"></tbody>
        </table>
      </div>
      <div class="tm-footer">
        <label class="tm-config">
          <input type="checkbox" id="tm-auto-suspend" ${taskManagerConfig.autoSuspend ? 'checked' : ''}>
          Auto-suspend at cap
        </label>
        <label class="tm-config">
          Memory cap: <input type="number" id="tm-memory-cap" value="${taskManagerConfig.memoryCapMB}" min="64" max="4096" style="width:80px"> MB
        </label>
        <label class="tm-config">
          Warn at: <input type="number" id="tm-warn-threshold" value="${Math.round(taskManagerConfig.warnThreshold * 100)}" min="50" max="95" style="width:50px"> %
        </label>
      </div>
    </div>
  `;
  
  document.body.appendChild(modal);
  bindTaskManagerEvents(modal);
  renderTaskManagerTable();
  
  // Auto-refresh
  modal.refreshInterval = setInterval(renderTaskManagerTable, 2000);
  
  // Focus trap
  trapFocus(modal);
}

function bindTaskManagerEvents(modal) {
  modal.querySelector('.task-manager-backdrop').addEventListener('click', () => closeTaskManager(modal));
  modal.querySelector('.tm-close').addEventListener('click', () => closeTaskManager(modal));
  
  modal.querySelector('.tm-search').addEventListener('input', (e) => {
    modal.searchFilter = e.target.value.toLowerCase();
    renderTaskManagerTable();
  });
  
  modal.querySelector('.tm-filter-status').addEventListener('change', (e) => {
    modal.statusFilter = e.target.value;
    renderTaskManagerTable();
  });
  
  modal.querySelector('.tm-refresh').addEventListener('click', () => {
    sampleMetrics();
    renderTaskManagerTable();
  });
  
  modal.querySelector('#tm-auto-suspend').addEventListener('change', (e) => {
    setConfig({ autoSuspend: e.target.checked });
  });
  
  modal.querySelector('#tm-memory-cap').addEventListener('change', (e) => {
    setConfig({ memoryCapMB: parseInt(e.target.value) || 512 });
  });
  
  modal.querySelector('#tm-warn-threshold').addEventListener('change', (e) => {
    setConfig({ warnThreshold: Math.max(0.5, Math.min(0.95, parseInt(e.target.value) / 100)) });
  });
  
  // Row actions
  modal.querySelector('#tm-tbody').addEventListener('click', async (e) => {
    const row = e.target.closest('.tm-row');
    if (!row) return;
    
    const widgetId = row.dataset.widgetId;
    const action = e.target.closest('.tm-action-btn')?.dataset.action;
    
    if (!action) return;
    
    switch (action) {
      case 'suspend':
        await window.taskManager?.suspendWidget(widgetId);
        break;
      case 'reload':
        await window.taskManager?.reloadWidget(widgetId);
        break;
      case 'kill':
        if (confirm(`Kill widget "${row.dataset.widgetName}"? This cannot be undone.`)) {
          await window.taskManager?.killWidget(widgetId);
        }
        break;
    }
    renderTaskManagerTable();
  });
}

function closeTaskManager(modal) {
  if (modal.refreshInterval) clearInterval(modal.refreshInterval);
  document.body.removeChild(modal);
  untrapFocus(modal);
}

function renderTaskManagerTable() {
  const modal = document.getElementById('task-manager-modal');
  if (!modal) return;
  
  const tbody = modal.querySelector('#tm-tbody');
  const search = modal.searchFilter || '';
  const statusFilter = modal.statusFilter || 'all';
  
  const metrics = window.taskManager?.getMetrics() || {};
  let totalCpu = 0;
  let totalMem = 0;
  let count = 0;
  
  tbody.innerHTML = Object.entries(metrics)
    .filter(([id, m]) => {
      if (search && !m.name.toLowerCase().includes(search)) return false;
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      return true;
    })
    .sort((a, b) => b[1].memory - a[1].memory)
    .map(([id, m]) => {
      totalCpu += m.cpu;
      totalMem += m.memory;
      count++;
      
      const statusClass = m.status === 'suspended' ? 'suspended' : m.status === 'error' ? 'error' : 'running';
      const sparkline = generateSparkline(m.samples || []);
      
      return `
        <tr class="tm-row" data-widget-id="${id}" data-widget-name="${escapeHtml(m.name)}">
          <td class="tm-col-name">
            <span class="tm-widget-icon">${getKindIcon(m.kind)}</span>
            <span class="tm-widget-name">${escapeHtml(m.name)}</span>
            <span class="tm-widget-id">${id.slice(0, 8)}...</span>
          </td>
          <td class="tm-col-kind">${escapeHtml(m.kind)}</td>
          <td class="tm-col-cpu">${m.cpuFormatted}</td>
          <td class="tm-col-memory">${m.memoryFormatted}</td>
          <td class="tm-col-status"><span class="tm-status ${statusClass}">${m.status}</span></td>
          <td class="tm-col-trend"><svg class="tm-sparkline" viewBox="0 0 100 20">${sparkline}</svg></td>
          <td class="tm-col-actions">
            ${m.status !== 'suspended' ? `<button class="tm-action-btn" data-action="suspend" title="Suspend"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="4" width="12" height="16" rx="2"></rect></svg></button>` : ''}
            ${m.status === 'suspended' ? `<button class="tm-action-btn primary" data-action="reload" title="Reload"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"></polyline><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path></svg></button>` : `<button class="tm-action-btn" data-action="reload" title="Reload"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"></polyline><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path></svg></button>`}
            <button class="tm-action-btn danger" data-action="kill" title="Kill"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg></button>
          </td>
        </tr>
      `;
    }).join('');
  
  // Update stats
  modal.querySelector('#tm-total-cpu').textContent = `Total CPU: ${totalCpu.toFixed(1)}%`;
  modal.querySelector('#tm-total-mem').textContent = `Total Memory: ${formatBytes(totalMem)}`;
  modal.querySelector('#tm-widget-count').textContent = `Widgets: ${count}`;
}

function generateSparkline(samples) {
  if (!samples.length) return '';
  const max = Math.max(...samples.map(s => s.memory), 1);
  const points = samples.slice(-20).map((s, i) => {
    const x = (i / Math.max(1, samples.length - 1)) * 100;
    const y = 20 - (s.memory / max) * 20;
    return `${x},${y}`;
  }).join(' ');
  return `<polyline points="${points}" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.6"/>`;
}

function getKindIcon(kind) {
  const icons = {
    'calendar-tasks': '📅',
    'web-clipper': '✂️',
    'live-data': '📈',
    'terminal-editor': '💻',
    'whiteboard': '🖊️',
    'charts': '📊',
    'kanban': '📋',
    'media-player': '🎵',
    'email-preview': '📧',
    'chat-embed': '💬',
    'pdf-reader': '📄',
    'ai-image': '🎨',
    'wallet': '👛',
    'computer': '🖥️',
    'os': '📱',
    'page': '📄',
    'html': '🌐',
    'url': '🔗',
  };
  return icons[kind] || '📦';
}

function formatBytes(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  if (bytes < 1024 * 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB';
  return (bytes / 1024 / 1024 / 1024).toFixed(2) + ' GB';
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function trapFocus(modal) {
  const focusable = modal.querySelectorAll('input, button, select, [tabindex]:not([tabindex="-1"])');
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  
  modal._focusHandler = (e) => {
    if (e.key !== 'Tab') return;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  document.addEventListener('keydown', modal._focusHandler);
}

function untrapFocus(modal) {
  if (modal._focusHandler) {
    document.removeEventListener('keydown', modal._focusHandler);
    delete modal._focusHandler;
  }
}

// Initialize
if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', initTaskManager);
}