// renderer/modules/onboarding.js
// First-run onboarding UI: Step 1 connects subscriptions and API keys to
// OpenMausBot; Step 2 runs one-click OpenMausBot setup bots for passwords,
// memory/chats, AKRA look/theme, cloud storage, and ARGON Orbit bookmarks.

const STEPS = [
  {
    id: 'passwords',
    title: 'Import passwords',
    desc: 'Pick the browsers and password managers found on this Mac. One bot imports them into the local AKRA Vault.',
    botName: 'AKRA Passwords',
    picker: 'passwords',
    allowPath: true,
    pathMode: 'file',
    pathTitle: 'Choose a password export file (CSV/JSON)',
  },
  {
    id: 'memory',
    title: 'Import memory & chats',
    desc: 'Choose any supported AI source and optionally pick an export file or folder. Stored locally as Markdown.',
    botName: 'AKRA Memory & Chats',
    picker: 'memory',
    allowPath: true,
    pathMode: 'folder',
    pathTitle: 'Choose a chat or memory export folder',
  },
  {
    id: 'theme',
    title: 'Look & UI theme',
    desc: 'Choose from AKRA’s own themes and canvas backgrounds. Previews immediately and applies via the setup bot.',
    botName: 'AKRA Look & Theme',
    picker: 'theme',
  },
  {
    id: 'storage',
    title: 'Cloud storage',
    desc: 'Reuses your Cloud Pool rclone remotes and prepares ~/CloudPool. Free providers, local-first.',
    botName: 'AKRA Cloud Storage',
    picker: 'storage',
  },
  {
    id: 'orbit',
    title: 'ARGON: Orbit & bookmarks',
    desc: 'Imports every browser bookmark found on this Mac straight into Orbit and verifies with the Orbit bot.',
    botName: 'AKRA Orbit Bookmarks',
    picker: 'orbit',
    allowPath: true,
    pathMode: 'file',
    pathTitle: 'Choose a bookmarks HTML or JSON file',
  },
];

const THEME_OPTIONS = [
  { id: 'light', label: 'Light' },
  { id: 'system', label: 'System' },
  { id: 'dark', label: 'Dark' },
  { id: 'glass', label: 'Glass' },
];

const CANVAS_OPTIONS = [
  { id: 'dots', label: 'Dots' },
  { id: 'lines', label: 'Lines' },
  { id: 'plain', label: 'Plain' },
  { id: 'gradient-1', label: 'Gradient 1' },
  { id: 'gradient-2', label: 'Gradient 2' },
  { id: 'gradient-3', label: 'Gradient 3' },
  { id: 'glass', label: 'Glass' },
];

const FALLBACK_CLOUD = [
  ['Blomp', 40], ['TeraBox', 30], ['Drime', 20], ['Google Drive', 15],
  ['kDrive', 15], ['Filen', 10], ['Icedrive', 10], ['pCloud', 4],
];

let overlayEl = null;
let pollTimer = 0;
let initialized = false;

const model = {
  open: false,
  tab: 'connect', // 'connect' | 'setup'
  loadingProviders: false,
  providersError: '',
  providers: null, // { subscriptions, apiKeys, connectedCount, ombUiUrl }
  connectDone: false,
  connectBusy: false,
  banner: null, // { kind: 'ok'|'error'|'info', text }
  keyBusy: {}, // id -> boolean
  keyResult: {}, // id -> { kind, text }
  keyDraft: {}, // id -> string
  detected: null, // { passwordSources, memorySources, bookmarkSources, cloud }
  detecting: false,
  selected: {
    passwords: new Set(),
    memory: new Set(),
    orbit: new Set(),
  },
  pickedPath: {
    passwords: '',
    memory: '',
    orbit: '',
  },
  theme: 'light',
  canvas: 'dots',
  stepState: {}, // id -> { botId, busy, waitingForReply, error, messages, imported, orbitCount, starting, replyOpen, replyText, sending }
  runAllBusy: false,
};

function hasBridge() {
  return !!(window.electronAPI && typeof window.electronAPI.invoke === 'function');
}

async function call(channel, args) {
  if (!hasBridge()) throw new Error('This needs the AKRA desktop app.');
  const res = args === undefined
    ? await window.electronAPI.invoke(channel)
    : await window.electronAPI.invoke(channel, args);
  if (res && res.ok === false) {
    throw new Error(res.error || 'Request failed');
  }
  return res || {};
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, String(value));
  }
  for (const child of children) {
    if (!child) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function syncLegacyTourKeys() {
  try {
    localStorage.setItem('wb:v1:tourCompleted', '1');
    localStorage.setItem('argon:onboarded:v1', '1');
  } catch (_) {}
}

function firstLine(text, max = 140) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > max ? clean.slice(0, max - 1) + '…' : clean;
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = 0;
  }
}

