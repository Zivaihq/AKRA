const { app, BrowserWindow, session, ipcMain, dialog, shell, clipboard } = require('electron');
const path = require('path');
const url = require('url');
const os = require('os');
const fs = require('fs');
const fsp = require('fs/promises');
const crypto = require('crypto');
const { execFile, execFileSync, spawn } = require('child_process');
const http = require('http');
const net = require('net');
const express = require('express');
const { startArgonMcp } = require('./mcp-server');

const isDev = process.env.NODE_ENV === 'development';

// The app is now AKRA, but the data folder keeps its original name so existing
// accounts, widgets, wallet service and published updates all survive the
// rename. Set this before anything reads userData.
try {
  app.setPath('userData', path.join(app.getPath('appData'), 'ARGON'));
} catch (_) {}

// UXDuck's in-browser vehicle simulator runs its WASM autopilot on worker
// threads, which needs SharedArrayBuffer. The board page can't be served
// cross-origin isolated without cutting off third-party widget assets, so turn
// the Blink feature on for this app instead.
try {
  app.commandLine.appendSwitch('enable-features', 'SharedArrayBuffer');
  app.commandLine.appendSwitch('enable-blink-features', 'SharedArrayBuffer');
} catch (_) {}

// Serve the exact typing-bar build from the resources folder. The board itself
// is served from this same HTTP origin (fixed port) so the embedded ARGON app
// is same-site: cross-site iframes lose their auth cookies in Chromium.
const TB_FIXED_PORT = 54321;
const typingBarDir = app.isPackaged
  ? path.join(process.resourcesPath, 'resources', 'typing-bar')
  : path.join(__dirname, 'resources', 'typing-bar');
const rendererDir = path.join(__dirname, 'renderer');
const assetsDir = path.join(__dirname, 'assets');
let tbServer = null;
let tbPort = null;
let legacyStorage = {};
let mainWindow = null;

/* ============================================================
   BOARD RPC
   The MCP server runs in main, the board is a renderer. Requests travel
   down as `board:rpc` and the board answers on `board:rpc:result`.
   ============================================================ */
let boardSeq = 0;
const boardPending = new Map();

function boardRequest(method, params) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return Promise.reject(new Error('The AKRA window is not open.'));
  }
  const requestId = ++boardSeq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      boardPending.delete(requestId);
      reject(new Error('The board did not answer in time.'));
    }, 20000);
    boardPending.set(requestId, { resolve, reject, timer });
    try {
      mainWindow.webContents.send('board:rpc', { requestId, method, params: params || {} });
    } catch (error) {
      clearTimeout(timer);
      boardPending.delete(requestId);
      reject(error);
    }
  });
}

ipcMain.on('board:rpc:result', (_event, message) => {
  if (!message || typeof message.requestId !== 'number') return;
  const pending = boardPending.get(message.requestId);
  if (!pending) return;
  boardPending.delete(message.requestId);
  clearTimeout(pending.timer);
  if (message.ok) pending.resolve(message.result);
  else pending.reject(new Error(message.error || 'Board request failed.'));
});


function startTypingBarServer() {
  return new Promise((resolve, reject) => {
    const server = express();
    server.use(express.static(typingBarDir, { index: 'index.html', extensions: ['html'] }));
    server.use('/renderer', express.static(rendererDir, { index: 'index.html', extensions: ['html'] }));
    server.use('/assets', express.static(assetsDir));
    server.get('/', (req, res) => {
      res.sendFile(path.join(typingBarDir, 'index.html'));
    });
    const listen = (port) => {
      tbServer = server.listen(port, '127.0.0.1', () => {
        tbPort = tbServer.address().port;
        console.log(`Typing bar + board served at http://127.0.0.1:${tbPort}`);
        resolve(tbPort);
      });
      tbServer.once('error', (err) => {
        if (err.code === 'EADDRINUSE' && port !== 0) {
          console.warn(`Port ${port} is busy; the board origin will change for this launch.`);
          listen(0);
          return;
        }
        reject(err);
      });
    };
    listen(TB_FIXED_PORT);
  });
}

/* ============================================================
   ARGON APP WIDGET
   ARGON is the agent app the board embeds (OpenMausBot). It is a local
   Node checkout, so it is not bundled with ARGON itself: the board embeds
   the running web app and starts the checkout's dev servers when they are
   not already up. The old Rakazo stack could not make board widgets, so it
   was replaced by OpenMausBot, whose bots reach the board through ARGON's
   own MCP server.
   ============================================================ */
const rakazoWeb = process.env.ARGON_APP_URL || process.env.RAKAZO_URL || 'http://127.0.0.1:5199/';
const rakazoDir = process.env.ARGON_APP_DIR || process.env.RAKAZO_DIR || path.join(os.homedir(), 'Downloads', 'OpenMausBot');
const ARGON_APP_SERVER_PORT = 8799;
// OpenMausBot needs Node 24; a login shell resolves pnpm, but the default
// node on this Mac can be older, so its own Homebrew keg goes first.
const ARGON_APP_NODE_BIN = '/opt/homebrew/opt/node@24/bin';
let rakazoChild = null;
let rakazoStarting = false;
let rakazoStatus = { state: 'idle', url: rakazoWeb, error: '' };

function setARGONStatus(state, error) {
  rakazoStatus = { state, url: rakazoWeb, error: error || '' };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('rakazo-status', rakazoStatus);
  }
  return rakazoStatus;
}

function probeARGON() {
  return new Promise((resolve) => {
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const req = http.get(rakazoWeb, { timeout: 2500 }, (res) => {
      res.resume();
      done(typeof res.statusCode === 'number' && res.statusCode < 500);
    });
    req.on('timeout', () => { req.destroy(); done(false); });
    req.on('error', () => done(false));
  });
}

/* ---- ARGON app's own database ----
   The old Rakazo stack needed Postgres. OpenMausBot keeps its state in
   ~/.openmausbot and needs nothing started here, so this only acts when the
   checkout still declares a local database URL. */
function rakazoDatabaseTarget() {
  try {
    const env = fs.readFileSync(path.join(rakazoDir, '.env'), 'utf8');
    const line = env.match(/^DATABASE_MIGRATION_URL=(.+)$/m) || env.match(/^DATABASE_URL=(.+)$/m);
    if (!line) return null;
    const target = new URL(line[1].trim());
    if (!['127.0.0.1', 'localhost'].includes(target.hostname)) return null;
    return { host: target.hostname, port: Number(target.port) || 5432 };
  } catch (_) {
    return null;
  }
}

function portOpen(host, port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (value) => { socket.destroy(); resolve(value); };
    socket.setTimeout(1500);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

async function ensureARGONDatabase() {
  const target = rakazoDatabaseTarget();
  if (!target) return;
  if (await portOpen(target.host, target.port)) return;
  try {
    execFileSync('/bin/zsh', ['-lc',
      'svc=$(brew services list 2>/dev/null | awk \'$1 ~ /^postgresql/ {print $1; exit}\'); ' +
      'if [ -n "$svc" ]; then brew services start "$svc" >/dev/null 2>&1; fi',
    ], { env: process.env, timeout: 90000 });
  } catch (_) {}
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (await portOpen(target.host, target.port)) return;
    await new Promise((resolve) => setTimeout(resolve, 750));
  }
}


