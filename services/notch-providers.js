// services/notch-providers.js
// Reads coding-assistant usage from the sign-ins already on this Mac, like
// Codenotch does. Claude and Codex are read from their own credential files and
// usage endpoints; nothing is sent anywhere else, and no token is logged.

const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');

const HOME = os.homedir();
const CACHE_MS = 60 * 1000;
const MINUTE = 60 * 1000;

const cache = { at: 0, providers: [], error: '' };
let inflight = null;
let timer = null;
let onUpdate = null;
let settingsFile = '';
const EDGES = ['top', 'bottom', 'left', 'right'];
const DEFAULTS = {
  enabled: ['claude', 'codex'],
  hideFor: 0,
  visible: true,
  edge: 'right',
  size: 'medium',
  visibility: 'hover',
  resetFormat: 'remaining',
  accent: 'device',
  keepOpen: false,
  positions: {},
};
let settings = { ...DEFAULTS };

function setSettingsFile(file) {
  settingsFile = file;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return null;
  }
}

function loadSettings() {
  if (!settingsFile) return settings;
  const stored = readJson(settingsFile);
  if (stored && typeof stored === 'object') {
    settings = {
      ...DEFAULTS,
      ...stored,
      enabled: Array.isArray(stored.enabled) && stored.enabled.length ? stored.enabled : ['claude', 'codex'],
      hideFor: Number(stored.hideFor) || 0,
      visible: stored.visible !== false,
      edge: EDGES.includes(stored.edge) ? stored.edge : 'right',
      size: ['small', 'medium', 'large'].includes(stored.size) ? stored.size : 'medium',
      visibility: ['always', 'hover', 'hidden'].includes(stored.visibility) ? stored.visibility : 'hover',
      resetFormat: ['remaining', 'date'].includes(stored.resetFormat) ? stored.resetFormat : 'remaining',
      keepOpen: stored.keepOpen === true,
      positions: stored.positions && typeof stored.positions === 'object' ? stored.positions : {},
    };
  }
  return settings;
}

function saveSettings(patch) {
  const next = patch && typeof patch === 'object' ? { ...patch } : {};
  if (next.positions && typeof next.positions === 'object') {
    next.positions = { ...(settings.positions || {}), ...next.positions };
  }
  settings = { ...settings, ...next };
  if (Array.isArray(settings.enabled)) {
    settings.enabled = settings.enabled.filter((id) => id === 'claude' || id === 'codex');
  }
  try {
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
  } catch (_) {}
  return settings;
}

function request(url, headers = {}, timeout = 12000) {
  return new Promise((resolve) => {
    let req;
    try {
      req = https.get(url, { headers }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => resolve({ status: res.statusCode || 0, body }));
      });
    } catch (error) {
      resolve({ status: 0, body: '', error: error.message });
      return;
    }
    req.on('error', (error) => resolve({ status: 0, body: '', error: error.message }));
    req.setTimeout(timeout, () => {
      try { req.destroy(); } catch (_) {}
      resolve({ status: 0, body: '', error: 'timeout' });
    });
  });
}

const clamp = (value) => Math.max(0, Math.min(100, Number(value) || 0));