function ensurePolling() {
  const hasActive = STEPS.some((step) => {
    const st = model.stepState[step.id];
    return st && st.botId && (st.busy || st.starting);
  });
  if (!hasActive) {
    stopPolling();
    return;
  }
  if (!pollTimer) {
    pollTimer = setInterval(() => {
      if (!model.open) { stopPolling(); return; }
      pollActiveSteps();
    }, 2500);
  }
}

async function pollActiveSteps() {
  let changed = false;
  for (const step of STEPS) {
    const st = model.stepState[step.id];
    if (!st || !st.botId || (!st.busy && !st.starting)) continue;
    try {
      const res = await call('onboarding:step-status', { step: step.id, botId: st.botId });
      applyStepStatus(step.id, res);
      changed = true;
    } catch (_) {}
  }
  if (changed) {
    const active = document.activeElement;
    const typingInOnboarding = active && overlayEl && overlayEl.contains(active) && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA');
    if (!typingInOnboarding) render();
  }
  ensurePolling();
}

function applyStepStatus(stepId, res) {
  const prev = model.stepState[stepId] || {};
  const next = {
    ...prev,
    botId: res.botId || prev.botId || '',
    busy: Boolean(res.busy),
    starting: false,
    waitingForReply: Boolean(res.waitingForReply),
    error: res.error || '',
    messages: Array.isArray(res.messages) ? res.messages : prev.messages || [],
    imported: res.imported !== undefined ? res.imported : prev.imported,
    orbitCount: res.orbitCount !== undefined ? res.orbitCount : prev.orbitCount,
    unreachable: Boolean(res.unreachable),
  };
  model.stepState[stepId] = next;

  if (stepId === 'theme' && res.theme && window.themeModule) {
    model.theme = res.theme;
    if (res.canvas) model.canvas = res.canvas;
    try { window.themeModule.setTheme(res.theme); } catch (_) {}
    if (res.canvas) try { window.themeModule.setCanvasBg(res.canvas); } catch (_) {}
  }
  if (stepId === 'orbit' && Array.isArray(res.orbitItems) && res.orbitItems.length) {
    if (window.AKRA && typeof window.AKRA.importOrbitBookmarks === 'function') {
      try {
        const merged = window.AKRA.importOrbitBookmarks(res.orbitItems);
        if (merged && typeof merged.total === 'number') next.orbitMerged = merged;
      } catch (_) {}
    }
  }
}

async function loadProviders() {
  if (model.loadingProviders) return;
  model.loadingProviders = true;
  model.providersError = '';
  render();
  try {
    const res = await call('onboarding:providers');
    model.providers = res;
  } catch (error) {
    model.providersError = error && error.message ? error.message : String(error);
  } finally {
    model.loadingProviders = false;
    render();
  }
}

async function loadDetection() {
  if (model.detecting || model.detected) return;
  model.detecting = true;
  render();
  try {
    const res = await call('onboarding:detect');
    model.detected = res;
    if (model.selected.passwords.size === 0 && Array.isArray(res.passwordSources)) {
      res.passwordSources.forEach((s) => { if (s.found) model.selected.passwords.add(s.id); });
    }
    if (model.selected.memory.size === 0 && Array.isArray(res.memorySources)) {
      res.memorySources.forEach((s) => { if (s.found) model.selected.memory.add(s.id); });
    }
    if (model.selected.orbit.size === 0 && Array.isArray(res.bookmarkSources)) {
      res.bookmarkSources.forEach((s) => { if (s.found) model.selected.orbit.add(s.id); });
    }
  } catch (error) {
    model.banner = { kind: 'error', text: error && error.message ? error.message : 'Could not scan this Mac.' };
  } finally {
    model.detecting = false;
    render();
  }
}

async function refreshStepStatuses() {
  for (const step of STEPS) {
    const st = model.stepState[step.id];
    if (st && st.botId) {
      try {
        const res = await call('onboarding:step-status', { step: step.id, botId: st.botId });
        applyStepStatus(step.id, res);
      } catch (_) {}
    }
  }
  render();
  ensurePolling();
}