async function startARGON() {
  if (rakazoStarting) return rakazoStatus;
  const webUp = await probeARGON();
  const serverUp = await portOpen('127.0.0.1', ARGON_APP_SERVER_PORT);
  if (webUp && serverUp) {
    ensureBoardMcpRegistration();
    return setARGONStatus('ready');
  }
  if (!fs.existsSync(path.join(rakazoDir, 'package.json'))) {
    return setARGONStatus('failed', `ARGON app checkout not found at ${rakazoDir}`);
  }
  rakazoStarting = true;
  setARGONStatus('starting');
  try {
    await ensureARGONDatabase();
    // A login shell picks up the user's PATH (pnpm lives in /opt/homebrew/bin);
    // detached + unref keeps the app running when ARGON quits.
    const log = fs.openSync(path.join(app.getPath('userData'), 'rakazo.log'), 'a');
    const spawnApp = (command) => spawn('/bin/zsh', ['-lc', command, 'argon', rakazoDir], {
      env: appEnv(),
      detached: true,
      stdio: ['ignore', log, log],
    });
    // OpenMausBot is two processes: the harness server that owns agent
    // sessions (8799) and the Vite web app the board embeds (5199). Either can
    // be up on its own, so each is started only when its own port is closed.
    if (!serverUp) {
      const server = spawnApp('cd "$1" && exec pnpm dev:server');
      server.unref();
      if (!rakazoChild) rakazoChild = server;
    }
    if (!webUp) {
      const child = spawnApp('cd "$1" && exec pnpm dev');
      child.unref();
      rakazoChild = child;
      child.on('exit', () => {
        if (rakazoChild === child) rakazoChild = null;
      });
    }
  } catch (err) {
    rakazoStarting = false;
    return setARGONStatus('failed', err.message);
  }
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    if (await probeARGON() && await portOpen('127.0.0.1', ARGON_APP_SERVER_PORT)) {
      rakazoStarting = false;
      ensureBoardMcpRegistration();
      return setARGONStatus('ready');
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  rakazoStarting = false;
  return setARGONStatus('failed', 'AKRA app did not start — see rakazo.log');
}

function appEnv() {
  const env = { ...process.env };
  env.PATH = `${ARGON_APP_NODE_BIN}:${env.PATH || ''}`;
  // In development the browser on this machine acts as the owner, which is what
  // an embedded iframe is; without it every request would ask for a sign-in.
  env.OMB_DEV_TRUST_LOCAL_BROWSER = '1';
  return env;
}

/* ---- ARGON pages bridge: the board's Widget Studio reads the user's pages
   with the session cookies the embedded ARGON app already has. ---- */
const rakazoRuntimeUrl = new URL('/api/v1/assets/page-runtime.js', rakazoWeb).href;
let rakazoRuntimePromise = null;

function rakazoCookieHeader() {
  const sessions = [session.defaultSession];
  try { sessions.push(session.fromPartition('persist:argon')); } catch (_) {}
  return (async () => {
    for (const ses of sessions) {
      try {
        const cookies = await ses.cookies.get({ url: rakazoWeb });
        if (cookies.length) {
          return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
        }
      } catch (_) {}
    }
    return '';
  })();
}

async function rakazoRpc(pathname, input) {
  const cookie = await rakazoCookieHeader();
  if (!cookie) return { ok: false, error: 'Sign in to AKRA first.' };
  let response;
  try {
    response = await fetch(new URL(`/rpc/${pathname}`, rakazoWeb), {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ json: input || {} }),
    });
  } catch (err) {
    return { ok: false, error: 'AKRA is not reachable right now.' };
  }
  let payload = null;
  try { payload = await response.json(); } catch (_) {}
  if (!response.ok) {
    const message = payload && payload.json && (payload.json.message || payload.json.code);
    if (response.status === 401) return { ok: false, error: 'Sign in to AKRA first.' };
    return { ok: false, error: message || `ARGON request failed (${response.status}).` };
  }
  return { ok: true, data: payload && payload.json };
}

/* ============================================================
   LOCAL MCP ENDPOINT
   ARGON calls ARGON's board, host, virtual machines and wallet through
   http://127.0.0.1:54322/mcp with a bearer token generated once.
   ============================================================ */
let argonMcp = null;
let argonServices = null;
let argonRegistered = false;
let argonRegisterTimer = null;

function argonMcpToken() {
  const file = path.join(app.getPath('userData'), 'argon-mcp-token');
  try {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (existing) return existing;
  } catch (_) {}
  const token = crypto.randomBytes(24).toString('hex');
  try { fs.writeFileSync(file, token, { mode: 0o600 }); } catch (_) {}
  return token;
}

/* ---- Board tools inside the ARGON app ----
   OpenMausBot bots reach the board, this Mac, its virtual machines and the
   wallet through ARGON's own MCP server. Registering that endpoint once means
   every bot can create, move, edit and delete any widget on the canvas. */
const ARGON_APP_API = `http://127.0.0.1:${ARGON_APP_SERVER_PORT}`;
let boardMcpTimer = null;

function ensureBoardMcpRegistration() {
  if (!argonMcp) return;
  if (boardMcpTimer) return;
  const attempt = async () => {
    const result = await registerArgonWithARGON();
    if (result.ok) {
      argonRegistered = true;
      console.log(`ARGON board MCP registered in the ARGON app (${result.tools || 0} tools).`);
      if (boardMcpTimer) clearInterval(boardMcpTimer);
      boardMcpTimer = null;
    }
  };
  boardMcpTimer = setInterval(attempt, 15000);
  attempt();
}

async function startArgonMcpServer() {
  if (argonMcp) return argonMcp;
  const initServices = require('./services');
  argonServices = initServices();
  const token = argonMcpToken();
  argonMcp = await startArgonMcp({ service: argonServices, board: { request: boardRequest }, token });
  console.log(`ARGON MCP server listening at http://127.0.0.1:${argonMcp.port}/mcp`);
  return argonMcp;
}

async function registerArgonWithARGON() {
  if (!argonMcp) return { ok: false, error: 'The AKRA MCP server is not running.' };
  const token = argonMcpToken();
  const payload = {
    name: 'argon',
    type: 'http',
    url: `http://127.0.0.1:${argonMcp.port}/mcp`,
    headers: { Authorization: `Bearer ${token}` },
    enabled: true,
  };
  const jsonHeaders = { 'content-type': 'application/json' };
  let list;
  try {
    const res = await fetch(`${ARGON_APP_API}/api/mcp/servers`, { headers: jsonHeaders });
    if (!res.ok) return { ok: false, error: `ARGON app returned ${res.status}` };
    list = await res.json();
  } catch (_) {
    return { ok: false, error: 'The AKRA app is not reachable right now.' };
  }
  const exists = (Array.isArray(list.servers) ? list.servers : []).some((server) => server && server.name === 'argon');
  const save = await fetch(`${ARGON_APP_API}/api/mcp/servers${exists ? '/argon' : ''}`, {
    method: exists ? 'PUT' : 'POST',
    headers: jsonHeaders,
    body: JSON.stringify(payload),
  }).catch(() => null);
  if (!save || !save.ok) {
    const text = save ? await save.text().catch(() => '') : '';
    return { ok: false, error: text.slice(0, 200) || 'The AKRA app refused the MCP server.' };
  }
  // A newly added server is saved switched off until someone approves it. This
  // endpoint is ARGON's own board, so switch it on and prove it answers.
  await fetch(`${ARGON_APP_API}/api/mcp/servers/argon`, {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ enabled: true }),
  }).catch(() => null);
  let test = null;
  try {
    test = await fetch(`${ARGON_APP_API}/api/mcp/servers/argon/test`, {
      method: 'POST',
      headers: jsonHeaders,
      body: '{}',
    }).then((res) => res.json());
  } catch (_) {}
  if (test && test.ok) return { ok: true, tools: Array.isArray(test.tools) ? test.tools.length : 0 };
  return { ok: false, error: (test && test.error) || 'The board MCP server did not answer.' };
}

function loadARGONRuntime() {
  if (!rakazoRuntimePromise) {
    rakazoRuntimePromise = fetch(rakazoRuntimeUrl)
      .then((res) => {
        if (!res.ok) throw new Error(`page runtime returned ${res.status}`);
        return res.text();
      })
      .catch((err) => {
        rakazoRuntimePromise = null;
        throw err;
      });
  }
  return rakazoRuntimePromise;
}

