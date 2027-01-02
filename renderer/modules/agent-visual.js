// renderer/modules/agent-visual.js
// Visible agent actions - live cursor, highlighting, timeline

import { SHORTCUT_REGISTRY } from './shortcuts.js';

let agentCursor = null;
let agentHighlight = null;
let agentTimeline = [];
let currentRunId = null;
let isAgentActive = false;
let agentCursorPath = [];

// Agent cursor element
function createAgentCursor() {
  if (agentCursor) return agentCursor;
  
  agentCursor = document.createElement('div');
  agentCursor.id = 'agent-cursor';
  agentCursor.className = 'agent-cursor';
  agentCursor.innerHTML = `
    <div class="cursor-ring">
      <svg class="cursor-icon" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2.5">
        <circle cx="12" cy="12" r="10"></circle>
        <path d="M12 8v8M8 12h8"></path>
      </svg>
    </div>
    <div class="cursor-label">AKRA</div>
    <div class="cursor-trail"></div>
  `;
  agentCursor.style.cssText = `
    position: fixed;
    display: none;
    pointer-events: none;
    z-index: 10000;
    transform: translate(-50%, -50%);
    transition: transform 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
    will-change: transform;
  `;
  document.body.appendChild(agentCursor);
  return agentCursor;
}

// Agent highlight element
function createAgentHighlight() {
  if (agentHighlight) return agentHighlight;
  
  agentHighlight = document.createElement('div');
  agentHighlight.id = 'agent-highlight';
  agentHighlight.className = 'agent-highlight';
  agentHighlight.style.cssText = `
    position: fixed;
    pointer-events: none;
    z-index: 9999;
    border: 2px solid #10b981;
    border-radius: 12px;
    box-shadow: 
      0 0 0 2px rgba(16, 185, 129, 0.3),
      0 0 20px 4px rgba(16, 185, 129, 0.2),
      inset 0 0 20px rgba(16, 185, 129, 0.1);
    opacity: 0;
    transform: scale(0.95);
    transition: opacity 0.3s ease, transform 0.3s ease, border-color 0.3s ease;
    will-change: opacity, transform;
  `;
  document.body.appendChild(agentHighlight);
  return agentHighlight;
}

// Show agent cursor moving to target
export function showAgentCursor(targetEl, runId) {
  if (!targetEl) return;
  
  const cursor = createAgentCursor();
  const rect = targetEl.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  
  // Animate from current position or off-screen
  if (agentCursorPath.length === 0) {
    cursor.style.transform = `translate(${centerX}px, ${centerY}px) translate(-50%, -50%)`;
  } else {
    cursor.style.transition = 'transform 0.6s cubic-bezier(0.34, 1.56, 0.64, 1)';
    cursor.style.transform = `translate(${centerX}px, ${centerY}px) translate(-50%, -50%)`;
  }
  
  cursor.style.display = 'block';
  cursor.dataset.runId = runId;
  isAgentActive = true;
  
  // Show highlight on target
  showAgentHighlight(targetEl);
  
  // Add to path history
  agentCursorPath.push({ x: centerX, y: centerY, time: Date.now() });
  if (agentCursorPath.length > 50) agentCursorPath.shift();
}

// Show highlight on target widget
export function showAgentHighlight(targetEl) {
  if (!targetEl) return;
  
  const highlight = createAgentHighlight();
  const rect = targetEl.getBoundingClientRect();
  
  highlight.style.left = rect.left + 'px';
  highlight.style.top = rect.top + 'px';
  highlight.style.width = rect.width + 'px';
  highlight.style.height = rect.height + 'px';
  highlight.style.opacity = '1';
  highlight.style.transform = 'scale(1)';
  highlight.dataset.targetId = targetEl.dataset.id || '';
}

// Hide agent cursor
export function hideAgentCursor() {
  if (agentCursor) {
    agentCursor.style.display = 'none';
    agentCursor.style.transition = 'transform 0.3s ease, opacity 0.3s ease';
    agentCursor.style.opacity = '0';
  }
  if (agentHighlight) {
    agentHighlight.style.opacity = '0';
    agentHighlight.style.transform = 'scale(0.95)';
  }
  isAgentActive = false;
}