async function saveKey(provider) {
  const keyless = provider.keyless === true;
  const key = String(model.keyDraft[provider.id] || '').trim();
  if (!keyless && !key) {
    model.keyResult[provider.id] = { kind: 'err', text: 'Paste an API key first.' };
    render();
    return;
  }
  model.keyBusy[provider.id] = true;
  model.keyResult[provider.id] = { kind: 'info', text: keyless ? 'Connecting…' : 'Saving & checking with the provider…' };
  render();
  try {
    const res = await call('onboarding:save-key', { id: provider.id, key, keyless });
    model.keyDraft[provider.id] = '';
    if (res.test && res.test.ok) {
      model.keyResult[provider.id] = { kind: 'ok', text: res.test.skipped ? 'Connected in FreeLLMAPI — also in the t3 pool.' : 'Connected and verified in FreeLLMAPI.' };
    } else {
      const reason = (res.test && res.test.reason) || 'check failed';
      model.keyResult[provider.id] = { kind: 'warn', text: 'Saved in FreeLLMAPI, but the provider returned: ' + reason };
    }
    await loadProviders();
  } catch (error) {
    model.keyResult[provider.id] = { kind: 'err', text: error && error.message ? error.message : String(error) };
  } finally {
    model.keyBusy[provider.id] = false;
    render();
  }
}

async function handleConnectDone() {
  if (model.connectBusy) return;
  model.connectBusy = true;
  model.banner = null;
  render();
  try {
    const res = await call('onboarding:connect-done');
    model.connectDone = true;
    model.providers = res;
    model.tab = 'setup';
    model.banner = { kind: 'ok', text: 'OpenMausBot is connected. Run all setup bots in one click or press any step below.' };
    render();
    await loadDetection();
    await refreshStepStatuses();
  } catch (error) {
    model.banner = { kind: 'error', text: error && error.message ? error.message : String(error) };
  } finally {
    model.connectBusy = false;
    render();
  }
}

async function pickPath(step) {
  try {
    const res = await call('onboarding:choose-path', { mode: step.pathMode || 'file', title: step.pathTitle });
    if (!res.canceled && res.path) {
      model.pickedPath[step.id] = res.path;
      if (step.id === 'memory') model.selected.memory.add('files');
      render();
    }
  } catch (error) {
    model.banner = { kind: 'error', text: error && error.message ? error.message : 'Could not open picker.' };
    render();
  }
}

function buildStepOptions(stepId) {
  if (stepId === 'passwords') {
    return { sources: Array.from(model.selected.passwords), path: model.pickedPath.passwords };
  }
  if (stepId === 'memory') {
    return { sources: Array.from(model.selected.memory), path: model.pickedPath.memory };
  }
  if (stepId === 'theme') {
    return { theme: model.theme, canvas: model.canvas };
  }
  if (stepId === 'storage') {
    const remotes = model.detected && model.detected.cloud && Array.isArray(model.detected.cloud.remotes)
      ? model.detected.cloud.remotes : [];
    return { remotes };
  }
  if (stepId === 'orbit') {
    return { sources: Array.from(model.selected.orbit), path: model.pickedPath.orbit };
  }
  return {};
}

async function runStep(stepId) {
  if (!model.connectDone) {
    model.banner = { kind: 'error', text: 'Connect at least one subscription or API key in step 1 first.' };
    model.tab = 'connect';
    render();
    return;
  }
  const prev = model.stepState[stepId] || {};
  model.stepState[stepId] = { ...prev, starting: true, busy: true, error: '' };
  model.banner = null;
  render();

  if (stepId === 'orbit') {
    // Immediately import detected bookmarks into Orbit on the client side while the bot runs.
    try {
      const imp = await call('onboarding:orbit-import', {
        sources: Array.from(model.selected.orbit),
        path: model.pickedPath.orbit,
      });
      if (Array.isArray(imp.items) && imp.items.length && window.AKRA && typeof window.AKRA.importOrbitBookmarks === 'function') {
        const merged = window.AKRA.importOrbitBookmarks(imp.items);
        model.stepState[stepId].orbitCount = imp.items.length;
        model.stepState[stepId].orbitMerged = merged;
      }
    } catch (_) {}
  }

  try {
    const options = buildStepOptions(stepId);
    const res = await call('onboarding:step-bot', { step: stepId, options });
    model.stepState[stepId] = {
      ...model.stepState[stepId],
      botId: res.botId,
      botName: res.botName,
      busy: true,
      starting: false,
      error: '',
    };
    ensurePolling();
  } catch (error) {
    model.stepState[stepId] = {
      ...model.stepState[stepId],
      starting: false,
      busy: false,
      error: error && error.message ? error.message : String(error),
    };
  }
  render();
}

async function runAllSteps() {
  if (model.runAllBusy) return;
  if (!model.connectDone) {
    model.tab = 'connect';
    render();
    return;
  }
  model.runAllBusy = true;
  render();
  for (const step of STEPS) {
    await runStep(step.id);
  }
  model.runAllBusy = false;
  render();
}

async function sendStepReply(stepId) {
  const st = model.stepState[stepId];
  if (!st) return;
  const text = String(st.replyText || '').trim();
  if (!text || st.sending) return;
  st.sending = true;
  render();
  try {
    await call('onboarding:step-reply', { step: stepId, text });
    st.replyText = '';
    st.busy = true;
    st.waitingForReply = false;
    ensurePolling();
  } catch (error) {
    st.error = error && error.message ? error.message : String(error);
  } finally {
    st.sending = false;
    render();
  }
}

