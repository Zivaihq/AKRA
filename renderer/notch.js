// renderer/notch.js
// Draws the provider usage rings, the limit card and the AKRA task list on any
// screen edge, and handles hover, click-to-hold, Option-drag and the menu.

(function () {
  'use strict';

  const MAX_TASK_ROWS = 5;
  const SCALES = { small: 0.85, medium: 1, large: 1.2 };
  const ACCENTS = {
    device: '#0a84ff',
    pink: '#ff375f',
    red: '#ff453a',
    orange: '#ff9f0a',
    yellow: '#ffd60a',
    green: '#30d158',
    teal: '#40c8e0',
    blue: '#0a84ff',
    indigo: '#5e5ce6',
    purple: '#bf5af2',
    white: '#f2f2f7',
  };

  const api = window.electronAPI || {};
  const invoke = typeof api.invoke === 'function' ? api.invoke : async () => null;

  const notch = document.getElementById('notch');
  const bar = document.getElementById('nBar');
  const providersRow = document.getElementById('nProviders');
  const noProviders = document.getElementById('nNoProviders');
  const chip = document.getElementById('nChip');
  const taskCount = document.getElementById('nTaskCount');
  const detail = document.getElementById('nDetail');
  const list = document.getElementById('nList');
  const taskTotal = document.getElementById('nTaskTotal');
  const foot = document.getElementById('nFoot');
  const gear = document.getElementById('nGear');
  const panel = document.getElementById('nPanel');

  const EDGES = [['top', 'Top'], ['bottom', 'Bottom'], ['left', 'Left'], ['right', 'Right']];
  const SIZES = [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']];
  const VISIBILITY = [['always', 'Always'], ['hover', 'On hover'], ['hidden', 'Hidden']];
  const RESETS = [['remaining', 'Remaining'], ['date', 'Reset date']];
  let panelOpen = false;
  let panelBuilt = false;

  let providers = [];
  let updatedAt = 0;
  let tasks = [];
  let prefs = { edge: 'top', size: 'medium', visibility: 'hover', resetFormat: 'remaining', accent: 'device', keepOpen: false };
  let hovering = false;
  let expanded = false;
  let lastSize = { w: 0, h: 0 };
  let collapseTimer = 0;
  let dragging = false;
  let dragLast = 0;
  let dragAxis = 'x';
  let justDragged = false;

  const esc = (value) => String(value === undefined || value === null ? '' : value)
    .replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  function ringColor(used) {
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
    const date = new Date(resetsAt);
    const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (prefs.resetFormat === 'date') {
      const sameDay = date.toDateString() === new Date().toDateString();
      if (sameDay) return 'Resets at ' + time;
      return 'Resets ' + date.toLocaleDateString([], { weekday: 'short' }) + ' ' + time;
    }
    const mins = Math.round(diff / 60000);
    if (mins < 60) return 'Resets in ' + Math.max(1, mins) + ' min';
    const hours = Math.floor(mins / 60);
    if (hours < 24) return 'Resets in ' + hours + 'h ' + (mins % 60) + 'm';
    return 'Resets in ' + Math.floor(hours / 24) + ' Days ' + (hours % 24) + 'h';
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

  function shouldExpand() {
    if (panelOpen) return true;
    if (prefs.visibility === 'always') return true;
    if (prefs.visibility === 'hidden') return false;
    return hovering || prefs.keepOpen === true;
  }

  function render() {
    expanded = shouldExpand();
    notch.classList.toggle('expanded', expanded);

    notch.classList.toggle('settings-open', panelOpen);
    if (panelOpen && panelBuilt) syncPanel();

    providersRow.innerHTML = providers.map(providerCell).join('');
    noProviders.style.display = providers.length ? 'none' : '';

    const errors = tasks.filter((task) => task.state === 'error').length;
    chip.classList.toggle('has-error', errors > 0);
    taskCount.textContent = String(tasks.length);
    chip.querySelector('.n-chip-label').textContent = tasks.length === 1 ? 'task' : 'tasks';
    chip.title = tasks.length + ' running tasks';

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

  function seg(key, items) {
    return '<div class="s-seg" data-key="' + key + '">' + items.map(([value, label]) =>
      '<button type="button" data-value="' + value + '" aria-pressed="' + String(prefs[key] === value) + '">' + esc(label) + '</button>'
    ).join('') + '</div>';
  }

  function buildPanel() {
    panel.innerHTML =
      '<div class="s-head"><b>Notch settings</b><button class="s-back" type="button" data-act="back">Done</button></div>' +
      '<div class="s-block"><div class="s-lab">Screen edge</div>' + seg('edge', EDGES) + '</div>' +
      '<div class="s-block"><div class="s-lab">Size</div>' + seg('size', SIZES) + '</div>' +
      '<div class="s-block"><div class="s-lab">At rest</div>' + seg('visibility', VISIBILITY) + '</div>' +
      '<div class="s-block"><div class="s-lab">Reset time</div>' + seg('resetFormat', RESETS) + '</div>' +
      '<div class="s-block"><div class="s-lab">Accent</div><div class="s-dots">' +
        Object.keys(ACCENTS).map((name) =>
          '<button class="s-dot" type="button" data-accent="' + name + '" title="' + name + '" aria-pressed="' + String(prefs.accent === name) + '" style="background:' + ACCENTS[name] + '"></button>'
        ).join('') + '</div></div>' +
      '<div class="s-block"><div class="s-acts">' +
        '<button type="button" data-act="recentre">Recentre</button>' +
        '<button type="button" data-act="refresh">Refresh</button>' +
        '<button type="button" class="dark" data-act="quit">Quit</button>' +
      '</div><div class="s-note">Option-drag the notch to slide it along its edge. A limit at 80% or 100% sends one notification.</div></div>';
    panelBuilt = true;
  }

  function syncPanel() {
    panel.querySelectorAll('.s-seg').forEach((group) => {
      const key = group.dataset.key;
      group.querySelectorAll('button[data-value]').forEach((button) => {
        button.setAttribute('aria-pressed', String(prefs[key] === button.dataset.value));
      });
    });
    panel.querySelectorAll('.s-dot').forEach((dot) => {
      dot.setAttribute('aria-pressed', String(prefs.accent === dot.dataset.accent));
    });
  }

  function setPref(key, value) {
    prefs[key] = value;
    applyPrefs();
    layout();
    invoke('notch:settings-set', { [key]: value }).catch(() => {});
  }

  function setPanel(open) {
    panelOpen = open;
    if (open && !panelBuilt) buildPanel();
    layout();
  }

  panel.addEventListener('click', (event) => {
    const button = event.target.closest('[data-act]');
    if (button) {
      const act = button.dataset.act;
      if (act === 'back') setPanel(false);
      else if (act === 'recentre') invoke('notch:recenter').catch(() => {});
      else if (act === 'refresh') invoke('notch:refresh').then(() => pollProviders()).catch(() => {});
      else if (act === 'quit') invoke('notch:quit').catch(() => {});
      return;
    }
    const choice = event.target.closest('.s-seg button[data-value]');
    if (choice) {
      setPref(choice.parentElement.dataset.key, choice.dataset.value);
      return;
    }
    const dot = event.target.closest('.s-dot');
    if (dot) setPref('accent', dot.dataset.accent);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && panelOpen) setPanel(false);
  });

  function measured() {
    return { w: Math.max(1, notch.offsetWidth), h: Math.max(1, notch.offsetHeight) };
  }

  async function resize() {
    const next = measured();
    // The main process also moves and resizes the window (an edge change or a
    // recentre can shrink it), so compare with the real window too.
    if (next.w === lastSize.w && next.h === lastSize.h && next.w === window.outerWidth && next.h === window.outerHeight) return;
    lastSize = next;
    try { await invoke('notch:resize', next); } catch (_) {}
  }

  function layout() {
    render();
    requestAnimationFrame(() => { resize(); });
  }

  function applyPrefs() {
    ['top', 'bottom', 'left', 'right'].forEach((edge) => notch.classList.toggle('edge-' + edge, prefs.edge === edge));
    document.documentElement.style.setProperty('--u', String(SCALES[prefs.size] || 1));
    document.documentElement.style.setProperty('--accent', ACCENTS[prefs.accent] || ACCENTS.blue);
  }

  async function pollProviders() {
    try {
      const snap = await invoke('notch:providers');
      if (snap && Array.isArray(snap.providers)) {
        providers = snap.providers;
        updatedAt = snap.updatedAt || 0;
      }
    } catch (_) {}
    layout();
  }

  async function pollTasks() {
    try {
      const next = await invoke('notch:tasks');
      tasks = Array.isArray(next) ? next : [];
    } catch (_) {
      tasks = [];
    }
    layout();
  }

  async function pollPrefs() {
    try {
      const state = await invoke('notch:settings');
      if (state && state.settings) {
        const before = JSON.stringify(prefs);
        prefs = { ...prefs, ...state.settings };
        if (JSON.stringify(prefs) !== before) applyPrefs();
      }
    } catch (_) {}
    layout();
  }

  notch.addEventListener('pointerenter', () => {
    hovering = true;
    clearTimeout(collapseTimer);
    layout();
  });
  notch.addEventListener('pointerleave', () => {
    hovering = false;
    clearTimeout(collapseTimer);
    collapseTimer = setTimeout(layout, 320);
  });
  notch.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    invoke('notch:menu').catch(() => {});
  });

  bar.addEventListener('pointerdown', (event) => {
    if (!event.altKey) return;
    event.preventDefault();
    dragging = true;
    dragAxis = prefs.edge === 'left' || prefs.edge === 'right' ? 'y' : 'x';
    dragLast = dragAxis === 'y' ? event.screenY : event.screenX;
    try { bar.setPointerCapture(event.pointerId); } catch (_) {}
  });

  bar.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    const now = dragAxis === 'y' ? event.screenY : event.screenX;
    const delta = now - dragLast;
    if (!delta) return;
    dragLast = now;
    invoke('notch:drag', delta).catch(() => {});
  });

  function endDrag() {
    if (!dragging) return;
    dragging = false;
    justDragged = true;
    setTimeout(() => { justDragged = false; }, 250);
    invoke('notch:drag-end').catch(() => {});
  }
  bar.addEventListener('pointerup', endDrag);
  bar.addEventListener('pointercancel', endDrag);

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
      return;
    }
    if (event.target.closest('#nGear') || event.target.closest('[data-widget]')) return;
    if (event.target.closest('.n-bar') && prefs.visibility === 'hover' && !dragging && !justDragged) {
      prefs.keepOpen = !prefs.keepOpen;
      invoke('notch:settings-set', { keepOpen: prefs.keepOpen }).catch(() => {});
      layout();
    }
  });

  gear.addEventListener('click', (event) => {
    event.stopPropagation();
    setPanel(!panelOpen);
  });

  applyPrefs();
  pollPrefs().then(() => {
    pollProviders();
    pollTasks();
  });
  setInterval(pollProviders, 15000);
  setInterval(pollTasks, 900);
  setInterval(pollPrefs, 3000);
})();