function rakazoPageDocument(runtime, code) {
  const boot = JSON.stringify({
    code,
    theme: 'light',
    errorTitle: "This page couldn't be shown.",
    lang: 'en',
  }).replace(/</g, '\\u003c');
  return [
    '<!DOCTYPE html><html><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<style>html,body{height:100%;margin:0;background:transparent}</style>',
    `<script>${runtime}</script>`,
    '</head><body><div id="root"></div>',
    `<script>ARGONPage.mount(${boot})</script>`,
    '</body></html>',
  ].join('');
}

ipcMain.handle('rakazo-pages-list', async () => {
  const result = await rakazoRpc('pages/list', { limit: 60 });
  if (!result.ok) return result;
  const items = result.data && Array.isArray(result.data.items) ? result.data.items : [];
  return {
    ok: true,
    items: items.map((item) => ({
      pageId: item.id || item.pageId,
      title: item.title || 'Untitled page',
      updatedAt: item.updatedAt || item.updated_at || '',
      botId: item.botId || null,
    })),
  };
});

ipcMain.handle('rakazo-page-document', async (_event, input) => {
  const pageId = input && typeof input.pageId === 'string' ? input.pageId : '';
  if (!pageId) return { ok: false, error: 'No page selected.' };
  const [detail, runtime] = await Promise.all([
    rakazoRpc('pages/get', { pageId }),
    loadARGONRuntime().then((text) => ({ ok: true, text })).catch((err) => ({ ok: false, error: err.message })),
  ]);
  if (!detail.ok) return detail;
  if (!runtime.ok) return { ok: false, error: 'AKRA page runtime is unavailable.' };
  const page = detail.data || {};
  if (typeof page.code !== 'string') return { ok: false, error: 'That page has no code yet.' };
  return {
    ok: true,
    title: page.title || 'AKRA page',
    version: page.version || 0,
    document: rakazoPageDocument(runtime.text, page.code),
  };
});

ipcMain.handle('get-rakazo-status', () => rakazoStatus);
ipcMain.handle('restart-rakazo', () => startARGON());
ipcMain.handle('mcp:status', () => ({
  ok: !!argonMcp,
  port: argonMcp ? argonMcp.port : null,
  endpoint: argonMcp ? `http://127.0.0.1:${argonMcp.port}/mcp` : '',
}));
ipcMain.handle('mcp:register', () => registerArgonWithARGON());

// Attach files from the board typing bar. The bytes travel to the ARGON
// iframe as data URLs so its own upload path (thumbnails included) runs.
const ATTACHMENT_MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  m4v: 'video/x-m4v',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
};
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

ipcMain.handle('pick-attachments', async () => {
  const options = {
    title: 'Attach to AKRA',
    buttonLabel: 'Attach',
    properties: ['openFile', 'multiSelections'],
    filters: [
      {
        name: 'Images, Video, Audio, Docs',
        extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'avif', 'svg', 'pdf', 'txt', 'md', 'csv', 'json', 'mp4', 'mov', 'webm', 'm4v', 'mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'],
      },
      { name: 'All Files', extensions: ['*'] },
    ],
  };
  const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
  if (result.canceled) return { ok: true, files: [] };
  const files = [];
  for (const filePath of result.filePaths) {
    try {
      const stat = await fsp.stat(filePath);
      if (!stat.isFile() || stat.size > MAX_ATTACHMENT_BYTES) continue;
      const name = path.basename(filePath);
      const ext = path.extname(name).slice(1).toLowerCase();
      const type = ATTACHMENT_MIME[ext] || 'application/octet-stream';
      const data = await fsp.readFile(filePath);
      files.push({ name, type, size: stat.size, dataUrl: `data:${type};base64,${data.toString('base64')}` });
    } catch (err) {
      console.error('Attachment pick failed:', filePath, err.message);
    }
  }
  return { ok: true, files };
});

setInterval(async () => {
  if (rakazoStarting) return;
  const up = await probeARGON();
  if (up && rakazoStatus.state !== 'ready') setARGONStatus('ready');
  else if (!up && rakazoStatus.state === 'ready') setARGONStatus('failed', 'AKRA stopped');
}, 10000);

/* ============================================================
   BOARD ORIGIN MIGRATION
   The board used to run from file://. Chromium blocks cookies inside an
   iframe whose top-level page is file://, which breaks ARGON sign-in, so
   the board now runs from a stable http://127.0.0.1 origin. Its old
   localStorage (notes, layout, orbit library, Celeste progress) is copied
   into the new origin once, before the board's own scripts read it.
   ============================================================ */
function readLegacyLocalStorage() {
  return new Promise((resolve) => {
    const reader = new BrowserWindow({
      show: false,
      width: 480,
      height: 320,
      webPreferences: { contextIsolation: true, nodeIntegration: false },
    });
    let settled = false;
    let timer = null;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (!reader.isDestroyed()) reader.destroy();
      resolve(value && typeof value === 'object' && !Array.isArray(value) ? value : null);
    };
    timer = setTimeout(() => finish(null), 5000);
    reader.webContents.once('did-fail-load', () => finish(null));
    reader.webContents.once('did-finish-load', async () => {
      try {
        const raw = await reader.webContents.executeJavaScript(
          `(() => { const out = {}; try { for (let i = 0; i < localStorage.length; i++) { const key = localStorage.key(i); if (key) out[key] = localStorage.getItem(key); } } catch (_) {} return out; })()`,
          true,
        );
        finish(raw);
      } catch (_) {
        finish(null);
      }
    });
    reader.loadFile(path.join(rendererDir, 'storage-reader.html'));
  });
}

ipcMain.on('argon:legacy-storage', (event) => {
  event.returnValue = legacyStorage;
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#fafaf9',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
    },
  });

  const rendererUrl = `http://127.0.0.1:${tbPort}/renderer/index.html?tbport=${tbPort}`;

  win.loadURL(rendererUrl);

  if (isDev) {
    win.webContents.openDevTools();
  }

  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  return win;
}

ipcMain.handle('get-user-name', () => {
  return process.env.USER || process.env.LOGNAME || 'Creator';
});

ipcMain.handle('get-typing-bar-url', () => {
  return tbPort ? `http://localhost:${tbPort}/` : '';
});

/* ============================================================
   ORBIT: files saved into the app's own data folder
   ============================================================ */
function orbitDir() {
  return path.join(app.getPath('userData'), 'orbit');
}

// Pre-Orbit installs stored files in a "library" folder next to this one.
function legacyOrbitDir() {
  return path.join(app.getPath('userData'), 'library');
}

// One-time, best-effort migration of the old folder. Never throws, and only
// removes the legacy folder when it was moved atomically.
async function migrateLegacyOrbitDir() {
  const legacy = legacyOrbitDir();
  const next = orbitDir();
  try {
    const legacyStat = await fsp.stat(legacy).catch(() => null);
    if (!legacyStat || !legacyStat.isDirectory()) return;
    const nextStat = await fsp.stat(next).catch(() => null);
    if (!nextStat) {
      try {
        await fsp.rename(legacy, next);
        return;
      } catch (_) {
        // Cross-device or permission failure: fall back to copying.
      }
    }
    await fsp.mkdir(next, { recursive: true });
    const names = await fsp.readdir(legacy);
    for (const name of names) {
      const src = path.join(legacy, name);
      const dest = path.join(next, name);
      const srcStat = await fsp.stat(src).catch(() => null);
      if (!srcStat || !srcStat.isFile()) continue;
      const destStat = await fsp.stat(dest).catch(() => null);
      if (destStat) continue;
      await fsp.copyFile(src, dest).catch((err) => {
        console.error('Orbit migration failed for', name, err.message);
      });
    }
  } catch (err) {
    console.error('Orbit migration failed:', err.message);
  }
}

async function ensureOrbitDir() {
  const dir = orbitDir();
  await fsp.mkdir(dir, { recursive: true });
  return dir;
}

function kindForExt(ext) {
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'heif', 'avif', 'svg', 'bmp', 'tiff'].includes(ext)) return 'image';
  if (['mp4', 'mov', 'webm', 'm4v', 'avi', 'mkv'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'oga', 'opus'].includes(ext)) return 'audio';
  if (ext === 'pdf') return 'pdf';
  return 'file';
}

