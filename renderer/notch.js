// renderer/notch.js
// Draws the AKRA notch and asks the main process for the live task list.

(function () {
  'use strict';

  const COLLAPSED = { w: 300, h: 34 };
  const MAX_ROWS = 7;
  const ROW_H = 39;
  const HEAD_H = 34;
  const FOOT_H = 30;

  const api = window.electronAPI || {};
  const invoke = typeof api.invoke === 'function' ? api.invoke : async () => null;

  const notch = document.getElementById('notch');
  const count = document.getElementById('nCount');
  const dot = document.getElementById('nDot');
  const spin = document.getElementById('nSpin');
  const list = document.getElementById('nList');
  const foot = document.getElementById('nFoot');
  const top = document.getElementById('nTop');

  let tasks = [];
  let expanded = false;
  let collapseTimer = 0;
  let lastSize = { w: 0, h: 0 };
  let pollTimer = 0;

  const esc = (value) => String(value === undefined || value === null ? '' : value)
    .replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  function elapsed(startedAt) {
    if (!startedAt) return '';
    const secs = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
    if (secs < 60) return secs + 's';
    const mins = Math.floor(secs / 60);
    if (mins < 60) return mins + 'm ' + (secs % 60) + 's';
    return Math.floor(mins / 60) + 'h ' + (mins % 60) + 'm';
  }

  function expandedHeight() {
    const rows = Math.min(tasks.length, MAX_ROWS);
    return Math.min(392, HEAD_H + rows * ROW_H + FOOT_H + 10);
  }

  async function resize() {
    const next = expanded ? { w: 430, h: expandedHeight() } : COLLAPSED;
    if (next.w === lastSize.w && next.h === lastSize.h) return;
    lastSize = next;
    try { await invoke('notch:resize', next); } catch (_) {}
  }

  function render() {
    notch.classList.toggle('expanded', expanded);

    const active = tasks.filter((t) => t.state !== 'error');
    const errors = tasks.filter((t) => t.state === 'error');
    const busy = tasks.some((t) => t.state === 'starting' || t.state === 'running');

    dot.className = 'n-dot' + (errors.length ? ' bad' : busy ? ' busy' : tasks.length ? '' : ' idle');
    spin.hidden = !busy;

    if (!tasks.length) {
      count.textContent = 'No tasks running';
    } else {
      count.textContent = tasks.length + (tasks.length === 1 ? ' task' : ' tasks') +
        (errors.length ? ' · ' + errors.length + ' failed' : '') +
        (active.length && expanded ? '' : '');
    }

    if (!expanded) return;

    list.innerHTML = '';
    if (!tasks.length) {
      const empty = document.createElement('div');
      empty.className = 'n-empty';
      empty.textContent = 'Nothing is running. Open a widget to see its task here.';
      list.appendChild(empty);
    }
    tasks.slice(0, MAX_ROWS).forEach((task) => {
      const row = document.createElement(task.widgetId ? 'button' : 'div');
      row.className = 'n-task ' + esc(task.state || 'running');
      if (task.widgetId) {
        row.type = 'button';
        row.addEventListener('click', () => {
          invoke('notch:focus-widget', task.widgetId).catch(() => {});
        });
      }
      const meta = document.createElement('div');
      meta.className = 'meta';
      const title = document.createElement('b');
      title.textContent = task.title || 'Task';
      const detail = document.createElement('span');
      detail.textContent = task.detail || '';
      meta.append(title, detail);
      const dotEl = document.createElement('i');
      const time = document.createElement('time');
      time.textContent = elapsed(task.startedAt);
      row.append(dotEl, meta, time);
      list.appendChild(row);
    });

    const widgets = tasks.filter((t) => t.widgetId).length;
    const paused = tasks.filter((t) => t.state === 'paused').length;
    const more = Math.max(0, tasks.length - MAX_ROWS);
    foot.textContent = widgets + ' widget' + (widgets === 1 ? '' : 's') + ' on' +
      (paused ? ' · ' + paused + ' paused' : '') +
      (errors.length ? ' · ' + errors.length + ' failed' : '') +
      (more ? ' · +' + more + ' more' : '');
  }

  function expand() {
    clearTimeout(collapseTimer);
    if (expanded) return;
    expanded = true;
    render();
    resize();
  }

  function collapseSoon() {
    clearTimeout(collapseTimer);
    collapseTimer = setTimeout(() => {
      expanded = false;
      render();
      resize();
    }, 320);
  }

  async function poll() {
    try {
      const next = await invoke('notch:tasks');
      tasks = Array.isArray(next) ? next : [];
    } catch (_) {
      tasks = [];
    }
    render();
    if (expanded) resize();
  }

  top.addEventListener('click', () => {
    if (!expanded) { invoke('notch:focus').catch(() => {}); return; }
    invoke('notch:focus').catch(() => {});
  });

  notch.addEventListener('pointerenter', expand);
  notch.addEventListener('pointerleave', collapseSoon);

  poll();
  pollTimer = setInterval(poll, 900);

  window.addEventListener('beforeunload', () => clearInterval(pollTimer));
})();
