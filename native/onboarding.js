// native/onboarding.js
// First-run onboarding backend: provider connections to OpenMausBot, light
// local source detection, bookmark parsing, and one-click OpenMausBot setup
// bots for passwords, memory/chats, theme, cloud storage and Orbit.

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFile } = require('child_process');

const STEPS = ['passwords', 'memory', 'theme', 'storage', 'orbit'];

const STEP_BOTS = {
  passwords: { name: 'AKRA Passwords', title: 'AKRA password import', description: 'Imports saved passwords from this Mac into the AKRA Vault and reports each step in chat.' },
  memory: { name: 'AKRA Memory & Chats', title: 'AKRA memory and chat import', description: 'Imports chats and memory from chosen AI sources into local AKRA memory files.' },
  theme: { name: 'AKRA Look & Theme', title: 'AKRA look and theme setup', description: 'Applies the chosen AKRA theme and canvas look on this Mac.' },
  storage: { name: 'AKRA Cloud Storage', title: 'AKRA cloud storage setup', description: 'Sets up Cloud Pool and links free cloud storage with rclone.' },
  orbit: { name: 'AKRA Orbit Bookmarks', title: 'AKRA Orbit bookmark import', description: 'Finds every browser bookmark on this Mac and imports them into ARGON Orbit.' },
};

// The app's own theme modes and canvas backgrounds (mirrors renderer/modules/theme.js).
const THEMES = ['light', 'system', 'dark', 'glass'];
const CANVAS_BG = ['dots', 'lines', 'plain', 'gradient-1', 'gradient-2', 'gradient-3', 'glass'];

// No second copy of a provider list here. The onboarding connect step reads
// FreeLLMAPI's own provider catalog (the router on 127.0.0.1:31415, served at
// GET /api/keys/providers) and the t3 coding-agent subscription pool state
// (OpenMausBot GET /api/coding-agents). Connect, paste-key and test call the
// router's real endpoints (POST /api/keys, POST /api/health/check/:keyId) and
// refresh the t3 pool (POST /api/coding-agents/refresh), so a connection made
// here shows up in FreeLLMAPI, in the t3 pool and for OpenMausBot bots at once.
const FREEAPI_PORT = 31415;

// How many unconfigured FreeLLMAPI providers the onboarding step lists. The
// router knows 100+; the ones with a key already are always shown first.
const MAX_UNCONFIGURED_PROVIDERS = 24;

const CHROMIUM_BROWSERS = [
  { id: 'chrome', name: 'Google Chrome', rel: 'Library/Application Support/Google/Chrome' },
  { id: 'brave', name: 'Brave', rel: 'Library/Application Support/BraveSoftware/Brave-Browser' },
  { id: 'edge', name: 'Microsoft Edge', rel: 'Library/Application Support/Microsoft Edge' },
  { id: 'arc', name: 'Arc', rel: 'Library/Application Support/Arc/User Data' },
  { id: 'vivaldi', name: 'Vivaldi', rel: 'Library/Application Support/Vivaldi' },
  { id: 'opera', name: 'Opera', rel: 'Library/Application Support/Opera' },
  { id: 'chromium', name: 'Chromium', rel: 'Library/Application Support/Chromium' },
];

const PASSWORD_MANAGERS = [
  { id: 'keychain', name: 'macOS Keychain', paths: ['/usr/bin/security'] },
  { id: 'passwords', name: 'Passwords app', paths: ['/System/Applications/Passwords.app'] },
  { id: '1password', name: '1Password', paths: ['/Applications/1Password.app', 'Library/Group Containers/2BUA8C4S2C.com.1password'] },
  { id: 'bitwarden', name: 'Bitwarden', paths: ['/Applications/Bitwarden.app', 'Library/Application Support/Bitwarden'] },
  { id: 'lastpass', name: 'LastPass', paths: ['/Applications/LastPass.app'] },
  { id: 'dashlane', name: 'Dashlane', paths: ['/Applications/Dashlane.app'] },
  { id: 'keepassxc', name: 'KeePassXC', paths: ['/Applications/KeePassXC.app'] },
];

// Every place AKRA can import memory and chats from. Always listed; `found`
// only says whether local data already exists on this Mac.
const MEMORY_SOURCES = [
  { id: 'claude', name: 'Claude', paths: ['Library/Application Support/Claude', '.claude'], note: 'Claude app and Claude Code sessions' },
  { id: 'chatgpt', name: 'ChatGPT', paths: ['Library/Application Support/com.openai.chat', 'Library/Application Support/ChatGPT'], note: 'ChatGPT app data' },
  { id: 'codex', name: 'Codex', paths: ['.codex'], note: 'Codex session history' },
  { id: 'grok', name: 'Grok', paths: ['Library/Application Support/Grok', 'Library/Application Support/com.xai.grok'], note: 'Grok app data' },
  { id: 'gemini', name: 'Gemini', paths: ['Library/Application Support/Gemini', 'Library/Application Support/Google/Gemini'], note: 'Gemini app data' },
  { id: 'copilot', name: 'GitHub Copilot', paths: ['.copilot', 'Library/Application Support/Code/User/globalStorage/github.copilot-chat'], note: 'Copilot chat storage' },
  { id: 'perplexity', name: 'Perplexity', paths: ['Library/Application Support/Perplexity'], note: 'Perplexity app data' },
  { id: 'deepseek', name: 'DeepSeek', paths: ['Library/Application Support/DeepSeek'], note: 'DeepSeek app data' },
  { id: 'mistral', name: 'Mistral / Le Chat', paths: ['Library/Application Support/Le Chat'], note: 'Le Chat app data' },
  { id: 'cursor', name: 'Cursor', paths: ['Library/Application Support/Cursor/User/globalStorage'], note: 'Cursor chats' },
  { id: 'openrouter', name: 'OpenRouter', paths: [], note: 'OpenRouter chat exports' },
  { id: 'files', name: 'Exported chats or files', paths: [], note: 'Pick any JSON, Markdown, text, ZIP or HTML export' },
];

const CLOUD_PROVIDERS = [
  ['Blomp', 40], ['TeraBox', 30], ['Drime', 20], ['Google Drive', 15],
  ['kDrive', 15], ['Filen', 10], ['Icedrive', 10], ['pCloud', 4],
];

function expandHome(input, home) {
  const value = String(input || '');
  if (!value) return '';
  if (value === '~') return home;
  if (value.startsWith('~/')) return path.join(home, value.slice(2));
  if (!path.isAbsolute(value)) return path.join(home, value);
  return value;
}

function existsSafe(target) {
  try { return fs.existsSync(target); } catch (_) { return false; }
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; }
}

let tmpSeq = 0;

function writeJson(file, value) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp-' + process.pid + '-' + (++tmpSeq) + '-' + Date.now();
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
    fs.renameSync(tmp, file);
    return true;
  } catch (_) { return false; }
}

function defaultState() {
  return {
    completed: false,
    skipped: false,
    connectDone: false,
    theme: '',
    themeCanvas: '',
    steps: {},
    orbitCount: 0,
    updatedAt: 0,
  };
}

