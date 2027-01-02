/* Minimal compatibility layer so the existing Node service code can run under
   plain Node in the AKRA sidecar. It provides no Chromium windows: Swift owns
   all native windows and forwards IPC to the sidecar RPC server below. */
'use strict';

const path = require('path');
const os = require('os');
const fs = require('fs');
const http = require('http');
const { EventEmitter } = require('events');
const { spawn } = require('child_process');

const ROOT = process.env.AKRA_APP_DIR || path.resolve(__dirname, '..');
process.resourcesPath = process.env.AKRA_RESOURCES_PATH || ROOT;

const APP_DATA = path.join(os.homedir(), 'Library', 'Application Support');
const USER_DATA = process.env.AKRA_USER_DATA || path.join(APP_DATA, 'ARGON');
try { fs.mkdirSync(USER_DATA, { recursive: true }); } catch (_) {}

const eventClients = new Set();
function publishEvent(channel, payload) {
  const line = 'data: ' + JSON.stringify({ channel, payload }) + '\n\n';
  for (const res of eventClients) {
    try { res.write(line); } catch (_) {}
  }
}

const handlers = new Map();
const listeners = new Map();
const windows = [];

class WebContents extends EventEmitter {
  constructor(win) {
    super();
    this.win = win;
    this.session = session;
    this.id = Math.floor(Math.random() * 1e6);
  }
  send(channel, ...args) { publishEvent(channel, args.length > 1 ? args : args[0]); }
  setWindowOpenHandler() {}
  setZoomFactor() {}
  getZoomFactor() { return 1; }
  setAudioMuted() {}
  reload() {}
  reloadIgnoringCache() {}
  openDevTools() {}
  closeDevTools() {}
  isDevToolsOpened() { return false; }
  executeJavaScript() { return Promise.resolve(null); }
  getURL() { return this.win && this.win.url ? this.win.url : ''; }
  getTitle() { return 'AKRA'; }
  isDestroyed() { return false; }
  setWindowOpenHandler() {}
  on() { return this; }
  once() { return this; }
}

class BrowserWindow extends EventEmitter {
  constructor(options) {
    super();
    this.options = options || {};
    this.url = '';
    this.bounds = { x: this.options.x || 0, y: this.options.y || 0, width: this.options.width || 1200, height: this.options.height || 800 };
    this.webContents = new WebContents(this);
    this.visible = false;
    windows.push(this);
    setTimeout(() => { try { this.emit('ready-to-show'); } catch (_) {} }, 30);
  }
  static getAllWindows() { return windows.filter((w) => !w.destroyed); }
  static getFocusedWindow() { return windows.find((w) => w.visible) || null; }
  static fromWebContents() { return null; }
  loadURL(url) { this.url = String(url || ''); setTimeout(() => { try { this.emit('ready-to-show'); } catch (_) {} }, 30); return Promise.resolve(); }
  loadFile(file) { this.url = 'file://' + file; return Promise.resolve(); }
  isDestroyed() { return !!this.destroyed; }
  destroy() { this.destroyed = true; try { this.emit('closed'); } catch (_) {} }
  close() { this.destroy(); }
  show() { this.visible = true; try { this.emit('show'); } catch (_) {} }
  showInactive() { this.show(); }
  hide() { this.visible = false; }
  focus() {}
  blur() {}
  isVisible() { return this.visible; }
  isMinimized() { return false; }
  isMaximized() { return false; }
  isFullScreen() { return false; }
  restore() {}
  minimize() {}
  maximize() {}
  center() {}
  moveTop() {}
  setAlwaysOnTop() {}
  setIgnoreMouseEvents() {}
  setBounds(b) { if (b) this.bounds = Object.assign(this.bounds, b); }
  getBounds() { return this.bounds; }
  setSize(w, h) { this.bounds.width = w; this.bounds.height = h; }
  setPosition(x, y) { this.bounds.x = x; this.bounds.y = y; }
  setResizable() {}
  setMovable() {}
  setHasShadow() {}
  setOpacity() {}
  setBackgroundColor() {}
  setTitle() {}
  setRepresentedFilename() {}
  setDocumentEdited() {}
  setWindowButtonVisibility() {}
  setVisibleOnAllWorkspaces() {}
  setContentProtection() {}
  setIgnoreMouseEvents() {}
  setFullScreen() {}
  setSimpleFullScreen() {}
  setSheet() {}
  setParentWindow() {}
  getMediaSourceId() { return ''; }
  capturePage() { return Promise.resolve({ toPNG: () => Buffer.alloc(0), getSize: () => ({ width: 0, height: 0 }) }); }
  webContentsSend(channel, ...args) { this.webContents.send(channel, ...args); }
  setMenu() {}
}
BrowserWindow.prototype.setAlwaysOnTop = function () {};