// Pulse highlight for action completion
export function pulseAgentHighlight(targetEl, success = true) {
  if (!targetEl) return;
  
  const highlight = createAgentHighlight();
  const rect = targetEl.getBoundingClientRect();
  
  highlight.style.left = rect.left + 'px';
  highlight.style.top = rect.top + 'px';
  highlight.style.width = rect.width + 'px';
  highlight.style.height = rect.height + 'px';
  
  const color = success ? '#10b981' : '#ef4444';
  highlight.style.borderColor = color;
  highlight.style.boxShadow = `
    0 0 0 2px ${color}66,
    0 0 30px 6px ${color}44,
    inset 0 0 30px ${color}22
  `;
  
  highlight.style.opacity = '1';
  highlight.style.transform = 'scale(1.02)';
  
  // Animate out
  setTimeout(() => {
    highlight.style.transition = 'opacity 0.5s ease, transform 0.5s ease';
    highlight.style.opacity = '0';
    highlight.style.transform = 'scale(0.95)';
  }, 300);
}

// Log agent action to timeline
export function logAgentAction(action) {
  const { tool, targetId, description, status = 'pending', duration, runId, metadata } = action;
  
  const entry = {
    id: 'agent-log-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
    tool,
    targetId,
    description: description || tool,
    status, // 'pending' | 'done' | 'failed'
    duration: duration || 0,
    runId: runId || currentRunId,
    timestamp: Date.now(),
    metadata,
  };
  
  agentTimeline.push(entry);
  
  // Keep last 20 runs
  const runIds = [...new Set(agentTimeline.map(e => e.runId).reverse())];
  if (runIds.length > 20) {
    const toRemove = runIds.slice(20);
    agentTimeline = agentTimeline.filter(e => !toRemove.includes(e.runId));
  }
  
  saveTimeline();
  updateTimelineUI();
  
  // Emit for other listeners
  window.dispatchEvent(new CustomEvent('akra:agent-action-logged', { detail: entry }));
  
  return entry;
}

// Update action status
export function updateAgentActionStatus(entryId, status, duration = 0) {
  const entry = agentTimeline.find(e => e.id === entryId);
  if (entry) {
    entry.status = status;
    entry.duration = duration;
    saveTimeline();
    updateTimelineUI();
  }
}

// Set current run ID
export function setCurrentRunId(runId) {
  currentRunId = runId;
}

// Get current run ID
export function getCurrentRunId() {
  return currentRunId;
}

// Get timeline entries
export function getAgentTimeline() {
  return [...agentTimeline];
}

// Get entries grouped by runId
export function getTimelineByRun() {
  const grouped = {};
  for (const entry of agentTimeline) {
    if (!grouped[entry.runId]) {
      grouped[entry.runId] = {
        runId: entry.runId,
        startTime: entry.timestamp,
        endTime: entry.timestamp,
        actions: [],
        status: 'running',
      };
    }
    grouped[entry.runId].actions.push(entry);
    grouped[entry.runId].endTime = Math.max(grouped[entry.runId].endTime, entry.timestamp);
    if (entry.status === 'failed') grouped[entry.runId].status = 'failed';
    else if (entry.status === 'done' && grouped[entry.runId].status !== 'failed') grouped[entry.runId].status = 'done';
  }
  return Object.values(grouped).sort((a, b) => b.startTime - a.startTime);
}

// Save timeline to localStorage
function saveTimeline() {
  try {
    localStorage.setItem('wb:v1:agent-timeline', JSON.stringify(agentTimeline.slice(-200)));
  } catch (_) {}
}

// Load timeline from localStorage
export function loadAgentTimeline() {
  try {
    const stored = JSON.parse(localStorage.getItem('wb:v1:agent-timeline') || '[]');
    agentTimeline = stored;
    updateTimelineUI();
  } catch (_) {}
}

