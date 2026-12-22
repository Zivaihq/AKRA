// renderer/modules/notch-tasks.js
// Collects the work that is running on the board (widgets and agent actions)
// and sends it to the notch panel in the main process.

const SEND_MS = 1200;

let sendTimer = 0;
let lastJson = '';
const explicit = new Map();

function widgetState(el) {
  if (!el) return 'paused';
  if (el.querySelector('[data-w-error].on')) return 'error';
  // The loader keeps its "on" class and adds "off" when the frame is ready.
  const loading = el.querySelector('[data-w-loading]');
  if (loading && !loading.classList.contains('off')) return 'starting';
  const frame = el.querySelector('[data-w-frame]');
  if (frame && frame.getAttribute('src') === 'about:blank') return 'starting';
  return 'running';
}

const STATE_TEXT = {
  running: 'Working',
  starting: 'Starting',
  error: 'Needs a reload',
  paused: 'Paused',
};

function kindLabel(widget) {
  if (!widget) return 'Widget';
  if (widget.kind === 'widget') return 'Widget';
  if (widget.kind === 'url') return 'Website';
  if (widget.kind === 'html') return 'HTML';
  if (widget.kind === 'page') return 'AKRA page';
  return widget.kind || 'Widget';
}

export function initNotchTasks(options = {}) {
  if (!window.electronAPI || typeof window.electronAPI.invoke !== 'function') return;
  const getWidgets = typeof options.getWidgets === 'function' ? options.getWidgets : () => (window.AKRA && window.AKRA.widgets) || {};
  const getAgentTimeline = typeof options.getAgentTimeline === 'function' ? options.getAgentTimeline : () => [];
  const getCurrentRunId = typeof options.getCurrentRunId === 'function' ? options.getCurrentRunId : () => null;
  const refreshWidget = typeof options.refreshWidget === 'function' ? options.refreshWidget : null;

  function collect() {
    const tasks = [];
    const widgets = getWidgets() || {};

    for (const [id, widget] of Object.entries(widgets)) {
      if (!widget) continue;
      const el = document.getElementById(id);
      if (!el) continue;
      const state = widgetState(el);
      tasks.push({
        id: 'widget:' + id,
        widgetId: widget.widgetId || '',
        title: widget.name || kindLabel(widget),
        detail: kindLabel(widget) + ' · ' + (STATE_TEXT[state] || state),
        state,
        startedAt: 0,
      });
    }

    // Agent actions that are still pending, newest first — every active one,
    // not just the most recent few.
    try {
      const runId = getCurrentRunId ? getCurrentRunId() : null;
      const pending = (getAgentTimeline ? getAgentTimeline() : [])
        .filter((entry) => entry && entry.status === 'pending' &&
          (!runId || entry.runId === runId) &&
          Date.now() - Number(entry.timestamp || 0) < 10 * 60 * 1000)
        .reverse();
      pending.forEach((entry) => {
        tasks.push({
          id: 'agent:' + (entry.id || entry.timestamp),
          widgetId: '',
          title: entry.description || entry.tool || 'Agent task',
          detail: 'Agent · working',
          state: 'running',
          startedAt: Number(entry.timestamp) || Date.now(),
        });
      });
    } catch (_) {}

    explicit.forEach((task) => tasks.push(task));

    const order = { error: 0, attention: 1, starting: 2, running: 3, paused: 4 };
    tasks.sort((a, b) => (order[a.state] ?? 9) - (order[b.state] ?? 9));
    return tasks;
  }

  async function send() {
    const tasks = collect();
    const json = JSON.stringify(tasks);
    if (json === lastJson) return;
    lastJson = json;
    try {
      await window.electronAPI.invoke('notch:update', tasks);
    } catch (_) {
      lastJson = '';
    }
  }

  // Widgets can report their own work. A task is removed when it is done.
  window.addEventListener('message', (event) => {
    const data = event.data || {};
    if (data.type !== 'argon-widget:task') return;
    const task = data.task || {};
    const id = 'task:' + (task.id || task.title || 'task');
    if (task.status === 'done' || task.status === 'finished' || task.status === 'error') {
      explicit.delete(id);
      return;
    }
    explicit.set(id, {
      id,
      widgetId: String(task.widgetId || ''),
      title: String(task.title || 'Widget task'),
      detail: String(task.detail || 'Widget · working'),
      state: task.status === 'error' ? 'error' : 'running',
      startedAt: Number(task.startedAt) || Date.now(),
    });
  });

  // Keep every widget on after a launch: a frame that is blank or in its error
  // state gets one more mount.
  function ensureWidgetsRunning() {
    if (!refreshWidget) return;
    for (const [id] of Object.entries(getWidgets() || {})) {
      const el = document.getElementById(id);
      if (!el) continue;
      const frame = el.querySelector('[data-w-frame]');
      if (!frame) continue;
      const broken = !!el.querySelector('[data-w-error].on');
      const missing = !frame.getAttribute('src') && !frame.hasAttribute('srcdoc');
      const blank = frame.getAttribute('src') === 'about:blank';
      if (broken || missing || blank) refreshWidget(id);
    }
  }

  // A click on a notch row highlights that widget on the board.
  if (typeof window.electronAPI.on === 'function') {
    window.electronAPI.on('notch:focus-widget', (widgetId) => {
      const found = Object.entries(getWidgets() || {}).find(([, widget]) => widget && widget.widgetId === widgetId);
      if (!found) return;
      const el = document.getElementById(found[0]);
      if (el && window.agentVisualModule && typeof window.agentVisualModule.showAgentHighlight === 'function') {
        window.agentVisualModule.showAgentHighlight(el);
        setTimeout(() => {
          if (window.agentVisualModule && typeof window.agentVisualModule.hideAgentCursor === 'function') {
            window.agentVisualModule.hideAgentCursor();
          }
        }, 1800);
      }
    });
  }

  send();
  sendTimer = setInterval(send, SEND_MS);
  setTimeout(ensureWidgetsRunning, 2500);
  setTimeout(ensureWidgetsRunning, 6000);

  window.addEventListener('beforeunload', () => clearInterval(sendTimer));
}