function parseTime(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number') return value > 1e12 ? value : value * 1000;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

const CLAUDE_LABELS = {
  session: 'Current session',
  weekly_all: 'All models',
  weekly_opus: 'Opus',
  weekly_sonnet: 'Sonnet',
  five_hour: 'Current session',
  seven_day: 'All models',
  seven_day_opus: 'Opus',
  seven_day_sonnet: 'Sonnet',
};

function claudeLabel(kind, scope) {
  const model = scope && scope.model && (scope.model.display_name || scope.model.displayName);
  if (model) return model;
  return CLAUDE_LABELS[kind] || String(kind || 'Limit').replace(/_/g, ' ');
}

async function readClaude() {
  const base = {
    id: 'claude',
    name: 'Claude',
    glyph: '✳',
    accent: '#d97757',
    manageUrl: 'https://claude.ai/settings/usage',
  };
  const creds = readJson(path.join(HOME, '.claude', '.credentials.json'));
  const token = creds && creds.claudeAiOauth && creds.claudeAiOauth.accessToken;
  if (!token) {
    return { ...base, state: 'needs-auth', note: 'Sign in to Claude Code on this Mac', windows: [] };
  }

  const res = await request('https://api.anthropic.com/api/oauth/usage', {
    Authorization: 'Bearer ' + token,
    'anthropic-beta': 'oauth-2025-04-20',
    'Content-Type': 'application/json',
    'User-Agent': 'AKRA/1.2',
  });
  if (res.status === 401 || res.status === 403) {
    return { ...base, state: 'needs-auth', note: 'Claude sign-in expired. Sign in again.', windows: [] };
  }
  if (res.status === 429) {
    return { ...base, state: 'stale', note: 'Claude is rate limiting. Try again later.', windows: [] };
  }
  if (res.status !== 200) {
    return { ...base, state: 'error', note: 'Claude did not answer (' + (res.status || res.error || 'offline') + ')', windows: [] };
  }

  let data = null;
  try { data = JSON.parse(res.body); } catch (_) {}
  if (!data) return { ...base, state: 'error', note: 'Claude sent an unreadable answer', windows: [] };

  const windows = [];
  const seen = new Set();
  const add = (id, label, used, resetsAt) => {
    if (seen.has(id) || !Number.isFinite(resetsAt)) return;
    seen.add(id);
    windows.push({ id, label, used: clamp(used), resetsAt });
  };

  if (Array.isArray(data.limits)) {
    data.limits.forEach((limit) => {
      if (!limit || typeof limit.percent !== 'number') return;
      const resetsAt = parseTime(limit.resets_at);
      if (!resetsAt) return;
      add(String(limit.kind || 'limit'), claudeLabel(limit.kind, limit.scope), limit.percent, resetsAt);
    });
  }
  if (data.five_hour && typeof data.five_hour.utilization === 'number') {
    add('session', 'Current session', data.five_hour.utilization, parseTime(data.five_hour.resets_at));
  }
  if (data.seven_day && typeof data.seven_day.utilization === 'number') {
    add('weekly_all', 'All models', data.seven_day.utilization, parseTime(data.seven_day.resets_at));
  }

  const plan = data.plan || (data.subscription && data.subscription.plan) || '';
  return { ...base, state: windows.length ? 'ok' : 'empty', plan: String(plan || ''), windows };
}

function codexWindowLabel(window) {
  const seconds = Number(window && window.limit_window_seconds);
  if (!Number.isFinite(seconds) || seconds <= 0) return 'Limit';
  if (seconds >= 604800) return 'Weekly limit';
  if (seconds >= 86400) return Math.round(seconds / 86400) + '-day limit';
  return Math.round(seconds / 3600) + '-hour limit';
}

async function readCodex() {
  const base = {
    id: 'codex',
    name: 'Codex',
    glyph: '◍',
    accent: '#10a37f',
    manageUrl: 'https://chatgpt.com/#settings/Account',
  };
  const auth = readJson(path.join(HOME, '.codex', 'auth.json'));
  const tokens = auth && auth.tokens ? auth.tokens : {};
  const token = tokens.access_token || tokens.accessToken;
  if (!token) {
    return { ...base, state: 'needs-auth', note: 'Sign in to Codex on this Mac', windows: [] };
  }

  const headers = {
    Authorization: 'Bearer ' + token,
    'User-Agent': 'AKRA/1.2',
  };
  const account = tokens.account_id || tokens.accountId;
  if (account) headers['chatgpt-account-id'] = account;

  const res = await request('https://chatgpt.com/backend-api/wham/usage', headers);
  if (res.status === 401 || res.status === 403) {
    return { ...base, state: 'needs-auth', note: 'Codex sign-in expired. Sign in again.', windows: [] };
  }
  if (res.status === 429) {
    return { ...base, state: 'stale', note: 'Codex is rate limiting. Try again later.', windows: [] };
  }
  if (res.status !== 200) {
    return { ...base, state: 'error', note: 'Codex did not answer (' + (res.status || res.error || 'offline') + ')', windows: [] };
  }

  let data = null;
  try { data = JSON.parse(res.body); } catch (_) {}
  if (!data) return { ...base, state: 'error', note: 'Codex sent an unreadable answer', windows: [] };

  const windows = [];
  const add = (window, fallbackLabel) => {
    if (!window || typeof window.used_percent !== 'number') return;
    const label = fallbackLabel || codexWindowLabel(window);
    windows.push({
      id: label,
      label,
      used: clamp(window.used_percent),
      resetsAt: parseTime(window.reset_at),
    });
  };
  const limits = data.rate_limit || data.rate_limits || {};
  add(limits.primary_window, '5-hour limit');
  add(limits.secondary_window, 'Weekly limit');

  return { ...base, state: windows.length ? 'ok' : 'empty', plan: String(data.plan_type || ''), windows };
}

const READERS = { claude: readClaude, codex: readCodex };

async function refreshNow(force) {
  if (!force && Date.now() - cache.at < CACHE_MS) return snapshot();
  if (inflight) return inflight;
  loadSettings();
  const ids = (settings.enabled && settings.enabled.length ? settings.enabled : ['claude', 'codex'])
    .filter((id) => READERS[id]);
  inflight = (async () => {
    const results = [];
    for (const id of ids) {
      try {
        results.push(await READERS[id]());
      } catch (error) {
        results.push({ id, name: id, state: 'error', note: String(error && error.message || error), windows: [] });
      }
    }
    cache.providers = results;
    cache.at = Date.now();
    cache.error = '';
    inflight = null;
    try { if (onUpdate) onUpdate(snapshot()); } catch (_) {}
    return snapshot();
  })();
  return inflight;
}

function snapshot() {
  return {
    ok: true,
    updatedAt: cache.at,
    providers: cache.providers,
    enabled: settings.enabled,
  };
}

function start(callback) {
  onUpdate = callback || null;
  loadSettings();
  refreshNow(true).catch(() => {});
  if (timer) clearInterval(timer);
  timer = setInterval(() => { refreshNow(true).catch(() => {}); }, CACHE_MS);
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
  onUpdate = null;
}

module.exports = {
  start,
  stop,
  refresh: refreshNow,
  snapshot,
  loadSettings,
  saveSettings,
  setSettingsFile,
};