// Create timeline UI
function createTimelineUI() {
  if (document.getElementById('agent-timeline-panel')) return;
  
  const panel = document.createElement('div');
  panel.id = 'agent-timeline-panel';
  panel.className = 'agent-timeline-panel';
  panel.innerHTML = `
    <div class="timeline-header">
      <h3>
        <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"></path>
        </svg>
        Agent Timeline
      </h3>
      <div class="timeline-actions">
        <button class="timeline-btn" id="clear-timeline" title="Clear timeline" aria-label="Clear timeline">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
          </svg>
        </button>
        <button class="timeline-btn" id="collapse-timeline" title="Collapse" aria-label="Collapse timeline">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="18 15 12 9 6 15"></polyline>
          </svg>
        </button>
      </div>
    </div>
    <div class="timeline-body"></div>
  `;
  
  // Find drawer or create side sheet
  const drawer = document.getElementById('drawer');
  if (drawer) {
    // Add as a tab in drawer
    addTimelineTab(drawer, panel);
  } else {
    // Create side sheet
    document.body.appendChild(panel);
  }
  
  // Bind events
  panel.querySelector('#clear-timeline').addEventListener('click', clearTimeline);
  panel.querySelector('#collapse-timeline').addEventListener('click', () => {
    panel.classList.toggle('collapsed');
  });
  
  return panel;
}

function addTimelineTab(drawer, panel) {
  // Add tab button
  const tabs = drawer.querySelector('.drawer-tabs');
  if (tabs) {
    const tabBtn = document.createElement('button');
    tabBtn.className = 'drawer-tab';
    tabBtn.dataset.drawerTab = 'agent-timeline';
    tabBtn.innerHTML = `
      <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"></path>
      </svg>
      <span>Agent</span>
    `;
    tabs.appendChild(tabBtn);
    
    // Add panel
    const panels = drawer.querySelector('.drawer-panels');
    if (panels) {
      const tabPanel = document.createElement('div');
      tabPanel.className = 'drawer-panel';
      tabPanel.dataset.drawerPanel = 'agent-timeline';
      tabPanel.appendChild(panel);
      panels.appendChild(tabPanel);
    }
    
    // Update tab switching
    tabBtn.addEventListener('click', () => {
      drawer.querySelectorAll('.drawer-tab').forEach(t => t.classList.remove('active'));
      drawer.querySelectorAll('.drawer-panel').forEach(p => p.classList.remove('active'));
      tabBtn.classList.add('active');
      tabPanel.classList.add('active');
    });
  }
}