async function openOmbChat() {
  try {
    await call('onboarding:open-chat');
  } catch (_) {}
}

async function finishOnboarding() {
  try { await call('onboarding:finish'); } catch (_) {}
  syncLegacyTourKeys();
  closeOverlay();
}

async function skipOnboarding() {
  try { await call('onboarding:skip'); } catch (_) {}
  syncLegacyTourKeys();
  closeOverlay();
}

function closeOverlay() {
  model.open = false;
  stopPolling();
  if (overlayEl) {
    overlayEl.hidden = true;
    overlayEl.setAttribute('aria-hidden', 'true');
  }
}

function ensureOverlay() {
  if (overlayEl && overlayEl.isConnected) return overlayEl;
  overlayEl = document.getElementById('akraOnboarding');
  if (!overlayEl) {
    overlayEl = el('div', {
      id: 'akraOnboarding',
      class: 'akra-onb',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'Set up AKRA',
      hidden: true,
    });
    overlayEl.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        skipOnboarding();
      }
    });
    document.body.appendChild(overlayEl);
  }
  return overlayEl;
}

function renderConnectStep() {
  const container = el('div');
  container.appendChild(el('p', {
    class: 'akra-onb-intro',
    text: 'First connect at least one subscription or API key to OpenMausBot. Nothing else runs until this step is done; after that, every setup step runs automatically with its own OpenMausBot bot.',
  }));

  if (model.providersError) {
    container.appendChild(el('div', { class: 'akra-onb-banner error' }, [
      model.providersError + ' ',
      el('button', { type: 'button', class: 'akra-onb-btn link', text: 'Retry', onClick: () => loadProviders() }),
    ]));
  }

  if (model.loadingProviders && !model.providers) {
    container.appendChild(el('div', { class: 'akra-onb-banner', text: 'Reading FreeLLMAPI and the t3 subscription pool…' }));
    return container;
  }

  const subs = (model.providers && Array.isArray(model.providers.subscriptions)) ? model.providers.subscriptions : [];
  const keys = (model.providers && Array.isArray(model.providers.apiKeys)) ? model.providers.apiKeys : [];

  const subSection = el('div', { class: 'akra-onb-section' });
  subSection.appendChild(el('div', { class: 'akra-onb-section-head' }, [
    el('h3', { class: 'akra-onb-section-title', text: 'Subscriptions — t3 coding-agent pool' }),
    el('div', { style: 'display:flex;gap:8px;align-items:center;' }, [
      el('button', { type: 'button', class: 'akra-onb-btn link', text: 'Open OpenMausBot sign-in', onClick: () => openOmbChat() }),
      el('button', { type: 'button', class: 'akra-onb-btn sm', text: 'Refresh', disabled: model.loadingProviders, onClick: () => loadProviders() }),
    ]),
  ]));

  if (!subs.length) {
    subSection.appendChild(el('div', { class: 'akra-onb-banner', text: 'No local subscriptions reported yet. Sign in inside OpenMausBot or add an API key below.' }));
  } else {
    const grid = el('div', { class: 'akra-onb-grid' });
    for (const sub of subs) {
      const card = el('div', { class: 'akra-onb-row-card' + (sub.connected ? ' connected' : '') });
      card.appendChild(el('div', { class: 'akra-onb-row-top' }, [
        el('span', { class: 'akra-onb-row-name', text: sub.name }),
        el('span', {
          class: 'akra-onb-badge ' + (sub.connected ? 'ok' : (sub.installed ? 'warn' : '')),
          text: sub.connected ? 'Connected' : (sub.installed ? 'Sign in' : 'Not installed'),
        }),
      ]));
      card.appendChild(el('div', { class: 'akra-onb-row-sub', text: sub.detail || '' }));
      if (!sub.connected) {
        card.appendChild(el('div', {}, [
          el('button', { type: 'button', class: 'akra-onb-btn link', text: 'Connect in OpenMausBot →', onClick: () => openOmbChat() }),
        ]));
      }
      grid.appendChild(card);
    }
    subSection.appendChild(grid);
  }
  container.appendChild(subSection);

  const keySection = el('div', { class: 'akra-onb-section' });
  keySection.appendChild(el('div', { class: 'akra-onb-section-head' }, [
    el('h3', { class: 'akra-onb-section-title', text: 'API keys — FreeLLMAPI' }),
    el('div', { style: 'display:flex;gap:8px;align-items:center;' }, [
      el('button', { type: 'button', class: 'akra-onb-btn link', text: 'Refresh', disabled: model.loadingProviders, onClick: () => loadProviders() }),
    ]),
  ]));
  const keyGrid = el('div', { class: 'akra-onb-grid keys' });
  for (const provider of keys) {
    const result = model.keyResult[provider.id];
    const busy = Boolean(model.keyBusy[provider.id]);
    const connected = provider.connected === true;
    const card = el('div', { class: 'akra-onb-row-card' + (connected ? ' connected' : '') });
    const badgeText = connected
      ? ('Connected' + (provider.keyCount > 1 ? ' · ' + provider.keyCount + ' keys' : '') + (provider.modelCount ? ' · ' + provider.modelCount + ' models' : ''))
      : (provider.status && provider.status !== 'needs key' ? provider.status : 'Needs key');
    card.appendChild(el('div', { class: 'akra-onb-row-top' }, [
      el('span', { class: 'akra-onb-row-name', text: provider.label }),
      el('span', {
        class: 'akra-onb-badge ' + (connected ? 'ok' : (provider.rateLimited || provider.status === 'needs a new key' ? 'warn' : '')),
        text: badgeText,
      }),
    ]));
    card.appendChild(el('div', { class: 'akra-onb-row-sub', text: provider.detail || '' }));
    if (provider.keyless) {
      const connectBtn = el('button', {
        type: 'button',
        class: 'akra-onb-btn sm',
        text: busy ? 'Connecting…' : (connected ? 'Reconnect' : 'Connect'),
        disabled: busy,
        onClick: () => saveKey(provider),
      });
      card.appendChild(el('div', { class: 'akra-onb-key-form' }, [connectBtn]));
    } else {
      const input = el('input', {
        type: 'password',
        class: 'akra-onb-input',
        placeholder: 'Paste ' + provider.label + ' API key',
        value: model.keyDraft[provider.id] || '',
        autocomplete: 'off',
        spellcheck: 'false',
        'aria-label': provider.label + ' API key',
        onInput: (e) => { model.keyDraft[provider.id] = e.target.value; },
        onKeydown: (e) => { if (e.key === 'Enter') saveKey(provider); },
      });
      const saveBtn = el('button', {
        type: 'button',
        class: 'akra-onb-btn sm',
        text: busy ? 'Saving…' : (provider.configured ? 'Replace' : 'Connect'),
        disabled: busy,
        onClick: () => saveKey(provider),
      });
      card.appendChild(el('div', { class: 'akra-onb-key-form' }, [input, saveBtn]));
    }
    if (result && result.text) {
      card.appendChild(el('div', {
        class: 'akra-onb-row-sub',
        style: result.kind === 'ok' ? 'color:#17622a;' : result.kind === 'err' ? 'color:#a40010;' : result.kind === 'warn' ? 'color:#8a3e00;' : '',
        text: result.text,
      }));
    }
    keyGrid.appendChild(card);
  }
  keySection.appendChild(keyGrid);
  container.appendChild(keySection);

  return container;
}