function normalizeState(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  return {
    ...base,
    ...raw,
    steps: raw.steps && typeof raw.steps === 'object' && !Array.isArray(raw.steps) ? raw.steps : {},
    theme: THEMES.includes(raw.theme) ? raw.theme : '',
    themeCanvas: CANVAS_BG.includes(raw.themeCanvas) ? raw.themeCanvas : '',
  };
}

function readStateFile(file) {
  return normalizeState(readJson(file, null));
}

function writeStateFile(file, state) {
  const next = { ...normalizeState(state), updatedAt: Date.now() };
  writeJson(file, next);
  return next;
}

function requestJson(method, url, body, options = {}) {
  return new Promise((resolve) => {
    try {
      const target = new URL(url);
      const data = body !== undefined && body !== null ? JSON.stringify(body) : null;
      const headers = {};
      if (data) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(data);
      }
      if (options.ownerToken) headers['x-openmausbot-desktop-owner'] = options.ownerToken;
      if (options.bearerToken) headers['Authorization'] = 'Bearer ' + options.bearerToken;
      const req = http.request({
        hostname: target.hostname, port: target.port, path: target.pathname + target.search,
        method, headers, timeout: options.timeout || 15000,
      }, (res) => {
        let text = '';
        res.on('data', (chunk) => { text += chunk; });
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(text); } catch (_) {}
          resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json, text });
        });
      });
      req.on('error', (error) => resolve({ ok: false, status: 0, json: null, error: error.message }));
      req.on('timeout', () => { try { req.destroy(); } catch (_) {} resolve({ ok: false, status: 0, json: null, error: 'timeout' }); });
      if (data) req.write(data);
      req.end();
    } catch (error) {
      resolve({ ok: false, status: 0, json: null, error: error.message });
    }
  });
}

function execFileText(command, args, timeout = 8000) {
  return new Promise((resolve) => {
    try {
      execFile(command, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
        resolve({ ok: !error, text: String(stdout || ''), error: error ? String(error.message || error) : '' });
      });
    } catch (error) {
      resolve({ ok: false, text: '', error: String((error && error.message) || error) });
    }
  });
}

/* ---------------- provider status ---------------- */

function subscriptionName(entry) {
  const display = String(entry.displayName || entry.name || '').trim();
  if (display) return display;
  const id = String(entry.instanceId || entry.id || '').toLowerCase();
  const driver = String(entry.driverKind || entry.driver || '').toLowerCase();
  const both = id + ' ' + driver;
  if (/claude/.test(both)) return 'Claude';
  if (/codex/.test(both)) return 'Codex / ChatGPT';
  if (/grok|xai/.test(both)) return 'Grok';
  if (/gemini|antigravity/.test(both)) return 'Gemini';
  if (/copilot/.test(both)) return 'GitHub Copilot';
  if (/opencode/.test(both)) return 'OpenCode';
  if (/cursor/.test(both)) return 'Cursor';
  return String(entry.instanceId || entry.id || 'Agent');
}

function normalizeProviders(configJson, agentsJson, freeProvidersJson, freeKeysJson) {
  const rawInstances = agentsJson && typeof agentsJson === 'object'
    ? (Array.isArray(agentsJson.instances) ? agentsJson.instances
      : Array.isArray(agentsJson.sources) ? agentsJson.sources
        : Array.isArray(agentsJson.rows) ? agentsJson.rows
          : Array.isArray(agentsJson.providers) ? agentsJson.providers : [])
    : [];
  const seen = new Set();
  const subscriptions = [];
  for (const entry of rawInstances) {
    if (!entry || typeof entry !== 'object') continue;
    const instanceId = String(entry.instanceId || entry.id || '');
    if (!instanceId || seen.has(instanceId)) continue;
    seen.add(instanceId);
    const snapshotState = entry.snapshot && typeof entry.snapshot === 'object' ? String(entry.snapshot.state || '') : '';
    const availability = String(entry.availability || snapshotState || 'unknown');
    const authState = String(entry.authState || entry.auth || 'unknown');
    const installed = entry.installed === undefined ? true : Boolean(entry.installed);
    const enabled = entry.enabled !== false;
    // A subscription is connected only when the account is actually signed in;
    // availability alone means the CLI is installed, not that it can be used.
    const signedIn = authState === 'signed-in' || authState === 'authenticated'
      || authState === 'ready' || entry.authenticated === true;
    const connected = enabled && signedIn;
    subscriptions.push({
      instanceId,
      name: subscriptionName(entry),
      installed,
      enabled,
      availability,
      authState,
      connected,
      detail: connected ? 'Signed in — in the t3 pool'
        : !installed ? 'Not installed'
          : !enabled ? 'Turned off'
            : 'Needs sign-in',
    });
  }

  // API-key providers come straight from FreeLLMAPI: its catalog with each
  // platform's real key state, plus the router's own per-key rows (status
  // healthy/invalid/cooldown, masked key, model count).
  const freeCatalog = freeProvidersJson && Array.isArray(freeProvidersJson.providers)
    ? freeProvidersJson.providers : [];
  const freeKeys = Array.isArray(freeKeysJson) ? freeKeysJson : [];
  const keysByPlatform = new Map();
  for (const key of freeKeys) {
    if (!key || typeof key !== 'object') continue;
    const platform = String(key.platform || '');
    if (!platform) continue;
    const list = keysByPlatform.get(platform) || [];
    list.push({
      id: key.id,
      maskedKey: String(key.maskedKey || ''),
      status: String(key.status || 'unknown'),
      enabled: key.enabled !== false,
      modelCount: Array.isArray(key.models) ? key.models.length : 0,
      lastError: key.lastHealthError ? String(key.lastHealthError) : '',
    });
    keysByPlatform.set(platform, list);
  }

  const configured = freeCatalog.filter((p) => p && (p.configured || p.keyCount > 0));
  const unconfigured = freeCatalog.filter((p) => p && !p.configured && !(p.keyCount > 0) && p.kind === 'chat' && p.supportsChat);
  const apiKeys = [...configured, ...unconfigured.slice(0, MAX_UNCONFIGURED_PROVIDERS)].map((provider) => {
    const platform = String(provider.platform || '');
    const keys = keysByPlatform.get(platform) || [];
    const enabledKeys = keys.filter((k) => k.enabled);
    const healthy = enabledKeys.filter((k) => k.status === 'healthy');
    const invalid = enabledKeys.filter((k) => k.status === 'invalid');
    const cooldown = enabledKeys.filter((k) => k.status === 'cooldown');
    const connected = enabledKeys.length > 0 && healthy.length > 0;
    return {
      id: platform,
      kind: platform,
      label: String(provider.name || platform),
      hint: provider.keyless ? 'Keyless — connect directly' : 'API key',
      placeholder: '',
      keyUrl: '',
      url: '',
      skipTest: Boolean(provider.keyless),
      keyless: Boolean(provider.keyless),
      configured: Boolean(provider.configured || provider.keyCount > 0),
      keyCount: keys.length,
      modelCount: Number(provider.modelCount) || 0,
      connected,
      rateLimited: cooldown.length > 0 && healthy.length === 0,
      needsKey: !connected && (invalid.length > 0 || !provider.configured),
      last4: enabledKeys[0] ? String(enabledKeys[0].maskedKey || '').slice(-4) : '',
      status: connected ? 'healthy'
        : cooldown.length > 0 && healthy.length === 0 ? 'rate limited'
          : invalid.length > 0 ? 'needs a new key'
            : keys.length ? 'checking'
              : 'needs key',
      detail: connected
        ? (enabledKeys.length > 1 ? enabledKeys.length + ' keys connected' : 'Connected in FreeLLMAPI')
        : invalid.length > 0 ? 'The saved key was rejected — paste a new one'
          : cooldown.length > 0 && healthy.length === 0 ? 'Rate limited — wait or add another key'
            : keys.length ? 'Checking the saved key'
              : provider.keyless ? 'Keyless — connect directly' : 'Paste an API key to connect',
    };
  });
  const connectedSubscriptions = subscriptions.filter((entry) => entry.connected).length;
  const connectedKeys = apiKeys.filter((entry) => entry.connected).length;
  return {
    subscriptions,
    apiKeys,
    connectedCount: connectedSubscriptions + connectedKeys,
  };
}