function updateTimelineUI() {
  const body = document.querySelector('.timeline-body');
  if (!body) return;
  
  const grouped = getTimelineByRun();
  
  if (grouped.length === 0) {
    body.innerHTML = `
      <div class="timeline-empty">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="width:48px;height:48px;opacity:0.3;margin-bottom:12px">
          <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"></path>
        </svg>
        <p>No agent activity yet</p>
        <span>AKRA's actions will appear here</span>
      </div>
    `;
    return;
  }
  
  body.innerHTML = grouped.map(run => `
    <div class="timeline-run" data-run-id="${run.runId}">
      <div class="run-header">
        <div class="run-status ${run.status}"></div>
        <div class="run-info">
          <span class="run-time">${formatTime(run.startTime)}</span>
          <span class="run-duration">${formatDuration(run.endTime - run.startTime)}</span>
          <span class="run-count">${run.actions.length} action${run.actions.length !== 1 ? 's' : ''}</span>
        </div>
        <button class="run-undo" data-run-id="${run.runId}" title="Undo this run">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M3 7v6h6"></path>
            <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"></path>
          </svg>
        </button>
      </div>
      <div class="run-actions">
        ${run.actions.map(action => `
          <div class="timeline-entry ${action.status}" data-entry-id="${action.id}">
            <div class="entry-tool">${escapeHtml(action.tool)}</div>
            <div class="entry-desc">${escapeHtml(action.description)}</div>
            <div class="entry-meta">
              <span class="entry-time">${formatTime(action.timestamp)}</span>
              <span class="entry-duration">${action.duration ? formatDuration(action.duration) : ''}</span>
              <span class="entry-status ${action.status}">${action.status}</span>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `).join('');
  
  // Bind entry clicks to fly to widget
  body.querySelectorAll('.timeline-entry').forEach(entry => {
    entry.addEventListener('click', () => {
      const targetId = entry.dataset.targetId;
      if (targetId) {
        const el = document.getElementById(targetId);
        if (el && window.camera?.flyTo) {
          const rect = el.getBoundingClientRect();
          window.camera.flyTo(rect.left + rect.width/2, rect.top + rect.height/2, 1);
        }
      }
    });
  });
  
  // Bind undo buttons
  body.querySelectorAll('.run-undo').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const runId = btn.dataset.runId;
      requestAgentUndo(runId);
    });
  });
}

function formatTime(ts) {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatDuration(ms) {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Request agent undo for a run
export function requestAgentUndo(runId) {
  const run = agentTimeline.filter(e => e.runId === runId);
  if (!run.length) return;
  
  // Categorize actions
  const revertible = [];
  const notRevertible = [];
  
  for (const action of run) {
    if (isRevertibleAction(action.tool)) {
      revertible.push(action);
    } else {
      notRevertible.push(action);
    }
  }
  
  // Show confirmation
  let message = `Revert ${revertible.length} action${revertible.length !== 1 ? 's' : ''} from this run?`;
  if (notRevertible.length) {
    message += `\n\n${notRevertible.length} action${notRevertible.length !== 1 ? 's' : ''} cannot be reverted:`;
    message += '\n' + notRevertible.map(a => `• ${a.tool}: ${a.description}`).join('\n');
  }
  
  if (confirm(message)) {
    performAgentUndo(runId, revertible);
  }
}

function isRevertibleAction(tool) {
  const nonRevertible = [
    'host_click',
    'host_type',
    'host_scroll',
    'external_open',
    'system_command',
    'browser_navigate',
  ];
  return !nonRevertible.some(nr => tool.includes(nr));
}

function performAgentUndo(runId, actions) {
  // Dispatch undo for each action in reverse order
  const actionStack = window.actionsModule?.actionStack;
  if (!actionStack) return;
  
  // Find all stack entries with this runId
  const entries = actionStack.getActionsByRunId(runId);
  if (!entries.length) {
    window.orbToast?.('No undoable actions found for this run');
    return;
  }
  
  // Undo in reverse order
  let undone = 0;
  for (let i = entries.length - 1; i >= 0; i--) {
    const inverse = actionStack.undo();
    if (inverse) undone++;
  }
  
  // Update timeline status
  for (const action of actions) {
    action.status = 'undone';
  }
  saveTimeline();
  updateTimelineUI();
  
  window.orbToast?.(`Reverted ${undone} action${undone !== 1 ? 's' : ''}`);
}

// Clear timeline
function clearTimeline() {
  if (confirm('Clear all agent timeline history?')) {
    agentTimeline = [];
    saveTimeline();
    updateTimelineUI();
  }
}

// Initialize
export function initAgentVisual() {
  createAgentCursor();
  createAgentHighlight();
  createTimelineUI();
  loadAgentTimeline();
  
  // Listen for agent actions from MCP
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || d.type !== 'agent:action') return;
    
    const { tool, targetId, description, status, duration, runId } = d.payload || {};
    if (tool && runId) {
      setCurrentRunId(runId);
      
      // Show visual feedback
      if (targetId) {
        const targetEl = document.getElementById(targetId);
        if (targetEl) {
          if (status === 'start') {
            showAgentCursor(targetEl, runId);
          } else if (status === 'done' || status === 'failed') {
            pulseAgentHighlight(targetEl, status === 'done');
            setTimeout(hideAgentCursor, 500);
          }
        }
      }
      
      logAgentAction({ tool, targetId, description, status, duration, runId });
    }
  });
  
  // Listen for agent run start/end
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || d.type !== 'agent:run') return;
    
    if (d.payload?.status === 'start') {
      setCurrentRunId(d.payload.runId);
    } else if (d.payload?.status === 'done') {
      // Show toast with undo option
      const run = agentTimeline.filter(e => e.runId === d.payload.runId);
      const revertible = run.filter(a => isRevertibleAction(a.tool)).length;
      if (revertible > 0) {
        window.orbToast?.(`AKRA made ${revertible} change${revertible !== 1 ? 's' : ''} · Undo all`, 'Undo', () => {
          requestAgentUndo(d.payload.runId);
        });
      }
      setCurrentRunId(null);
      hideAgentCursor();
    }
  });
}

// Get revertible actions for a run
export function getRevertibleActions(runId) {
  return agentTimeline
    .filter(e => e.runId === runId && isRevertibleAction(e.tool))
    .map(e => ({ tool: e.tool, description: e.description, targetId: e.targetId }));
}

// Get non-revertible actions for a run
export function getNonRevertibleActions(runId) {
  return agentTimeline
    .filter(e => e.runId === runId && !isRevertibleAction(e.tool))
    .map(e => ({ tool: e.tool, description: e.description, reason: 'External side effect' }));
}