function orbitRecord(fields) {
  return {
    id: fields.id,
    name: fields.name,
    stored: fields.stored,
    size: fields.size,
    ext: fields.ext,
    kind: kindForExt(fields.ext),
    url: url.pathToFileURL(path.join(orbitDir(), fields.stored)).href,
  };
}

async function importFromPath(srcPath) {
  const dir = await ensureOrbitDir();
  const stat = await fsp.stat(srcPath);
  if (!stat.isFile()) return null;
  const ext = path.extname(srcPath).toLowerCase().replace('.', '') || 'bin';
  const id = crypto.randomUUID();
  const stored = id + '.' + ext;
  await fsp.copyFile(srcPath, path.join(dir, stored));
  return orbitRecord({ id, name: path.basename(srcPath), stored, size: stat.size, ext });
}

// Only ever touch plain file names inside the orbit folder.
function orbitPathFor(stored) {
  if (typeof stored !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(stored)) return null;
  const base = path.basename(stored);
  if (base !== stored) return null;
  const next = path.join(orbitDir(), base);
  if (fs.existsSync(next)) return next;
  // Files may still live in the legacy folder if migration was blocked.
  const legacy = path.join(legacyOrbitDir(), base);
  if (fs.existsSync(legacy)) return legacy;
  return next;
}

ipcMain.handle('orbit:pick', async () => {
  const options = {
    title: 'Save to Orbit',
    buttonLabel: 'Add to Orbit',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Images, Video, Audio & PDF', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'avif', 'svg', 'mp4', 'mov', 'webm', 'm4v', 'mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'pdf'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  };
  const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
  return result.canceled ? [] : result.filePaths;
});

ipcMain.handle('orbit:import', async (_event, paths) => {
  const list = Array.isArray(paths) ? paths : [];
  const out = [];
  for (const p of list) {
    try {
      const record = await importFromPath(String(p));
      if (record) out.push(record);
    } catch (err) {
      console.error('Orbit import failed:', p, err.message);
    }
  }
  return out;
});

// Fallback for dropped files when the renderer cannot resolve a real path.
ipcMain.handle('orbit:import-buffer', async (_event, items) => {
  const list = Array.isArray(items) ? items : [];
  const dir = await ensureOrbitDir();
  const out = [];
  for (const item of list) {
    try {
      const ext = String(item.ext || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || 'bin';
      const data = Buffer.from(String(item.data || ''), 'base64');
      if (!data.length) continue;
      const id = crypto.randomUUID();
      const stored = id + '.' + ext;
      await fsp.writeFile(path.join(dir, stored), data);
      out.push(orbitRecord({ id, name: String(item.name || id + '.' + ext), stored, size: data.length, ext }));
    } catch (err) {
      console.error('Orbit buffer import failed:', err.message);
    }
  }
  return out;
});

ipcMain.handle('orbit:clipboard-image', async () => {
  // Not every Electron build ships the image clipboard APIs.
  if (!clipboard || typeof clipboard.readImage !== 'function') return { error: 'unsupported' };
  const image = clipboard.readImage();
  if (!image || image.isEmpty()) return null;
  const dir = await ensureOrbitDir();
  const id = crypto.randomUUID();
  const stored = id + '.png';
  const data = image.toPNG();
  await fsp.writeFile(path.join(dir, stored), data);
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ').replace(/:/g, '-');
  return orbitRecord({ id, name: 'Screenshot ' + stamp + '.png', stored, size: data.length, ext: 'png' });
});

ipcMain.handle('orbit:open', async (_event, stored) => {
  const full = orbitPathFor(stored);
  if (!full || !fs.existsSync(full)) return false;
  const error = await shell.openPath(full);
  return error === '';
});

ipcMain.handle('orbit:reveal', async (_event, stored) => {
  const full = orbitPathFor(stored);
  if (!full || !fs.existsSync(full)) return false;
  shell.showItemInFolder(full);
  return true;
});

ipcMain.handle('orbit:remove', async (_event, stored) => {
  const full = orbitPathFor(stored);
  if (!full) return false;
  try {
    // Prefer the Trash so a mis-click stays recoverable.
    await shell.trashItem(full);
    return true;
  } catch (_) {
    try {
      await fsp.unlink(full);
      return true;
    } catch (_e) {
      return false;
    }
  }
});

ipcMain.handle('orbit:open-external', async (_event, href) => {
  try {
    const parsed = new URL(String(href));
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    await shell.openExternal(parsed.href);
    return true;
  } catch (_) {
    return false;
  }
});

/* ---------- Bookmark metadata (Open Graph / Twitter cards) ---------- */
const META_MAX_BYTES = 800 * 1024;
const META_TIMEOUT_MS = 7000;
const META_MAX_REDIRECTS = 3;
const META_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36 ArgonOrbit/1.0';

function decodeHtmlEntities(input) {
  const named = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    mdash: '—',
    ndash: '–',
    hellip: '…',
    rsquo: '’',
    lsquo: '‘',
    ldquo: '“',
    rdquo: '”',
  };
  return String(input || '')
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&([a-z]+);/gi, (m, name) => named[name.toLowerCase()] || m);
}

function metaTagValue(tag, attr) {
  const re = new RegExp(attr + '\\s*=\\s*("([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i');
  const match = tag.match(re);
  if (!match) return '';
  return decodeHtmlEntities(match[2] ?? match[3] ?? match[4] ?? '');
}

function parsePageMeta(html, baseUrl) {
  const tags = {};
  const metaRe = /<meta\b[^>]*>/gi;
  let match;
  while ((match = metaRe.exec(html))) {
    const tag = match[0];
    const key = (metaTagValue(tag, 'property') || metaTagValue(tag, 'name')).toLowerCase();
    if (!key || tags[key]) continue;
    const content = metaTagValue(tag, 'content');
    if (content) tags[key] = content;
  }

  const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const clean = (value, max) =>
    decodeHtmlEntities(String(value || ''))
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max);

  const title = clean(tags['og:title'] || tags['twitter:title'] || (titleTag ? titleTag[1] : ''), 300);
  const description = clean(
    tags['og:description'] || tags['twitter:description'] || tags['description'] || '',
    600
  );

  let image = tags['og:image:secure_url'] || tags['og:image'] || tags['twitter:image'] || tags['twitter:image:src'] || '';
  if (image) {
    try {
      const resolved = new URL(image, baseUrl);
      image = resolved.protocol === 'http:' || resolved.protocol === 'https:' ? resolved.href : '';
    } catch (_) {
      image = '';
    }
  }

  if (!title && !description && !image) return null;
  return { title, description, image, url: baseUrl };
}

async function readCappedBody(response) {
  if (!response.body || typeof response.body.getReader !== 'function') {
    const text = await response.text();
    return text.slice(0, META_MAX_BYTES);
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (total < META_MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      const remaining = META_MAX_BYTES - total;
      const chunk = value.length > remaining ? value.subarray(0, remaining) : value;
      chunks.push(Buffer.from(chunk));
      total += chunk.length;
      if (chunk.length < value.length) break;
    }
  } finally {
    try { await reader.cancel(); } catch (_) {}
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function fetchPageMeta(href) {
  let current;
  try {
    current = new URL(String(href));
  } catch (_) {
    return null;
  }
  if (current.protocol !== 'http:' && current.protocol !== 'https:') return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), META_TIMEOUT_MS);
  try {
    for (let hop = 0; hop <= META_MAX_REDIRECTS; hop += 1) {
      const response = await fetch(current.href, {
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'user-agent': META_UA,
          accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.6',
          'accept-language': 'en-US,en;q=0.8',
        },
      });

      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        try { await response.body?.cancel(); } catch (_) {}
        if (!location) return null;
        const next = new URL(location, current);
        if (next.protocol !== 'http:' && next.protocol !== 'https:') return null;
        current = next;
        continue;
      }

      if (!response.ok) {
        try { await response.body?.cancel(); } catch (_) {}
        return null;
      }

      const type = (response.headers.get('content-type') || '').toLowerCase();
      if (type && !type.includes('text/html') && !type.includes('application/xhtml')) {
        try { await response.body?.cancel(); } catch (_) {}
        return null;
      }

      const html = await readCappedBody(response);
      return parsePageMeta(html, response.url || current.href);
    }
    return null;
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