/* ---------------- local source detection (light, no content read) ---------------- */

function chromiumProfileFiles(home, baseRel, fileName) {
  const base = path.join(home, baseRel);
  if (!existsSafe(base)) return [];
  let entries = [];
  try { entries = fs.readdirSync(base, { withFileTypes: true }); } catch (_) { return []; }
  const out = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const name = entry.name;
    if (name !== 'Default' && !name.startsWith('Profile ') && name !== 'Guest Profile') continue;
    const candidate = path.join(base, name, fileName);
    if (existsSafe(candidate)) out.push(candidate);
  }
  return out;
}

function globOneLevel(base, fileName) {
  if (!existsSafe(base)) return [];
  let entries = [];
  try { entries = fs.readdirSync(base, { withFileTypes: true }); } catch (_) { return []; }
  const out = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(base, entry.name, fileName);
    if (existsSafe(candidate)) out.push(candidate);
  }
  return out;
}

function detectSources(homeInput) {
  const home = homeInput || os.homedir();

  // Passwords: browsers and password managers that exist on this Mac.
  const passwordSources = [];
  for (const browser of CHROMIUM_BROWSERS) {
    const files = chromiumProfileFiles(home, browser.rel, 'Login Data');
    if (files.length) passwordSources.push({ id: browser.id, name: browser.name, kind: 'browser', found: true, detail: files.length + (files.length === 1 ? ' profile' : ' profiles'), paths: files });
  }
  const firefoxLogins = globOneLevel(path.join(home, 'Library/Application Support/Firefox/Profiles'), 'logins.json');
  if (firefoxLogins.length) passwordSources.push({ id: 'firefox', name: 'Firefox', kind: 'browser', found: true, detail: firefoxLogins.length + (firefoxLogins.length === 1 ? ' profile' : ' profiles'), paths: firefoxLogins });
  if (existsSafe(path.join(home, 'Library/Safari'))) passwordSources.push({ id: 'safari', name: 'Safari', kind: 'browser', found: true, detail: 'Passwords live in the macOS Keychain', paths: [path.join(home, 'Library/Safari')] });
  for (const manager of PASSWORD_MANAGERS) {
    const paths = manager.paths.map((entry) => expandHome(entry, home)).filter((entry) => existsSafe(entry));
    if (paths.length) passwordSources.push({ id: manager.id, name: manager.name, kind: 'manager', found: true, detail: 'Installed on this Mac', paths });
  }

  // Memory and chats: every supported place, with local presence hints.
  const memorySources = MEMORY_SOURCES.map((source) => {
    const paths = source.paths.map((entry) => expandHome(entry, home)).filter((entry) => existsSafe(entry));
    return { id: source.id, name: source.name, note: source.note, found: paths.length > 0, paths };
  });

  // Bookmarks: browser bookmark stores found on this Mac.
  const bookmarkSources = [];
  for (const browser of CHROMIUM_BROWSERS) {
    const files = chromiumProfileFiles(home, browser.rel, 'Bookmarks');
    if (files.length) bookmarkSources.push({ id: browser.id, name: browser.name, found: true, detail: files.length + (files.length === 1 ? ' profile' : ' profiles'), paths: files });
  }
  const firefoxPlaces = globOneLevel(path.join(home, 'Library/Application Support/Firefox/Profiles'), 'places.sqlite');
  if (firefoxPlaces.length) bookmarkSources.push({ id: 'firefox', name: 'Firefox', found: true, detail: firefoxPlaces.length + (firefoxPlaces.length === 1 ? ' profile' : ' profiles'), paths: firefoxPlaces });
  const safariBookmarks = path.join(home, 'Library/Safari/Bookmarks.plist');
  if (existsSafe(safariBookmarks)) bookmarkSources.push({ id: 'safari', name: 'Safari', found: true, detail: 'Bookmarks.plist', paths: [safariBookmarks] });

  return { passwordSources, memorySources, bookmarkSources };
}

/* ---------------- bookmark parsing ---------------- */

function cleanBookmarkUrl(raw) {
  const url = String(raw || '').trim();
  if (!url) return '';
  if (/^(javascript|place|about|data):/i.test(url)) return '';
  if (!/^https?:\/\//i.test(url)) return '';
  return url;
}

function pushBookmark(out, title, url) {
  const href = cleanBookmarkUrl(url);
  if (!href) return;
  let name = String(title || '').replace(/\s+/g, ' ').trim();
  if (!name) {
    try { name = new URL(href).hostname.replace(/^www\./, '') || href; } catch (_) { name = href; }
  }
  out.push({ title: name.slice(0, 300), url: href.slice(0, 2000) });
}

// Chrome / Chromium "Bookmarks" JSON.
function parseBookmarksJson(value) {
  const out = [];
  const walk = (node) => {
    if (!node) return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (typeof node !== 'object') return;
    if (node.type === 'url' || (typeof node.url === 'string' && !Array.isArray(node.children))) {
      pushBookmark(out, node.name || node.title, node.url);
    }
    if (Array.isArray(node.children)) node.children.forEach(walk);
    if (node.roots && typeof node.roots === 'object') Object.values(node.roots).forEach(walk);
    if (node.bookmark_bar || node.other || node.synced) {
      walk(node.bookmark_bar); walk(node.other); walk(node.synced);
    }
  };
  walk(value);
  return out;
}

// Netscape bookmark export (Chrome/Safari/Firefox HTML export).
function parseBookmarkHtml(html) {
  const out = [];
  const source = String(html || '');
  const anchor = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
  let match = anchor.exec(source);
  while (match) {
    const url = match[1] || match[2] || match[3] || '';
    const title = String(match[4] || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/\s+/g, ' ').trim();
    pushBookmark(out, title, url);
    match = anchor.exec(source);
  }
  return out;
}

// Safari Bookmarks.plist converted to JSON (plutil -convert json).
function parseSafariBookmarks(value) {
  const out = [];
  const walk = (node) => {
    if (!node) return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (typeof node !== 'object') return;
    const url = node.URLString || (node.URL && node.URL['$string']);
    if (url) {
      const uriTitle = node.URIDictionary && (node.URIDictionary.title || node.URIDictionary.Title);
      pushBookmark(out, uriTitle || node.Title || node.title, url);
    }
    if (Array.isArray(node.Children)) node.Children.forEach(walk);
  };
  walk(value);
  return out;
}

function parseFirefoxBookmarksRows(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    const sep = line.indexOf('\t');
    if (sep === -1) continue;
    pushBookmark(out, line.slice(0, sep), line.slice(sep + 1));
  }
  return out;
}