function renderPickerFor(step) {
  if (step.picker === 'theme') {
    const wrap = el('div');
    const modeRow = el('div', { class: 'akra-onb-theme-row' }, [
      el('span', { class: 'akra-onb-theme-label', text: 'Theme' }),
    ]);
    for (const opt of THEME_OPTIONS) {
      modeRow.appendChild(el('button', {
        type: 'button',
        class: 'akra-onb-chip' + (model.theme === opt.id ? ' on' : ''),
        text: opt.label,
        onClick: () => {
          model.theme = opt.id;
          if (window.themeModule && typeof window.themeModule.setTheme === 'function') {
            try { window.themeModule.setTheme(opt.id); } catch (_) {}
          }
          render();
        },
      }));
    }
    const bgRow = el('div', { class: 'akra-onb-theme-row' }, [
      el('span', { class: 'akra-onb-theme-label', text: 'Canvas' }),
    ]);
    for (const opt of CANVAS_OPTIONS) {
      bgRow.appendChild(el('button', {
        type: 'button',
        class: 'akra-onb-chip' + (model.canvas === opt.id ? ' on' : ''),
        text: opt.label,
        onClick: () => {
          model.canvas = opt.id;
          if (window.themeModule && typeof window.themeModule.setCanvasBg === 'function') {
            try { window.themeModule.setCanvasBg(opt.id); } catch (_) {}
          }
          render();
        },
      }));
    }
    wrap.appendChild(modeRow);
    wrap.appendChild(bgRow);
    return wrap;
  }

  if (step.picker === 'storage') {
    const cloud = model.detected && model.detected.cloud;
    const remotes = cloud && Array.isArray(cloud.remotes) ? cloud.remotes : [];
    const wrap = el('div', { class: 'akra-onb-picker' });
    if (remotes.length) {
      for (const r of remotes) {
        wrap.appendChild(el('span', { class: 'akra-onb-chip found on', title: 'Existing Cloud Pool rclone remote' }, [
          el('span', { class: 'akra-onb-chip-dot' }),
          r + ':',
        ]));
      }
    } else {
      wrap.appendChild(el('span', {
        class: 'akra-onb-row-sub',
        text: cloud && cloud.available === false
          ? 'rclone is not installed yet — the bot will set it up.'
          : 'No linked rclone remotes found yet — the bot will set up ~/CloudPool and help link them.',
      }));
    }
    const providers = el('div', { class: 'akra-onb-row-sub', style: 'margin-top:6px;' }, [
      'Free providers: ' + FALLBACK_CLOUD.map(([name, gb]) => name + ' (' + gb + ' GB)').join(' · '),
    ]);
    return el('div', {}, [wrap, providers]);
  }

  if (model.detecting && !model.detected) {
    return el('div', { class: 'akra-onb-row-sub', style: 'margin-top:8px;', text: 'Scanning this Mac…' });
  }

  const list = step.picker === 'passwords'
    ? ((model.detected && model.detected.passwordSources) || [])
    : step.picker === 'memory'
      ? ((model.detected && model.detected.memorySources) || [])
      : ((model.detected && model.detected.bookmarkSources) || []);

  const wrap = el('div');
  const picker = el('div', { class: 'akra-onb-picker' });
  if (!list.length) {
    picker.appendChild(el('span', { class: 'akra-onb-row-sub', text: 'No local stores found automatically. Pick an export file below or let the bot check.' }));
  } else {
    for (const source of list) {
      const set = model.selected[step.picker];
      const on = set.has(source.id);
      picker.appendChild(el('button', {
        type: 'button',
        class: 'akra-onb-chip' + (source.found ? ' found' : '') + (on ? ' on' : ''),
        title: source.note || source.detail || '',
        onClick: () => {
          if (set.has(source.id)) set.delete(source.id);
          else set.add(source.id);
          render();
        },
      }, [
        el('span', { class: 'akra-onb-chip-dot' }),
        source.name,
      ]));
    }
  }
  wrap.appendChild(picker);

  if (step.allowPath) {
    const picked = model.pickedPath[step.id];
    const row = el('div', { class: 'akra-onb-picked' }, [
      el('button', { type: 'button', class: 'akra-onb-btn sm', text: picked ? 'Change file/folder' : 'Pick file/folder', onClick: () => pickPath(step) }),
      picked ? el('span', { class: 'akra-onb-picked-path', text: picked, title: picked }) : null,
      picked ? el('button', { type: 'button', class: 'akra-onb-btn link', text: 'Clear', onClick: () => { model.pickedPath[step.id] = ''; render(); } }) : null,
    ]);
    wrap.appendChild(row);
  }
  return wrap;
}