const app = new EventEmitter();
app.whenReady = () => Promise.resolve();
app.isPackaged = process.env.AKRA_PACKAGED === '1';
app.name = 'AKRA';
app.getPath = (name) => {
  if (name === 'userData') return USER_DATA;
  if (name === 'appData') return APP_DATA;
  if (name === 'home') return os.homedir();
  if (name === 'temp') return os.tmpdir();
  if (name === 'exe') return process.execPath;
  if (name === 'logs') return path.join(USER_DATA, 'logs');
  return USER_DATA;
};
app.setPath = () => {};
app.getAppPath = () => ROOT;
app.getVersion = () => {
  if (process.env.AKRA_VERSION) return process.env.AKRA_VERSION;
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || '1.2.30'; } catch (_) { return '1.2.30'; }
};
app.getName = () => 'AKRA';
app.setName = () => {};
app.setActivationPolicy = () => {};
app.setLoginItemSettings = () => {};
app.getLoginItemSettings = () => ({ openAtLogin: false });
app.commandLine = { appendSwitch() {}, appendArgument() {} };
app.requestSingleInstanceLock = () => true;
app.releaseSingleInstanceLock = () => {};
app.dock = { show() {}, hide() {}, setIcon() {}, setBadge() {} };
app.focus = () => {};
app.show = () => {};
app.hide = () => {};
app.quit = () => { try { app.emit('before-quit'); app.emit('will-quit'); } catch (_) {} };
app.exit = (code) => { try { app.emit('before-quit'); app.emit('will-quit'); } catch (_) {} process.exit(code || 0); };
app.relaunch = () => {};
app.isDefaultProtocolClient = () => false;
app.setAsDefaultProtocolClient = () => true;
app.getGPUFeatureStatus = () => ({});
app.getLocale = () => 'en-US';
app.getSystemLocale = () => 'en-US';
app.getAppMetrics = () => [];
app.whenReady().then(() => { try { app.emit('ready'); } catch (_) {} });

const session = new EventEmitter();
session.defaultSession = {
  webRequest: { onHeadersReceived() {}, onBeforeRequest() {}, onBeforeSendHeaders() {} },
  setPermissionRequestHandler() {},
  setPermissionCheckHandler() {},
  setDisplayMediaRequestHandler() {},
  setDevicePermissionHandler() {},
  setUSBProtectedClassesHandler() {},
  clearCache() { return Promise.resolve(); },
  clearStorageData() { return Promise.resolve(); },
  cookies: { get() { return Promise.resolve([]); }, set() { return Promise.resolve(); }, remove() { return Promise.resolve(); }, flushStore() { return Promise.resolve(); } },
  protocol: { handle() {}, registerFileProtocol() {}, registerStreamProtocol() {} },
  resolveProxy() { return Promise.resolve('DIRECT'); },
  setSpellCheckerEnabled() {},
  setProxy() { return Promise.resolve(); },
  fromPartition() { return session.defaultSession; },
  getAllCookies() { return Promise.resolve([]); },
};
session.fromPartition = () => session.defaultSession;
session.defaultSession.webRequest.onHeadersReceived = () => {};
for (const m of ['on', 'once', 'off', 'removeListener', 'removeAllListeners', 'emit']) session.defaultSession[m] = (...a) => session[m](...a);