function parseBookmarkFile(file) {
  const name = path.basename(String(file || '')).toLowerCase();
  if (name === 'places.sqlite') {
    try {
      const sqlite = require('child_process').execFileSync;
      const rows = sqlite('sqlite3', ['-readonly', file, "select coalesce(moz_bookmarks.title, '') || char(9) || moz_places.url from moz_bookmarks join moz_places on moz_bookmarks.fk = moz_places.id where moz_bookmarks.type = 1 and moz_places.url like 'http%'"], { encoding: 'utf8', timeout: 15000, maxBuffer: 16 * 1024 * 1024 });
      return parseFirefoxBookmarksRows(rows);
    } catch (_) { return []; }
  }
  if (name === 'bookmarks.plist') {
    try {
      const json = require('child_process').execFileSync('plutil', ['-convert', 'json', '-o', '-', file], { encoding: 'utf8', timeout: 15000, maxBuffer: 16 * 1024 * 1024 });
      return parseSafariBookmarks(JSON.parse(json));
    } catch (_) { return []; }
  }
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch (_) { return []; }
  if (name.endsWith('.html') || name.endsWith('.htm')) return parseBookmarkHtml(text);
  try { return parseBookmarksJson(JSON.parse(text)); } catch (_) { return parseBookmarkHtml(text); }
}