ipcMain.handle('orbit:fetch-meta', async (_event, href) => {
  try {
    return await fetchPageMeta(href);
  } catch (err) {
    console.error('Orbit metadata fetch failed:', err.message);
    return null;
  }
});

/* ============================================================
   REAL SYSTEM STATS
   ============================================================ */
function run(file, args) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: 2500, maxBuffer: 1024 * 1024 }, (err, stdout) => {
      resolve(err ? '' : String(stdout || ''));
    });
  });
}

let prevCpuTimes = os.cpus().map((c) => c.times);

function readCpuPercent() {
  const current = os.cpus().map((c) => c.times);
  let idle = 0;
  let total = 0;
  const len = Math.min(current.length, prevCpuTimes.length);
  for (let i = 0; i < len; i += 1) {
    const now = current[i];
    const before = prevCpuTimes[i];
    ['user', 'nice', 'sys', 'idle', 'irq'].forEach((k) => {
      const delta = (now[k] || 0) - (before[k] || 0);
      if (delta > 0) {
        total += delta;
        if (k === 'idle') idle += delta;
      }
    });
  }
  prevCpuTimes = current;
  if (total <= 0) return 0;
  return Math.round((1 - idle / total) * 100);
}

function readBattery(raw) {
  const percent = /(\d+)%/.exec(raw);
  const stateMatch = /%\s*;\s*([^;]+);/.exec(raw);
  const time = /(\d+:\d+)\s+remaining/.exec(raw);
  const source = /Now drawing from '([^']+)'/.exec(raw);
  const state = stateMatch ? stateMatch[1].trim() : '';
  return {
    present: !!percent,
    percent: percent ? Number(percent[1]) : null,
    state,
    charging: /^(charging|charged|finishing charge)$/i.test(state),
    timeRemaining: time ? time[1] : '',
    powerSource: source ? source[1] : '',
  };
}

function readGpu(raw) {
  const util = /"Device Utilization %"\s*=\s*(\d+)/.exec(raw);
  const model = /"model"\s*=\s*"([^"]+)"/.exec(raw);
  return {
    percent: util ? Number(util[1]) : null,
    model: model ? model[1] : '',
  };
}

function readMemory(raw) {
  const total = os.totalmem();
  let used = Math.max(0, total - os.freemem());
  const pageSizeMatch = /page size of (\d+) bytes/.exec(raw);
  if (pageSizeMatch) {
    const pageSize = Number(pageSizeMatch[1]);
    const count = (label) => {
      const match = new RegExp(label + ':\\s+(\\d+)').exec(raw);
      return match ? Number(match[1]) : 0;
    };
    const resident = count('Pages active') + count('Pages wired down') + count('Pages occupied by compressor');
    if (resident > 0) used = resident * pageSize;
  }
  used = Math.min(total, Math.max(0, used));
  return { total, used, percent: total > 0 ? Math.round((used / total) * 100) : 0 };
}

/* --------------------------------------------------------------- access registry
   Every sign-in/sign-up lands in <userData>/access.json. The first account is
   the owner; the owner can revoke or restore any other account from the
   drawer. Events are mirrored to a Google Sheet when sync is configured. */
const DEFAULT_SHEET_ID = '1F3Omoz28Hv0rvJNLSWFLsgwKQxYEIoJOYUj7BCx7-po';

function accessFile() {
  return path.join(app.getPath('userData'), 'access.json');
}

function readAccess() {
  try {
    const value = JSON.parse(fs.readFileSync(accessFile(), 'utf8'));
    return {
      owner: value.owner || null,
      users: value.users && typeof value.users === 'object' ? value.users : {},
      events: Array.isArray(value.events) ? value.events : [],
    };
  } catch (_) {
    return { owner: null, users: {}, events: [] };
  }
}

function writeAccess(state) {
  try {
    fs.mkdirSync(path.dirname(accessFile()), { recursive: true });
    fs.writeFileSync(accessFile(), JSON.stringify(state, null, 2));
  } catch (err) {
    console.error('Could not save access registry:', err.message);
  }
}

function pushAccessEvent(state, type, user, at) {
  state.events.push({
    at,
    type,
    key: user.key,
    id: user.id,
    identifier: user.identifier,
    name: user.name,
    status: user.status,
    role: user.role,
    synced: false,
  });
  if (state.events.length > 2000) state.events.splice(0, state.events.length - 2000);
}

function accessUser(state, account, at) {
  const key = String(account.key || account.identifier || account.id || '');
  if (!key) return null;
  let user = state.users[key];
  const created = !user;
  if (!state.owner) state.owner = key;
  if (!user) {
    user = {
      id: account.id || 'acct_' + Date.now().toString(36),
      key,
      identifier: account.identifier || key,
      name: account.name || 'AKRA User',
      kind: account.kind || '',
      role: state.owner === key ? 'owner' : 'user',
      status: 'active',
      firstSeenAt: at,
      lastSeenAt: at,
      signIns: 0,
      revokedAt: null,
    };
    state.users[key] = user;
  }
  user.id = account.id || user.id;
  user.identifier = account.identifier || user.identifier;
  user.name = account.name || user.name;
  user.kind = account.kind || user.kind;
  user.role = state.owner === key ? 'owner' : 'user';
  user.lastSeenAt = at;
  user.signIns = (user.signIns || 0) + 1;
  return { user, created };
}

ipcMain.handle('access:record', async (_event, account) => {
  if (!account) return { ok: false, error: 'No account supplied.' };
  const key = String(account.key || account.identifier || account.id || '');
  if (!key) return { ok: false, error: 'The account has no identifier.' };
  const state = readAccess();
  const remote = await remoteAccess({ action: 'check', key });
  if (remote && remote.known && remote.status === 'revoked') {
    cacheRemoteUser(state, remote.user, remote.owner);
    writeAccess(state);
    return {
      ok: false,
      revoked: true,
      error: 'Access to AKRA was removed for this account. Contact the owner.',
    };
  }
  const at = Date.now();
  const result = accessUser(state, account, at);
  if (!result) return { ok: false, error: 'The account has no identifier.' };
  if (remote) {
    if (remote.owner) state.owner = remote.owner;
    result.user.role = remote.owner === key || remote.role === 'owner' ? 'owner' : 'user';
    result.user.status = remote.status || 'active';
  }
  pushAccessEvent(state, result.created ? 'signup' : 'signin', result.user, at);
  writeAccess(state);
  flushAccessSheet();
  return {
    ok: true,
    user: result.user,
    owner: state.owner,
    role: result.user.role,
    status: result.user.status,
  };
});

ipcMain.handle('access:touch', async (_event, account) => {
  if (!account) return { ok: false, error: 'No account supplied.' };
  const key = String(account.key || account.identifier || account.id || '');
  if (!key) return { ok: false, error: 'The account has no identifier.' };
  const state = readAccess();
  const remote = await remoteAccess({ action: 'check', key });
  if (remote && remote.known) {
    cacheRemoteUser(state, remote.user, remote.owner);
    writeAccess(state);
    if (remote.status === 'revoked') {
      return {
        ok: true,
        known: true,
        user: state.users[key],
        owner: state.owner,
        role: state.users[key].role,
        status: 'revoked',
        revoked: true,
      };
    }
  } else if (remote && remote.owner) {
    state.owner = remote.owner;
  }
  const user = state.users[key];
  if (!user) {
    writeAccess(state);
    return { ok: true, known: false, status: 'active', role: remote && remote.owner ? 'user' : 'user', owner: state.owner };
  }
  user.lastSeenAt = Date.now();
  user.name = account.name || user.name;
  user.id = account.id || user.id;
  user.role = state.owner === key ? 'owner' : 'user';
  writeAccess(state);
  return { ok: true, known: true, user, owner: state.owner, role: user.role, status: user.status };
});