const ipcMain = new EventEmitter();
ipcMain.handle = (channel, fn) => { handlers.set(channel, fn); };
ipcMain.handleOnce = (channel, fn) => { handlers.set(channel, fn); };
ipcMain.removeHandler = (channel) => { handlers.delete(channel); };
ipcMain.on = (channel, fn) => { if (!listeners.has(channel)) listeners.set(channel, []); listeners.get(channel).push(fn); return ipcMain; };
ipcMain.once = ipcMain.on;
ipcMain.removeAllListeners = (channel) => { if (channel) listeners.delete(channel); return ipcMain; };
ipcMain._handlers = handlers;
ipcMain._listeners = listeners;

const dialog = {
  showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
  showOpenDialogSync: () => undefined,
  showSaveDialog: async () => ({ canceled: true, filePath: undefined }),
  showSaveDialogSync: () => undefined,
  showMessageBox: async () => ({ response: 0, checkboxChecked: false }),
  showMessageBoxSync: () => 0,
  showErrorBox: () => {},
};

const shell = {
  openExternal: async (url) => { try { spawn('open', [String(url)], { detached: true, stdio: 'ignore' }).unref(); } catch (_) {} return ''; },
  openPath: async (p) => { try { spawn('open', [String(p)], { detached: true, stdio: 'ignore' }).unref(); } catch (_) {} return ''; },
  showItemInFolder: (p) => { try { spawn('open', ['-R', String(p)], { detached: true, stdio: 'ignore' }).unref(); } catch (_) {} },
  trashItem: async () => {},
  beep: () => {},
};

let clipboardText = '';
const clipboard = {
  readText: () => clipboardText,
  writeText: (text) => { clipboardText = String(text || ''); },
  readHTML: () => '',
  writeHTML: () => {},
  readImage: () => ({ isEmpty: () => true, toPNG: () => Buffer.alloc(0), getSize: () => ({ width: 0, height: 0 }) }),
  writeImage: () => {},
  clear: () => { clipboardText = ''; },
  availableFormats: () => [],
};

const nativeImage = {
  createFromPath: () => ({ isEmpty: () => false, resize: () => nativeImage.createEmpty(), toPNG: () => Buffer.alloc(0), getSize: () => ({ width: 32, height: 32 }), setTemplateImage: () => {} }),
  createEmpty: () => ({ isEmpty: () => true, resize() { return this; }, toPNG: () => Buffer.alloc(0), getSize: () => ({ width: 0, height: 0 }), setTemplateImage: () => {} }),
  createFromBuffer: () => nativeImage.createEmpty(),
  createFromDataURL: () => nativeImage.createEmpty(),
};

class Tray extends EventEmitter {
  constructor() { super(); this.menu = null; }
  setToolTip() {}
  setTitle() {}
  setImage() {}
  setContextMenu(menu) { this.menu = menu; }
  setPressedImage() {}
  setTemplateImage() {}
  setIgnoreDoubleClickEvents() {}
  destroy() {}
  popUpContextMenu() {}
  getBounds() { return { x: 0, y: 0, width: 24, height: 24 }; }
  getIgnoreDoubleClickEvents() { return false; }
}

const Menu = {
  buildFromTemplate: (template) => ({ items: template || [] }),
  setApplicationMenu: () => {},
  getApplicationMenu: () => null,
  sendActionToFirstResponder: () => {},
};

const globalShortcut = {
  register: () => true,
  registerAll: () => {},
  unregister: () => {},
  unregisterAll: () => {},
  isRegistered: () => false,
};

const safeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (str) => Buffer.from('v1:' + String(str), 'utf8'),
  decryptString: (buf) => {
    const text = Buffer.isBuffer(buf) ? buf.toString('utf8') : String(buf || '');
    return text.startsWith('v1:') ? text.slice(3) : text;
  },
  getSelectedStorageBackend: () => 'keychain',
};