function renderStatusStrip(step) {
  const st = model.stepState[step.id] || {};
  const lastBot = Array.isArray(st.messages) && st.messages.length ? st.messages[st.messages.length - 1] : null;
  let stateClass = '';
  let text = 'Ready — one click creates ' + step.botName + ' in OpenMausBot.';

  if (st.starting) {
    stateClass = 'working';
    text = 'Creating ' + step.botName + ' in OpenMausBot…';
  } else if (st.error) {
    stateClass = 'error';
    text = 'Needs attention: ' + firstLine(st.error);
  } else if (st.busy) {
    stateClass = 'working';
    text = lastBot ? firstLine(lastBot.text) : (step.botName + ' is working…');
  } else if (st.botId && lastBot) {
    stateClass = 'done';
    text = firstLine(lastBot.text);
  } else if (st.botId && st.unreachable) {
    stateClass = 'error';
    text = 'OpenMausBot is not answering right now.';
  } else if (st.botId) {
    stateClass = 'done';
    text = step.botName + ' is ready.';
  }

  const extras = [];
  if (step.id === 'orbit' && st.orbitCount) {
    extras.push(el('span', { class: 'akra-onb-badge ok', text: st.orbitCount + ' bookmarks' }));
  } else if (step.id === 'passwords' && st.imported && st.imported.total) {
    extras.push(el('span', { class: 'akra-onb-badge ok', text: st.imported.count + '/' + st.imported.total + ' saved' }));
  } else if (step.id === 'memory' && st.imported && st.imported.count) {
    extras.push(el('span', { class: 'akra-onb-badge ok', text: st.imported.count + ' items' }));
  }

  const strip = el('div', { class: 'akra-onb-strip' + (stateClass ? ' ' + stateClass : ''), 'data-step-strip': step.id }, [
    el('span', { class: 'akra-onb-dot' }),
    el('span', { class: 'akra-onb-strip-text', text }),
    ...extras,
    st.botId ? el('button', { type: 'button', class: 'akra-onb-btn link', text: 'Reply', onClick: () => { st.replyOpen = !st.replyOpen; render(); } }) : null,
    st.botId ? el('button', { type: 'button', class: 'akra-onb-btn link', text: 'Open chat', onClick: () => openOmbChat() }) : null,
  ]);

  if (!st.replyOpen) return strip;

  const input = el('input', {
    type: 'text',
    class: 'akra-onb-input',
    placeholder: 'Reply to ' + step.botName + '…',
    value: st.replyText || '',
    onInput: (e) => { st.replyText = e.target.value; },
    onKeydown: (e) => { if (e.key === 'Enter') sendStepReply(step.id); },
  });
  const sendBtn = el('button', {
    type: 'button',
    class: 'akra-onb-btn sm',
    text: st.sending ? 'Sending…' : 'Send',
    disabled: Boolean(st.sending),
    onClick: () => sendStepReply(step.id),
  });
  return el('div', {}, [strip, el('div', { class: 'akra-onb-reply' }, [input, sendBtn])]);
}