ipcMain.handle('access:status', async (_event, identifier) => {
  const key = String(identifier || '');
  const state = readAccess();
  const remote = await remoteAccess({ action: 'check', key });
  if (remote) {
    if (remote.known) cacheRemoteUser(state, remote.user, remote.owner);
    else if (remote.owner) state.owner = remote.owner;
    writeAccess(state);
    return {
      ok: true,
      known: !!remote.known,
      status: remote.status || 'active',
      owner: state.owner,
      role: remote.role || (state.owner === key ? 'owner' : 'user'),
      revokedAt: remote.status === 'revoked' ? Date.now() : null,
    };
  }
  const user = state.users[key];
  if (!user) return { ok: true, known: false, status: 'active', owner: state.owner, role: 'user' };
  return {
    ok: true,
    known: true,
    status: user.status,
    owner: state.owner,
    role: user.role,
    revokedAt: user.revokedAt || null,
  };
});

ipcMain.handle('access:list', async () => {
  const state = readAccess();
  const remote = await remoteAccess({ action: 'list' });
  if (remote && Array.isArray(remote.users)) {
    remote.users.forEach((user) => {
      if (!user.identifier) user.identifier = user.key;
      cacheRemoteUser(state, user, remote.owner);
    });
    state.owner = remote.owner || state.owner;
    const seen = new Set(remote.users.map((user) => String(user.key)));
    Object.values(state.users).forEach((user) => {
      if (!seen.has(String(user.key))) remote.users.push(user);
    });
    writeAccess(state);
    return { ok: true, owner: state.owner, users: remote.users, sheet: sheetStatus() };
  }
  const users = Object.values(state.users).sort((a, b) => {
    if (a.role !== b.role) return a.role === 'owner' ? -1 : 1;
    return (b.lastSeenAt || 0) - (a.lastSeenAt || 0);
  });
  return { ok: true, owner: state.owner, users, sheet: sheetStatus() };
});

ipcMain.handle('access:set-status', async (_event, payload) => {
  const key = String((payload && payload.key) || '');
  const status = payload && payload.status === 'revoked' ? 'revoked' : 'active';
  const state = readAccess();
  const user = state.users[key];
  if (!user) return { ok: false, error: 'That account is not in the registry.' };
  if (user.role === 'owner') return { ok: false, error: 'The owner account cannot be revoked.' };
  if (payload && payload.by && state.owner && payload.by !== state.owner) {
    return { ok: false, error: 'Only the owner can change access.' };
  }
  if (sheetSetup().webhookUrl) {
    const remote = await remoteAccess({
      action: 'status',
      key,
      status,
      by: (payload && payload.by) || state.owner || '',
      name: user.name,
      id: user.id,
    });
    if (!remote || remote.ok !== true) {
      return {
        ok: false,
        error: (remote && remote.error) || sheetSync.lastError || 'The sheet did not accept the change.',
      };
    }
  }
  user.status = status;
  user.revokedAt = status === 'revoked' ? Date.now() : null;
  pushAccessEvent(state, status === 'revoked' ? 'revoked' : 'restored', user, Date.now());
  writeAccess(state);
  flushAccessSheet();
  return { ok: true, user };
});

/* --------------------------------------------------------------- Google Sheet sync
   Configure one of these in <userData>:
     sheet-sync.json  { "webhookUrl": "https://script.google.com/…/exec" }
     sheet-sync.json  { "spreadsheetId": "…", "sheetName": "Access" }  + a
                      google-service-account.json shared on that sheet
   Without either, every event stays queued in access.json and can be pushed
   later with access:sync-now. */
let sheetSync = { busy: false, lastAt: 0, lastError: '' };

function sheetSetup() {
  const dir = app.getPath('userData');
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(path.join(dir, 'sheet-sync.json'), 'utf8')); } catch (_) {}
  let serviceAccount = null;
  try { serviceAccount = JSON.parse(fs.readFileSync(path.join(dir, 'google-service-account.json'), 'utf8')); } catch (_) {}
  let webhookUrl = typeof cfg.webhookUrl === 'string' ? cfg.webhookUrl : '';
  if (!webhookUrl) {
    try { webhookUrl = fs.readFileSync(path.join(dir, 'sheet-webhook.txt'), 'utf8').trim(); } catch (_) {}
  }
  const spreadsheetId = cfg.spreadsheetId || DEFAULT_SHEET_ID;
  const sheetName = cfg.sheetName || 'Access';
  const hasServiceAccount = !!(serviceAccount && serviceAccount.client_email && serviceAccount.private_key);
  return {
    spreadsheetId,
    sheetName,
    webhookUrl,
    serviceAccount: hasServiceAccount ? serviceAccount : null,
    configured: !!(webhookUrl || hasServiceAccount),
  };
}

function sheetStatus() {
  const setup = sheetSetup();
  const state = readAccess();
  const pending = state.events.filter((row) => !row.synced).length;
  return {
    configured: setup.configured,
    mode: setup.webhookUrl ? 'webhook' : setup.serviceAccount ? 'service-account' : 'none',
    spreadsheetId: setup.spreadsheetId,
    sheetName: setup.sheetName,
    pending,
    lastAt: sheetSync.lastAt,
    lastError: sheetSync.lastError,
    configPath: path.join(app.getPath('userData'), 'sheet-sync.json'),
  };
}

function sheetRows(events) {
  return events.map((row) => [
    new Date(row.at).toISOString(),
    row.type,
    row.name || '',
    row.identifier || '',
    row.id || '',
    row.status || 'active',
    row.role || 'user',
    new Date(row.at).toISOString(),
    'AKRA',
  ]);
}

function serviceAccountJwt(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const claim = {
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  };
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = encode(header) + '.' + encode(claim);
  const signature = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
  return unsigned + '.' + signature;
}

async function googleAccessToken(sa) {
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion: serviceAccountJwt(sa),
  });
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || 'Google token exchange failed.');
  }
  return data.access_token;
}

async function webhookCall(setup, payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(setup.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({
        spreadsheetId: setup.spreadsheetId,
        sheetName: setup.sheetName,
      }, payload)),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error('The sheet webhook returned ' + response.status + '.');
    if (data.ok === false) throw new Error(data.error || 'The sheet webhook rejected the request.');
    return data;
  } finally {
    clearTimeout(timer);
  }
}

/* Remote reads are only available in webhook mode; a service account can
   append but the app keeps its own registry as the read cache. */
async function remoteAccess(payload) {
  const setup = sheetSetup();
  if (!setup.webhookUrl) return null;
  try {
    const result = await webhookCall(setup, payload);
    sheetSync.lastError = '';
    return result;
  } catch (err) {
    sheetSync.lastError = String(err && err.message || err);
    console.error('Sheet request failed:', sheetSync.lastError);
    return null;
  }
}

function cacheRemoteUser(state, remoteUser, owner) {
  if (!remoteUser || !remoteUser.key) return null;
  const key = String(remoteUser.key);
  let user = state.users[key];
  if (!user) {
    user = {
      id: remoteUser.id || 'acct_' + Date.now().toString(36),
      key,
      identifier: key,
      name: remoteUser.name || 'AKRA User',
      kind: '',
      role: remoteUser.role || 'user',
      status: remoteUser.status || 'active',
      firstSeenAt: remoteUser.firstSeenAt || Date.now(),
      lastSeenAt: remoteUser.lastSeenAt || Date.now(),
      signIns: remoteUser.signIns || 0,
      revokedAt: remoteUser.status === 'revoked' ? Date.now() : null,
    };
    state.users[key] = user;
  }
  user.id = remoteUser.id || user.id;
  user.name = remoteUser.name || user.name;
  user.identifier = user.identifier || key;
  user.role = remoteUser.role || user.role;
  user.status = remoteUser.status || user.status;
  user.signIns = Number(remoteUser.signIns) || user.signIns || 0;
  user.lastSeenAt = remoteUser.lastSeenAt || user.lastSeenAt;
  user.firstSeenAt = remoteUser.firstSeenAt || user.firstSeenAt;
  if (user.status === 'revoked' && !user.revokedAt) user.revokedAt = Date.now();
  if (user.status !== 'revoked') user.revokedAt = null;
  if (owner) state.owner = owner;
  return user;
}