function dedupeBookmarks(items) {
  const seen = new Set();
  const out = [];
  for (const item of items || []) {
    if (!item || !item.url) continue;
    const url = cleanBookmarkUrl(item.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    let title = String(item.title || '').trim();
    if (!title) { try { title = new URL(url).hostname.replace(/^www\./, ''); } catch (_) { title = url; } }
    out.push({ title: title.slice(0, 300), url });
  }
  return out;
}

function collectBookmarks({ home, sources, path: picked } = {}) {
  const detected = detectSources(home || os.homedir());
  const wanted = new Set(Array.isArray(sources) ? sources : []);
  const files = [];
  for (const source of detected.bookmarkSources) {
    if (wanted.has(source.id)) files.push(...source.paths);
  }
  if (picked) {
    const target = expandHome(picked, home || os.homedir());
    if (existsSafe(target)) {
      let stat = null;
      try { stat = fs.statSync(target); } catch (_) {}
      if (stat && stat.isDirectory()) {
        let entries = [];
        try { entries = fs.readdirSync(target, { withFileTypes: true }); } catch (_) {}
        for (const entry of entries) {
          if (!entry.isFile()) continue;
          if (/\.(html?|json)$/i.test(entry.name) || entry.name.toLowerCase() === 'bookmarks') files.push(path.join(target, entry.name));
        }
      } else if (stat && stat.isFile()) {
        files.push(target);
      }
    }
  }
  const all = [];
  for (const file of Array.from(new Set(files))) all.push(...parseBookmarkFile(file));
  return dedupeBookmarks(all);
}

/* ---------------- step prompts ---------------- */

function stepOptions(options) {
  const raw = options && typeof options === 'object' ? options : {};
  const sources = Array.isArray(raw.sources) ? raw.sources.map((entry) => String(entry)).filter(Boolean).slice(0, 40) : [];
  return {
    sources,
    path: typeof raw.path === 'string' ? raw.path.trim().slice(0, 4096) : '',
    theme: THEMES.includes(raw.theme) ? raw.theme : '',
    canvas: CANVAS_BG.includes(raw.canvas) ? raw.canvas : '',
    remotes: Array.isArray(raw.remotes) ? raw.remotes.map((entry) => String(entry)).slice(0, 40) : [],
  };
}

function sourceNames(sources, table, fallbackPrefix) {
  const names = new Map(table.map((entry) => [entry.id, entry.name]));
  if (!sources.length) return fallbackPrefix;
  return sources.map((id) => names.get(id) || id).join(', ');
}

function buildStepPrompt(step, options = {}, context = {}) {
  const home = context.home || os.homedir();
  const importDir = context.importDir || path.join(home, 'Library', 'Application Support', 'ARGON', 'onboarding');
  const opts = stepOptions(options);
  const rules = 'Rules: Everything stays on this Mac and works offline and locally; nothing is paid and nothing is uploaded. Do not invent state, do not print fake progress, and do not delete or overwrite existing data. Report each step in this chat as you finish it. If you need one thing from me (a key, a sign-in or permission), ask for ONLY that one thing here and wait; carry on when I answer. End with a short status: what is ready, what changed, and the exact one thing you need next (if anything).';

  if (step === 'passwords') {
    const detected = detectSources(home);
    const wanted = new Set(opts.sources);
    const chosen = detected.passwordSources.filter((source) => wanted.has(source.id));
    const listing = chosen.length
      ? chosen.map((source) => '- ' + source.name + ': ' + source.paths.join(', ')).join('\n')
      : '- No browser or password manager was picked. Check for Chrome, Brave, Edge, Arc, Firefox, Safari, macOS Keychain, Passwords app, 1Password, Bitwarden, LastPass, Dashlane and KeePassXC on this Mac.';
    return [
      'Import the person\'s saved passwords into AKRA on this Mac from these chosen sources:',
      listing,
      opts.path ? 'Also use this file or folder the person picked: ' + opts.path : '',
      '',
      'Do this now:',
      '1. Check which chosen sources really exist with shell tools (`ls`, `sqlite3`, `security`, `python3`). Never read sources the person did not pick.',
      '2. Chromium browsers (Chrome, Brave, Edge, Arc, Vivaldi, Opera, Chromium): logins are in "<profile>/Login Data" SQLite table `logins` (origin_url, username_value, password_value). On macOS password_value is encrypted with the Keychain key "<Browser> Safe Storage" (Chromium v10 AES-128-CBC, key from PBKDF2 with salt "saltysalt", 1003 iterations) — read the key with `security find-generic-password -w -s "<Browser> Safe Storage" -a "<Browser>"` and decrypt locally with python3 (cryptography or openssl) without printing passwords.',
      '3. Firefox: logins.json + key4.db in the profile folder; if NSS decryption is not available, ask me in chat for a CSV export from Firefox (Passwords → Export). Safari and Passwords app: passwords live in the macOS Keychain; use the `security` tool only if macOS allows it, otherwise ask me for an export file (CSV). Password managers (1Password, Bitwarden, LastPass, Dashlane, KeePassXC): use their installed CLI/export (for example `op item list --format json`, `bw list items`) if available; otherwise ask me for an export file.',
      '4. If macOS asks for Keychain access, a tool is missing, or a source needs a sign-in, ask me in chat for that ONE thing and wait, then carry on.',
      '5. Write every login you imported to "' + path.join(importDir, 'passwords-import.json') + '" as JSON: {"logins":[{"title":"...","username":"...","password":"...","url":"...","source":"..."}]}. Merge with any existing file and skip duplicates by (url, username). Do not print passwords in chat and do not write them to any other file.',
      '6. The AKRA app reads that file and stores the logins in the local AKRA Vault automatically. Report how many logins you imported per source and anything you skipped.',
      '',
      rules,
    ].filter(Boolean).join('\n');
  }

  if (step === 'memory') {
    const names = sourceNames(opts.sources, MEMORY_SOURCES, 'No source was picked; check the local apps listed below.');
    return [
      'Import the person\'s memories and chat history into AKRA on this Mac from these chosen sources: ' + names + '.',
      opts.path ? 'Also use this file or folder the person picked: ' + opts.path : '',
      '',
      'Where sources usually keep data (check with `ls`, `sqlite3`, `python3`, `unzip`):',
      '- Claude: ~/Library/Application Support/Claude (app data) and ~/.claude (Claude Code sessions, JSONL under projects/).',
      '- ChatGPT and Codex: ~/Library/Application Support/com.openai.chat, ~/Library/Application Support/ChatGPT, ~/.codex (sessions as JSONL).',
      '- Grok: ~/Library/Application Support/Grok or com.xai.grok. Gemini: ~/Library/Application Support/Gemini or Google/Gemini.',
      '- Copilot: ~/.copilot and VS Code globalStorage/github.copilot-chat. Perplexity, DeepSeek, Mistral/Le Chat, Cursor: their Application Support folders.',
      '- Any exported file or folder the person picked (JSON, JSONL, Markdown, text, ZIP, HTML).',
      '',
      'Do this now:',
      '1. Read only the chosen sources. Never upload anything. Skip files that are not conversations or memories.',
      '2. Convert each conversation or memory to Markdown with a short header (source, title or date) and save under "' + path.join(importDir, 'memory') + '/" (create the folder). Skip duplicates by content hash. Cap each conversation at a sensible size and do not copy large binaries.',
      '3. Write "' + path.join(importDir, 'memory-import.json') + '" as JSON: {"items": <number of conversations or memories>, "files": ["<relative paths>"], "sources": ["<ids>"]}. Merge with an existing file.',
      '4. If a chosen source has no local data, tell me the ONE thing you need (for example an export ZIP from its settings) and wait; then continue.',
      '5. Report counts per source and where the files are.',
      '',
      rules,
    ].filter(Boolean).join('\n');
  }

  if (step === 'theme') {
    const theme = opts.theme || 'light';
    const canvas = opts.canvas || 'dots';
    return [
      'Apply the AKRA look the person chose on this Mac.',
      'Chosen theme: "' + theme + '" (one of light, system, dark, glass). Chosen canvas background: "' + canvas + '" (one of dots, lines, plain, gradient-1, gradient-2, gradient-3, glass).',
      '',
      'Do this now:',
      '1. Read the existing AKRA preference files if they are there: ~/Library/Application Support/ARGON/onboarding-theme.json and ~/Library/Application Support/ARGON/onboarding.json. Never delete them.',
      '2. Write "' + path.join(importDir, 'onboarding-theme.json') + '" as JSON: {"theme":"' + theme + '","canvas":"' + canvas + '","appliedAt":"<ISO date>"}.',
      '3. The AKRA app watches that file and applies the theme to its window automatically. Check ~/Library/Application Support/ARGON/onboarding.json and report the saved theme. If the app theme does not change, say plainly what you found.',
      '4. Report in one line which theme and canvas you applied.',
      '',
      rules,
    ].join('\n');
  }

  if (step === 'storage') {
    return [
      'Set up cloud storage for the person on this Mac with AKRA Cloud Pool and rclone. Free and local-first; nothing is paid.',
      'Cloud Pool providers: ' + CLOUD_PROVIDERS.map(([name, gb]) => name + ' (' + gb + ' GB)').join(', ') + '.',
      opts.remotes.length ? 'rclone remotes seen by AKRA: ' + opts.remotes.join(', ') + '.' : 'AKRA did not see any rclone remotes yet.',
      '',
      'Do this now:',
      '1. Check `which rclone`, `rclone listremotes` and `rclone config file`. Reuse whatever is there; never delete files or remotes. If rclone is missing, install it (`brew install rclone`, or the official install script). If Homebrew is missing, ask in chat before installing it.',
      '2. Make sure ~/CloudPool/_Pool_Inbox/{Photos,Videos,Docs,Archives,Other} and ~/CloudPool/Shared exist.',
      '3. Make sure ~/CloudPool/_Scripts/sync-all.sh copies ~/CloudPool/_Pool_Inbox to <remote>:/CloudPool for every linked remote with `rclone copy` (never `sync`, never deletes) and prints a clear per-cloud result. Check it with `bash -n`.',
      '4. For each remote, check if it is linked and working (`rclone lsd <remote>:`). Google Drive is named "drive", Drime "drime", kDrive "kdrive", Filen "filen", pCloud "pcloud". If a provider the person wants is not linked, ask in chat for the ONE thing you need (the `rclone config reconnect <remote>:` command for me to run in Terminal, or an app password/API key) and wait; then carry on. Never store passwords in config files; rclone keeps its own config. Web-only providers (TeraBox, Icedrive) can only be linked by hand; say so plainly.',
      '5. Write ~/CloudPool/config.json describing the pool, the provider list and the linked remotes that really exist. Keep existing keys.',
      '6. Report which remotes are linked, what you changed, and the exact next step for the first sync (or the one thing you need from me).',
      '',
      rules,
    ].join('\n');
  }

  if (step === 'orbit') {
    const names = sourceNames(opts.sources, CHROMIUM_BROWSERS.concat([{ id: 'firefox', name: 'Firefox' }, { id: 'safari', name: 'Safari' }]), 'All bookmark stores found on this Mac.');
    return [
      'Import ALL of the person\'s browser bookmarks into AKRA Orbit (ARGON) on this Mac from these chosen sources: ' + names + '.',
      opts.path ? 'Also use this bookmark file or folder the person picked: ' + opts.path : '',
      '',
      'Do this now:',
      '1. Find bookmark files for the chosen sources: Chrome/Brave/Edge/Arc/Vivaldi/Opera/Chromium "<profile>/Bookmarks" (JSON), Firefox "places.sqlite" (with sqlite3: select coalesce(moz_bookmarks.title, \'\') || char(9) || moz_places.url from moz_bookmarks join moz_places on moz_bookmarks.fk = moz_places.id where moz_bookmarks.type = 1 and moz_places.url like \'http%\'), Safari "~/Library/Safari/Bookmarks.plist" (use `plutil -convert json -o - <file>`), and any exported bookmarks HTML file.',
      '2. Write every bookmark you find as JSON [{"title":"...","url":"https://..."}] to "' + path.join(importDir, 'orbit-bookmarks.json') + '". Merge with an existing file and skip duplicate URLs. Skip javascript:, place:, data: and about: URLs. Include folders as plain bookmarks; folders themselves are not links.',
      '3. AKRA merges that file into the Orbit panel automatically; the app also reads the chosen sources directly. Do not delete existing Orbit items.',
      '4. If a source needs permission or an export, ask me in chat for that ONE thing and wait; then carry on.',
      '5. Report how many bookmarks you found per source and the total.',
      '',
      rules,
    ].filter(Boolean).join('\n');
  }

  throw new Error('Unknown onboarding step');
}

/* ---------------- registration ---------------- */

function registerOnboarding(ipcMain, safeHandler, deps = {}) {
  const OMB_API = 'http://127.0.0.1:' + (deps.ombApiPort || 8799);
  const OMB_UI = 'http://127.0.0.1:' + (deps.ombUiPort || 5199);
  const ownerToken = deps.ownerToken || '';
  const home = deps.homeDir || os.homedir();
  const baseDir = deps.userDataDir || path.join(home, 'Library', 'Application Support', 'ARGON');
  const importDir = path.join(baseDir, 'onboarding');
  const stateFile = path.join(baseDir, 'onboarding.json');
  const owner = (options = {}) => ({ ownerToken, timeout: 15000, ...options });
  const omb = (method, route, body) => requestJson(method, OMB_API + route, body, owner());

  const getState = () => readStateFile(stateFile);
  const saveState = (state) => writeStateFile(stateFile, state);
  const patchState = (mutate) => {
    const current = getState();
    mutate(current);
    return saveState(current);
  };

  async function ensureOmb() {
    let ready = await omb('GET', '/api/bots?messages=0');
    if (!ready.ok) {
      if (typeof deps.startStack === 'function') deps.startStack();
      const deadline = Date.now() + 150000;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        ready = await omb('GET', '/api/bots?messages=0');
        if (ready.ok) break;
      }
    }
    if (!ready.ok || !ready.json) throw new Error('OpenMausBot is not answering yet. Open ARGON and try again.');
    return ready;
  }

  async function fetchProviders() {
    await ensureOmb();
    // FreeLLMAPI (the embedded router on 31415) is the source of truth for API
    // keys; the t3 coding-agent pool (OpenMausBot /api/coding-agents) is the
    // source for subscription accounts. Read both live.
    const [agentsRes, freeRes] = await Promise.all([
      omb('GET', '/api/coding-agents'),
      fetchFreeApi(),
    ]);
    if (!agentsRes.ok && !freeRes.ok) {
      throw new Error('FreeLLMAPI and the t3 pool are not answering yet. Open ARGON and try again.');
    }
    // fetchFreeApi() already unwraps the response body into { providers, keys }.
    return normalizeProviders(null, agentsRes.json, freeRes.providers, freeRes.keys);
  }

  // One authenticated FreeLLMAPI client. The router authenticates the desktop
  // through POST /api/auth/desktop-session (loopback only), then every call
  // carries that bearer token.
  let freeTokenCache = { token: '', at: 0 };
  async function freeSessionToken() {
    if (freeTokenCache.token && Date.now() - freeTokenCache.at < 10 * 60 * 1000) return freeTokenCache.token;
    const res = await requestJson('POST', 'http://127.0.0.1:' + FREEAPI_PORT + '/api/auth/desktop-session', null, { timeout: 8000 });
    const token = res.ok && res.json && typeof res.json.token === 'string' ? res.json.token : '';
    if (!token) {
      const hint = res.json && res.json.error && res.json.error.message ? ' (' + res.json.error.message + ')' : '';
      throw new Error('FreeLLMAPI did not answer on 127.0.0.1:' + FREEAPI_PORT + hint + '. Open ARGON once so the router starts.');
    }
    freeTokenCache = { token, at: Date.now() };
    return token;
  }

  async function freeApi(method, route, body, options = {}) {
    const token = await freeSessionToken();
    return requestJson(method, 'http://127.0.0.1:' + FREEAPI_PORT + route, body, {
      timeout: options.timeout || 15000,
      bearerToken: token,
    });
  }

  async function fetchFreeApi() {
    try {
      const [providersRes, keysRes] = await Promise.all([
        freeApi('GET', '/api/keys/providers'),
        freeApi('GET', '/api/keys'),
      ]);
      if (!providersRes.ok) return { ok: false, providers: [], keys: [] };
      return { ok: true, providers: providersRes.json, keys: keysRes.ok && Array.isArray(keysRes.json) ? keysRes.json : [] };
    } catch (_) {
      return { ok: false, providers: [], keys: [] };
    }
  }

  // Re-probe the t3 coding-agent subscriptions pool so a connection made here
  // is visible to OpenMausBot bots right away. Best effort: the pool also
  // refreshes on its own schedule.
  async function refreshT3Pool() {
    try { await omb('POST', '/api/coding-agents/refresh'); } catch (_) {}
  }

  async function listRcloneRemotes() {
    const which = await execFileText('/usr/bin/which', ['rclone'], 3000);
    if (!which.ok || !which.text.trim()) return { available: false, remotes: [] };
    const list = await execFileText('rclone', ['listremotes'], 6000);
    const remotes = list.ok
      ? list.text.split('\n').map((line) => line.trim().replace(/:$/, '')).filter(Boolean)
      : [];
    return { available: true, remotes };
  }

  async function readImportFile(name) {
    const file = path.join(importDir, name);
    let stat = null;
    try { stat = fs.statSync(file); } catch (_) { return null; }
    const json = readJson(file, null);
    return { file, mtime: stat.mtimeMs, json };
  }

  async function readVaultImport(state) {
    const file = path.join(importDir, 'passwords-import.json');
    let stat = null;
    try { stat = fs.statSync(file); } catch (_) { return null; }
    const step = state.steps.passwords || {};
    const raw = readJson(file, null);
    const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.logins) ? raw.logins : [];
    if (step.importedMtime === stat.mtimeMs) return { count: Number(step.importedCount) || 0, total: list.length };
    let imported = 0;
    if (deps.vault && typeof deps.vault.set === 'function') {
      for (const entry of list.slice(0, 5000)) {
        if (!entry || typeof entry !== 'object' || !entry.password) continue;
        const key = 'login:' + String(entry.source || 'onboarding') + ':' + String(entry.username || entry.url || entry.title || '').slice(0, 120);
        try {
          await deps.vault.set(key, JSON.stringify({
            title: String(entry.title || ''),
            username: String(entry.username || ''),
            password: String(entry.password || ''),
            url: String(entry.url || ''),
            source: String(entry.source || ''),
          }), { metadata: { type: 'login', source: String(entry.source || 'onboarding') } });
          imported += 1;
        } catch (_) {}
      }
    } else {
      imported = list.length;
    }
    patchState((latest) => {
      latest.steps.passwords = { ...(latest.steps.passwords || {}), importedMtime: stat.mtimeMs, importedCount: list.length, importedAt: Date.now() };
    });
    return { count: imported, total: list.length };
  }

  function readThemeImport(state) {
    const file = path.join(importDir, 'onboarding-theme.json');
    const raw = readJson(file, null);
    if (!raw || typeof raw !== 'object') return null;
    const theme = THEMES.includes(raw.theme) ? raw.theme : '';
    const canvas = CANVAS_BG.includes(raw.canvas) ? raw.canvas : '';
    if (!theme && !canvas) return null;
    if (state.theme !== theme || state.themeCanvas !== canvas) {
      patchState((latest) => {
        if (theme) latest.theme = theme;
        if (canvas) latest.themeCanvas = canvas;
      });
    }
    return { theme: theme || state.theme || 'light', canvas: canvas || state.themeCanvas || 'dots' };
  }

  function readOrbitImport(state) {
    const file = path.join(importDir, 'orbit-bookmarks.json');
    let stat = null;
    try { stat = fs.statSync(file); } catch (_) { return null; }
    const raw = readJson(file, null);
    const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.items) ? raw.items : [];
    const items = dedupeBookmarks(list).slice(0, 5000);
    const step = state.steps.orbit || {};
    if (step.importedMtime !== stat.mtimeMs || state.orbitCount !== items.length) {
      patchState((latest) => {
        latest.steps.orbit = { ...(latest.steps.orbit || {}), importedMtime: stat.mtimeMs, importedCount: items.length, importedAt: Date.now() };
        latest.orbitCount = items.length;
      });
    }
    return items;
  }

  function readMemoryImport(state) {
    const file = path.join(importDir, 'memory-import.json');
    const raw = readJson(file, null);
    let count = raw && typeof raw === 'object' && Number.isFinite(Number(raw.items)) ? Number(raw.items) : null;
    if (count === null) {
      const dir = path.join(importDir, 'memory');
      try { count = fs.readdirSync(dir).filter((name) => !name.startsWith('.')).length; } catch (_) { count = 0; }
    }
    const step = state.steps.memory || {};
    if (step.importedCount !== count) {
      patchState((latest) => {
        latest.steps.memory = { ...(latest.steps.memory || {}), importedCount: count, importedAt: Date.now() };
      });
    }
    return { count, files: raw && Array.isArray(raw.files) ? raw.files.slice(0, 50) : [] };
  }

  ipcMain.handle('onboarding:state', safeHandler(async () => {
    const state = getState();
    return {
      firstRun: !state.completed && !state.skipped,
      completed: Boolean(state.completed),
      skipped: Boolean(state.skipped),
      connectDone: Boolean(state.connectDone),
      theme: state.theme,
      themeCanvas: state.themeCanvas,
      steps: state.steps,
      orbitCount: Number(state.orbitCount) || 0,
      ombUiUrl: OMB_UI + '/',
    };
  }));

  ipcMain.handle('onboarding:providers', safeHandler(async () => {
    const providers = await fetchProviders();
    return { ...providers, ombUiUrl: OMB_UI + '/' };
  }));

  ipcMain.handle('onboarding:save-key', safeHandler(async (args = {}) => {
    const platform = String(args.id || '');
    if (!platform) throw new Error('Unknown provider');
    const keyless = Boolean(args.keyless);
    const key = String(args.key || '').trim();
    if (!keyless && !key) throw new Error('Paste the API key first');
    if (key.length > 512) throw new Error('That does not look like an API key');

    // One source of truth: the key is saved in FreeLLMAPI (the router owns
    // storage and health), then the t3 pool is refreshed so OpenMausBot bots
    // can use it immediately.
    const saved = await freeApi('POST', '/api/keys', { platform, ...(keyless ? {} : { key }), label: 'AKRA' });
    if (!saved.ok) {
      const message = saved.json && saved.json.error && saved.json.error.message ? saved.json.error.message : 'FreeLLMAPI could not save that key';
      throw new Error(message);
    }
    const keyId = saved.json && saved.json.id;
    let test = { ok: true, skipped: true };
    if (!keyless && keyId) {
      // Real test: the router validates the key against the provider. The
      // check response carries only the status; the rejection reason comes
      // from the saved key row.
      const checked = await freeApi('POST', '/api/health/check/' + encodeURIComponent(String(keyId)), null, { timeout: 30000 });
      const status = checked.ok && checked.json && typeof checked.json.status === 'string' ? checked.json.status : (checked.ok ? 'unknown' : 'error');
      let reason = status === 'healthy' ? '' : 'The provider did not accept that key';
      if (status !== 'healthy') {
        const keysRes = await freeApi('GET', '/api/keys');
        const row = keysRes.ok && Array.isArray(keysRes.json) ? keysRes.json.find((entry) => entry && Number(entry.id) === Number(keyId)) : null;
        if (row && row.lastHealthError) reason = String(row.lastHealthError);
      }
      test = { ok: status === 'healthy', status, reason };
    }
    await refreshT3Pool();
    return { id: platform, saved: true, keyId: keyId != null ? String(keyId) : '', test };
  }));

  ipcMain.handle('onboarding:test-key', safeHandler(async (args = {}) => {
    const platform = String(args.id || '');
    if (!platform) throw new Error('Unknown provider');
    const keyId = String(args.keyId || '');
    // Testing without a saved key row probes the provider directly through the
    // router's model discovery; with a key row it runs the real health check.
    if (keyId && /^\d+$/.test(keyId)) {
      const checked = await freeApi('POST', '/api/health/check/' + keyId, null, { timeout: 30000 });
      const status = checked.ok && checked.json && typeof checked.json.status === 'string' ? checked.json.status : (checked.ok ? 'unknown' : 'error');
      let reason = status === 'healthy' ? '' : 'The provider did not accept that key';
      if (status !== 'healthy') {
        const keysRes = await freeApi('GET', '/api/keys');
        const row = keysRes.ok && Array.isArray(keysRes.json) ? keysRes.json.find((entry) => entry && Number(entry.id) === Number(keyId)) : null;
        if (row && row.lastHealthError) reason = String(row.lastHealthError);
      }
      return {
        id: platform,
        test: { ok: status === 'healthy', status, reason },
        status: checked.status,
      };
    }
    const key = String(args.key || '').trim();
    if (!key) throw new Error('Paste the API key first');
    const probed = await freeApi('POST', '/api/keys/custom/probe', { platform, key }, { timeout: 30000 });
    const probe = probed.json && typeof probed.json === 'object' ? probed.json : null;
    return {
      id: platform,
      test: {
        ok: Boolean(probe && (probe.ok === true || probe.valid === true)),
        reason: probe && (probe.error || probe.reason) ? String(probe.error || probe.reason) : (probe ? '' : 'The router did not answer'),
      },
      status: probed.status,
    };
  }));

  ipcMain.handle('onboarding:connect-done', safeHandler(async () => {
    const providers = await fetchProviders();
    if (!providers.connectedCount) throw new Error('Connect at least one subscription or API key first.');
    patchState((latest) => {
      latest.connectDone = true;
    });
    return { connectDone: true, ...providers };
  }));

  ipcMain.handle('onboarding:detect', safeHandler(async () => {
    const detected = detectSources(home);
    const cloud = await listRcloneRemotes();
    return { ...detected, cloud };
  }));

  ipcMain.handle('onboarding:orbit-import', safeHandler(async (args = {}) => {
    const items = collectBookmarks({ home, sources: args.sources, path: args.path });
    return { items, count: items.length };
  }));

  ipcMain.handle('onboarding:choose-path', safeHandler(async (args = {}) => {
    const folder = args.mode === 'folder';
    const prompt = String(args.title || (folder ? 'Choose a folder' : 'Choose a file')).replace(/"/g, '');
    const script = folder
      ? 'POSIX path of (choose folder with prompt "' + prompt + '")'
      : 'POSIX path of (choose file with prompt "' + prompt + '")';
    const result = await new Promise((resolve) => {
      try {
        execFile('osascript', ['-e', script], { timeout: 120000 }, (error, stdout) => {
          resolve({ ok: !error, path: String(stdout || '').trim(), error: error ? String(error.message || error) : '' });
        });
      } catch (error) {
        resolve({ ok: false, path: '', error: String((error && error.message) || error) });
      }
    });
    if (!result.ok) {
      if (/canceled|cancelled|-128/i.test(result.error)) return { canceled: true, path: '' };
      throw new Error('The path picker is not available here');
    }
    return { canceled: false, path: result.path };
  }));

  ipcMain.handle('onboarding:step-bot', safeHandler(async (args = {}) => {
    const step = String(args.step || '');
    if (!STEPS.includes(step)) throw new Error('Unknown setup step');
    const state = getState();
    if (!state.connectDone) throw new Error('Connect your accounts in step 1 first.');
    await ensureOmb();
    const botInfo = STEP_BOTS[step];
    const options = stepOptions(args.options);
    if (!options.theme) options.theme = state.theme || '';
    if (!options.canvas) options.canvas = state.themeCanvas || '';

    const list = await omb('GET', '/api/bots?messages=0');
    const bots = list.ok && list.json && Array.isArray(list.json.bots) ? list.json.bots : [];
    let bot = state.steps[step] && state.steps[step].botId ? bots.find((entry) => entry.id === state.steps[step].botId) : null;
    if (!bot) bot = bots.find((entry) => entry && entry.name === botInfo.name);
    let created = false;
    if (!bot) {
      const response = await omb('POST', '/api/bots', {
        name: botInfo.name,
        title: botInfo.title,
        description: botInfo.description,
        useDefaults: false,
        settings: { approvalMode: 'full', computer: 'off', cwd: home },
      });
      if (!response.ok || !response.json || !response.json.bot) {
        throw new Error((response.json && response.json.error) || 'Could not create the ' + botInfo.name + ' bot');
      }
      bot = response.json.bot;
      created = true;
    } else if (bot.computer === 'local') {
      await omb('PATCH', '/api/bots/' + encodeURIComponent(bot.id), { computer: 'off' });
    }

    const prompt = buildStepPrompt(step, options, { home, importDir });
    const sent = await omb('POST', '/api/bots/' + encodeURIComponent(bot.id) + '/messages', { text: prompt });
    if (!sent.ok) throw new Error((sent.json && sent.json.error) || 'The bot was created, but the setup message did not send.');

    patchState((latest) => {
      latest.steps[step] = {
        ...(latest.steps[step] || {}),
        botId: bot.id,
        threadId: bot.threadId || (sent.json && sent.json.threadId) || '',
        startedAt: Date.now(),
        options,
      };
      if (step === 'theme') {
        latest.selectedTheme = options.theme || latest.theme || 'light';
        latest.selectedCanvas = options.canvas || 'dots';
      }
    });
    return { step, botId: bot.id, botName: bot.name || botInfo.name, created, sent: true, ombUiUrl: OMB_UI + '/' };
  }));

  ipcMain.handle('onboarding:step-status', safeHandler(async (args = {}) => {
    const step = String(args.step || '');
    if (!STEPS.includes(step)) throw new Error('Unknown setup step');
    const state = getState();
    const saved = state.steps[step] || {};
    const botId = String(args.botId || saved.botId || '');
    const effects = {};
    if (step === 'theme') {
      const theme = readThemeImport(state);
      if (theme) { effects.theme = theme.theme; effects.canvas = theme.canvas; }
    } else if (step === 'passwords' && botId) {
      const imported = await readVaultImport(state);
      if (imported) effects.imported = imported;
    } else if (step === 'memory' && botId) {
      effects.imported = readMemoryImport(state);
    } else if (step === 'orbit' && botId) {
      const items = readOrbitImport(state);
      if (items && items.length) { effects.orbitItems = items; effects.orbitCount = items.length; }
    }
    if (!botId) return { botId: '', busy: false, activity: 'idle', messages: [], ...effects };
    const response = await omb('GET', '/api/bots/' + encodeURIComponent(botId) + '?messages=40');
    if (!response.ok || !response.json || !response.json.bot) {
      return { botId, busy: false, unreachable: true, activity: 'idle', messages: [], ...effects };
    }
    const bot = response.json.bot;
    const messages = Array.isArray(bot.messages) ? bot.messages : [];
    const last = messages.length ? messages[messages.length - 1] : null;
    const waitingForReply = Boolean(last && last.role === 'user');
    const failure = last && last.role === 'bot' && last.kind === 'activity' && last.turnSucceeded === false && last.tool && last.tool.ok === false
      ? String(last.tool.name || '')
      : '';
    const steps = messages
      .filter((message) => message && message.role === 'bot' && message.kind === 'text' && message.text && String(message.text).trim())
      .slice(-6)
      .map((message) => ({ role: message.role, text: String(message.text), at: message.at || 0, kind: message.kind || 'text' }));
    return {
      botId,
      name: bot.name || STEP_BOTS[step].name,
      busy: Boolean(bot.busy) || waitingForReply,
      activity: bot.activity || 'idle',
      threadId: bot.threadId || '',
      waitingForReply,
      error: failure,
      messages: steps,
      ...effects,
    };
  }));

  ipcMain.handle('onboarding:step-reply', safeHandler(async (args = {}) => {
    const step = String(args.step || '');
    if (!STEPS.includes(step)) throw new Error('Unknown setup step');
    const state = getState();
    const botId = state.steps[step] && state.steps[step].botId;
    if (!botId) throw new Error('Start this step first');
    const text = String(args.text || '').trim();
    if (!text) throw new Error('Type a reply first');
    const sent = await omb('POST', '/api/bots/' + encodeURIComponent(botId) + '/messages', { text });
    if (!sent.ok) throw new Error((sent.json && sent.json.error) || 'The reply did not send.');
    return { step, sent: true };
  }));

  ipcMain.handle('onboarding:open-chat', safeHandler(async () => {
    if (typeof deps.openExternal === 'function') {
      await deps.openExternal(OMB_UI + '/');
      return { opened: true };
    }
    return { opened: false };
  }));

  ipcMain.handle('onboarding:finish', safeHandler(async () => {
    patchState((latest) => {
      latest.completed = true;
      latest.skipped = false;
      latest.connectDone = true;
    });
    return { completed: true };
  }));

  ipcMain.handle('onboarding:skip', safeHandler(async () => {
    patchState((latest) => {
      latest.completed = true;
      latest.skipped = true;
    });
    return { skipped: true };
  }));
}

module.exports = {
  registerOnboarding,
  // pure helpers for tests and reuse
  STEPS,
  STEP_BOTS,
  THEMES,
  CANVAS_BG,
  FREEAPI_PORT,
  MAX_UNCONFIGURED_PROVIDERS,
  CHROMIUM_BROWSERS,
  MEMORY_SOURCES,
  defaultState,
  normalizeState,
  readStateFile,
  writeStateFile,
  normalizeProviders,
  detectSources,
  collectBookmarks,
  parseBookmarksJson,
  parseBookmarkHtml,
  parseSafariBookmarks,
  dedupeBookmarks,
  buildStepPrompt,
  stepOptions,
};