function renderSetupStep() {
  if (!model.connectDone) {
    return el('div', { class: 'akra-onb-lock' }, [
      el('p', { text: 'Connect at least one subscription or API key in step 1 first.' }),
      el('button', { type: 'button', class: 'akra-onb-btn primary', text: 'Go to step 1', onClick: () => { model.tab = 'connect'; render(); } }),
    ]);
  }

  const doneCount = STEPS.filter((s) => model.stepState[s.id] && model.stepState[s.id].botId && !model.stepState[s.id].busy && !model.stepState[s.id].error).length;
  const workingCount = STEPS.filter((s) => model.stepState[s.id] && model.stepState[s.id].busy).length;

  const wrap = el('div');
  wrap.appendChild(el('div', { class: 'akra-onb-summary' }, [
    el('span', {
      text: workingCount
        ? (workingCount + ' setup bot' + (workingCount === 1 ? ' is' : 's are') + ' working in OpenMausBot · ' + doneCount + ' of ' + STEPS.length + ' finished')
        : (doneCount + ' of ' + STEPS.length + ' setup bots finished. Everything runs locally on this Mac.'),
    }),
    el('button', {
      type: 'button',
      class: 'akra-onb-btn sm primary',
      'data-metal-primary': '',
      text: model.runAllBusy ? 'Starting…' : 'Set up all',
      disabled: model.runAllBusy,
      onClick: () => runAllSteps(),
    }),
  ]));

  const list = el('div', { class: 'akra-onb-steps-list' });
  for (const step of STEPS) {
    const st = model.stepState[step.id] || {};
    const badge = st.busy
      ? el('span', { class: 'akra-onb-badge blue', text: 'Working' })
      : st.error
        ? el('span', { class: 'akra-onb-badge err', text: 'Error' })
        : st.botId
          ? el('span', { class: 'akra-onb-badge ok', text: 'Done' })
          : null;

    const card = el('div', { class: 'akra-onb-card', 'data-onb-step': step.id });
    const main = el('div', { class: 'akra-onb-card-main' }, [
      el('div', { class: 'akra-onb-card-left' }, [
        el('div', { class: 'akra-onb-card-title-row' }, [
          el('h3', { class: 'akra-onb-card-title', text: step.title }),
          badge,
        ]),
        el('p', { class: 'akra-onb-card-desc', text: step.desc }),
        renderPickerFor(step),
      ]),
      el('div', { class: 'akra-onb-card-actions' }, [
        el('button', {
          type: 'button',
          class: 'akra-onb-btn sm' + (st.botId ? '' : ' accent'),
          'data-onb-run': step.id,
          disabled: Boolean(st.starting),
          text: st.starting ? 'Starting…' : (st.busy ? 'Re-run' : (st.botId ? 'Run again' : 'Set up')),
          onClick: () => runStep(step.id),
        }),
      ]),
    ]);
    card.appendChild(main);
    card.appendChild(renderStatusStrip(step));
    list.appendChild(card);
  }
  wrap.appendChild(list);
  return wrap;
}