async function appendSheetRows(setup, rows) {
  if (setup.webhookUrl) {
    await webhookCall(setup, { action: 'append', rows });
    return;
  }
  const token = await googleAccessToken(setup.serviceAccount);
  const range = encodeURIComponent(setup.sheetName + '!A:J');
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(setup.spreadsheetId)}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ values: rows }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((data.error && data.error.message) || 'Google Sheets rejected the append.');
  }
}

async function flushAccessSheet() {
  if (sheetSync.busy) return;
  const setup = sheetSetup();
  if (!setup.configured) return;
  sheetSync.busy = true;
  try {
    const state = readAccess();
    const pending = state.events.filter((row) => !row.synced);
    if (pending.length) {
      await appendSheetRows(setup, sheetRows(pending));
      const synced = new Set(pending.map((row) => row.at + '|' + row.key + '|' + row.type));
      state.events.forEach((row) => {
        if (synced.has(row.at + '|' + row.key + '|' + row.type)) row.synced = true;
      });
      writeAccess(state);
    }
    sheetSync.lastAt = Date.now();
    sheetSync.lastError = '';
  } catch (err) {
    sheetSync.lastError = String(err && err.message || err);
    console.error('Sheet sync failed:', sheetSync.lastError);
  } finally {
    sheetSync.busy = false;
  }
}

ipcMain.handle('access:sync-status', () => ({ ok: true, sheet: sheetStatus() }));
ipcMain.handle('access:sync-now', async () => {
  await flushAccessSheet();
  return { ok: true, sheet: sheetStatus() };
});

/* --------------------------------------------------------------- app update */
// A published build lands in <userData>/updates as a complete ARGON.app plus an
// update.json manifest. The running app compares that manifest's version with
// its own; a newer one shows the one-press update button. Applying swaps the
// bundle after the process exits and relaunches into the new build.
function updateFeedDir() {
  return path.join(app.getPath('userData'), 'updates');
}

function readUpdateFeed() {
  const dir = updateFeedDir();
  const manifestPath = path.join(dir, 'update.json');
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const bundleName = manifest.bundle || 'AKRA.app';
    const bundle = path.join(dir, bundleName);
    return {
      manifest,
      bundle,
      present: fs.existsSync(bundle),
    };
  } catch (_) {
    return { manifest: null, bundle: '', present: false };
  }
}

function versionParts(value) {
  return String(value || '0').split(/[.+-]/).slice(0, 3).map((part) => {
    const n = parseInt(part, 10);
    return Number.isFinite(n) ? n : 0;
  });
}

function isNewerVersion(next, current) {
  const a = versionParts(next);
  const b = versionParts(current);
  for (let i = 0; i < 3; i += 1) {
    if ((a[i] || 0) > (b[i] || 0)) return true;
    if ((a[i] || 0) < (b[i] || 0)) return false;
  }
  return false;
}

function installedBundlePath() {
  // <bundle>/Contents/Resources -> <bundle>
  return path.dirname(path.dirname(process.resourcesPath));
}

ipcMain.handle('update:status', () => {
  const version = app.getVersion();
  const feed = readUpdateFeed();
  const nextVersion = feed.manifest ? String(feed.manifest.version || '') : '';
  const pending = !!(feed.present && nextVersion && isNewerVersion(nextVersion, version));
  return {
    ok: true,
    version,
    nextVersion: pending ? nextVersion : null,
    pending,
    notes: feed.manifest ? String(feed.manifest.notes || '') : '',
    publishedAt: feed.manifest ? feed.manifest.publishedAt || null : null,
  };
});

ipcMain.handle('update:apply', () => {
  const feed = readUpdateFeed();
  if (!feed.present) {
    return { ok: false, error: 'No published build is waiting.' };
  }
  const target = installedBundlePath();
  const script = path.join(os.tmpdir(), 'argon-apply-update.sh');
  const body = [
    '#!/bin/sh',
    'set -e',
    'PID="$1"',
    'TARGET="$2"',
    'FEED="$3"',
    'while /bin/kill -0 "$PID" 2>/dev/null; do /bin/sleep 0.4; done',
    '/bin/sleep 0.6',
    '/bin/rm -rf "$TARGET.argon-update"',
    '/usr/bin/ditto "$FEED" "$TARGET.argon-update"',
    '/usr/bin/xattr -dr com.apple.quarantine "$TARGET.argon-update" 2>/dev/null || true',
    '/bin/rm -rf "$TARGET"',
    '/bin/mv "$TARGET.argon-update" "$TARGET"',
    '/usr/bin/codesign --force --deep --sign - "$TARGET" >/dev/null 2>&1 || true',
    '/usr/bin/open "$TARGET"',
  ].join('\n');
  try {
    fs.writeFileSync(script, body + '\n', { mode: 0o755 });
  } catch (err) {
    return { ok: false, error: 'Could not stage the update: ' + err.message };
  }
  try {
    const child = spawn('/bin/sh', [script, String(process.pid), target, feed.bundle], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
  } catch (err) {
    return { ok: false, error: 'Could not start the updater: ' + err.message };
  }
  setTimeout(() => app.exit(0), 400);
  return { ok: true, restarting: true };
});

/* --------------------------------------------------------------- OAuth sign-in
   Real OAuth 2.0 + PKCE through the system browser and a loopback redirect.
   Client IDs/secrets come from <userData>/oauth.json, e.g.
   { "google": { "clientId": "…", "clientSecret": "…" },
     "github": { "clientId": "…", "clientSecret": "…" } }
   Register http://127.0.0.1:45871/callback as the redirect URI. */
const OAUTH_PORT = Number(process.env.ARGON_OAUTH_PORT || 45871);
const OAUTH_REDIRECT = `http://127.0.0.1:${OAUTH_PORT}/callback`;
let oauthInFlight = false;

function oauthConfig() {
  try {
    return JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'oauth.json'), 'utf8'));
  } catch (_) {
    return {};
  }
}

function oauthProviders() {
  const config = oauthConfig();
  return {
    google: {
      label: 'Google',
      clientId: config.google && config.google.clientId,
      clientSecret: config.google && config.google.clientSecret,
      authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      scope: 'openid email profile',
    },
    github: {
      label: 'GitHub',
      clientId: config.github && config.github.clientId,
      clientSecret: config.github && config.github.clientSecret,
      authUrl: 'https://github.com/login/oauth/authorize',
      tokenUrl: 'https://github.com/login/oauth/access_token',
      scope: 'read:user user:email',
    },
    apple: { label: 'Apple', clientId: config.apple && config.apple.clientId },
    x: { label: 'X', clientId: config.x && config.x.clientId },
  };
}