const systemPreferences = {
  isTrustedAccessibilityClient: () => false,
  getMediaAccessStatus: () => 'not-determined',
  askForMediaAccess: async () => false,
  getUserDefault: () => undefined,
  setUserDefault: () => {},
  isDarkMode: () => false,
};

const screen = {
  getPrimaryDisplay: () => ({ bounds: { x: 0, y: 0, width: 1728, height: 1117 }, workArea: { x: 0, y: 0, width: 1728, height: 1117 }, scaleFactor: 2 }),
  getAllDisplays: () => [{ bounds: { x: 0, y: 0, width: 1728, height: 1117 }, workArea: { x: 0, y: 0, width: 1728, height: 1117 }, scaleFactor: 2 }],
  getDisplayMatching: () => screen.getPrimaryDisplay(),
  getCursorScreenPoint: () => ({ x: 0, y: 0 }),
  on() {}, removeListener() {},
};

const powerMonitor = new EventEmitter();
const desktopCapturer = { getSources: async () => [] };
const utilityProcess = {
  fork(modulePath, args, options) {
    const env = Object.assign({}, process.env, (options && options.env) || {});
    const preload = path.join(__dirname, 'omb-parent-port.js');
    env.NODE_OPTIONS = (env.NODE_OPTIONS ? env.NODE_OPTIONS + ' ' : '') + '--require ' + JSON.stringify(preload);
    const child = spawn(process.execPath, [modulePath].concat(args || []), {
      cwd: options && options.cwd ? options.cwd : ROOT,
      env,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    child.postMessage = (msg) => { try { child.send(msg); } catch (_) {} };
    return child;
  },
};
const contextBridge = { exposeInMainWorld() {} };
const webUtils = { getPathForFile: () => '' };
const crashReporter = { start() {} };
const inAppPurchase = {};
const net = { request: () => ({ on() {}, end() {} }), fetch: async () => ({ ok: false, status: 0 }) };
const protocol = { handle() {}, registerSchemesAsPrivileged() {} };
const webContents = { getAllWebContents: () => windows.map((w) => w.webContents) };

module.exports = {
  app, BrowserWindow, session, ipcMain, dialog, shell, clipboard, Menu, Tray, nativeImage,
  systemPreferences, safeStorage, globalShortcut, screen, powerMonitor, desktopCapturer,
  utilityProcess, contextBridge, webUtils, crashReporter, inAppPurchase, net, protocol, webContents,
  _publishEvent: publishEvent,
};

/* RPC + event bridge for the Swift shell. The sidecar listens only on loopback. */
function startRpcServer(portInput) {
  const port = Number(portInput || process.env.AKRA_HOST_PORT) || 54323;
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(': connected\n\n');
      eventClients.add(res);
      req.on('close', () => eventClients.delete(res));
      return;
    }
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, pid: process.pid, handlers: handlers.size }));
      return;
    }
    if (req.method !== 'POST' || req.url !== '/rpc') {
      res.writeHead(404); res.end('not found'); return;
    }
    let body = '';
    req.on('data', (chunk) => { body += chunk; if (body.length > 50 * 1024 * 1024) req.destroy(); });
    req.on('end', async () => {
      let payload = {};
      try { payload = JSON.parse(body || '{}'); } catch (_) {}
      const channel = String(payload.channel || '');
      const args = Array.isArray(payload.args) ? payload.args : [];
      try {
        if (handlers.has(channel)) {
          const result = await handlers.get(channel)({ sender: null, senderFrame: null, reply: () => {} }, ...args);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, result: result === undefined ? null : result }));
          return;
        }
        const local = listeners.get(channel) || [];
        for (const fn of local) fn({ sender: null, reply: () => {} }, ...args);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, result: null }));
      } catch (error) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: String((error && error.message) || error) }));
      }
    });
  });
  server.listen(port, '127.0.0.1', () => console.log('[akra-host] rpc on http://127.0.0.1:' + port));
  server.on('error', (error) => console.error('[akra-host] rpc error:', error.message));
  return server;
}

module.exports.startRpcServer = startRpcServer;