function render() {
  if (!model.open) return;
  const root = ensureOverlay();
  root.hidden = false;
  root.setAttribute('aria-hidden', 'false');
  root.textContent = '';

  const connectedCount = model.providers ? Number(model.providers.connectedCount) || 0 : 0;

  const head = el('div', { class: 'akra-onb-head' }, [
    el('div', { class: 'akra-onb-brand' }, [
      el('span', { class: 'akra-onb-kicker', text: 'AKRA · First-run setup' }),
      el('h2', { class: 'akra-onb-title', text: model.tab === 'connect' ? 'Connect accounts to OpenMausBot' : 'One-click setup bots' }),
    ]),
    el('div', { class: 'akra-onb-head-actions' }, [
      el('button', { type: 'button', class: 'akra-onb-btn sm', id: 'akraOnbSkip', text: 'Skip', onClick: () => skipOnboarding() }),
    ]),
  ]);

  const tabs = el('div', { class: 'akra-onb-steps' }, [
    el('button', {
      type: 'button',
      class: 'akra-onb-tab' + (model.tab === 'connect' ? ' active' : '') + (model.connectDone ? ' done' : ''),
      onClick: () => { model.tab = 'connect'; render(); },
    }, [
      el('span', { class: 'akra-onb-tab-num', text: model.connectDone ? '✓' : '1' }),
      'Connect subscriptions & API keys',
    ]),
    el('button', {
      type: 'button',
      class: 'akra-onb-tab' + (model.tab === 'setup' ? ' active' : ''),
      disabled: !model.connectDone,
      onClick: () => {
        if (!model.connectDone) return;
        model.tab = 'setup';
        render();
        loadDetection();
      },
    }, [
      el('span', { class: 'akra-onb-tab-num', text: '2' }),
      'Passwords, memory, look, storage & Orbit',
    ]),
  ]);

  const body = el('div', { class: 'akra-onb-body' });
  if (model.banner && model.banner.text) {
    body.appendChild(el('div', {
      class: 'akra-onb-banner' + (model.banner.kind === 'error' ? ' error' : model.banner.kind === 'ok' ? ' ok' : ''),
      text: model.banner.text,
    }));
  }
  body.appendChild(model.tab === 'connect' ? renderConnectStep() : renderSetupStep());

  const footNote = model.tab === 'connect'
    ? (connectedCount > 0 ? connectedCount + ' connected in OpenMausBot.' : 'Connect at least 1 subscription or API key to continue.')
    : 'Offline & local. Open this anytime from Help → Set Up AKRA.';

  const footActions = el('div', { class: 'akra-onb-foot-actions' });
  if (model.tab === 'connect') {
    footActions.appendChild(el('button', {
      type: 'button',
      class: 'akra-onb-btn primary',
      id: 'akraOnbContinue',
      'data-metal-primary': '',
      disabled: model.connectBusy,
      text: model.connectBusy ? 'Checking…' : 'Continue',
      onClick: () => handleConnectDone(),
    }));
  } else {
    footActions.appendChild(el('button', {
      type: 'button',
      class: 'akra-onb-btn',
      text: 'Back',
      onClick: () => { model.tab = 'connect'; render(); },
    }));
    footActions.appendChild(el('button', {
      type: 'button',
      class: 'akra-onb-btn primary',
      id: 'akraOnbDone',
      'data-metal-primary': '',
      text: 'Done',
      onClick: () => finishOnboarding(),
    }));
  }

  const foot = el('div', { class: 'akra-onb-foot' }, [
    el('span', { class: 'akra-onb-foot-note', text: footNote }),
    footActions,
  ]);

  root.appendChild(el('div', { class: 'akra-onb-shell' }, [head, tabs, body, foot]));
}

export async function showOnboarding({ force = false } = {}) {
  if (!hasBridge()) return;
  try {
    const state = await call('onboarding:state');
    if (!force && !state.firstRun) return;
    model.connectDone = Boolean(state.connectDone);
    if (state.theme) model.theme = state.theme;
    else if (window.themeModule && typeof window.themeModule.getTheme === 'function') {
      const current = window.themeModule.getTheme();
      if (current && current.mode) model.theme = current.mode;
      if (current && current.canvasBg) model.canvas = current.canvasBg;
    }
    if (state.themeCanvas) model.canvas = state.themeCanvas;
    if (state.steps && typeof state.steps === 'object') {
      for (const step of STEPS) {
        const saved = state.steps[step.id];
        if (saved && saved.botId) {
          model.stepState[step.id] = {
            ...(model.stepState[step.id] || {}),
            botId: saved.botId,
            imported: saved.importedCount ? { count: saved.importedCount, total: saved.importedCount } : undefined,
            orbitCount: step.id === 'orbit' ? Number(saved.importedCount || state.orbitCount || 0) : undefined,
          };
        }
      }
    }
    model.tab = model.connectDone && !force ? 'setup' : 'connect';
    model.banner = null;
    model.open = true;
    render();
    await loadProviders();
    if (model.tab === 'setup') {
      await loadDetection();
      await refreshStepStatuses();
    }
  } catch (_) {}
}

export function initOnboarding() {
  if (initialized) return;
  initialized = true;
  window.showOnboarding = showOnboarding;
  window.AKRA_OPEN_ONBOARDING = () => showOnboarding({ force: true });
  if (!hasBridge()) return;
  // Light boot check: reads a single JSON file, zero scans and zero OMB startup unless first-run.
  setTimeout(() => { showOnboarding({ force: false }); }, 350);
}
