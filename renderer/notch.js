// renderer/notch.js
// Draws the provider usage rings, the limit detail card and the AKRA task list.

(function () {
  'use strict';

  const COLLAPSED_H = 46;
  const COLLAPSED_MIN_W = 240;
  const EXPANDED_W = 520;
  const MAX_TASK_ROWS = 5;

  const api = window.electronAPI || {};
  const invoke = typeof api.invoke === 'function' ? api.invoke : async () => null;

  const notch = document.getElementById('notch');
  const providersRow = document.getElementById('nProviders');
  const noProviders = document.getElementById('nNoProviders');
  const chip = document.getElementById('nChip');
  const taskCount = document.getElementById('nTaskCount');
  const detail = document.getElementById('nDetail');
  const list = document.getElementById('nList');
  const taskTotal = document.getElementById('nTaskTotal');
  const foot = document.getElementById('nFoot');
  const top = document.getElementById('nTop');
  const gear = document.getElementById('nGear');

  let providers = [];
  let updatedAt = 0;
  let tasks = [];
  let expanded = false;
  let collapseTimer = 0;
  let lastSize = { w: 0, h: 0 };
  let providerTimer = 0;
  let taskTimer = 0;

  const esc = (value) => String(value === undefined || value === null ? '' : value)
    .replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  function ringColor(used) {
    if (used >= 100) return '#ff4500';
    if (used >= 80) return '#ff4500';
    if (used >= 50) return '#f5e400';
    return '#28e07b';
  }

  function barColor(used) {
    if (used >= 80) return '#ff4500';
    if (used >= 50) return '#f5e400';
    return '#28e07b';
  }

  function elapsed(startedAt) {
    if (!startedAt) return '';
    const secs = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
    if (secs < 60) return secs + 's';
    const mins = Math.floor(secs / 60);
    if (mins < 60) return mins + 'm ' + (secs % 60) + 's';
    return Math.floor(mins / 60) + 'h ' + (mins % 60) + 'm';
  }

  function resetCopy(resetsAt) {
    if (!resetsAt) return '';
    const diff = resetsAt - Date.now();
    if (diff <= 0) return 'Resetting…';
    const mins = Math.round(diff / 60000);
    if (mins < 60) return 'Resets in ' + Math.max(1, mins) + ' min';
    const date = new Date(resetsAt);
    const sameDay = date.toDateString() === new Date().toDateString();
    const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (sameDay) return 'Resets at ' + time;
    return 'Resets ' + date.toLocaleDateString([], { weekday: 'short' }) + ' ' + time;
  }

  function headline(provider) {
    if (!provider || !Array.isArray(provider.windows) || !provider.windows.length) return null;
    return provider.windows.reduce((best, window) => (window.used > best.used ? window : best), provider.windows[0]);
  }

  function providerCell(provider) {
    const top = headline(provider);
    const used = top ? Math.round(top.used) : null;
    const label = provider.state === 'ok' && top ? String(used) + '%' : '—';
    const cls = 'p-cell' + (provider.state === 'needs-auth' ? ' needs-auth' : '');
    return '<button type="button" class="' + cls + '" data-provider="' + esc(provider.id) + '" title="' + esc(provider.name) + '">' +
      '<span class="ring" style="--p:' + (used === null ? 0 : used) + ';--ring:' + ringColor(used || 0) + '"><b>' + esc(provider.glyph || provider.name.slice(0, 1)) + '</b></span>' +
      '<span class="p-pct">' + label + '</span>' +
      '</button>';
  }

  function detailBlock(provider) {
    const parts = [];
    parts.push('<div class="n-provider">');
    parts.push('<div class="p-head"><span class="p-glyph">' + esc(provider.glyph || '•') + '</span><b>' + esc(provider.name) + '</b>' +
      (provider.plan ? '<span class="p-plan">' + esc(provider.plan) + '</span>' : '') +
      '<span class="p-now">' + (provider.state === 'ok' && headline(provider) ? Math.round(headline(provider).used) + '% used' : '') + '</span></div>');

    if (provider.state === 'needs-auth' || provider.state === 'error' || provider.state === 'stale' || provider.state === 'empty') {
      parts.push('<div class="p-note">' + esc(provider.note || 'No reading yet') +
        (provider.manageUrl ? ' · <a href="#" data-url="' + esc(provider.manageUrl) + '">Open</a>' : '') + '</div>');
    } else {
      (provider.windows || []).forEach((window) => {
        const used = Math.round(window.used);
        parts.push('<div class="p-win">' +
          '<div class="p-lab"><span>' + esc(window.label) + '</span><span>' + esc(resetCopy(window.resetsAt)) + '</span></div>' +
          '<div class="p-track"><i style="width:' + Math.max(2, used) + '%;background:' + barColor(window.used) + '"></i></div>' +
          '<div class="p-used">' + used + '% used</div>' +
          '</div>');
      });
    }
    parts.push('</div>');
    return parts.join('');
  }

  function taskRow(task) {
    const tag = task.widgetId ? 'button' : 'div';
    return '<' + tag + ' class="n-task ' + esc(task.state || 'running') + '"' +
      (task.widgetId ? ' type="button" data-widget="' + esc(task.widgetId) + '"' : '') + '>' +
      '<i></i><div class="meta"><b>' + esc(task.title || 'Task') + '</b><span>' + esc(task.detail || '') + '</span></div>' +
      '<time>' + esc(elapsed(task.startedAt)) + '</time>' +
      '</' + tag + '>';
  }

  function render() {
    notch.classList.toggle('expanded', expanded);

    providersRow.innerHTML = providers.map(providerCell).join('');
    noProviders.style.display = providers.length ? 'none' : '';

    const errors = tasks.filter((task) => task.state === 'error').length;
    const starting = tasks.some((task) => task.state === 'starting' || task.state === 'running');
    chip.classList.toggle('has-error', errors > 0);
    taskCount.textContent = String(tasks.length);
    chip.querySelector('.n-chip-label').textContent = tasks.length === 1 ? 'task' : 'tasks';
    chip.title = starting ? 'Tasks are working' : 'No task is working';

    if (!expanded) return;

    detail.innerHTML = providers.map(detailBlock).join('');

    list.innerHTML = tasks.length
      ? tasks.slice(0, MAX_TASK_ROWS).map(taskRow).join('')
      : '<div class="n-none">Nothing is running. Open a widget to see its task here.</div>';
    taskTotal.textContent = tasks.length ? String(tasks.length) : '';

    const more = Math.max(0, tasks.length - MAX_TASK_ROWS);
    const time = updatedAt ? new Date(updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—';
    foot.textContent = 'Updated ' + time + ' · ' + providers.length + ' provider' + (providers.length === 1 ? '' : 's') +
      ' · ' + tasks.length + ' task' + (tasks.length === 1 ? '' : 's') +
      (errors ? ' · ' + errors + ' failed' : '') + (more ? ' · +' + more + ' more' : '');
  }

  async function resize() {
    let next;
    if (expanded) {
      const bodyHeight = document.getElementById('nBody').scrollHeight;
      next = { w: EXPANDED_W, h: Math.min(620, COLLAPSED_H + bodyHeight + 26) };
    } else {
      next = { w: Math.max(COLLAPSED_MIN_W, 148 + providers.length * 56), h: COLLAPSED_H };
    }
    if (next.w === lastSize.w && next.h === lastSize.h) return;
    lastSize = next;
    try { await invoke('notch:resize', next); } catch (_) {}
  }

  async function pollProviders() {
    try {
      const snap = await invoke('notch:providers');
      if (snap && Array.isArray(snap.providers)) {
        providers = snap.providers;
        updatedAt = snap.updatedAt || 0;
      }
    } catch (_) {}
    render();
    resize();
  }

  async function pollTasks() {
    try {
      const next = await invoke('notch:tasks');
      tasks = Array.isArray(next) ? next : [];
    } catch (_) {
      tasks = [];
    }
    render();
    if (expanded) resize();
  }

  function expand() {
    clearTimeout(collapseTimer);
    if (expanded) return;
    expanded = true;
    render();
    requestAnimationFrame(() => resize());
  }

  function collapseSoon() {
    clearTimeout(collapseTimer);
    collapseTimer = setTimeout(() => {
      if (notch.matches(':hover')) return;
      expanded = false;
      render();
      resize();
    }, 320);
  }

  notch.addEventListener('pointerenter', expand);
  notch.addEventListener('pointerleave', collapseSoon);
  notch.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    invoke('notch:open-settings').catch(() => {});
  });
  top.addEventListener('click', (event) => {
    if (event.target.closest('[data-provider]') || event.target.closest('#nGear')) return;
    if (!expanded) expand();
  });

  document.addEventListener('click', (event) => {
    const providerButton = event.target.closest('[data-provider]');
    if (providerButton) {
      const provider = providers.find((entry) => entry.id === providerButton.dataset.provider);
      if (provider && provider.manageUrl) invoke('orbit:open-external', provider.manageUrl).catch(() => {});
      return;
    }
    const link = event.target.closest('[data-url]');
    if (link) {
      event.preventDefault();
      invoke('orbit:open-external', link.dataset.url).catch(() => {});
      return;
    }
    const widget = event.target.closest('[data-widget]');
    if (widget) {
      invoke('notch:focus-widget', widget.dataset.widget).catch(() => {});
    }
  });

  gear.addEventListener('click', (event) => {
    event.stopPropagation();
    invoke('notch:open-settings').catch(() => {});
  });

  pollProviders();
  pollTasks();
  providerTimer = setInterval(pollProviders, 15000);
  taskTimer = setInterval(pollTasks, 900);

  window.addEventListener('beforeunload', () => {
    clearInterval(providerTimer);
    clearInterval(taskTimer);
  });
})();