function oauthPkce() {
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

function jsonBody(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
  return { ok: response.ok, status: response.status, data };
}

async function oauthProfile(provider, tokens) {
  if (provider === 'google') {
    const { data } = await fetchJson('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    return { email: data.email, name: data.name || data.given_name || '', sub: data.sub, provider };
  }
  if (provider === 'github') {
    const headers = { Authorization: `Bearer ${tokens.access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'AKRA' };
    const { data } = await fetchJson('https://api.github.com/user', { headers });
    let email = data.email || '';
    if (!email) {
      const emails = await fetchJson('https://api.github.com/user/emails', { headers });
      const list = Array.isArray(emails.data) ? emails.data : [];
      const primary = list.find((row) => row.primary && row.verified) || list.find((row) => row.verified);
      email = primary ? primary.email : '';
    }
    return { email, name: data.name || data.login || '', sub: String(data.id || ''), provider };
  }
  return { email: '', name: '', sub: '', provider };
}

function oauthNotConfigured(provider) {
  return {
    ok: false,
    code: 'not-configured',
    error: `${provider === 'apple' ? 'Apple' : provider === 'x' ? 'X' : provider === 'github' ? 'GitHub' : 'Google'} sign-in is not configured yet. Add its OAuth client ID to oauth.json, then try again. For now, use your email, phone, or @handle.`,
  };
}

ipcMain.handle('auth:oauth-start', async (_event, options) => {
  const provider = String((options && options.provider) || '').toLowerCase();
  const cfg = oauthProviders()[provider];
  if (!cfg) return { ok: false, error: 'Unknown sign-in provider.' };
  if (provider === 'apple' || provider === 'x') return oauthNotConfigured(provider);
  if (!cfg.clientId) return oauthNotConfigured(provider);
  if (oauthInFlight) return { ok: false, error: 'Another sign-in is already open in your browser.' };

  oauthInFlight = true;
  const { verifier, challenge } = oauthPkce();
  const state = crypto.randomBytes(16).toString('hex');

  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    let server = null;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      oauthInFlight = false;
      if (timer) clearTimeout(timer);
      try { if (server) server.close(); } catch (_) {}
      resolve(result);
    };

    server = http.createServer(async (req, res) => {
      const requestUrl = new URL(req.url || '/', OAUTH_REDIRECT);
      if (requestUrl.pathname !== '/callback') {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not found');
        return;
      }
      const reply = (title, message) => {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<style>body{margin:0;height:100vh;display:grid;place-items:center;background:#0c0f0d;color:#f4f2ea;font:15px ui-sans-serif,-apple-system,system-ui;text-align:center}
main{padding:40px}h1{font-size:26px;letter-spacing:-.02em;margin:0 0 10px}p{color:#9aa08f;margin:0}</style></head>
<body><main><h1>${title}</h1><p>${message}</p></main>
<script>setTimeout(function(){window.close()},900)</script></body></html>`);
      };

      if (requestUrl.searchParams.get('error')) {
        reply('Sign-in cancelled', 'You can close this tab and return to AKRA.');
        finish({ ok: false, error: 'The provider reported: ' + (requestUrl.searchParams.get('error_description') || requestUrl.searchParams.get('error') || 'sign-in cancelled') });
        return;
      }
      if (requestUrl.searchParams.get('state') !== state) {
        reply('Sign-in failed', 'The security check did not match. Try again.');
        finish({ ok: false, error: 'The OAuth state did not match. Please try again.' });
        return;
      }
      const code = requestUrl.searchParams.get('code');
      if (!code) {
        reply('Sign-in failed', 'The provider did not return a code.');
        finish({ ok: false, error: 'No authorization code was returned.' });
        return;
      }

      try {
        const form = new URLSearchParams({
          client_id: cfg.clientId,
          code,
          redirect_uri: OAUTH_REDIRECT,
          grant_type: 'authorization_code',
          code_verifier: verifier,
        });
        if (cfg.clientSecret) form.set('client_secret', cfg.clientSecret);
        const token = await fetchJson(cfg.tokenUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body: form.toString(),
        });
        if (!token.ok || !token.data.access_token) {
          const detail = token.data && (token.data.error_description || token.data.error || token.data.raw);
          reply('Sign-in failed', 'AKRA could not finish the exchange. You can close this tab.');
          finish({ ok: false, error: detail ? String(detail) : 'Token exchange failed.' });
          return;
        }
        const profile = await oauthProfile(provider, token.data);
        reply('You are signed in', 'Return to AKRA — this tab will close on its own.');
        finish({ ok: true, profile });
      } catch (err) {
        reply('Sign-in failed', 'AKRA could not reach the provider. You can close this tab.');
        finish({ ok: false, error: String(err && err.message || err) });
      }
    });

    server.once('error', (err) => {
      finish({ ok: false, error: err.code === 'EADDRINUSE'
        ? `Port ${OAUTH_PORT} is busy. Close the other sign-in and try again.`
        : 'Could not open the sign-in listener: ' + err.message });
    });

    server.listen(OAUTH_PORT, '127.0.0.1', async () => {
      const authUrl = new URL(cfg.authUrl);
      authUrl.searchParams.set('client_id', cfg.clientId);
      authUrl.searchParams.set('redirect_uri', OAUTH_REDIRECT);
      authUrl.searchParams.set('response_type', 'code');
      authUrl.searchParams.set('scope', cfg.scope);
      authUrl.searchParams.set('state', state);
      authUrl.searchParams.set('code_challenge', challenge);
      authUrl.searchParams.set('code_challenge_method', 'S256');
      if (provider === 'google') {
        authUrl.searchParams.set('access_type', 'online');
        authUrl.searchParams.set('prompt', 'select_account');
      }
      try {
        await shell.openExternal(authUrl.toString());
      } catch (err) {
        finish({ ok: false, error: 'Could not open your browser: ' + err.message });
      }
    });

    timer = setTimeout(() => finish({ ok: false, error: 'Sign-in timed out. Try again.' }), 180000);
  });
});

ipcMain.handle('auth:oauth-status', () => {
  const providers = oauthProviders();
  return {
    google: !!providers.google.clientId,
    github: !!providers.github.clientId,
    apple: !!providers.apple.clientId,
    x: !!providers.x.clientId,
    redirect: OAUTH_REDIRECT,
    configPath: path.join(app.getPath('userData'), 'oauth.json'),
  };
});

ipcMain.handle('get-system-stats', async () => {
  const [batteryRaw, gpuRaw, memoryRaw] = await Promise.all([
    run('/usr/bin/pmset', ['-g', 'batt']),
    run('/usr/sbin/ioreg', ['-r', '-d', '1', '-c', 'IOAccelerator', '-w', '0']),
    run('/usr/bin/vm_stat', []),
  ]);

  const cpus = os.cpus();
  return {
    at: Date.now(),
    cpu: {
      percent: readCpuPercent(),
      model: cpus.length ? cpus[0].model.trim() : 'Unknown CPU',
      cores: cpus.length,
      load: Number(os.loadavg()[0].toFixed(2)),
    },
    memory: readMemory(memoryRaw),
    gpu: readGpu(gpuRaw),
    battery: readBattery(batteryRaw),
    uptimeSeconds: Math.round(os.uptime()),
  };
});

// Single instance lock: re-focus the existing window instead of starting a second one.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      await startTypingBarServer();
    } catch (err) {
      console.error('Failed to start typing bar server:', err);
    }

    await migrateLegacyOrbitDir();

    // Copy file:// board state into the new HTTP origin before the board loads.
    legacyStorage = await readLegacyLocalStorage();

    // Allow microphone / camera permission requests (typing bar voice features).
    const ses = session.fromPartition('persist:argon');
    ses.setPermissionRequestHandler((webContents, permission, callback) => {
      if (permission === 'microphone' || permission === 'camera' || permission === 'notifications') {
        callback(true);
      } else {
        callback(false);
      }
    });

    mainWindow = createWindow();

    // Local MCP endpoint for ARGON: board, host Mac, virtual devices simulators and wallet.
    try {
      await startArgonMcpServer();
    } catch (err) {
      console.error('Failed to start the AKRA MCP server:', err);
    }

    // Attach to the local ARGON app, starting its checkout if needed. Once it
    // answers, give its bots the board/Mac/VM/wallet tools.
    startARGON()
      .then((status) => {
        if (!status || status.state !== 'ready') return;
        ensureBoardMcpRegistration();
      })
      .catch((err) => {
        console.error('Failed to start AKRA:', err);
        setARGONStatus('failed', err.message);
      });

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (tbServer) tbServer.close();
});
