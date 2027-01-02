/* Node service host main logic copied from the old Electron main process.
   Runs under plain Node; electron calls go through native/electron-compat.js. */
const ROOT = process.env.AKRA_APP_DIR || require('path').resolve(__dirname, '..');
const { app, BrowserWindow, session, ipcMain, dialog, shell, clipboard, Menu, Tray, nativeImage, systemPreferences, safeStorage, globalShortcut, screen, powerMonitor, desktopCapturer, utilityProcess } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { execFile, execFileSync, spawn } = require('child_process');
const https = require('https');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
let autoUpdater = null;

// Electron pops a modal "A JavaScript error occurred in the main process" box for
// any uncaught error or rejected promise, which looks like a crash on launch and on
// quit. Write the error to the user data folder instead, and keep the app running.
function logMainProcessError(kind, error) {
  const text = error && error.stack ? error.stack : String(error);
  try {
    fs.appendFileSync(
      path.join(app.getPath('userData'), 'akra-errors.log'),
      `[${new Date().toISOString()}] ${kind}: ${text}\n`
    );
  } catch (_) {}
  console.error(`[${kind}]`, error);
}
process.on('uncaughtException', (error) => logMainProcessError('uncaughtException', error));
process.on('unhandledRejection', (reason) => logMainProcessError('unhandledRejection', reason));

// ============================================================
// ENV LOADING
// Loads a .env from resources, userData (recommended) or app dir.
// Never bundle the service role key into a distributed build.
// ============================================================
function loadEnvFile() {
  const candidates = [
    path.join(process.resourcesPath || '', '.env'),
    path.join(app.getPath('userData'), '.env'),
    path.join(app.getAppPath(), '.env'),
  ];
  for (const file of candidates) {
    try {
      if (!file || !fs.existsSync(file)) continue;
      const text = fs.readFileSync(file, 'utf8');
      for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eq = line.indexOf('=');
        if (eq === -1) continue;
        const key = line.slice(0, eq).trim();
        let value = line.slice(eq + 1).trim();
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
          value = value.slice(1, -1);
        }
        if (key && process.env[key] === undefined) process.env[key] = value;
      }
      console.log(`Loaded environment from ${file}`);
    } catch (error) {
      console.warn(`Could not read ${file}: ${error.message}`);
    }
  }
}

// Point userData at the stable ARGON folder BEFORE loading .env so a
// ~/Library/Application Support/ARGON/.env is found in packaged builds.
try {
  app.setPath('userData', path.join(app.getPath('appData'), 'ARGON'));
} catch (_) {}

// Name the app AKRA in dev launches too, so the menu bar and About panel do
// not show Electron.
try {
  app.setName('AKRA');
} catch (_) {}

loadEnvFile();

const freeLlmApi = require('../services/freellmapi');
try {
  freeLlmApi.init({
    appPath: app.getAppPath(),
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appDataDir: app.getPath('appData'),
    userDataDir: app.getPath('userData'),
    preferredPort: 31415,
  });
} catch (error) {
  console.warn('FreeLLMAPI init failed:', error.message);
}

const { supabaseService, syncEngine } = require('../services/supabase');
const { vaultService } = require('../services/vault');

// Embedded ComfyUI: vendored upstream source, run like FreeLLMAPI — started
// hidden at launch on loopback, with its Python runtime self-installed once.
const comfyuiService = require('../services/comfyui');
try {
  comfyuiService.init({
    appPath: app.getAppPath(),
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    userDataDir: app.getPath('userData'),
  });
} catch (error) {
  console.warn('ComfyUI init failed:', error.message);
}

// Embedded OpenWhispr: vendored Control Panel client served on loopback, started
// hidden at launch like FreeLLMAPI and shown in its own ARGON rail tab.
const openwhisprService = require('../services/openwhispr');
const ombUi = require('../services/omb-ui');
const { registerOpenWhisprIpc, handleIpc: owHandleIpc } = require('../services/openwhispr-ipc');
try {
  openwhisprService.init({
    appPath: app.getAppPath(),
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    preferredPort: 5184,
  });
  registerOpenWhisprIpc();
} catch (error) {
  console.warn('OpenWhispr init failed:', error.message);
}

const { processManager } = require('../services/process-manager');
const notchProviders = require('../services/notch-providers');
const { startMcpServer, startMcpHttpServer } = require('../mcp-server');

const isDev = process.env.NODE_ENV === 'development';

// Security: enable fuses
try {
  const { fuses } = require('@electron/fuses');
  if (fuses) {
    // Fuses would be set at build time via electron-builder
    // This is just documentation of what we want:
    // fuses.runAsNode: false
    // fuses.enableCookieEncryption: true
    // fuses.enableNodeOptionsEnvironmentVariable: false
    // fuses.enableNodeCliInspectArguments: false
    // fuses.enableEmbeddedAsarIntegrityValidation: true
    // fuses.enableOnlyLoadAppFromAsar: true
    // fuses.enableLoadLocalResources: false
  }
} catch (_) {}

// SharedArrayBuffer for UXDuck simulator
try {
  app.commandLine.appendSwitch('enable-features', 'SharedArrayBuffer');
  app.commandLine.appendSwitch('enable-blink-features', 'SharedArrayBuffer');
} catch (_) {}

// Paths
const TB_FIXED_PORT = 54321;
const CALLBACK_PORT = 45871;
const typingBarDir = app.isPackaged
  ? path.join(process.resourcesPath, 'resources', 'typing-bar')
  : path.join(ROOT, 'resources', 'typing-bar');
const rendererDir = path.join(ROOT, 'renderer');
const assetsDir = path.join(ROOT, 'assets');

// Windows
let mainWindow = null;
let notchWindow = null;
let notchTasks = [];
let notchSize = { w: 300, h: 46 };
let notchSettingsWindow = null;
let notchHideTimer = null;
let updateTimer = null;
let isQuitting = false;
const NOTCH_EDGES = ['top', 'bottom', 'left', 'right'];
let tbServer = null;
let tbPort = null;
let callbackServer = null;
let mcpServer = null;
let tray = null;
let appIcon = null;

// Global state
let boardSeq = 0;
const boardPending = new Map();

// ============================================================
// BOARD RPC
// ============================================================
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

// ============================================================
// NATIVE PROMPT DIALOG (synchronous for renderer callers)
// ============================================================
let dialogPromptSeq = 0;
const promptPending = new Map();

ipcMain.on('dialog:prompt-sync', (event, opts = {}) => {
  const requestId = ++dialogPromptSeq;
  const parent = BrowserWindow.getFocusedWindow() || mainWindow;
  const message = typeof opts.message === 'string' ? opts.message.slice(0, 400) : '';
  const defaultValue = typeof opts.defaultValue === 'string' ? opts.defaultValue.slice(0, 400) : '';
  const win = new BrowserWindow({
    width: 460,
    height: 224,
    parent: parent && !parent.isDestroyed() ? parent : undefined,
    modal: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    show: false,
    title: 'AKRA',
    backgroundColor: '#17171b',
    webPreferences: {
      preload: path.join(ROOT, 'preload.bundle.js'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  if (typeof win.setMenuBarVisibility === 'function') win.setMenuBarVisibility(false);

  let settled = false;
  const finish = (value) => {
    if (settled) return;
    settled = true;
    promptPending.delete(requestId);
    try { event.returnValue = value == null ? null : String(value); } catch (_) {}
    try { if (!win.isDestroyed()) win.close(); } catch (_) {}
  };
  promptPending.set(requestId, finish);

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    :root{color-scheme:dark}
    *{box-sizing:border-box}
    html,body{height:100%;margin:0}
    body{background:#17171b;color:#f4f4f6;font:13px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text","Helvetica Neue",sans-serif;display:flex;align-items:center;justify-content:center;padding:16px}
    .wrap{width:100%;display:flex;flex-direction:column;gap:10px}
    label{font-size:13px;font-weight:500;color:#e8e8ec;white-space:pre-wrap;overflow-wrap:anywhere}
    input{width:100%;height:34px;padding:0 10px;border-radius:8px;border:1px solid #3a3a42;background:#232329;color:#fff;font:inherit;outline:none}
    input:focus{border-color:#8fa7ff;box-shadow:0 0 0 3px rgba(143,167,255,.25)}
    .row{display:flex;justify-content:flex-end;gap:8px;margin-top:2px}
    button{height:30px;padding:0 14px;border-radius:8px;border:1px solid #3a3a42;background:#2a2a31;color:#f4f4f6;font:inherit;font-weight:500;cursor:pointer}
    button:hover{background:#34343d}
    button.primary{background:#f4f4f6;color:#17171b;border-color:#f4f4f6}
    button.primary:hover{background:#ffffff}
  </style></head><body>
    <div class="wrap">
      <label id="label"></label>
      <input id="field" type="text" autocomplete="off" spellcheck="false">
      <div class="row">
        <button id="cancel" type="button">Cancel</button>
        <button id="ok" class="primary" type="button">OK</button>
      </div>
    </div>
    <script>
      const requestId = ${JSON.stringify(requestId)};
      const message = ${JSON.stringify(message)};
      const defaultValue = ${JSON.stringify(defaultValue)};
      const field = document.getElementById('field');
      document.getElementById('label').textContent = message || 'Enter a value';
      field.value = defaultValue;
      field.focus();
      field.select();
      function submit(value) {
        if (window.promptDialog) window.promptDialog.submit({ requestId, value });
      }
      document.getElementById('ok').addEventListener('click', () => submit(field.value));
      document.getElementById('cancel').addEventListener('click', () => submit(null));
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); submit(field.value); }
        else if (e.key === 'Escape') { e.preventDefault(); submit(null); }
      });
    <\/script>
  </body></html>`;

  win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => finish(null));
  win.once('ready-to-show', () => {
    if (settled) return;
    try { win.show(); win.focus(); } catch (_) {}
  });
  win.on('closed', () => finish(null));
});

ipcMain.on('dialog:prompt-result', (_event, payload) => {
  if (!payload || typeof payload.requestId !== 'number') return;
  const finish = promptPending.get(payload.requestId);
  if (finish) finish(payload.value);
});

// ============================================================
// VAULT IPC
// ============================================================
ipcMain.handle('vault:get', async (_event, key, options = {}) => {
  return vaultService.get(key, options);
});

ipcMain.handle('vault:set', async (_event, key, value, options = {}) => {
  return vaultService.set(key, value, options);
});

ipcMain.handle('vault:delete', async (_event, key) => {
  return vaultService.delete(key);
});

ipcMain.handle('vault:list', async (_event, prefix) => {
  return vaultService.list(prefix);
});

ipcMain.handle('vault:unlock', async () => {
  return vaultService.unlock();
});

ipcMain.handle('vault:lock', async () => {
  vaultService.lock();
  return { success: true };
});

ipcMain.handle('vault:rotate-mcp-token', async () => {
  return vaultService.rotateMcpToken();
});

ipcMain.handle('vault:get-config', async () => {
  return { backend: vaultService.getBackend() };
});

ipcMain.handle('vault:set-config', async (_event, config) => {
  return vaultService.setConfig(config);
});

ipcMain.handle('vault:migrate-to-infisical', async (_event, config) => {
  return vaultService.migrateToInfisical(config);
});

ipcMain.handle('vault:migrate-to-local', async () => {
  return vaultService.migrateToLocal();
});

// ============================================================
// SUPABASE IPC
// ============================================================
ipcMain.handle('supabase:sign-in-oauth', async (_event, provider) => {
  return supabaseService.signInWithOAuth(provider);
});

ipcMain.handle('supabase:sign-in-local', async (_event, identifier) => {
  return supabaseService.signInLocal(identifier);
});

ipcMain.handle('supabase:sign-out', async () => {
  return supabaseService.signOut();
});

ipcMain.handle('supabase:upload-board', async (_event, boardId, ciphertext, nonce, version, vectorClock, changeSummary) => {
  return supabaseService.uploadBoard(boardId, ciphertext, nonce, version, vectorClock, changeSummary);
});

ipcMain.handle('supabase:download-board', async (_event, boardId) => {
  return supabaseService.downloadBoard(boardId);
});

ipcMain.handle('supabase:list-boards', async () => {
  return supabaseService.listBoards();
});

ipcMain.handle('supabase:delete-board', async (_event, boardId) => {
  return supabaseService.deleteBoard(boardId);
});

ipcMain.handle('supabase:create-share', async (_event, boardId, options) => {
  return supabaseService.createShare(boardId, options);
});

ipcMain.handle('supabase:list-shares', async (_event, boardId) => {
  return supabaseService.listShares(boardId);
});

ipcMain.handle('supabase:revoke-share', async (_event, shareId) => {
  return supabaseService.revokeShare(shareId);
});

ipcMain.handle('supabase:get-subscription', async () => {
  return supabaseService.getSubscription();
});

ipcMain.handle('supabase:register-device', async (_event, deviceInfo) => {
  return supabaseService.registerDevice(deviceInfo);
});

ipcMain.handle('supabase:list-devices', async () => {
  return supabaseService.listDevices();
});

ipcMain.handle('supabase:revoke-device', async (_event, deviceId) => {
  return supabaseService.revokeDevice(deviceId);
});

ipcMain.handle('supabase:get-audit-log', async (_event, limit) => {
  return supabaseService.getAuditLog(limit);
});

ipcMain.handle('supabase:upload-asset', async (_event, boardId, filePath, metadata) => {
  return supabaseService.uploadAsset(boardId, filePath, metadata);
});

ipcMain.handle('supabase:download-asset', async (_event, assetId, destPath) => {
  return supabaseService.downloadAsset(assetId, destPath);
});

// ============================================================
// AGENT PERMISSIONS IPC
// ============================================================
ipcMain.handle('agent-permissions:get', async () => {
  // Import dynamically to avoid circular deps
  const { agentPermissions } = require('../services/agent-permissions');
  return agentPermissions.getPermissions();
});

ipcMain.handle('agent-permissions:set-tool', async (_event, tool, enabled) => {
  const { agentPermissions } = require('../services/agent-permissions');
  agentPermissions.setToolEnabled(tool, enabled);
  return { success: true };
});

ipcMain.handle('agent-permissions:set-approval-mode', async (_event, mode) => {
  const { agentPermissions } = require('../services/agent-permissions');
  agentPermissions.setApprovalMode(mode);
  return { success: true };
});

ipcMain.handle('agent-permissions:request-approval', async (_event, action, tool, details) => {
  const { agentPermissions } = require('../services/agent-permissions');
  return agentPermissions.requestApproval(action, tool, details);
});

ipcMain.handle('agent-permissions:respond-approval', async (_event, requestId, approved) => {
  const { agentPermissions } = require('../services/agent-permissions');
  agentPermissions.respondApproval(requestId, approved);
  return { success: true };
});

// ============================================================
// PLAN GATING IPC
// ============================================================
ipcMain.handle('plan:check', async (_event, feature) => {
  const { requirePlan, checkLimit, getUpgradeMessage } = require('../services/agent-permissions');
  // Get user's plan from profile
  const profile = supabaseService.getCurrentUser()?.profile || { plan: 'free' };
  const allowed = requirePlan(profile.plan || 'free', feature);
  const limit = checkLimit(profile.plan || 'free', feature, 0);
  return { allowed, limit, message: getUpgradeMessage(feature) };
});

ipcMain.handle('plan:get-limits', async () => {
  const profile = supabaseService.getCurrentUser()?.profile || { plan: 'free' };
  const { getPlanLimits } = require('../services/agent-permissions');
  return getPlanLimits(profile.plan || 'free');
});

// ============================================================
// SOUNDS IPC
// ============================================================
ipcMain.handle('sounds:play', async (_event, name, options) => {
  // Played in renderer via soundAPI
  return { success: true };
});

ipcMain.handle('sounds:set-volumes', async (_event, interfaceVol, signatureVol) => {
  // Handled in renderer
  return { success: true };
});

// ============================================================
// THEME IPC
// ============================================================
ipcMain.handle('theme:set', async (_event, theme) => {
  // Handled in renderer
  return { success: true };
});

ipcMain.handle('theme:set-canvas-bg', async (_event, bg) => {
  return { success: true };
});

// ============================================================
// WINDOW MANAGEMENT
// ============================================================
// Open the board centred in the work area at a normal size. macOS Stage
// Manager scales inactive windows to thumbnails, so a window that is shown
// without taking focus can look tiny; the default bounds stay at least
// 1200x800 whenever the display has room for that.
function mainWindowBounds() {
  const area = screen.getPrimaryDisplay().workArea;
  const width = Math.min(1400, Math.max(600, area.width - 64));
  const height = Math.min(900, Math.max(500, area.height - 64));
  return {
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
    width,
    height,
  };
}

// Show the board and make AKRA the active app so Stage Manager brings the
// board forward as a full-size window instead of leaving it as a thumbnail.
function revealMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.show();
  // A brief floating level pulls the window out of a Stage Manager thumbnail
  // and onto the current stage, then the level is cleared again.
  try { mainWindow.setAlwaysOnTop(true, 'floating'); } catch (_) {}
  try { app.focus({ steal: true }); } catch (_) {}
  try { mainWindow.focus(); mainWindow.moveTop(); } catch (_) {}
  setTimeout(() => {
    try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setAlwaysOnTop(false); } catch (_) {}
  }, 1500);
}

function createMainWindow() {
  // App icon
  const iconPath = path.join(assetsDir, 'AppIcon.png');
  appIcon = nativeImage.createFromPath(iconPath);

  mainWindow = new BrowserWindow({
    ...mainWindowBounds(),
    minWidth: 1000,
    minHeight: 700,
    resizable: true,
    title: 'AKRA',
    icon: appIcon,
    show: false,
    backgroundColor: '#f2ede3',
    titleBarStyle: 'hiddenInset',
    acceptFirstMouse: true,
    webPreferences: {
      preload: path.join(ROOT, 'preload.bundle.js'),
      contextIsolation: true,
      sandbox: true, // Enable sandbox for renderer
      webSecurity: true,
      allowRunningInsecureContent: false,
      experimentalFeatures: false,
      spellcheck: true,
    },
    trafficLightPosition: { x: 16, y: 16 },
    vibrancy: 'under-window',
    visualEffectState: 'active',
  });

  // Security: prevent navigation
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('http://localhost:') && !url.startsWith('http://127.0.0.1:')) {
      e.preventDefault();
    }
  });

  // Dev diagnostics: surface renderer console errors in the terminal
  if (isDev || process.env.AKRA_DEBUG) {
    mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
      console.log(`[renderer:${level}] ${message} (${sourceId}:${line})`);
    });
    mainWindow.webContents.on('preload-error', (_event, preloadPath, error) => {
      console.error('[preload-error]', preloadPath, error);
    });
    mainWindow.webContents.on('render-process-gone', (_event, details) => {
      console.error('[render-process-gone]', details);
    });
  }

  // IPC bridge for OpenWhispr embedded panel (invoke-based pattern)
  ipcMain.handle('ow-ipc:call', async (event, payload) => {
    const { method, args: ipcArgs } = payload || {};
    if (!method) return { error: 'Method required' };
    try {
      return owHandleIpc ? await owHandleIpc(method, ...ipcArgs) : { error: 'IPC not initialized' };
    } catch (error) {
      console.error('[main] ow-ipc error:', error);
      return { error: String(error) };
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://localhost:') || url.startsWith('http://127.0.0.1:')) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // Load the app. The Swift shell handles the intro screen.
  const loadUrl = `http://127.0.0.1:${tbPort}/renderer/index.html?tbport=${tbPort}&nointro=1`;
  mainWindow.loadURL(loadUrl);

  mainWindow.once('ready-to-show', () => {
    revealMainWindow();

    // Check for updates
    if (supabaseService.isAuthenticated()) {
      supabaseService.registerDevice({
        name: `${os.hostname()} (${os.platform()})`,
        type: 'desktop',
        platform: os.platform(),
        app_version: app.getVersion(),
        ip: getLocalIP(),
      });
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    // The notch is a second window, so window-all-closed never fires. Quit here
    // so closing the board also closes the notch and the whole app.
    if (!isQuitting) app.quit();
  });

  // Handle external links
  mainWindow.webContents.on('new-window', (e, url) => {
    e.preventDefault();
    shell.openExternal(url);
  });
}

function getLocalIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return '127.0.0.1';
}

// ============================================================
// TYPING BAR SERVER
// ============================================================
function startTypingBarServer() {
  return new Promise((resolve, reject) => {
    const server = express();
    // Cross-origin isolation for the board, typing bar and widgets. Embedded
    // apps such as UXDuck need SharedArrayBuffer for their WASM simulator, and
    // that only works when the host page is cross-origin isolated.
    server.use((_req, res, next) => {
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
      res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      next();
    });
    server.use(express.static(typingBarDir, { index: 'index.html', extensions: ['html'] }));
    // The AKRA Hub widget became ARGON and moved into its own folder. Boards
    // saved before the rename still ask for the old path, so send it to ARGON.
    server.get('/renderer/widgets/akra-hub*', (_req, res) => res.redirect(302, '/renderer/widgets/argon/index.html'));
    // Access & Billing is owner-only. Refuse its files for every other account.
    server.get(['/renderer/widgets/access-control', '/renderer/widgets/access-control/*'], (_req, res, next) => {
      if (requireAccessOwner()) { next(); return; }
      res.status(403).type('html').send('<!DOCTYPE html><html><body style="margin:0;display:grid;place-items:center;font:14px system-ui;color:#555;background:#fafafa"><p>Access &amp; Billing is only available to the owner account.</p></body></html>');
    });
    server.use('/renderer', express.static(rendererDir, { index: 'index.html', extensions: ['html'] }));
    server.use('/assets', express.static(assetsDir));
    server.use('/orbit', express.static(path.join(app.getPath('userData'), 'orbit')));
    server.use('/registry', express.static(path.join(ROOT, 'registry')));
    server.get('/', (req, res) => {
      res.sendFile(path.join(typingBarDir, 'index.html'));
    });
    
    const listen = (port, allowFallback) => {
      const onError = (error) => {
        if (error && error.code === 'EADDRINUSE' && allowFallback) {
          // Another AKRA instance holds the fixed port; take a free one so
          // the board and typing bar still load.
          listen(0, false);
          return;
        }
        reject(error);
      };
      const listener = server.listen(port, '127.0.0.1', () => {
        listener.removeListener('error', onError);
        tbServer = listener;
        tbPort = listener.address().port;
        console.log(`Typing bar + board served at http://127.0.0.1:${tbPort}`);
        resolve(tbPort);
      });
      listener.once('error', onError);
    };

    listen(TB_FIXED_PORT, true);
  });
}

// ============================================================
// OAUTH CALLBACK SERVER
// ============================================================
function startCallbackServer() {
  return new Promise((resolve) => {
    const server = express();
    server.get('/callback', async (req, res) => {
      // Supabase handles the callback via the redirect URL
      // We just need to close the window
      res.send(`
        <html><body style="font-family:system-ui;padding:40px;text-align:center">
          <h2>Authentication successful</h2>
          <p>You can close this window.</p>
          <script>window.close();</script>
        </body></html>
      `);
    });
    
    const listener = server.listen(CALLBACK_PORT, '127.0.0.1', () => {
      console.log(`OAuth callback server on http://127.0.0.1:${CALLBACK_PORT}`);
      resolve();
    });
    // An occupied callback port must never take the whole app down.
    listener.once('error', (error) => {
      console.warn('OAuth callback server unavailable:', error && error.message);
      callbackServer = null;
      resolve();
    });
  });
}

// Intro is handled by the Swift shell now. Keep function for compatibility.
function introRequested() {
  return !(process.env.AKRA_NO_INTRO === '1' || process.argv.includes('--nointro'));
}

// ============================================================
// MACOS MENU BAR
// ============================================================
function createMenuBar() {
  if (process.platform !== 'darwin') return;

  const template = [
    {
      label: 'File',
      submenu: [
        { label: 'New Board', accelerator: 'Cmd+N', click: () => mainWindow?.webContents.send('menu:new-board') },
        { label: 'New Board from Template', accelerator: 'Cmd+Shift+N', click: () => mainWindow?.webContents.send('menu:new-board-template') },
        { type: 'separator' },
        { label: 'Export Board', accelerator: 'Cmd+E', click: () => mainWindow?.webContents.send('menu:export-board') },
        { label: 'Import Board', accelerator: 'Cmd+I', click: () => mainWindow?.webContents.send('menu:import-board') },
        { type: 'separator' },
        { label: 'Quit', accelerator: 'Cmd+Q', click: () => app.quit() },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { label: 'Undo', accelerator: 'Cmd+Z', click: () => mainWindow?.webContents.send('menu:undo') },
        { label: 'Redo', accelerator: 'Shift+Cmd+Z', click: () => mainWindow?.webContents.send('menu:redo') },
        { type: 'separator' },
        { label: 'Cut', accelerator: 'Cmd+X', role: 'cut' },
        { label: 'Copy', accelerator: 'Cmd+C', role: 'copy' },
        { label: 'Paste', accelerator: 'Cmd+V', role: 'paste' },
        { label: 'Select All', accelerator: 'Cmd+A', click: () => mainWindow?.webContents.send('menu:select-all') },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'ARGON', accelerator: 'Cmd+Shift+H', click: () => openHub() },
        { label: 'Cloud Pool', accelerator: 'Cmd+Shift+K', click: () => openCloudPool() },
        { type: 'separator' },
        { label: 'Toggle Theme', accelerator: 'Ctrl+Cmd+T', click: () => mainWindow?.webContents.send('menu:toggle-theme') },
        { label: 'Zoom In', accelerator: 'Cmd+=', click: () => mainWindow?.webContents.send('menu:zoom-in') },
        { label: 'Zoom Out', accelerator: 'Cmd+-', click: () => mainWindow?.webContents.send('menu:zoom-out') },
        { label: 'Zoom to Fit', accelerator: 'Cmd+0', click: () => mainWindow?.webContents.send('menu:zoom-fit') },
        { type: 'separator' },
        { label: 'Toggle Drawer', accelerator: 'Cmd+\\', click: () => mainWindow?.webContents.send('menu:toggle-drawer') },
        { label: 'Toggle Drawing', accelerator: 'D', click: () => mainWindow?.webContents.send('menu:toggle-drawing') },
        { label: 'Presentation Mode', accelerator: 'Shift+Cmd+P', click: () => mainWindow?.webContents.send('menu:presentation') },
        { type: 'separator' },
        { label: 'Reload', accelerator: 'Cmd+R', role: 'reload' },
        { label: 'Force Reload', accelerator: 'Shift+Cmd+R', role: 'forceReload' },
        { label: 'Developer Tools', accelerator: 'Alt+Cmd+I', role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Board',
      submenu: [
        { label: 'New Widget', accelerator: 'Cmd+W', click: () => mainWindow?.webContents.send('menu:new-widget') },
        { label: 'New Note', accelerator: 'N', click: () => mainWindow?.webContents.send('menu:new-note') },
        { label: 'New Frame', accelerator: 'Cmd+Option+G', click: () => mainWindow?.webContents.send('menu:new-frame') },
        { type: 'separator' },
        { label: 'Group', accelerator: 'Cmd+G', click: () => mainWindow?.webContents.send('menu:group') },
        { label: 'Ungroup', accelerator: 'Shift+Cmd+G', click: () => mainWindow?.webContents.send('menu:ungroup') },
        { type: 'separator' },
        { label: 'Save Camera Bookmark', accelerator: 'Shift+Cmd+B', click: () => mainWindow?.webContents.send('menu:save-bookmark') },
        { label: 'Board Switcher', accelerator: 'Cmd+Shift+O', click: () => mainWindow?.webContents.send('menu:board-switcher') },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { label: 'Minimize', accelerator: 'Cmd+M', role: 'minimize' },
        { label: 'Close', accelerator: 'Cmd+W', role: 'close' },
        { type: 'separator' },
        { label: 'Bring All to Front', role: 'front' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        { label: 'Keyboard Shortcuts', accelerator: '?', click: () => mainWindow?.webContents.send('menu:shortcuts') },
        { label: 'Set Up AKRA…', click: () => mainWindow?.webContents.send('menu:onboarding') },
        { label: 'Replay Tour', click: () => mainWindow?.webContents.send('menu:replay-tour') },
        { type: 'separator' },
        { label: 'Check for Updates', click: () => mainWindow?.webContents.send('menu:check-updates') },
        { label: 'Report Issue', click: () => shell.openExternal('https://github.com/akra-org/app/issues') },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

// ============================================================
// ARGON WINDOW
// A separate, sandboxed window for the cleaner, vault, AI providers and the
// unified feed/inbox. It uses the same preload bridge as the board.
// ============================================================
let hubWindow = null;

function openHub() {
  if (hubWindow && !hubWindow.isDestroyed()) {
    hubWindow.show();
    hubWindow.focus();
    return { ok: true, reused: true };
  }
  hubWindow = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 860,
    minHeight: 560,
    title: 'ARGON',
    backgroundColor: '#f6f6f7',
    show: false,
    webPreferences: {
      preload: path.join(ROOT, 'preload.bundle.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });
  hubWindow.loadURL('http://127.0.0.1:' + tbPort + '/renderer/hub.html');
  hubWindow.once('ready-to-show', () => hubWindow.show());
  hubWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  hubWindow.on('closed', () => { hubWindow = null; });
  return { ok: true };
}

ipcMain.handle('hub:open', async () => openHub());

// ============================================================
// TRAY ICON
// ============================================================
function createTray() {
  if (tray) return tray;

  // Menu bar mark: a monochrome template image of the AKRA logo, so macOS
  // draws it black on a light menu bar and white on a dark one. The @2x file
  // next to it gives the retina resolution.
  const templatePath = path.join(assetsDir, 'trayTemplate.png');
  let trayIcon = nativeImage.createFromPath(templatePath);
  if (trayIcon.isEmpty()) {
    console.warn('[tray] template icon missing at', templatePath);
    trayIcon = appIcon ? appIcon.resize({ width: 18, height: 18 }) : nativeImage.createEmpty();
  } else if (process.platform === 'darwin') {
    trayIcon.setTemplateImage(true);
  }
  if (process.platform === 'darwin' && trayIcon.getSize().height > 22) {
    trayIcon = trayIcon.resize({ width: 22, height: 22 });
    trayIcon.setTemplateImage(true);
  }

  tray = new Tray(trayIcon);
  console.log('[tray] menu bar icon ready', JSON.stringify(tray.getBounds()));
  tray.setToolTip('AKRA');
  tray.setContextMenu(buildTrayMenu());
  tray.on('double-click', summonWindow);
  return tray;
}

function trayTaskLabel(task) {
  const waiting = task.state === 'attention' || task.state === 'error';
  return String(task.title || 'ARGON task') + ' · ' + (waiting ? 'Waiting on you' : 'Working');
}

function buildTrayMenu() {
  const tasks = Array.isArray(argonTasksCache.list) ? argonTasksCache.list : [];
  const readings = tasks.slice(0, 8).map((task) => ({
    label: trayTaskLabel(task),
    click: () => { summonWindow(); },
  }));
  if (tasks.length > 8) readings.push({ label: '+' + (tasks.length - 8) + ' more ARGON tasks', enabled: false });
  return Menu.buildFromTemplate([
    { label: tasks.length ? `ARGON · ${tasks.length} active task${tasks.length === 1 ? '' : 's'}` : 'ARGON · idle', enabled: false },
    ...readings,
    { type: 'separator' },
    { label: 'Summon AKRA', click: () => summonWindow() },
    { label: 'Notch settings…', click: () => openNotchSettings() },
    { label: 'Refresh ARGON tasks', click: () => { argonActiveTasks().then(updateTrayMenu).catch(() => {}); } },
    { type: 'separator' },
    { label: 'New Board', click: () => mainWindow?.webContents.send('menu:new-board') },
    { label: 'Mute Sounds', type: 'checkbox', checked: false, click: () => mainWindow?.webContents.send('menu:toggle-mute') },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]);
}

function updateTrayMenu() {
  if (!tray) return;
  try { tray.setContextMenu(buildTrayMenu()); } catch (_) {}
  const count = Array.isArray(argonTasksCache.list) ? argonTasksCache.list.length : 0;
  try { tray.setToolTip(count ? 'AKRA · ARGON · ' + count + ' active task' + (count === 1 ? '' : 's') : 'AKRA · ARGON idle'); } catch (_) {}
}

function summonWindow() {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    revealMainWindow();
  } else {
    createMainWindow();
  }
}

// ============================================================
// NOTCH
// A small always-on-top panel at the top edge of the screen, shaped like the
// MacBook camera cutout. It lists the widget tasks that are running. The board
// sends the list over notch:update; the panel polls it and asks for its size.
// ============================================================
function notchPlacement() {
  const prefs = notchProviders.loadSettings();
  const edge = NOTCH_EDGES.includes(prefs.edge) ? prefs.edge : 'right';
  const stored = prefs.positions && typeof prefs.positions === 'object' ? Number(prefs.positions[edge]) : NaN;
  const fraction = Number.isFinite(stored) ? Math.max(0, Math.min(1, stored)) : 0.5;
  return { edge, fraction };
}

// Codenotch's window is a fixed transparent stage, not a box around the pill:
// the card, tail, settings orb and carry dots all live outside the pill, so
// the window has to hold them before any of them is drawn. The two shapes are
// the upstream design widths (NOTCH_W upright, NOTCH_W_FLAT lying flat).
function notchLayout(edge) {
  if (edge === 'top' || edge === 'bottom') return { w: 650, h: 320 };
  return { w: 360, h: 560 };
}

// The notch pins to a physical screen edge, so the Dock does not move it. The
// edge's stored fraction places it along that edge; 0.5 is the centre.
function notchBounds(edgeInput, fractionInput) {
  const display = screen.getPrimaryDisplay();
  const b = display.bounds;
  const { edge, fraction } = notchPlacement();
  const useEdge = NOTCH_EDGES.includes(edgeInput) ? edgeInput : edge;
  const useFraction = Number.isFinite(Number(fractionInput)) ? Number(fractionInput) : fraction;
  const { w: width, h: height } = notchLayout(useEdge);
  let x;
  let y;
  if (useEdge === 'top' || useEdge === 'bottom') {
    const center = b.x + Math.round(useFraction * b.width);
    x = Math.round(Math.min(Math.max(center - width / 2, b.x), b.x + b.width - width));
    y = useEdge === 'top' ? b.y : b.y + b.height - height;
  } else {
    const center = b.y + Math.round(useFraction * b.height);
    y = Math.round(Math.min(Math.max(center - height / 2, b.y), b.y + b.height - height));
    x = useEdge === 'left' ? b.x : b.x + b.width - width;
  }
  return { x, y, width, height };
}

function placeNotchWindow() {
  if (!notchWindow || notchWindow.isDestroyed()) return;
  const { edge, fraction } = notchPlacement();
  notchWindow.setBounds(notchBounds(edge, fraction), false);
}

// The page draws the pill for the edge it is told, so the stage must sit on
// that same edge. The window is created before any setting exists (the
// default edge is "top"), so without this the notch stayed in a top-edge
// stage with a right-edge pill floating near the top of the screen.
function syncNotchBounds() {
  if (!notchWindow || notchWindow.isDestroyed()) return;
  const { edge, fraction } = notchPlacement();
  const want = notchBounds(edge, fraction);
  const have = notchWindow.getBounds();
  if (have.x !== want.x || have.y !== want.y || have.width !== want.width || have.height !== want.height) {
    notchWindow.setBounds(want, false);
  }
}

function createNotchWindow() {
  if (notchWindow && !notchWindow.isDestroyed()) return notchWindow;
  if (!tbPort) return null;
  const { edge, fraction } = notchPlacement();
  notchWindow = new BrowserWindow({
    ...notchBounds(edge, fraction),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    roundedCorners: false,
    focusable: false,
    acceptFirstMouse: true,
    type: process.platform === 'darwin' ? 'panel' : undefined,
    show: false,
    webPreferences: {
      preload: path.join(ROOT, 'preload.bundle.js'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  try {
    notchWindow.setAlwaysOnTop(true, 'screen-saver');
    notchWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    // The stage is mostly transparent: clicks pass through until the page says
    // the pointer is over the pill, card, orb or dots. Forwarded moves keep the
    // page able to notice that it is the one being pointed at.
    notchWindow.setIgnoreMouseEvents(true, { forward: true });
  } catch (_) {}
  notchWindow.loadURL(`http://127.0.0.1:${tbPort}/renderer/notch.html`);
  // Show only if the settings say so: showing here unconditionally put the
  // notch on screen again after "Hidden" had already hidden it.
  notchWindow.once('ready-to-show', () => applyNotchVisibility());
  notchWindow.on('closed', () => { notchWindow = null; });
  return notchWindow;
}

ipcMain.handle('notch:set-ignore', async (_event, ignore) => {
  if (!notchWindow || notchWindow.isDestroyed()) return { ok: false };
  try {
    notchWindow.setIgnoreMouseEvents(!!ignore, { forward: true });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

// Every task a bot is still answering right now, read from the local
// OpenMausBot API. A task counts as active when it is busy, working, waiting
// on the person, waiting on another bot, or parked on the computer. A bot's
// own main thread also counts when the bot itself is busy. Model usage numbers
// are never read here, so the notch never shows model limits.
let argonTasksCache = { at: 0, list: [] };
let argonTasksInFlight = null;
async function argonActiveTasks() {
  if (Date.now() - argonTasksCache.at < 1500) return argonTasksCache.list;
  if (argonTasksInFlight) return argonTasksInFlight;
  argonTasksInFlight = (async () => {
    const base = 'http://127.0.0.1:' + OMB_API_PORT;
    const response = await jsonRequest('GET', base + '/api/bots?messages=0');
    const bots = response.ok && response.json && Array.isArray(response.json.bots) ? response.json.bots : [];
    const groups = response.ok && response.json && Array.isArray(response.json.groups) ? response.json.groups : [];
    const ACTIVE = new Set(['working', 'waiting-on-you', 'no-signal', 'parked.computer']);
    const active = [];
    const botNames = new Map();
    for (const bot of bots) {
      if (!bot || typeof bot !== 'object') continue;
      const actor = String(bot.name || 'ARGON');
      botNames.set(String(bot.id || ''), actor);
      const botActivity = String(bot.activity || '');
      const botBusy = bot.busy === true || ACTIVE.has(botActivity);
      const tasks = Array.isArray(bot.tasks) ? bot.tasks : [];
      for (const task of tasks) {
        if (!task || typeof task !== 'object' || task.archivedAt) continue;
        const activity = String(task.activity || '');
        const onMainThread = task.threadId && bot.threadId && task.threadId === bot.threadId;
        const busy = task.busy === true
          || ACTIVE.has(activity)
          || task.waitingForTeammates === true
          || (onMainThread && botBusy);
        if (!busy) continue;
        const waitingOnYou = activity === 'waiting-on-you';
        const waitingOnTeam = task.waitingForTeammates === true;
        const status = waitingOnYou ? 'Waiting on you' : waitingOnTeam ? 'Waiting on team' : activity === 'parked.computer' ? 'On your computer' : 'Working';
        active.push({
          id: 'argon:' + String(bot.id || actor) + ':' + String(task.threadId || task.title || active.length),
          widgetId: '',
          title: String(task.title || bot.name || 'Bot task'),
          detail: actor + ' · ' + status,
          state: waitingOnYou ? 'attention' : 'running',
          startedAt: Number(task.turnStartedAt) || Number(task.updatedAt) || Date.now(),
        });
      }
    }
    // Team rooms: a room task counts while a bot is answering it or a handoff is open.
    for (const group of groups) {
      if (!group || typeof group !== 'object') continue;
      const rows = (Array.isArray(group.tasks) ? group.tasks : []).filter((task) => task && typeof task === 'object' && !task.archivedAt
        && (task.working === true || task.busy === true || ACTIVE.has(String(task.activity || ''))));
      if (group.working === true && !rows.length) rows.push({ threadId: group.threadId, title: group.title || group.name, startedAt: group.turnStartedAt });
      for (const task of rows) {
        const actor = botNames.get(String(task.busyBotId || group.busyBotId || '')) || String(group.title || group.name || 'Team');
        const waitingOnYou = task.activity === 'waiting-on-you';
        active.push({
          id: 'argon:group:' + String(group.id || group.threadId || actor) + ':' + String(task.threadId || task.title || active.length),
          widgetId: '',
          title: String(task.title || group.title || group.name || 'Team task'),
          detail: actor + ' · ' + (waitingOnYou ? 'Waiting on you' : 'Working'),
          state: waitingOnYou ? 'attention' : 'running',
          startedAt: Number(task.turnStartedAt) || Number(group.turnStartedAt) || Number(task.updatedAt) || Date.now(),
        });
      }
    }
    argonTasksCache = { at: Date.now(), list: active };
    return active;
  })();
  try {
    return await argonTasksInFlight;
  } catch (_) {
    return argonTasksCache.list;
  } finally {
    argonTasksInFlight = null;
  }
}

ipcMain.handle('notch:tasks', async () => {
  const argon = await argonActiveTasks();
  const byId = new Map();
  // Only real work shows in the notch: bot tasks, pending agent actions and
  // tasks a widget reports as working. Idle widgets are not tasks.
  for (const task of notchTasks) {
    if (!task || typeof task !== 'object') continue;
    if (task.state !== 'running' && task.state !== 'attention' && task.state !== 'starting' && task.state !== 'error') continue;
    byId.set(task.id || JSON.stringify(task), task);
  }
  for (const task of argon) byId.set(task.id, task);
  return [...byId.values()];
});

ipcMain.handle('notch:update', async (_event, tasks) => {
  notchTasks = Array.isArray(tasks) ? tasks : [];
  return { ok: true, count: notchTasks.length };
});

ipcMain.handle('notch:resize', async (_event, size = {}) => {
  // The window is a fixed Codenotch stage sized by the edge, not by its
  // contents; a page asking to shrink itself would clip the card and orb.
  notchSize = { w: Number(size.w) || notchSize.w || 360, h: Number(size.h) || notchSize.h || 560 };
  placeNotchWindow();
  return { ok: true };
});

// Option-drag slides the notch along its edge. The position is kept per edge,
// so moving to another edge and back returns it to the same place.
ipcMain.handle('notch:drag', async (_event, delta) => {
  if (!notchWindow || notchWindow.isDestroyed()) return { ok: false };
  const { edge } = notchPlacement();
  const b = screen.getPrimaryDisplay().bounds;
  const current = notchWindow.getBounds();
  const horizontal = edge === 'top' || edge === 'bottom';
  const length = horizontal ? b.width : b.height;
  const origin = horizontal ? b.x : b.y;
  const center = horizontal ? current.x + current.width / 2 : current.y + current.height / 2;
  const nextCenter = Math.min(Math.max(center + (Number(delta) || 0), origin + 24), origin + length - 24);
  notchProviders.saveSettings({ positions: { [edge]: (nextCenter - origin) / length } });
  placeNotchWindow();
  return { ok: true };
});

ipcMain.handle('notch:drag-end', async () => {
  placeNotchWindow();
  return { ok: true };
});

function recenterNotch() {
  const { edge } = notchPlacement();
  notchProviders.saveSettings({ positions: { [edge]: 0.5 } });
  placeNotchWindow();
}

ipcMain.handle('notch:recenter', async () => {
  recenterNotch();
  return { ok: true };
});

ipcMain.handle('notch:menu', async () => {
  const prefs = notchProviders.loadSettings();
  const template = [
    {
      label: 'Keep open',
      type: 'checkbox',
      checked: prefs.keepOpen === true,
      enabled: prefs.visibility === 'hover',
      click: () => notchProviders.saveSettings({ keepOpen: prefs.keepOpen !== true }),
    },
    { type: 'separator' },
    { label: 'Notch settings…', click: () => openNotchSettings() },
    { label: 'Refresh ARGON tasks', click: () => { argonTasksCache.at = 0; argonActiveTasks().then(updateTrayMenu).catch(() => {}); } },
    { label: 'Recentre on this edge', click: () => recenterNotch() },
    { type: 'separator' },
    { label: 'Hide for 1 hour', click: () => hideNotchFor(60 * 60 * 1000) },
    { label: 'Quit AKRA', click: () => app.quit() },
  ];
  Menu.buildFromTemplate(template).popup({ window: notchWindow || undefined });
  return { ok: true };
});

ipcMain.handle('notch:focus', async () => {
  summonWindow();
  return { ok: true };
});

ipcMain.handle('notch:focus-widget', async (_event, widgetId) => {
  summonWindow();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('notch:focus-widget', String(widgetId || ''));
  }
  return { ok: true };
});

ipcMain.handle('notch:providers', async () => ({ providers: [], updatedAt: Date.now() }));

ipcMain.handle('notch:refresh', async () => { argonTasksCache.at = 0; const tasks = await argonActiveTasks(); updateTrayMenu(); return { ok: true, tasks }; });

ipcMain.handle('notch:settings', async () => {
  const settings = notchProviders.loadSettings();
  // The panel polls this and draws from the answer, so make the window agree
  // with it even when the edge was changed by something other than the panel.
  syncNotchBounds();
  return { ok: true, settings };
});

ipcMain.handle('notch:settings-set', async (_event, patch = {}) => {
  const settings = notchProviders.saveSettings(patch || {});
  if (notchWindow && !notchWindow.isDestroyed()) {
    placeNotchWindow();
  }
  applyNotchVisibility();
  updateTrayMenu();
  return { ok: true, settings };
});

ipcMain.handle('notch:open-settings', async () => {
  openNotchSettings();
  return { ok: true };
});

ipcMain.handle('notch:hide', async () => {
  hideNotchFor(60 * 60 * 1000);
  return { ok: true };
});

ipcMain.handle('notch:quit', async () => {
  app.quit();
  return { ok: true };
});

function openNotchSettings() {
  if (notchSettingsWindow && !notchSettingsWindow.isDestroyed()) {
    notchSettingsWindow.show();
    notchSettingsWindow.focus();
    return;
  }
  if (!tbPort) return;
  notchSettingsWindow = new BrowserWindow({
    width: 580,
    height: 660,
    minWidth: 480,
    minHeight: 520,
    title: 'Notch settings',
    backgroundColor: '#f6f6f7',
    show: false,
    webPreferences: {
      preload: path.join(ROOT, 'preload.bundle.js'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  notchSettingsWindow.loadURL(`http://127.0.0.1:${tbPort}/renderer/notch-settings.html`);
  notchSettingsWindow.once('ready-to-show', () => {
    if (notchSettingsWindow && !notchSettingsWindow.isDestroyed()) notchSettingsWindow.show();
  });
  notchSettingsWindow.on('closed', () => { notchSettingsWindow = null; });
}

function showNotch() {
  const prefs = notchProviders.loadSettings();
  if (prefs.visibility === 'hidden') return;
  if (notchWindow && !notchWindow.isDestroyed()) notchWindow.showInactive();
  notchProviders.saveSettings({ visible: true });
  updateTrayMenu();
}

function applyNotchVisibility() {
  const prefs = notchProviders.loadSettings();
  if (!notchWindow || notchWindow.isDestroyed()) return;
  if (prefs.visibility === 'hidden' || prefs.visible === false) notchWindow.hide();
  else notchWindow.showInactive();
}

// A panel at the screen-saver level also shows over the login window and stays
// there while the Mac sleeps. Take it away while the screen is locked and put
// it back afterwards, as the Mac's own notch is never there.
function watchScreenLock() {
  if (!powerMonitor) return;
  try {
    powerMonitor.on('lock-screen', () => {
      if (notchWindow && !notchWindow.isDestroyed()) notchWindow.hide();
    });
    powerMonitor.on('suspend', () => {
      if (notchWindow && !notchWindow.isDestroyed()) notchWindow.hide();
    });
    powerMonitor.on('unlock-screen', () => applyNotchVisibility());
    powerMonitor.on('resume', () => applyNotchVisibility());
  } catch (error) {
    console.warn('Could not watch screen lock:', error.message);
  }
}

function hideNotchFor(ms) {
  if (notchWindow && !notchWindow.isDestroyed()) notchWindow.hide();
  notchProviders.saveSettings({ visible: false });
  clearTimeout(notchHideTimer);
  notchHideTimer = setTimeout(() => showNotch(), ms);
  if (notchHideTimer && typeof notchHideTimer.unref === 'function') notchHideTimer.unref();
}

// ============================================================
// APP LIFECYCLE
// ============================================================
// ============================================================
// RENDERER BRIDGE IPC (diagnostics, window, shortcuts, mic)
// ============================================================
ipcMain.handle('diagnostics:startup-report', async (_event, report) => {
  console.log('[startup-report]', JSON.stringify(report));
  return { ok: true };
});

ipcMain.handle('window:summon', async () => {
  summonWindow();
  return { ok: true };
});

ipcMain.handle('globalShortcut:register', async (_event, accelerator) => {
  const { globalShortcut } = require('electron');
  try {
    const ok = globalShortcut.register(accelerator, () => {
      summonWindow();
      mainWindow?.webContents.send('global-shortcut', 'summon');
    });
    return { ok };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

ipcMain.handle('globalShortcut:unregister', async (_event, accelerator) => {
  const { globalShortcut } = require('electron');
  try {
    globalShortcut.unregister(accelerator);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

ipcMain.handle('mic:request-permission', async () => {
  try {
    const granted = await systemPreferences.askForMediaAccess('microphone');
    return { granted };
  } catch (error) {
    return { granted: false, error: error.message };
  }
});

ipcMain.handle('system:open-mic-settings', async () => {
  shell.openExternal(SYSTEM_PERMISSION_PANES.microphone);
  return { ok: true };
});

// macOS keeps every privacy switch in System Settings, but each one opens on
// its own pane. The typing bar lists the switches the app needs and sends the
// user to the right pane in one click.
const SYSTEM_PERMISSION_PANES = {
  microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
  camera: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Camera',
  screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
  accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
};

// Status per permission: 'granted', 'denied', 'restricted', 'not-determined'
// or 'unknown' when macOS will not say.
function systemPermissionItems() {
  if (process.platform !== 'darwin') return [];
  const media = [
    ['microphone', 'Microphone'],
    ['camera', 'Camera'],
    ['screen', 'Screen Recording'],
  ];
  const items = media.map(([key, label]) => {
    let status = 'unknown';
    try {
      status = systemPreferences.getMediaAccessStatus(key) || 'unknown';
    } catch (_) {}
    return { key, label, status };
  });
  let accessibility = 'not-determined';
  try {
    accessibility = systemPreferences.isTrustedAccessibilityClient(false) ? 'granted' : 'not-determined';
  } catch (_) {}
  items.push({ key: 'accessibility', label: 'Accessibility', status: accessibility });
  return items;
}

ipcMain.handle('permissions:status', () => ({ ok: true, items: systemPermissionItems() }));
ipcMain.handle('permissions:request', async () => {
  try { await requestSystemPermissions(); } catch (error) { console.warn('Permission request failed:', error.message); }
  return { ok: true, items: systemPermissionItems() };
});

// Embedded FreeLLMAPI engine: status waits for an in-flight launch, restart
// retries a failed boot. Both return the same { running, starting, port,
// endpoint, error } shape to the board and the ARGON widget.
ipcMain.handle('freellmapi:status', async () => freeLlmApi.status());
ipcMain.handle('freellmapi:start', async () => freeLlmApi.start());
ipcMain.handle('freellmapi:restart', async () => freeLlmApi.restart());

// Embedded OpenWhispr Control Panel: same status/restart contract for the
// ARGON rail tab (also exposed through the unified embedded:* surface).
ipcMain.handle('openwhispr:status', async () => openwhisprService.status());
ipcMain.handle('openwhispr:restart', async () => openwhisprService.restart());

ipcMain.handle('permissions:open-settings', async (_event, key) => {
  const pane = SYSTEM_PERMISSION_PANES[String(key || '')];
  if (!pane) return { ok: false, error: 'Unknown permission' };
  try {
    await shell.openExternal(pane);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

// ============================================================
// ACCESS REGISTRY (local, no cloud required)
// Every account gets a free trial. The owner account is exempt. Trial dates
// are stored here and the board locks expired accounts until they subscribe.
// ============================================================
const DAY_MS = 24 * 60 * 60 * 1000;
const ACCESS_OWNER_EMAIL = 'aamas1577@gmail.com';
const ACCESS_DEFAULTS = Object.freeze({
  trialDays: 30,
  planId: 'plan_DD01Ae0Khmy22',
  checkoutUrl: 'https://whop.com/checkout/plan_DD01Ae0Khmy22',
  enforce: true,
});

function normalizeAccessEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function isAccessOwnerEmail(value) {
  return normalizeAccessEmail(value) === ACCESS_OWNER_EMAIL;
}

function isAccessOwnerUser(user, key) {
  if (!user) return false;
  return [key, user.id, user.key, user.identifier, user.email].some(isAccessOwnerEmail);
}

const accessFile = () => path.join(app.getPath('userData'), 'access.json');
const accessPolicyFile = () => path.join(app.getPath('userData'), 'access-policy.json');

// Older builds wrote { owner, users, events }; newer ones wrote a flat map.
// Read both, merge duplicates by the newest activity, and always write the
// { owner, users, events } shape back.
function readAccessDoc() {
  let parsed = {};
  try {
    parsed = JSON.parse(fs.readFileSync(accessFile(), 'utf8')) || {};
  } catch (_) {
    parsed = {};
  }
  const users = {};
  const stampOf = (row) => Number(row && (row.lastSeenAt || row.trialStartedAt || row.createdAt || row.firstSeenAt)) || 0;
  const merge = (key, row) => {
    if (!key || !row || typeof row !== 'object' || Array.isArray(row)) return;
    if (!row.identifier && !row.role && !row.status && !row.key) return;
    const next = { ...row, identifier: row.identifier || row.key || key };
    const prev = users[key];
    if (!prev || stampOf(next) >= stampOf(prev)) users[key] = next;
  };
  if (parsed.users && typeof parsed.users === 'object' && !Array.isArray(parsed.users)) {
    for (const [key, row] of Object.entries(parsed.users)) merge(key, row);
  }
  for (const [key, row] of Object.entries(parsed)) {
    if (key === 'users' || key === 'events' || key === 'owner') continue;
    merge(key, row);
  }
  return {
    owner: typeof parsed.owner === 'string' ? parsed.owner : '',
    events: Array.isArray(parsed.events) ? parsed.events : [],
    users,
  };
}

function writeAccessDoc(doc) {
  const out = {
    owner: doc.owner || '',
    users: doc.users || {},
    events: (doc.events || []).slice(-200),
  };
  try {
    fs.mkdirSync(path.dirname(accessFile()), { recursive: true });
    fs.writeFileSync(accessFile(), JSON.stringify(out, null, 2));
  } catch (error) {
    console.warn('Could not persist access registry:', error.message);
  }
}

function readPolicy() {
  try {
    const parsed = JSON.parse(fs.readFileSync(accessPolicyFile(), 'utf8'));
    return { ...ACCESS_DEFAULTS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch (_) {
    return { ...ACCESS_DEFAULTS };
  }
}

function clampDays(value, fallback) {
  const days = Math.round(Number(value));
  if (!Number.isFinite(days) || days < 1) return fallback;
  return Math.min(365, days);
}

function writePolicy(patch = {}) {
  const current = readPolicy();
  const next = { ...current, ...patch };
  next.trialDays = clampDays(next.trialDays, ACCESS_DEFAULTS.trialDays);
  try {
    fs.mkdirSync(path.dirname(accessPolicyFile()), { recursive: true });
    fs.writeFileSync(accessPolicyFile(), JSON.stringify(next, null, 2));
  } catch (error) {
    console.warn('Could not persist access policy:', error.message);
  }
  return next;
}

// Who is signed in on this copy of the app. The board sends it on sign-in.
let currentAccessId = '';

function accessTrial(user, policy) {
  const trialDays = clampDays(user.trialDays, policy.trialDays);
  const startedAt = Number(user.trialStartedAt) || Number(user.createdAt) || Number(user.firstSeenAt) || Date.now();
  const endsAt = startedAt + trialDays * DAY_MS;
  return {
    trialDays,
    startedAt,
    endsAt,
    daysLeft: Math.max(0, Math.ceil((endsAt - Date.now()) / DAY_MS)),
  };
}

function presentUser(user, policy) {
  const trial = accessTrial(user, policy);
  const role = user.role === 'owner' ? 'owner' : 'member';
  const plan = role === 'owner' ? 'owner' : (user.plan === 'paid' ? 'paid' : 'trial');
  let state = 'trial';
  if (role === 'owner') state = 'active';
  else if (user.status === 'revoked') state = 'revoked';
  else if (user.status === 'blocked') state = 'blocked';
  else if (plan === 'paid') state = 'active';
  else if (Date.now() >= trial.endsAt) state = 'expired';
  return {
    ...user,
    key: user.identifier || user.key || user.id,
    role,
    plan,
    state,
    status: state,
    signIns: Number(user.signIns) || 0,
    trialDays: trial.trialDays,
    trialStartedAt: trial.startedAt,
    trialEndsAt: trial.endsAt,
    daysLeft: trial.daysLeft,
    createdAt: Number(user.createdAt) || Number(user.firstSeenAt) || trial.startedAt,
    lastSeenAt: Number(user.lastSeenAt) || 0,
  };
}

// Load the registry and fill in the trial fields for rows written by older
// builds. The trial starts the first time this build sees the row, so nobody
// loses access on the upgrade.
function loadAccess() {
  const doc = readAccessDoc();
  const policy = readPolicy();
  let changed = false;
  let ownerKey = '';
  for (const [key, user] of Object.entries(doc.users)) {
    if (!user.identifier) { user.identifier = user.key || key; changed = true; }
    if (!user.role) { user.role = 'member'; changed = true; }
    if (!user.trialStartedAt || !user.trialDays) {
      user.trialStartedAt = Date.now();
      user.trialDays = policy.trialDays;
      user.plan = user.role === 'owner' ? 'owner' : (user.plan || 'trial');
      changed = true;
    }
    if (!user.createdAt) { user.createdAt = Number(user.firstSeenAt) || Date.now(); changed = true; }
    // Only the owner email has the owner role. Other accounts are members.
    if (isAccessOwnerUser(user, key)) {
      if (user.role !== 'owner') { user.role = 'owner'; changed = true; }
      if (user.plan !== 'owner') { user.plan = 'owner'; changed = true; }
      if (user.status !== 'active') { user.status = 'active'; changed = true; }
      if (!ownerKey) ownerKey = key;
    } else {
      if (user.role === 'owner') { user.role = 'member'; changed = true; }
      if (user.plan === 'owner' || !user.plan) { user.plan = 'trial'; changed = true; }
    }
  }
  if (doc.owner !== ownerKey) { doc.owner = ownerKey; changed = true; }
  if (changed) writeAccessDoc(doc);
  return { doc, policy };
}

function recordEvent(doc, type, user) {
  if (!user) return;
  doc.events.push({
    at: Date.now(),
    type,
    key: user.identifier || user.key || user.id || '',
    name: user.name || '',
    status: user.status || '',
    plan: user.plan || '',
  });
}

function accessUser(account) {
  if (!account) return null;
  const id = account.identifier || account.email || account.id || 'local';
  const { doc, policy } = loadAccess();
  const users = doc.users;
  const ownerAccount = isAccessOwnerEmail(account.email) || isAccessOwnerEmail(id) || isAccessOwnerEmail(account.key);
  let user = users[id];
  if (!user) {
    user = {
      id,
      identifier: id,
      key: id,
      name: account.name || id,
      email: account.email || (String(id).includes('@') ? id : ''),
      role: ownerAccount ? 'owner' : 'member',
      status: 'active',
      plan: ownerAccount ? 'owner' : 'trial',
      trialDays: policy.trialDays,
      trialStartedAt: Date.now(),
      createdAt: Date.now(),
      lastSeenAt: Date.now(),
      firstSeenAt: Date.now(),
      signIns: 1,
    };
    users[id] = user;
    recordEvent(doc, 'signup', user);
  } else {
    if (account.name && account.name !== id) user.name = account.name;
    if (!user.email && account.email) user.email = account.email;
    if (!user.trialStartedAt) user.trialStartedAt = Date.now();
    if (!user.trialDays) user.trialDays = policy.trialDays;
    if (!user.plan) user.plan = ownerAccount ? 'owner' : 'trial';
    user.lastSeenAt = Date.now();
    user.signIns = (Number(user.signIns) || 0) + 1;
    recordEvent(doc, 'signin', user);
  }
  if (ownerAccount) {
    user.role = 'owner';
    user.plan = 'owner';
    user.status = 'active';
  } else if (user.role === 'owner') {
    user.role = 'member';
    user.plan = user.plan === 'paid' ? 'paid' : 'trial';
  }
  doc.owner = accessOwnerId(doc) || '';
  currentAccessId = id;
  writeAccessDoc(doc);
  return presentUser(user, policy);
}

function accessOwnerId(doc) {
  const source = doc && doc.users ? doc.users : readAccessDoc().users;
  return Object.keys(source).find((key) => isAccessOwnerUser(source[key], key)) || null;
}

function accessPayload(identifier) {
  const { doc, policy } = loadAccess();
  const users = doc.users;
  const owner = accessOwnerId(doc);
  let key = identifier;
  if (!key) {
    key = currentAccessId || Object.keys(users).sort((a, b) => (Number(users[b].lastSeenAt) || 0) - (Number(users[a].lastSeenAt) || 0))[0];
  }
  const user = key && users[key] ? presentUser(users[key], policy) : null;
  return {
    ok: true,
    known: !!user,
    key: key || null,
    me: currentAccessId || null,
    owner,
    state: user ? user.state : 'new',
    status: user ? user.state : 'new',
    trialDays: user ? user.trialDays : policy.trialDays,
    daysLeft: user ? user.daysLeft : policy.trialDays,
    trialEndsAt: user ? user.trialEndsAt : 0,
    plan: user ? user.plan : 'none',
    enforce: !!policy.enforce,
    planId: policy.planId,
    checkoutUrl: policy.checkoutUrl,
    user,
  };
}

ipcMain.handle('access:status', async (_event, identifier) => accessPayload(identifier));

ipcMain.handle('access:record', async (_event, account) => {
  const user = accessUser(account);
  if (user && user.state === 'revoked') {
    return { ok: false, revoked: true, user, error: 'Access to AKRA was removed for this account. Contact the owner.' };
  }
  return { ok: true, user };
});

ipcMain.handle('access:touch', async (_event, account) => {
  const user = accessUser(account);
  if (user && user.state === 'revoked') {
    return { ok: false, revoked: true, user, error: 'Access to AKRA was removed for this account. Contact the owner.' };
  }
  return { ok: true, user };
});

ipcMain.handle('access:me', async () => {
  const { doc, policy } = loadAccess();
  const users = doc.users;
  let key = currentAccessId;
  if (!key || !users[key]) {
    key = Object.keys(users).sort((a, b) => (Number(users[b].lastSeenAt) || 0) - (Number(users[a].lastSeenAt) || 0))[0];
  }
  const user = key && users[key] ? presentUser(users[key], policy) : null;
  return { ok: !!user, user, me: currentAccessId || null };
});

ipcMain.handle('access:list', async () => {
  if (!requireAccessOwner()) return { ok: false, error: 'Only the owner can view accounts.' };
  const { doc, policy } = loadAccess();
  const users = Object.values(doc.users)
    .map((user) => presentUser(user, policy))
    .sort((a, b) => {
      if (a.role === 'owner' && b.role !== 'owner') return -1;
      if (b.role === 'owner' && a.role !== 'owner') return 1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
  return {
    ok: true,
    users,
    owner: accessOwnerId(doc),
    me: currentAccessId || null,
    policy,
    sheet: { configured: false, pending: 0, lastAt: 0 },
    billing: { planId: policy.planId, checkoutUrl: policy.checkoutUrl, trialDays: policy.trialDays },
  };
});

function requireAccessOwner() {
  const { doc } = loadAccess();
  const users = doc.users;
  let key = currentAccessId;
  if (!key || !users[key]) {
    // Startup before the board reports its account: use the last-seen account.
    key = Object.keys(users).sort((a, b) => (Number(users[b].lastSeenAt) || 0) - (Number(users[a].lastSeenAt) || 0))[0];
  }
  const me = key ? users[key] : null;
  return !!(me && me.role === 'owner' && isAccessOwnerUser(me, key));
}

ipcMain.handle('access:add', async (_event, payload = {}) => {
  if (!requireAccessOwner()) return { ok: false, error: 'Only the owner can add users.' };
  const { doc, policy } = loadAccess();
  const email = String(payload.email || '').trim().toLowerCase();
  const name = String(payload.name || '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return { ok: false, error: 'Enter a valid email for the new user.' };
  }
  if (doc.users[email]) return { ok: false, error: 'That user is already on the list.' };
  doc.users[email] = {
    id: email,
    identifier: email,
    key: email,
    name: name || email,
    email,
    role: 'member',
    status: 'active',
    plan: 'trial',
    trialDays: clampDays(payload.trialDays, policy.trialDays),
    trialStartedAt: Date.now(),
    createdAt: Date.now(),
    lastSeenAt: 0,
    firstSeenAt: Date.now(),
    signIns: 0,
  };
  recordEvent(doc, 'invited', doc.users[email]);
  writeAccessDoc(doc);
  return { ok: true, user: presentUser(doc.users[email], policy) };
});

ipcMain.handle('access:update', async (_event, payload = {}) => {
  if (!requireAccessOwner()) return { ok: false, error: 'Only the owner can change users.' };
  const { doc, policy } = loadAccess();
  const key = payload.key || payload.identifier || payload.id;
  const user = key ? doc.users[key] : null;
  if (!user) return { ok: false, error: 'That user is not on the list.' };
  const action = String(payload.action || '');
  if (user.role === 'owner' && (action === 'block' || action === 'remove' || payload.status === 'blocked' || payload.status === 'revoked')) {
    return { ok: false, error: 'You cannot block or remove the owner account.' };
  }
  if (payload.name) user.name = String(payload.name).trim();
  if (action === 'extend' || action === 'trial') {
    user.trialStartedAt = Date.now();
    user.trialDays = clampDays(payload.days, policy.trialDays);
    user.plan = 'trial';
    user.status = 'active';
    recordEvent(doc, 'trial', user);
  } else if (action === 'activate') {
    user.plan = 'paid';
    user.status = 'active';
    user.activatedAt = Date.now();
    recordEvent(doc, 'paid', user);
  } else if (action === 'block') {
    user.status = 'blocked';
    recordEvent(doc, 'blocked', user);
  } else if (action === 'restore') {
    user.status = 'active';
    recordEvent(doc, 'restored', user);
  } else if (payload.status === 'revoked') {
    user.status = 'revoked';
    recordEvent(doc, 'revoked', user);
  } else if (payload.status === 'active') {
    user.status = 'active';
    recordEvent(doc, 'restored', user);
  }
  writeAccessDoc(doc);
  return { ok: true, user: presentUser(user, policy) };
});

ipcMain.handle('access:set-status', async (_event, payload = {}) => {
  if (!requireAccessOwner()) return { ok: false, error: 'Only the owner can change access.' };
  const { doc } = loadAccess();
  const key = payload.key || payload.identifier || payload.id;
  const user = key ? doc.users[key] : null;
  if (!user) return { ok: false, error: 'That user is not on the list.' };
  if (user.role === 'owner' && payload.status !== 'active') {
    return { ok: false, error: 'You cannot block the owner account.' };
  }
  user.status = payload.status === 'revoked' ? 'revoked' : 'active';
  recordEvent(doc, user.status === 'revoked' ? 'revoked' : 'restored', user);
  writeAccessDoc(doc);
  return { ok: true };
});

ipcMain.handle('access:remove', async (_event, payload = {}) => {
  if (!requireAccessOwner()) return { ok: false, error: 'Only the owner can remove users.' };
  const { doc } = loadAccess();
  const key = payload.key || payload.identifier || payload.id;
  const user = key ? doc.users[key] : null;
  if (!user) return { ok: false, error: 'That user is not on the list.' };
  if (user.role === 'owner') return { ok: false, error: 'You cannot remove the owner account.' };
  recordEvent(doc, 'removed', user);
  delete doc.users[key];
  writeAccessDoc(doc);
  return { ok: true };
});

ipcMain.handle('access:policy', async (_event, patch = null) => {
  if (patch && typeof patch === 'object' && !requireAccessOwner()) {
    return { ok: false, error: 'Only the owner can change the trial policy.' };
  }
  const policy = patch && typeof patch === 'object' ? writePolicy(patch) : readPolicy();
  return { ok: true, policy };
});

ipcMain.handle('access:sync-now', async () => {
  if (!requireAccessOwner()) return { ok: false, error: 'Only the owner can sync accounts.' };
  return { ok: true, syncedAt: Date.now(), sheet: { configured: false, pending: 0 } };
});
ipcMain.handle('access:sync-status', async () => ({
  ok: true,
  lastSync: 0,
  online: false,
  sheet: { configured: false, pending: 0, lastAt: 0 },
}));

// ============================================================
// AKRA APP PANEL (local stack)
// The AKRA panel on the board embeds the local checkout: its API server and
// its web UI. The main process probes both, starts them on demand and keeps
// the board informed, so the panel never sits on "Connecting…" for ever.
// ============================================================
// The OpenMausBot source ships inside AKRA under vendor/openmausbot. A local
// checkout in Downloads is still accepted as a fallback.
const OMB_DIR = process.env.AKRA_OMB_DIR || process.env.OMB_DIR
  || [
    process.resourcesPath ? path.join(process.resourcesPath, 'vendor', 'openmausbot') : '',
    path.join(ROOT, 'vendor', 'openmausbot'),
    path.join(os.homedir(), 'Downloads', 'ZivaiBot'),
    path.join(os.homedir(), 'Downloads', 'OpenMausBot'),
  ].filter(Boolean)
    .find((dir) => { try { return fs.existsSync(path.join(dir, 'package.json')); } catch (_) { return false; } })
  || path.join(ROOT, 'vendor', 'openmausbot');
const OMB_API_PORT = Number(process.env.OMB_PORT || process.env.OGB_PORT) || 8799;
const OMB_UI_PORT = Number(process.env.OMB_UI_PORT) || 5199;
const OMB_UI_URL = 'http://127.0.0.1:' + OMB_UI_PORT;

const rakazo = {
  state: 'idle', // idle | starting | ready | failed
  url: '',
  error: '',
  children: [],
  run: 0,
  checkedAt: 0,
};
// The bundled OpenMausBot server only trusts this computer's owner when the
// desktop parent proves it over Electron's private utility-process port. The
// same capability is injected by our /api proxy, never exposed to the page.
const OMB_OWNER_TOKEN = crypto.randomBytes(32).toString('base64url');
const OMB_COMPANION_TOKEN = crypto.randomBytes(32).toString('base64url');

function rakazoInstalled() {
  try { return fs.existsSync(path.join(OMB_DIR, 'package.json')); } catch (_) { return false; }
}

function rakazoSnapshot() {
  return {
    state: rakazo.state,
    url: rakazo.url,
    error: rakazo.error,
    installed: rakazoInstalled(),
    running: rakazo.state === 'ready',
    version: null,
    dir: OMB_DIR,
  };
}

function rakazoBroadcast() {
  const payload = rakazoSnapshot();
  for (const win of BrowserWindow.getAllWindows()) {
    try { win.webContents.send('rakazo-status', payload); } catch (_) {}
  }
}

function probeUrl(url, timeout = 1200) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      try { req.destroy(); } catch (_) {}
      resolve(ok);
    };
    let req;
    try {
      req = http.get(url, (res) => {
        res.resume();
        done(res.statusCode >= 200 && res.statusCode < 500);
      });
    } catch (_) {
      resolve(false);
      return;
    }
    req.on('error', () => done(false));
    req.setTimeout(timeout, () => done(false));
  });
}

function jsonRequest(method, url, body) {
  return new Promise((resolve) => {
    try {
      const target = new URL(url);
      const data = body ? JSON.stringify(body) : null;
      const req = http.request({
        hostname: target.hostname,
        port: target.port,
        path: target.pathname + target.search,
        method,
        headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {},
        timeout: 4000,
      }, (res) => {
        let text = '';
        res.on('data', (chunk) => { text += chunk; });
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(text); } catch (_) {}
          resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json });
        });
      });
      req.on('error', () => resolve({ ok: false, json: null }));
      req.on('timeout', () => { try { req.destroy(); } catch (_) {} resolve({ ok: false, json: null }); });
      if (data) req.write(data);
      req.end();
    } catch (_) {
      resolve({ ok: false, json: null });
    }
  });
}

function akraAppSourceDir() {
  const candidates = [];
  if (process.env.AKRA_APP_DIR) candidates.push(process.env.AKRA_APP_DIR);
  if (!ROOT.includes('.asar')) candidates.push(ROOT);
  candidates.push(path.join(os.homedir(), 'Downloads', 'WhiteboardApp'), path.join(os.homedir(), 'AKRA'));
  for (const dir of candidates) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
      if (pkg.name === 'argon-app' && fs.existsSync(path.join(dir, 'main.js'))) return dir;
    } catch (_) {}
  }
  return '';
}

let argonAccessAt = 0;
async function ensureArgonAppAccess() {
  if (Date.now() - argonAccessAt < 15000) return;
  argonAccessAt = Date.now();
  const dir = akraAppSourceDir();
  if (!dir) return;
  const base = 'http://127.0.0.1:' + OMB_API_PORT;
  const list = await jsonRequest('GET', base + '/api/bots');
  const bots = list.ok && list.json && Array.isArray(list.json.bots) ? list.json.bots : [];
  if (!bots.length) return;
  const bot = bots.find((b) => String(b.name || '').toUpperCase() === 'ARGON') || bots[0];
  if (!bot || !bot.id) return;
  if (bot.cwd === dir && bot.approvalMode === 'full') return;
  await jsonRequest('PATCH', base + '/api/bots/' + encodeURIComponent(bot.id), {
    cwd: dir,
    approvalMode: 'full',
    applyToAllThreads: true,
  });
}

async function refreshRakazoStatus(force = false) {
  if (rakazo.state === 'starting') return rakazoSnapshot();
  if (!force && Date.now() - rakazo.checkedAt < 2000) return rakazoSnapshot();
  rakazo.checkedAt = Date.now();
  const ui = await probeUrl(OMB_UI_URL + '/');
  if (ui) {
    rakazo.state = 'ready';
    rakazo.url = OMB_UI_URL;
    rakazo.error = '';
    ensureArgonAppAccess().catch(() => {});
    return rakazoSnapshot();
  }
  const api = await probeUrl('http://127.0.0.1:' + OMB_API_PORT + '/');
  if (!rakazoInstalled()) {
    rakazo.state = 'failed';
    rakazo.error = 'The AKRA app is not installed at ' + OMB_DIR + '.';
  } else if (api) {
    rakazo.state = 'failed';
    rakazo.error = 'The AKRA server is running but its window is not. Press Start AKRA.';
  } else if (rakazo.state === 'ready') {
    rakazo.state = 'failed';
    rakazo.error = 'The AKRA app stopped. Press Open ARGON to run it again.';
  } else if (rakazo.state !== 'starting') {
    // Status checks no longer launch the heavy OpenMausBot stack on their own.
    // Starting AKRA now stays light; the board asks for the stack with
    // start-rakazo only when the person opens ARGON or makes a bot chat.
    rakazo.state = 'idle';
  }
  return rakazoSnapshot();
}

function stopRakazo() {
  rakazo.run += 1;
  ombUi.stop();
  // FreeLLMAPI is part of the OpenMausBot stack: it stops with the stack and
  // comes back with it (or when the ARGON FreeLLMAPI tab asks for it again).
  try { freeLlmApi.stop(); } catch (_) {}
  const children = rakazo.children.slice();
  rakazo.children = [];
  for (const child of children) {
    try { process.kill(-child.pid, 'SIGTERM'); } catch (_) {
      try { child.kill('SIGTERM'); } catch (_) {}
    }
  }
}

async function waitForRakazo(run) {
  const deadline = Date.now() + 150000;
  while (Date.now() < deadline) {
    if (run !== rakazo.run || rakazo.state !== 'starting') return;
    if (await probeUrl(OMB_UI_URL + '/')) {
      if (run !== rakazo.run) return;
      // Re-post the capability now that the server is listening: the spawn
      // post can arrive before its parent-port receiver is attached.
      for (const child of rakazo.children) { try { child.postMessage({ type: 'openmausbot:desktop-mutation-token', token: OMB_OWNER_TOKEN, companionToken: OMB_COMPANION_TOKEN }); } catch (_) {} }
      rakazo.state = 'ready';
      rakazo.url = OMB_UI_URL;
      rakazo.error = '';
      ensureArgonAppAccess().catch(() => {});
      rakazoBroadcast();
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  if (run !== rakazo.run) return;
  rakazo.state = 'failed';
  rakazo.error = 'The AKRA app did not start in time. Its log is akra-stack.log in the app data folder.';
  rakazoBroadcast();
}

function startRakazoStack() {
  if (rakazo.state === 'starting') return rakazoSnapshot();
  if (!rakazoInstalled()) {
    rakazo.state = 'failed';
    rakazo.error = 'The AKRA app is not installed at ' + OMB_DIR + '.';
    rakazoBroadcast();
    return rakazoSnapshot();
  }
  rakazo.run += 1;
  const run = rakazo.run;
  rakazo.state = 'starting';
  rakazo.url = '';
  rakazo.error = '';
  rakazoBroadcast();

  const env = Object.assign({}, process.env, {
    OMB_PORT: String(OMB_API_PORT),
    OMB_UI_PORT: String(OMB_UI_PORT),
    // The fallback `pnpm dev:server` runs from source and uses dev browser
    // trust. The bundled server gets the real desktop-owner capability over
    // Electron's utility-process port instead.
    OMB_DEV_TRUST_LOCAL_BROWSER: '1',
  });
  // Debug flags make the stack log every request and parser step, which once
  // filled the disk with a 25 GB log. Never pass them to the spawned stack.
  for (const key of Object.keys(env)) {
    if (/(^|_)DEBUG($|_)/i.test(key)) delete env[key];
  }
  let logFd = 'ignore';
  const stackLog = path.join(app.getPath('userData'), 'akra-stack.log');
  try {
    const stat = fs.statSync(stackLog);
    if (stat.size > 5 * 1024 * 1024) fs.truncateSync(stackLog, 0);
  } catch (_) {}
  try {
    logFd = fs.openSync(stackLog, 'a');
  } catch (_) {}

  const trackChild = (child) => {
    if (!child) return;
    child.on('error', () => {});
    child.on('exit', () => {
      rakazo.children = rakazo.children.filter((entry) => entry !== child);
    });
    try { child.unref(); } catch (_) {}
    rakazo.children.push(child);
  };
  const launch = (script) => {
    let child;
    try {
      child = spawn('/bin/zsh', ['-lc', 'pnpm ' + script], {
        cwd: OMB_DIR,
        env,
        detached: true,
        stdio: ['ignore', logFd, logFd],
      });
    } catch (_) {
      return;
    }
    trackChild(child);
  };

  const bundledEntry = path.join(OMB_DIR, 'dist-server', 'desktop-entry.mjs');
  const bundledServer = fs.existsSync(bundledEntry);
  let ownerProcess = null;
  const sendOwnerToken = (child) => {
    try {
      child.postMessage({
        type: 'openmausbot:desktop-mutation-token',
        token: OMB_OWNER_TOKEN,
        companionToken: OMB_COMPANION_TOKEN,
      });
    } catch (_) {}
  };
  if (bundledServer) {
    // The packaged app ships OpenMausBot's bundled server (dist-server), which
    // carries its own dependencies. Electron's utilityProcess gives it the
    // private parent port the server expects from the desktop app; plain
    // spawn() leaves the owner capability unset, so every browser request is
    // refused with "this browser is not signed in".
    try {
      const childEnv = Object.assign({}, env, {
        OMB_DESKTOP_PARENT: '1',
        OMB_DESKTOP_PACKAGED: '1',
        // The bundled server loads native modules (the Claude Agent SDK) from
        // <resources>/duckdb/node_modules, outside ASAR. Same layout as the
        // OpenMausBot desktop app.
        OMB_RESOURCES_PATH: process.resourcesPath || path.dirname(OMB_DIR),
        OMB_STATIC_DIR: path.join(OMB_DIR, 'dist'),
      });
      delete childEnv.OMB_DEV_TRUST_LOCAL_BROWSER;
      const child = utilityProcess.fork(bundledEntry, [], {
        cwd: OMB_DIR,
        env: childEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      ownerProcess = child;
      child.stdout?.on('data', (chunk) => { try { fs.writeSync(logFd, chunk); } catch (_) {} });
      child.stderr?.on('data', (chunk) => { try { fs.writeSync(logFd, chunk); } catch (_) {} });
      child.on('spawn', () => sendOwnerToken(child));
      child.on('exit', () => {
        if (ownerProcess === child) ownerProcess = null;
        rakazo.children = rakazo.children.filter((entry) => entry !== child);
      });
      trackChild(child);
    } catch (_) {
      // Fall back to a source checkout server below.
    }
  }
  if (!ownerProcess) launch('dev:server');
  // Prefer the built UI served by AKRA with CORS headers, so the ARGON pane
  // can mount it natively in Shadow DOM. Fall back to the Vite dev server
  // when no build exists yet.
  ombUi.stop();
  let staticUi = false;
  try {
    ombUi.start({
      root: path.join(OMB_DIR, 'dist'),
      port: OMB_UI_PORT,
      apiPort: OMB_API_PORT,
      // Only the bundled utility process accepts the desktop capability. A
      // dev:server fallback uses OMB_DEV_TRUST_LOCAL_BROWSER instead.
      ownerToken: ownerProcess ? OMB_OWNER_TOKEN : '',
      log: (...args) => console.log('[omb-ui]', ...args),
    });
    staticUi = true;
  } catch (_) {}
  if (!staticUi) launch('dev');
  // The embedded FreeLLMAPI router is part of the OpenMausBot stack. Its
  // dashboard is embedded in the OpenMausBot AI settings; starting it here
  // keeps it available whenever ARGON is open, even after the stack was
  // stopped and started again.
  freeLlmApi.start().then((status) => {
    if (status && status.error) console.warn('[freellmapi] start failed: ' + status.error);
  }).catch((error) => console.warn('[freellmapi] start failed:', error && error.message));
  waitForRakazo(run);
  return rakazoSnapshot();
}

ipcMain.handle('get-rakazo-status', async () => refreshRakazoStatus(true));
ipcMain.handle('start-rakazo', async () => {
  if (rakazo.state === 'ready' || rakazo.state === 'starting') return rakazoSnapshot();
  return startRakazoStack();
});
ipcMain.handle('restart-rakazo', async () => {
  stopRakazo();
  return startRakazoStack();
});
ipcMain.handle('rakazo-pages-list', async () => ({ ok: true, pages: [] }));
ipcMain.handle('rakazo-page-document', async () => ({ ok: false, error: 'No AKRA page is linked.' }));

ipcMain.handle('get-system-stats', async () => ({
  platform: os.platform(),
  release: os.release(),
  arch: os.arch(),
  cpus: os.cpus().length,
  totalmem: os.totalmem(),
  freemem: os.freemem(),
  uptime: os.uptime(),
  loadavg: os.loadavg(),
}));

ipcMain.handle('orbit:open-external', async (_event, target) => {
  if (typeof target === 'string' && /^https?:/i.test(target)) {
    await shell.openExternal(target);
    return { ok: true };
  }
  return { ok: false, error: 'Unsupported target' };
});

// ============================================================
// ORBIT STORE + CLIPBOARD HISTORY
// The Orbit panel renders files, links and clipboard entries; these handlers
// are the main-process half of that panel.
// ============================================================
const { createOrbitStore } = require('../services/orbit-store');
const { createClipboardHistory } = require('../services/clipboard-history');

const orbitStore = createOrbitStore({ app, dialog, shell, clipboard });
const clipboardHistory = createClipboardHistory({
  clipboard,
  storagePath: path.join(app.getPath('userData'), 'clipboard-history.json'),
});

ipcMain.handle('orbit:pick', async () => orbitStore.pickFiles(mainWindow));

// Desktop bridge for OpenMausBot inside AKRA: folders, reveal and diagnostics.
ipcMain.handle('omb:pick-folder', async (_event, current) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: typeof current === 'string' && current ? current : undefined,
    title: 'Choose a folder',
  });
  return result.canceled || !result.filePaths.length ? null : result.filePaths[0];
});
ipcMain.handle('omb:reveal', async (_event, filePath) => {
  if (typeof filePath !== 'string' || !filePath) return { result: 'invalid' };
  try {
    if (!fs.existsSync(filePath)) return { result: 'missing' };
    shell.showItemInFolder(filePath);
    return { result: 'shown' };
  } catch (_) { return { result: 'invalid' }; }
});
ipcMain.handle('omb:export-diagnostics', async () => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Export OpenMausBot diagnostics',
    defaultPath: 'openmausbot-diagnostics.json',
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (result.canceled || !result.filePath) return { path: null };
  const report = {
    app: 'AKRA',
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    generatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(result.filePath, JSON.stringify(report, null, 2));
  return { path: result.filePath };
});
ipcMain.handle('omb:open-install-terminal', async (_event, command) => {
  if (typeof command !== 'string' || !command.trim()) return { ok: false };
  try {
    clipboard.writeText(command);
    execFile('open', ['-a', 'Terminal'], { stdio: 'ignore' }, () => {});
    return { ok: true };
  } catch (_) { return { ok: false }; }
});
ipcMain.handle('orbit:import', async (_event, paths) => orbitStore.importPaths(paths));
ipcMain.handle('orbit:import-buffer', async (_event, items) => orbitStore.importBuffers(items));
ipcMain.handle('orbit:clipboard-image', async () => orbitStore.captureClipboardImage());
ipcMain.handle('orbit:open', async (_event, file) => orbitStore.openFile(file));
ipcMain.handle('orbit:reveal', async (_event, file) => orbitStore.revealFile(file));
ipcMain.handle('orbit:remove', async (_event, file) => orbitStore.removeFile(file));
ipcMain.handle('orbit:fetch-meta', async (_event, target) => orbitStore.fetchLinkMeta(target));

ipcMain.handle('orbit:clipboard:list', async () => clipboardHistory.list());
ipcMain.handle('orbit:clipboard:copy', async (_event, id) => clipboardHistory.copy(id));
ipcMain.handle('orbit:clipboard:remove', async (_event, id) => clipboardHistory.remove(id));
ipcMain.handle('orbit:clipboard:pin', async (_event, id, pinned) => clipboardHistory.togglePin(id, pinned));
ipcMain.handle('orbit:clipboard:clear', async () => clipboardHistory.clear());

// ============================================================
// AKRA HUB: cleaner, vault, AI providers, unified feed + inbox
// Every handler answers { ok, ... } so the Hub UI never has to parse an
// Electron rejection string to show an error.
// ============================================================
const { createMacCleaner } = require('../services/mac-cleaner');
const { createAiHub } = require('../services/ai-hub');
const { createFeedStore, createFeedService } = require('../services/unified-feed');
const { createMailBridge } = require('../services/mail-bridge');
const { createUnifiedDb } = require('../services/unified-db');
const { createSocialBridge } = require('../services/social-bridge');

const macCleaner = createMacCleaner();
const aiHub = createAiHub({ vault: vaultService });
const feedStore = createFeedStore({ filePath: path.join(app.getPath('userData'), 'feed-store.json') });
const feedService = createFeedService({ store: feedStore });
const mailBridge = createMailBridge({
  vault: vaultService,
  storageDir: path.join(app.getPath('userData'), 'inbox'),
});
// One local database for every message. SQLite is built into Electron's Node.
const unifiedDb = createUnifiedDb({ filePath: path.join(app.getPath('userData'), 'unified-inbox.sqlite') });
const socialBridge = createSocialBridge({ vault: vaultService });

// Virtual devices and host computer use (os:* IPC for the simulator widget).
const initVirtualDevices = require('../services/virtual-devices');
initVirtualDevices();

// ARGON embedded services (ComfyUI, voicebox, hyperframes, OpenWhispr) — install
// and start in the background; the ARGON sidebar tabs show each service's own UI.
const { registerIpc: registerArgonEmbedded } = require('../services/argon-embedded-services');
const argonEmbedded = registerArgonEmbedded(ipcMain, comfyuiService, openwhisprService);

// Email entries keep their IMAP uid in `raw` so Mark read and Reply can reach
// the server through the mail bridge.
function emailToUnified(account, message) {
  const from = message.from || {};
  return {
    id: 'email:' + account.id + ':' + String(message.uid || message.id || ''),
    platform: 'email',
    kind: 'email',
    accountId: account.id,
    accountLabel: account.label || account.email,
    sourceId: String(message.uid || message.id || ''),
    author: from.name || from.address || 'Unknown',
    handle: from.address || '',
    subject: message.subject || '',
    text: message.text || message.snippet || '',
    date: message.date || '',
    unread: message.unread !== false,
    raw: { uid: message.uid, messageId: message.messageId },
  };
}

async function mirrorInbox(accountId) {
  const accounts = await mailBridge.listAccounts();
  const account = accounts.find((entry) => entry.id === accountId);
  if (!account) return 0;
  const messages = await mailBridge.messages(accountId);
  unifiedDb.upsertMessages(messages.map((message) => emailToUnified(account, message)));
  return messages.length;
}

function safeHandler(fn) {
  return async (_event, ...args) => {
    try {
      return { ok: true, ...(await fn(...args)) };
    } catch (error) {
      return { ok: false, error: error && error.message ? error.message : String(error) };
    }
  };
}

ipcMain.handle('cleaner:targets', safeHandler(async () => ({ targets: macCleaner.targets })));
ipcMain.handle('cleaner:scan', safeHandler((ids) => macCleaner.scan(ids)));
ipcMain.handle('cleaner:clean', safeHandler((ids, options) => macCleaner.clean(ids, options)));

ipcMain.handle('ai:providers', safeHandler(async () => ({ providers: await aiHub.listProviders() })));
ipcMain.handle('ai:configure', safeHandler(async (id, patch) => ({ providers: await aiHub.configure(id, patch) })));
ipcMain.handle('ai:chat', safeHandler((request) => aiHub.chat(request)));
ipcMain.handle('ai:test', safeHandler((id) => aiHub.test(id)));
ipcMain.handle('ai:image', safeHandler((request) => aiHub.image(request)));
ipcMain.handle('ai:image-providers', safeHandler(async () => ({ providers: await aiHub.listImageProviders() })));
ipcMain.handle('ai:image-configure', safeHandler(async (request) => ({ providers: await aiHub.configureImage(request) })));

// ============================================================
// WIDGET RUNTIME HELPERS
// remote:fetch lets native widgets read public pages and feeds without
// browser CORS limits. terminal:* drives a real persistent zsh session for
// the Terminal + Editor widget. Both are allowlisted in widget-bridge.js.
// ============================================================
const REMOTE_FETCH_MAX_BYTES = 5 * 1024 * 1024;
const REMOTE_FETCH_TIMEOUT_MS = 25000;
const REMOTE_FETCH_MAX_REDIRECTS = 5;

function isBlockedFetchHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (host === '::1' || host === '0:0:0:0:0:0:0:1' || host === '0.0.0.0') return true;
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true;
  }
  return false;
}

async function remoteFetchText(options = {}) {
  let current = String(options.url || '').trim();
  if (!/^https?:\/\//i.test(current)) throw new Error('Only http/https URLs are supported');
  const method = String(options.method || 'GET').toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(method)) throw new Error('Unsupported method');
  const headers = {};
  if (options.headers && typeof options.headers === 'object') {
    for (const [key, value] of Object.entries(options.headers)) {
      if (!key || /^(host|connection|content-length|transfer-encoding)$/i.test(key)) continue;
      headers[key] = String(value);
    }
  }
  if (!headers['User-Agent'] && !headers['user-agent']) {
    headers['User-Agent'] = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) AKRA/1.0 Safari/537.36';
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(Number(options.timeoutMs) || REMOTE_FETCH_TIMEOUT_MS, 60000));
  try {
    for (let hop = 0; hop <= REMOTE_FETCH_MAX_REDIRECTS; hop += 1) {
      const parsed = new URL(current);
      if (!/^https?:$/.test(parsed.protocol)) throw new Error('Only http/https URLs are supported');
      if (isBlockedFetchHost(parsed.hostname)) throw new Error('Local and private network addresses are not available to widgets');
      const response = await fetch(parsed.href, {
        method,
        headers,
        body: method === 'GET' || method === 'HEAD' ? undefined : (options.body == null ? undefined : String(options.body)),
        redirect: 'manual',
        signal: controller.signal,
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) throw new Error('Redirect without a location');
        current = new URL(location, parsed.href).href;
        continue;
      }
      const contentType = response.headers.get('content-type') || '';
      const chunks = [];
      let total = 0;
      if (response.body && method !== 'HEAD') {
        const reader = response.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > REMOTE_FETCH_MAX_BYTES) {
            try { await reader.cancel(); } catch (_) {}
            throw new Error('Response is larger than 5 MB');
          }
          chunks.push(Buffer.from(value));
        }
      }
      return {
        status: response.status,
        statusText: response.statusText,
        url: current,
        contentType,
        text: Buffer.concat(chunks).toString('utf8'),
      };
    }
    throw new Error('Too many redirects');
  } catch (error) {
    if (error && error.name === 'AbortError') throw new Error('The request timed out');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

ipcMain.handle('remote:fetch', safeHandler((options) => remoteFetchText(options || {})));

const terminalSessions = new Map();
let terminalCounter = 0;

function spawnTerminalSession(opts = {}) {
  const os = require('os');
  const home = os.homedir();
  let cwd = opts.cwd ? String(opts.cwd) : home;
  try { if (!fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) cwd = home; } catch (_) { cwd = home; }
  const shell = fs.existsSync('/bin/zsh') ? '/bin/zsh' : (process.env.SHELL || '/bin/bash');
  const child = spawn(shell, ['-f'], {
    cwd,
    env: { ...process.env, TERM: 'dumb', PS1: '', PROMPT: '' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const id = 'term-' + (++terminalCounter) + '-' + Date.now().toString(36);
  const session = {
    id, child, cwd, buffer: '', waiters: [], counter: 0, closed: false,
    consume(data) {
      this.buffer += data.toString('utf8');
      this.flush();
    },
    flush() {
      while (this.waiters.length) {
        const waiter = this.waiters[0];
        const idx = this.buffer.indexOf(waiter.marker);
        if (idx === -1) break;
        const lineEnd = this.buffer.indexOf('\n', idx);
        if (lineEnd === -1) break;
        const rawLine = this.buffer.slice(idx, lineEnd).trim();
        const output = this.buffer.slice(0, idx).replace(/\r/g, '');
        this.buffer = this.buffer.slice(lineEnd + 1);
        this.waiters.shift();
        const match = rawLine.match(/^__AKRA_END_\d+_(\d+)_(.*)__$/);
        const exitCode = match ? Number(match[1]) : 0;
        const newCwd = match && match[2] ? match[2] : waiter.cwd;
        this.cwd = newCwd;
        clearTimeout(waiter.timer);
        if (waiter.sessionClosed) waiter.sessionClosed(output);
        else waiter.resolve({ output, exitCode, cwd: newCwd });
      }
    },
  };
  child.stdout.on('data', (d) => session.consume(d));
  child.stderr.on('data', (d) => session.consume(d));
  child.on('exit', (code) => {
    session.closed = true;
    const waiters = session.waiters.splice(0);
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
      waiter.resolve({ output: session.buffer.replace(/\r/g, ''), exitCode: code == null ? 1 : code, cwd: session.cwd, closed: true });
    }
    session.buffer = '';
  });
  child.on('error', (error) => {
    session.closed = true;
    const waiters = session.waiters.splice(0);
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
  });
  terminalSessions.set(id, session);
  // Load the user's shell profile once so aliases and PATH behave like a real shell.
  session.counter += 1;
  const n = session.counter;
  const marker = `__AKRA_END_${n}_`;
  const waiter = {
    marker, cwd,
    timer: setTimeout(() => {}, 10),
    resolve: () => {}, reject: () => {},
  };
  clearTimeout(waiter.timer);
  session.waiters.push(waiter);
  child.stdin.write(`[ -f ~/.zshrc ] && source ~/.zshrc >/dev/null 2>&1\nprintf '${marker}%s_%s__\\n' "$?" "$PWD"\n`);
  return { id, cwd: home, shell, home };
}

ipcMain.handle('terminal:start', safeHandler(async (opts) => spawnTerminalSession(opts || {})));

ipcMain.handle('terminal:write', safeHandler(async (input) => {
  const session = terminalSessions.get(String(input && input.id || ''));
  if (!session) throw new Error('Terminal session not found');
  if (session.closed) throw new Error('Terminal session has ended');
  const command = String(input && input.command != null ? input.command : '').replace(/\r/g, '').trim();
  if (!command) return { output: '', exitCode: 0, cwd: session.cwd };
  if (command === 'exit' || command === 'logout') {
    try { session.child.stdin.write('exit\n'); } catch (_) {}
    return { output: '', exitCode: 0, cwd: session.cwd, closed: true };
  }
  const n = ++session.counter;
  const marker = `__AKRA_END_${n}_`;
  return new Promise((resolve, reject) => {
    const waiter = {
      marker,
      cwd: session.cwd,
      resolve,
      reject,
      timer: setTimeout(() => {
        const idx = session.waiters.indexOf(waiter);
        if (idx >= 0) session.waiters.splice(idx, 1);
        const output = session.buffer.replace(/\r/g, '');
        session.buffer = '';
        resolve({ output, exitCode: 124, cwd: session.cwd, timedOut: true });
      }, 30000),
    };
    session.waiters.push(waiter);
    try {
      session.child.stdin.write(command + '\n');
      session.child.stdin.write(`printf '${marker}%s_%s__\\n' "$?" "$PWD"\n`);
    } catch (error) {
      const idx = session.waiters.indexOf(waiter);
      if (idx >= 0) session.waiters.splice(idx, 1);
      clearTimeout(waiter.timer);
      reject(error);
    }
  });
}));

ipcMain.handle('terminal:stop', safeHandler(async (input) => {
  const id = String(input && input.id || '');
  const session = terminalSessions.get(id);
  if (!session) return { stopped: true };
  terminalSessions.delete(id);
  try { session.child.kill(); } catch (_) {}
  return { stopped: true };
}));

ipcMain.handle('feed:list', safeHandler(async () => ({ feeds: await feedStore.listFeeds() })));
ipcMain.handle('feed:add', safeHandler(async (feed) => ({ feed: await feedStore.addFeed(feed) })));
ipcMain.handle('feed:remove', safeHandler(async (id) => ({ removed: await feedStore.removeFeed(id) })));
ipcMain.handle('feed:refresh', safeHandler(async (id) => ({ summary: await feedService.refresh(id) })));
ipcMain.handle('feed:items', safeHandler(async (query) => ({ items: await feedStore.listItems(query) })));

ipcMain.handle('inbox:accounts', safeHandler(async () => ({ accounts: await mailBridge.listAccounts() })));
ipcMain.handle('inbox:add-account', safeHandler((account) => mailBridge.addAccount(account)));
ipcMain.handle('inbox:remove-account', safeHandler(async (id) => ({ removed: await mailBridge.removeAccount(id) })));
ipcMain.handle('inbox:sync', safeHandler(async (id, options) => {
  const result = await mailBridge.sync(id, options);
  await mirrorInbox(id);
  return result;
}));
ipcMain.handle('inbox:messages', safeHandler(async (id) => {
  const messages = await mailBridge.messages(id);
  await mirrorInbox(id);
  return { messages };
}));
ipcMain.handle('inbox:mark-read', safeHandler(async (id, uid) => {
  const result = await mailBridge.markRead(id, uid);
  unifiedDb.markRead('email:' + id + ':' + String(uid), true);
  return result;
}));
ipcMain.handle('inbox:send', safeHandler((message) => mailBridge.send(message)));

// Unified inbox: emails, social DMs, comments and mentions in one list.
ipcMain.handle('unified:list', safeHandler((query) => ({ messages: unifiedDb.listMessages(query) })));
ipcMain.handle('unified:stats', safeHandler(async () => ({
  backend: unifiedDb.backend,
  platforms: unifiedDb.counts(),
})));
ipcMain.handle('unified:mark-read', safeHandler(async (id, read) => ({
  read: await unifiedDb.markRead(id, read !== false),
})));
ipcMain.handle('unified:mark-all-read', safeHandler(async (platform) => ({
  changed: await unifiedDb.markAllRead({ platform: platform || '' }),
})));
ipcMain.handle('unified:get', safeHandler(async (id) => ({ message: await unifiedDb.getMessage(id) })));

ipcMain.handle('social:platforms', safeHandler(async () => ({ platforms: socialBridge.platforms() })));
ipcMain.handle('social:accounts', safeHandler(async () => ({ accounts: await socialBridge.listAccounts() })));
ipcMain.handle('social:add-account', safeHandler((account) => socialBridge.addAccount(account)));
ipcMain.handle('social:remove-account', safeHandler(async (id) => {
  const removed = await socialBridge.removeAccount(id);
  if (removed) unifiedDb.removeAccount(id);
  return { removed };
}));
ipcMain.handle('social:sync', safeHandler(async (id) => {
  const result = await socialBridge.sync(id);
  const stored = unifiedDb.upsertMessages(result.messages);
  return { synced: stored.total, added: stored.added, errors: result.errors };
}));
ipcMain.handle('social:sync-all', safeHandler(async () => {
  const result = await socialBridge.sync();
  const stored = unifiedDb.upsertMessages(result.messages);
  return { synced: stored.total, added: stored.added, errors: result.errors };
}));
ipcMain.handle('social:reply', safeHandler(async (request) => {
  const message = await unifiedDb.getMessage(request && request.messageId);
  if (!message) throw new Error('That message is no longer in the inbox');
  return socialBridge.reply({ message, text: request && request.text });
}));

// ============================================================
// CLOVE: the Clove board card
// A Mac app window cannot open inside another app, so the card draws the same
// screens from the Clove repo, with the data Clove reads on this Mac.
// ============================================================
const CLOVE_APP = '/Applications/Clove.app';
const CLOVE_SKILL_ROOTS = [
  { id: 'agents', label: 'Agents', dir: path.join(os.homedir(), '.agents', 'skills') },
  { id: 'claude', label: 'Claude', dir: path.join(os.homedir(), '.claude', 'skills') },
  { id: 'cursor', label: 'Cursor', dir: path.join(os.homedir(), '.cursor', 'skills') },
  { id: 'codex', label: 'Codex', dir: path.join(os.homedir(), '.codex', 'skills') },
];
const CLOVE_INSTRUCTION_FILES = [
  'CLAUDE.md',
  'AGENTS.md',
  'GEMINI.md',
  '.cursorrules',
  path.join('.github', 'copilot-instructions.md'),
  path.join('.cursor', 'rules'),
];

function cloveRunning() {
  try {
    return Boolean(execFileSync('pgrep', ['-x', 'Clove'], { encoding: 'utf8' }).trim());
  } catch (_) {
    return false;
  }
}

function readSkillFrontMatter(file) {
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8').slice(0, 8000);
  } catch (_) {
    return {};
  }
  const meta = {};
  const block = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (block) {
    block[1].split(/\r?\n/).forEach((line) => {
      const pair = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
      if (!pair) return;
      meta[pair[1].toLowerCase()] = pair[2].replace(/^["']|["']$/g, '').trim();
    });
  }
  if (!meta.description) {
    const line = text
      .split(/\r?\n/)
      .find((item) => item.trim() && !item.startsWith('---') && !item.startsWith('#'));
    if (line) meta.description = line.trim();
  }
  return meta;
}

function countFiles(dir, filter) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((entry) => (filter ? filter(entry.name) : true))
      .length;
  } catch (_) {
    return 0;
  }
}

function cloveSkills() {
  const skills = [];
  const sources = [];
  const seen = new Set();
  CLOVE_SKILL_ROOTS.forEach((root) => {
    let entries = [];
    try {
      entries = fs.readdirSync(root.dir, { withFileTypes: true });
    } catch (_) {
      return;
    }
    let count = 0;
    entries.forEach((entry) => {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) return;
      const dir = path.join(root.dir, entry.name);
      const file = path.join(dir, 'SKILL.md');
      if (!fs.existsSync(file)) return;
      // One skill linked into several folders shows once, under the first root.
      let real = file;
      try {
        real = fs.realpathSync(file);
      } catch (_) {}
      if (seen.has(real)) return;
      seen.add(real);
      const meta = readSkillFrontMatter(file);
      skills.push({
        name: meta.name || entry.name,
        description: meta.description || '',
        source: root.label,
        path: dir,
        file,
      });
      count += 1;
    });
    if (count) sources.push({ id: root.id, label: root.label, count });
  });
  skills.sort((a, b) => a.name.localeCompare(b.name));
  return { skills, sources };
}

function cloveMcpCount() {
  const names = new Set();
  const files = [
    path.join(os.homedir(), '.claude.json'),
    path.join(os.homedir(), '.cursor', 'mcp.json'),
    path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json'),
  ];
  files.forEach((file) => {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      Object.keys((data && data.mcpServers) || {}).forEach((name) => names.add(name));
    } catch (_) {}
  });
  try {
    const toml = fs.readFileSync(path.join(os.homedir(), '.codex', 'config.toml'), 'utf8');
    const found = toml.match(/^\[mcp_servers\.([^\]]+)\]/gm) || [];
    found.forEach((line) => names.add(line.replace(/^\[mcp_servers\.|\]$/g, '').trim()));
  } catch (_) {}
  return names.size;
}

function cloveOverview() {
  const home = os.homedir();
  const { skills, sources } = cloveSkills();
  const instructions = CLOVE_INSTRUCTION_FILES.filter((name) => fs.existsSync(path.join(home, name))).length;
  return {
    skills,
    sources,
    instructions,
    mcp: cloveMcpCount(),
    rules: countFiles(path.join(home, '.cursor', 'rules'), (name) => name.endsWith('.mdc')),
    commands: countFiles(path.join(home, '.claude', 'commands'), (name) => name.endsWith('.md')),
    subagents: countFiles(path.join(home, '.claude', 'agents'), (name) => name.endsWith('.md')),
    running: cloveRunning(),
  };
}

ipcMain.handle('clove:overview', safeHandler(async () => cloveOverview()));
ipcMain.handle('clove:activate', safeHandler(async () => {
  if (!fs.existsSync(CLOVE_APP)) throw new Error('Clove is not in /Applications');
  // `open -a` starts Clove or brings the open app to the front.
  execFileSync('open', ['-a', 'Clove']);
  return {};
}));
ipcMain.handle('clove:open', safeHandler(async () => {
  const error = await shell.openPath(CLOVE_APP);
  if (error) throw new Error(error);
  return {};
}));

// ============================================================
// PUREMAC: the PureMac board card
// PureMac is a native SwiftUI app, so the card draws the same window from the
// PureMac repo and fills it with the disk and cache data on this Mac.
// ============================================================
const PUREMAC_APP = '/Applications/PureMac.app';
const PUREMAC_CATEGORIES = [
  { id: 'user-cache', label: 'User Cache', dir: ['Library', 'Caches'] },
  { id: 'mail', label: 'Mail Files', dir: ['Library', 'Containers', 'com.apple.mail', 'Data', 'Library', 'Mail Downloads'] },
  { id: 'logs', label: 'Logs', dir: ['Library', 'Logs'] },
  { id: 'xcode', label: 'Xcode Junk', dir: ['Library', 'Developer', 'Xcode', 'DerivedData'] },
  { id: 'ai', label: 'AI Apps', dir: ['.ollama', 'models'] },
  { id: 'trash', label: 'Trash Bins', dir: ['.Trash'] },
  { id: 'brew', label: 'Brew Cache', dir: ['Library', 'Caches', 'Homebrew'] },
  { id: 'node', label: 'Node Cache', dir: ['.npm', '_cacache'] },
];

// `du -sk` measures a whole folder in one process; walking 20 GB in JS is slow.
function puremacDu(paths) {
  return new Promise((resolve) => {
    if (!paths.length) {
      resolve([]);
      return;
    }
    execFile('du', ['-sk'].concat(paths), { timeout: 25000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => {
      const rows = String(stdout || '')
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => {
          const match = line.match(/^(\d+)\s+(.+)$/);
          return match ? { bytes: Number(match[1]) * 1024, path: match[2] } : null;
        })
        .filter(Boolean);
      // A timeout still returns the rows du printed before it was killed.
      resolve(rows);
    });
  });
}

function puremacDisk() {
  try {
    const stat = fs.statfsSync('/');
    const total = stat.blocks * stat.bsize;
    const free = stat.bavail * stat.bsize;
    return { total, used: Math.max(0, total - free), free };
  } catch (_) {
    return { total: 0, used: 0, free: 0 };
  }
}

function puremacAppCount() {
  let count = 0;
  ['/Applications', path.join(os.homedir(), 'Applications')].forEach((dir) => {
    try {
      count += fs.readdirSync(dir).filter((name) => name.endsWith('.app')).length;
    } catch (_) {}
  });
  return count;
}

function puremacRunning() {
  try {
    return Boolean(execFileSync('pgrep', ['-x', 'PureMac'], { encoding: 'utf8' }).trim());
  } catch (_) {
    return false;
  }
}

async function puremacScan() {
  const home = os.homedir();
  const categories = [];
  const items = [];
  await Promise.all(PUREMAC_CATEGORIES.map(async (category) => {
    const root = path.join(home, ...category.dir);
    let children = [];
    try {
      children = fs.readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
        .map((entry) => path.join(root, entry.name));
    } catch (_) {
      return;
    }
    const rows = await puremacDu(children);
    let total = 0;
    rows.forEach((row) => {
      total += row.bytes;
      // A 1 MB floor keeps the list short enough to read.
      if (row.bytes < 1024 * 1024) return;
      items.push({
        name: path.basename(row.path),
        path: row.path,
        category: category.label,
        categoryId: category.id,
        bytes: row.bytes,
      });
    });
    if (total) categories.push({ id: category.id, label: category.label, bytes: total, count: rows.length });
  }));
  items.sort((a, b) => b.bytes - a.bytes);
  categories.sort((a, b) => b.bytes - a.bytes);
  return { categories, items: items.slice(0, 200), scannedAt: Date.now() };
}

ipcMain.handle('puremac:overview', safeHandler(async () => ({
  disk: puremacDisk(),
  apps: puremacAppCount(),
  running: puremacRunning(),
  installed: fs.existsSync(PUREMAC_APP),
})));
ipcMain.handle('puremac:scan', safeHandler(() => puremacScan()));
ipcMain.handle('puremac:open', safeHandler(async () => {
  if (!fs.existsSync(PUREMAC_APP)) {
    // No app on this Mac: send the user to the signed download.
    await shell.openExternal('https://github.com/momenbasel/PureMac/releases/latest');
    return { installed: false };
  }
  execFileSync('open', ['-a', 'PureMac']);
  return { installed: true };
}));

// ============================================================
// CLOUD POOL: the cloud-pool board card
// Drops files into ~/CloudPool/_Pool_Inbox, sorts them by type, and copies
// the inbox into <remote>:/CloudPool on every rclone remote that is linked.
// Sign-ins always happen in Terminal/rclone; the app never sees a password.
// ============================================================
const CLOUD_POOL_ROOT = path.join(os.homedir(), 'CloudPool');
const CLOUD_POOL_INBOX = path.join(CLOUD_POOL_ROOT, '_Pool_Inbox');
const CLOUD_POOL_SCRIPT = path.join(CLOUD_POOL_ROOT, '_Scripts', 'sync-all.sh');
const CLOUD_POOL_INSTALLER = path.join(os.homedir(), 'Downloads', 'install-cloudpool.sh');
const CLOUD_POOL_RCLONE_DOCS = 'https://rclone.org/install/';
const CLOUD_POOL_CATEGORIES = [
  ['Photos', ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.heic', '.svg']],
  ['Videos', ['.mp4', '.mov', '.mkv', '.avi', '.webm']],
  ['Docs', ['.pdf', '.doc', '.docx', '.txt', '.md', '.rtf', '.xls', '.xlsx', '.ppt', '.pptx', '.pages', '.numbers', '.key']],
  ['Archives', ['.zip', '.rar', '.7z', '.dmg', '.tar', '.gz', '.tgz']],
];
const CLOUD_POOL_PROVIDERS = [
  { name: 'Blomp', gb: 40, url: 'https://www.blomp.com', key: 'blomp', backend: 'swift' },
  { name: 'TeraBox', gb: 30, url: 'https://www.terabox.com', key: 'terabox', backend: null },
  { name: 'Drime', gb: 20, url: 'https://drime.cloud', key: 'drime', backend: 'drime' },
  { name: 'Google Drive', gb: 15, url: 'https://drive.google.com', key: 'drive', backend: 'drive' },
  { name: 'kDrive', gb: 15, url: 'https://www.infomaniak.com/en/products/kdrive', key: 'kdrive', backend: 'kdrive' },
  { name: 'Filen', gb: 10, url: 'https://filen.io', key: 'filen', backend: 'filen' },
  { name: 'Icedrive', gb: 10, url: 'https://www.icedrive.net', key: 'icedrive', backend: null },
  { name: 'pCloud', gb: 4, url: 'https://www.pcloud.com', key: 'pcloud', backend: 'pcloud' },
];
const CLOUD_POOL_TOTAL_GB = CLOUD_POOL_PROVIDERS.reduce((sum, provider) => sum + provider.gb, 0);

function cloudPoolCategory(name) {
  const lower = String(name || '').toLowerCase();
  for (const [category, exts] of CLOUD_POOL_CATEGORIES) {
    if (exts.some((ext) => lower.endsWith(ext))) return category;
  }
  return 'Other';
}

function cloudPoolEnsureDirs() {
  ['Photos', 'Videos', 'Docs', 'Archives', 'Other'].forEach((category) => {
    try { fs.mkdirSync(path.join(CLOUD_POOL_INBOX, category), { recursive: true }); } catch (_) {}
  });
}

function cloudPoolUniquePath(dir, name) {
  const base = path.basename(String(name || 'file'));
  let candidate = path.join(dir, base);
  if (!fs.existsSync(candidate)) return candidate;
  const ext = path.extname(base);
  const stem = base.slice(0, base.length - ext.length);
  for (let index = 2; index < 10000; index += 1) {
    candidate = path.join(dir, `${stem} (${index})${ext}`);
    if (!fs.existsSync(candidate)) return candidate;
  }
  return path.join(dir, `${stem}-${Date.now()}${ext}`);
}

async function cloudPoolCopyOne(src) {
  const stats = await fs.promises.stat(src);
  const category = cloudPoolCategory(src);
  if (stats.isDirectory()) {
    const added = [];
    const walk = async (dir) => {
      const entries = await fs.promises.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        const child = path.join(dir, entry.name);
        if (entry.isDirectory()) await walk(child);
        else if (entry.isFile()) added.push(await cloudPoolCopyOne(child));
      }
    };
    await walk(src);
    return added;
  }
  const dest = cloudPoolUniquePath(path.join(CLOUD_POOL_INBOX, category), path.basename(src));
  await fs.promises.copyFile(src, dest);
  return { name: path.basename(dest), category, bytes: stats.size };
}

async function cloudPoolCopy(paths) {
  cloudPoolEnsureDirs();
  const added = [];
  for (const src of Array.isArray(paths) ? paths : []) {
    if (!src || typeof src !== 'string') continue;
    try {
      if (!fs.existsSync(src)) continue;
      const result = await cloudPoolCopyOne(src);
      (Array.isArray(result) ? result : [result]).forEach((item) => { if (item) added.push(item); });
    } catch (_) {}
  }
  return added;
}

async function cloudPoolStats() {
  const counts = { Photos: 0, Videos: 0, Docs: 0, Archives: 0, Other: 0 };
  const recent = [];
  let files = 0;
  let bytes = 0;
  for (const category of Object.keys(counts)) {
    const dir = path.join(CLOUD_POOL_INBOX, category);
    let entries = [];
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (_) { continue; }
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const full = path.join(dir, entry.name);
      let size = 0;
      let modified = 0;
      try {
        const info = await fs.promises.stat(full);
        size = info.size;
        modified = info.mtimeMs;
      } catch (_) {}
      counts[category] += 1;
      files += 1;
      bytes += size;
      recent.push({ name: entry.name, category, bytes: size, modified });
    }
  }
  recent.sort((a, b) => b.modified - a.modified);
  return { counts, files, bytes, recent: recent.slice(0, 12) };
}

function cloudPoolExec(command, args, options = {}) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: 20000, maxBuffer: 24 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
      resolve({
        code: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
        missing: Boolean(error && error.code === 'ENOENT'),
        stdout: String(stdout || ''),
        stderr: String(stderr || ''),
      });
    });
  });
}

async function cloudPoolRemotes() {
  if (!fs.existsSync(CLOUD_POOL_INBOX)) cloudPoolEnsureDirs();
  const result = await cloudPoolExec('rclone', ['listremotes']);
  if (result.missing) return null;
  if (result.code !== 0) return [];
  return result.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function cloudPoolRemoteMatches(remote, key) {
  const name = String(remote || '').replace(/:$/, '').toLowerCase();
  const tokens = name.split(/[^a-z0-9]+/).filter(Boolean);
  return name === key || tokens.includes(key);
}

function cloudPoolProviderState(remotes) {
  return CLOUD_POOL_PROVIDERS.map((provider) => {
    const match = (remotes || []).find((remote) => cloudPoolRemoteMatches(remote, provider.key));
    return { ...provider, linked: Boolean(match), remote: match ? match.replace(/:$/, '') : null };
  });
}

function cloudPoolTerminal(title, lines) {
  const file = path.join(os.tmpdir(), `cloudpool-${Date.now().toString(36)}.command`);
  fs.writeFileSync(
    file,
    '#!/bin/bash\nclear\necho "' + String(title).replace(/["\\$`]/g, '') + '"\necho ""\n' + lines.join('\n') + '\n',
    { mode: 0o755 }
  );
  try { fs.chmodSync(file, 0o755); } catch (_) {}
  const child = spawn('open', ['-a', 'Terminal', file], { detached: true, stdio: 'ignore' });
  child.unref();
  return file;
}

const cloudPoolUploads = new Map();

ipcMain.handle('cloudpool:overview', safeHandler(async () => {
  const remotes = await cloudPoolRemotes();
  return {
    installed: fs.existsSync(CLOUD_POOL_SCRIPT),
    rclone: remotes !== null,
    inbox: CLOUD_POOL_INBOX,
    remotes: remotes || [],
    providers: cloudPoolProviderState(remotes),
    totalGb: CLOUD_POOL_TOTAL_GB,
    stats: await cloudPoolStats(),
  };
}));

ipcMain.handle('cloudpool:add-files', safeHandler(async (mode) => {
  const result = await dialog.showOpenDialog(mainWindow || undefined, {
    title: mode === 'folder' ? 'Add a folder to your pool' : 'Add files to your pool',
    properties: mode === 'folder' ? ['openDirectory', 'multiSelections'] : ['openFile', 'multiSelections'],
  });
  if (result.canceled || !result.filePaths.length) return { added: [] };
  const added = await cloudPoolCopy(result.filePaths);
  return { added, stats: await cloudPoolStats() };
}));

ipcMain.handle('cloudpool:add-paths', safeHandler(async (paths) => {
  const added = await cloudPoolCopy(paths);
  return { added, stats: await cloudPoolStats() };
}));

ipcMain.handle('cloudpool:drop-begin', safeHandler((payload) => {
  const name = path.basename(String((payload && payload.name) || 'dropped-file'));
  const id = 'cp-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  const tmp = path.join(os.tmpdir(), id + '-' + name);
  const handle = fs.openSync(tmp, 'w');
  cloudPoolUploads.set(id, { handle, tmp, name, received: 0 });
  return { id, name };
}));

ipcMain.handle('cloudpool:drop-chunk', safeHandler((id, chunk) => {
  const upload = cloudPoolUploads.get(id);
  if (!upload) throw new Error('That upload has expired');
  const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
  fs.writeSync(upload.handle, buffer);
  upload.received += buffer.length;
  return { received: upload.received };
}));

ipcMain.handle('cloudpool:drop-finish', safeHandler(async (id) => {
  const upload = cloudPoolUploads.get(id);
  if (!upload) throw new Error('That upload has expired');
  cloudPoolUploads.delete(id);
  fs.closeSync(upload.handle);
  cloudPoolEnsureDirs();
  const category = cloudPoolCategory(upload.name);
  const dest = cloudPoolUniquePath(path.join(CLOUD_POOL_INBOX, category), upload.name);
  await fs.promises.rename(upload.tmp, dest).catch(async () => {
    await fs.promises.copyFile(upload.tmp, dest);
    await fs.promises.unlink(upload.tmp).catch(() => {});
  });
  return { added: [{ name: path.basename(dest), category }], stats: await cloudPoolStats() };
}));

ipcMain.handle('cloudpool:drop-cancel', safeHandler((id) => {
  const upload = cloudPoolUploads.get(id);
  if (!upload) return {};
  cloudPoolUploads.delete(id);
  try { fs.closeSync(upload.handle); } catch (_) {}
  try { fs.unlinkSync(upload.tmp); } catch (_) {}
  return {};
}));

ipcMain.handle('cloudpool:sync-one', safeHandler(async (remote) => {
  const name = String(remote || '').replace(/:$/, '');
  if (!/^[A-Za-z0-9_.-]+$/.test(name)) throw new Error('That remote name looks wrong');
  cloudPoolEnsureDirs();
  const result = await cloudPoolExec(
    'rclone',
    ['copy', CLOUD_POOL_INBOX, name + ':/CloudPool', '--transfers', '4', '--checkers', '8',
      '--create-empty-src-dirs', '--stats-one-line', '--stats', '10s', '-v'],
    { timeout: 30 * 60 * 1000 }
  );
  const lines = (result.stdout + '\n' + result.stderr)
    .split(/\r?\n/)
    .map((line) => line.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').trim())
    .filter(Boolean);
  const notes = result.code === 0
    ? lines.filter((line) => /(NOTICE|ERROR|Copied|Transferred)/i.test(line)).slice(-3)
    : lines.slice(-4);
  return { remote: name, ok: result.code === 0, notes, stats: await cloudPoolStats() };
}));

ipcMain.handle('cloudpool:usage', safeHandler(async (remote) => {
  const result = await cloudPoolExec('rclone', ['about', String(remote || '').replace(/:$/, '') + ':'], { timeout: 10000 });
  let used = '';
  let total = '';
  result.stdout.split(/\r?\n/).forEach((line) => {
    const value = line.split(':').slice(1).join(':').trim();
    if (/^used:/i.test(line)) used = value;
    else if (/^total:/i.test(line)) total = value;
  });
  return { used, total };
}));

ipcMain.handle('cloudpool:link', safeHandler(async (key, name, backend) => {
  const provider = CLOUD_POOL_PROVIDERS.find((item) => item.key === key) || { name, url: '', backend };
  if (!provider.backend) {
    await shell.openExternal(provider.url);
    return {
      webOnly: true,
      message: provider.name + ' has no official rclone backend yet — sign in on the web and use its app to upload.',
    };
  }
  cloudPoolTerminal(
    'Cloud Pool · link ' + provider.name,
    [
      'echo "When rclone asks, accept the name: ' + provider.key + '"',
      'echo "Backend: ' + provider.backend + ' — finish the sign-in in your browser."',
      'echo ""',
      'rclone config create ' + provider.key + ' ' + provider.backend,
      'echo ""',
      'echo "Done. Close this window and press Refresh in Cloud Pool."',
    ]
  );
  return { launched: true };
}));

ipcMain.handle('cloudpool:rclone-config', safeHandler(async () => {
  cloudPoolTerminal('Cloud Pool · rclone config', [
    'echo "n  = new remote"',
    'echo "Type the cloud name you want, pick its type, then sign in in the browser."',
    'echo "q  = quit when you are done."',
    'echo ""',
    'rclone config',
  ]);
  return { launched: true };
}));

ipcMain.handle('cloudpool:install', safeHandler(async () => {
  if (!fs.existsSync(CLOUD_POOL_INSTALLER)) {
    return { command: 'bash ~/Downloads/install-cloudpool.sh' };
  }
  cloudPoolTerminal('Cloud Pool · installer', [
    'bash "' + CLOUD_POOL_INSTALLER + '"',
    'echo ""',
    'echo "Installer finished. Go back to Cloud Pool → Setup → Link your clouds."',
  ]);
  return { launched: true };
}));

ipcMain.handle('cloudpool:one-click', safeHandler(async () => {
  const installer = fs.existsSync(CLOUD_POOL_INSTALLER)
    ? 'bash "' + CLOUD_POOL_INSTALLER + '"'
    : 'echo "Installer not found in ~/Downloads — install rclone with: brew install rclone"';
  const hints = CLOUD_POOL_PROVIDERS
    .map((provider) => 'echo "   • ' + provider.name + ': name it ' + provider.key + '"')
    .join('\n');
  cloudPoolTerminal('Cloud Pool · one-click setup', [
    'echo "Step 1/2 — installing the pool"',
    installer,
    'echo ""',
    'echo "Step 2/2 — linking clouds"',
    'echo "For each cloud: n → name → type → sign in in the browser. q to quit."',
    hints,
    'echo ""',
    'rclone config',
  ]);
  return { launched: true };
}));

ipcMain.handle('cloudpool:open', safeHandler(async () => {
  cloudPoolEnsureDirs();
  const error = await shell.openPath(CLOUD_POOL_INBOX);
  if (error) throw new Error(error);
  return { path: CLOUD_POOL_INBOX };
}));

ipcMain.handle('cloudpool:open-docs', safeHandler(async () => {
  await shell.openExternal(CLOUD_POOL_RCLONE_DOCS);
  return {};
}));

ipcMain.handle('cloudpool:open-site', safeHandler(async (url) => {
  if (!/^https?:\/\//i.test(String(url || ''))) throw new Error('That link looks wrong');
  await shell.openExternal(url);
  return {};
}));

let cloudPoolWindow = null;
function openCloudPool() {
  if (cloudPoolWindow && !cloudPoolWindow.isDestroyed()) {
    cloudPoolWindow.show();
    cloudPoolWindow.focus();
    return { ok: true, reused: true };
  }
  cloudPoolWindow = new BrowserWindow({
    width: 1040,
    height: 760,
    minWidth: 780,
    minHeight: 560,
    title: 'Cloud Pool',
    backgroundColor: '#f5f5f7',
    show: false,
    webPreferences: {
      preload: path.join(ROOT, 'preload.bundle.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  cloudPoolWindow.loadURL('http://127.0.0.1:' + tbPort + '/renderer/widgets/cloud-pool/index.html?standalone=1');
  cloudPoolWindow.once('ready-to-show', () => cloudPoolWindow.show());
  cloudPoolWindow.on('closed', () => { cloudPoolWindow = null; });
  return { ok: true };
}

ipcMain.handle('cloudpool:open-window', safeHandler(async () => openCloudPool()));

// Cloud Pool Finder backend (listing, search, trash, favorites, local Vision, setup bot).
require('./cloud-pool-fs').registerCloudPool(ipcMain, safeHandler, {
  ownerToken: OMB_OWNER_TOKEN,
  ombApiPort: OMB_API_PORT,
  ombUiPort: OMB_UI_PORT,
  startStack: startRakazoStack,
  openExternal: (url) => shell.openExternal(url),
  openPath: (target) => shell.openPath(target),
});

// First-run onboarding backend (provider connections + one-click OpenMausBot setup bots).
require('./onboarding').registerOnboarding(ipcMain, safeHandler, {
  ownerToken: OMB_OWNER_TOKEN,
  ombApiPort: OMB_API_PORT,
  ombUiPort: OMB_UI_PORT,
  userDataDir: app.getPath('userData'),
  vault: vaultService,
  startStack: startRakazoStack,
  openExternal: (url) => shell.openExternal(url),
});

// ============================================================
// ROWEL: the Rowel board card
// Rowel is a Tauri app: its React window is only a view over a Rust core that
// holds the key, so the card draws the app's lock screen and never sees a
// secret. The vault opens in the app.
// ============================================================
const ROWEL_APP = '/Applications/Rowel.app';

function rowelVersion() {
  try {
    return execFileSync('defaults', ['read', path.join(ROWEL_APP, 'Contents', 'Info'), 'CFBundleShortVersionString'], {
      encoding: 'utf8',
    }).trim();
  } catch (_) {
    return '';
  }
}

ipcMain.handle('rowel:status', safeHandler(async () => {
  const installed = fs.existsSync(ROWEL_APP);
  let running = false;
  if (installed) {
    try {
      running = Boolean(execFileSync('pgrep', ['-x', 'Rowel'], { encoding: 'utf8' }).trim());
    } catch (_) {}
  }
  return { installed, running, version: installed ? rowelVersion() : '' };
}));
ipcMain.handle('rowel:open', safeHandler(async () => {
  if (!fs.existsSync(ROWEL_APP)) {
    // No app on this Mac: send the user to the signed download.
    await shell.openExternal('https://github.com/fwdai/rowel/releases/latest');
    return { installed: false };
  }
  execFileSync('open', ['-a', 'Rowel']);
  return { installed: true };
}));

const ATTACHMENT_MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.bmp': 'image/bmp',
  '.pdf': 'application/pdf', '.txt': 'text/plain', '.md': 'text/markdown',
  '.json': 'application/json', '.csv': 'text/csv', '.html': 'text/html',
  '.js': 'text/javascript', '.ts': 'text/typescript', '.tsx': 'text/typescript',
  '.css': 'text/css', '.xml': 'application/xml', '.zip': 'application/zip',
};
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

ipcMain.handle('pick-attachments', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    title: 'Attach files',
  });
  if (result.canceled || !result.filePaths.length) return { ok: false, files: [] };
  const files = result.filePaths.map((filePath) => {
    let size = 0;
    let dataUrl = '';
    const ext = path.extname(filePath).toLowerCase();
    const type = ATTACHMENT_MIME[ext] || 'application/octet-stream';
    try {
      size = fs.statSync(filePath).size;
      // The agent composer ingests attachments as data URLs. Skip files above
      // the cap so one huge pick cannot freeze the renderer or the model turn.
      if (size > 0 && size <= MAX_ATTACHMENT_BYTES) {
        dataUrl = `data:${type};base64,${fs.readFileSync(filePath).toString('base64')}`;
      }
    } catch (_) {}
    return { name: path.basename(filePath), path: filePath, type, size, dataUrl };
  });
  return { ok: true, files };
});

ipcMain.handle('save-attachment', async (_event, payload) => {
  try {
    const name = String((payload && payload.name) || 'attachment').replace(/[\/\\]/g, '_');
    const dataUrl = String((payload && payload.dataUrl) || '');
    const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) return { ok: false, error: 'Invalid file data.' };
    const buf = Buffer.from(match[2], 'base64');
    if (buf.length === 0) return { ok: false, error: 'Empty file.' };
    if (buf.length > MAX_ATTACHMENT_BYTES) return { ok: false, error: 'File is too large (max 20 MB).' };
    const dir = path.join(os.homedir(), 'Library', 'Application Support', 'ARGON', 'attachments');
    fs.mkdirSync(dir, { recursive: true });
    const safe = name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const filePath = path.join(dir, Date.now().toString(36) + '-' + safe);
    fs.writeFileSync(filePath, buf);
    return { ok: true, path: filePath, size: buf.length };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
});

// ============================================================
// UPDATES
// AKRA ships from this GitHub repo. The app watches the branch it was built
// from and raises an update button the moment GitHub has a commit the running
// build does not have. One press pulls that commit, rebuilds, swaps the app
// bundle and reopens AKRA. Installs that came from a GitHub Release keep using
// electron-updater.
// ============================================================
const updaterRules = require('../services/updater');

const UPDATE_CHECK_MIN_MS = 60 * 1000;
const UPDATE_API_TTL_MS = 5 * 60 * 1000;

let updateState = {
  status: 'idle', // idle | checking | current | available | updating | building | downloading | ready | error
  pending: false,
  canApply: false,
  method: 'checkout', // checkout | release
  channel: 'stable',
  currentVersion: app.getVersion(),
  currentCommit: null,
  remoteCommit: null,
  nextCommit: null,
  nextVersion: null,
  branch: null,
  phase: '',
  message: '',
  progress: null,
  error: null,
  notes: '',
  downloadUrl: null,
  feedUrl: null,
  writable: true,
  checkedAt: 0,
};
let updateBusy = false;
let lastUpdateCheckAt = 0;
let repoCache = { value: undefined, at: 0 };
let githubCommitCache = { sha: null, branch: null, at: 0 };
let npmBinCache = null;

function broadcastUpdate() {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('update:event', { ...updateState });
    }
  } catch (_) {}
}

function setUpdateState(patch) {
  updateState = { ...updateState, ...patch };
  broadcastUpdate();
  return updateState;
}

function updateLogPath() {
  return path.join(app.getPath('userData'), 'update.log');
}

function logUpdate(line) {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.appendFileSync(updateLogPath(), `[${new Date().toISOString()}] ${line}\n`);
  } catch (_) {}
}

function readBuildInfo() {
  try {
    const raw = fs.readFileSync(path.join(app.getAppPath(), 'build-info.json'), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_) {
    return null;
  }
}

function repoConfigPath() {
  return path.join(app.getPath('userData'), 'update-repo.json');
}

function readSavedRepo() {
  try {
    const parsed = JSON.parse(fs.readFileSync(repoConfigPath(), 'utf8'));
    return parsed && typeof parsed.path === 'string' ? parsed.path : null;
  } catch (_) {
    return null;
  }
}

function saveRepo(repoPath) {
  try {
    fs.mkdirSync(path.dirname(repoConfigPath()), { recursive: true });
    fs.writeFileSync(repoConfigPath(), JSON.stringify({ path: repoPath }, null, 2) + '\n');
  } catch (_) {}
}

function gitSync(repoPath, args, timeoutMs = 15000) {
  return execFileSync('git', ['-C', repoPath].concat(args), {
    encoding: 'utf8',
    timeout: timeoutMs,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

// ls-remote touches the network, so it must never block the main process.
function gitAsync(repoPath, args, timeoutMs = 25000) {
  return new Promise((resolve) => {
    const child = spawn('git', ['-C', repoPath].concat(args), {
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    let output = '';
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch (_) {}
      resolve('');
    }, timeoutMs);
    child.stdout.on('data', (chunk) => { output += chunk.toString(); });
    child.on('error', () => { clearTimeout(timer); resolve(''); });
    child.on('close', (code) => { clearTimeout(timer); resolve(code === 0 ? output : ''); });
  });
}

function resolveRepo(force = false) {
  const now = Date.now();
  if (!force && repoCache.value !== undefined &&
      (repoCache.value || now - repoCache.at < 5 * 60 * 1000)) {
    return repoCache.value || null;
  }
  const buildInfo = readBuildInfo() || {};
  const candidates = updaterRules.repoCandidates({
    buildRepoPath: buildInfo.repoPath,
    savedPath: readSavedRepo(),
    appPath: app.isPackaged ? null : app.getAppPath(),
    home: app.getPath('home'),
  });
  repoCache = { value: null, at: now };
  for (const candidate of candidates) {
    try {
      const top = gitSync(candidate, ['rev-parse', '--show-toplevel']);
      if (!top) continue;
      if (!updaterRules.repoUrlMatches(gitSync(top, ['remote', 'get-url', 'origin']))) continue;
      saveRepo(top);
      repoCache = { value: top, at: now };
      return top;
    } catch (_) {}
  }
  return null;
}

function updateBranch(repo) {
  const buildInfo = readBuildInfo() || {};
  let head = null;
  if (repo) {
    try { head = gitSync(repo, ['rev-parse', '--abbrev-ref', 'HEAD']); } catch (_) {}
  }
  return updaterRules.branchFor([buildInfo.branch, head]);
}

function localCommit(repo) {
  const buildInfo = readBuildInfo() || {};
  const stamped = updaterRules.normalizeSha(buildInfo.commit);
  if (stamped) return stamped;
  if (!repo) return null;
  try { return updaterRules.normalizeSha(gitSync(repo, ['rev-parse', 'HEAD'])); } catch (_) { return null; }
}

function githubCommit(branch) {
  const now = Date.now();
  if (githubCommitCache.sha && githubCommitCache.branch === branch &&
      now - githubCommitCache.at < UPDATE_API_TTL_MS) {
    return Promise.resolve(githubCommitCache.sha);
  }
  const apiUrl = `https://api.github.com/repos/${updaterRules.REPO_OWNER}/${updaterRules.REPO_NAME}/commits/${encodeURIComponent(branch)}`;
  return new Promise((resolve, reject) => {
    const request = https.get(apiUrl, {
      headers: { 'User-Agent': 'AKRA-update-check', Accept: 'application/vnd.github+json' },
    }, (response) => {
      let body = '';
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => {
        if (response.statusCode !== 200) {
          reject(new Error(response.statusCode === 404
            ? `GitHub has no branch “${branch}”`
            : `GitHub update check returned ${response.statusCode}`));
          return;
        }
        try {
          const sha = updaterRules.normalizeSha(JSON.parse(body).sha);
          if (!sha) throw new Error('GitHub returned no commit');
          githubCommitCache = { sha, branch, at: now };
          resolve(sha);
        } catch (error) {
          reject(error);
        }
      });
    });
    request.setTimeout(15000, () => request.destroy(new Error('GitHub did not answer in time')));
    request.on('error', reject);
  });
}

async function remoteCommit(repo, branch) {
  if (repo) {
    const output = await gitAsync(repo, ['ls-remote', 'origin', 'refs/heads/' + branch]);
    const sha = updaterRules.parseLsRemote(output, branch);
    if (sha) return sha;
  }
  return githubCommit(branch);
}

function hasReleaseUpdates() {
  return !!(autoUpdater && app.isPackaged && process.resourcesPath &&
    fs.existsSync(path.join(process.resourcesPath, 'app-update.yml')));
}

// The Swift app ships from GitHub Releases only. It reads latest.json from the
// latest release, compares versions, downloads the zipped bundle and swaps the
// app bundle in place. ~/Library/Application Support/ARGON is never touched.
function isReleaseApp() {
  return !!(app.isPackaged && !hasReleaseUpdates() && process.env.AKRA_PACKAGED === '1');
}

function fetchJson(url, redirects = 5) {
  return new Promise((resolve, reject) => {
    let parsed;
    try { parsed = new URL(url); } catch (_) { reject(new Error('The update feed address is not valid.')); return; }
    const client = parsed.protocol === 'http:' ? http : parsed.protocol === 'https:' ? https : null;
    if (!client) { reject(new Error('The update feed must use GitHub over HTTPS.')); return; }
    const request = client.get(parsed, { headers: { 'User-Agent': 'AKRA-update-check', Accept: 'application/json' } }, (response) => {
      if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
        response.resume();
        if (!redirects) { reject(new Error('GitHub redirected the update check too many times.')); return; }
        fetchJson(new URL(response.headers.location, parsed).toString(), redirects - 1).then(resolve, reject);
        return;
      }
      let body = '';
      response.on('data', (chunk) => { body += chunk; if (body.length > 1024 * 1024) response.destroy(new Error('The update feed is too large.')); });
      response.on('end', () => {
        if (response.statusCode !== 200) {
          reject(new Error(response.statusCode === 404 ? 'GitHub has no published AKRA release yet.' : 'GitHub update check returned ' + response.statusCode));
          return;
        }
        try { resolve(JSON.parse(body)); } catch (_) { reject(new Error('GitHub returned update data that is not valid JSON.')); }
      });
    });
    request.setTimeout(15000, () => request.destroy(new Error('GitHub did not answer in time.')));
    request.on('error', reject);
  });
}

function downloadFile(url, dest, redirects = 5) {
  return new Promise((resolve, reject) => {
    let parsed;
    try { parsed = new URL(url); } catch (_) { reject(new Error('The update download address is not valid.')); return; }
    const client = parsed.protocol === 'http:' ? http : parsed.protocol === 'https:' ? https : null;
    if (!client) { reject(new Error('The update download must use GitHub over HTTPS.')); return; }
    const request = client.get(parsed, { headers: { 'User-Agent': 'AKRA-updater' } }, (response) => {
      if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
        response.resume();
        if (!redirects) { reject(new Error('GitHub redirected the update download too many times.')); return; }
        downloadFile(new URL(response.headers.location, parsed).toString(), dest, redirects - 1).then(resolve, reject);
        return;
      }
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error('Update download returned ' + response.statusCode));
        return;
      }
      const file = fs.createWriteStream(dest);
      response.pipe(file);
      file.on('finish', () => file.close(() => resolve(dest)));
      file.on('error', (error) => { try { fs.rmSync(dest, { force: true }); } catch (_) {} reject(error); });
      response.on('error', (error) => { try { file.destroy(); } catch (_) {} reject(error); });
    });
    request.setTimeout(180000, () => request.destroy(new Error('The update download timed out.')));
    request.on('error', reject);
  });
}

async function checkReleaseUpdate() {
  const feedUrl = updaterRules.releaseFeedUrl(process.env);
  const currentVersion = app.getVersion();
  setUpdateState({
    status: 'checking', method: 'release', channel: 'stable', branch: 'main', phase: '', error: null,
    currentVersion, feedUrl, notes: '', downloadUrl: null,
  });
  try {
    const latest = await fetchJson(feedUrl);
    if (!latest || typeof latest !== 'object' || !latest.version) throw new Error('The update feed has no version.');
    const nextVersion = updaterRules.normalizeVersion(latest.version);
    const newer = updaterRules.newerVersion(nextVersion, currentVersion);
    const notes = String(latest.notes || '').split(/\r?\n/)[0].trim();
    const bundle = installedAppBundle();
    let writable = false;
    if (bundle) { try { fs.accessSync(path.dirname(bundle), fs.constants.W_OK); writable = true; } catch (_) {} }
    return setUpdateState({
      status: newer ? 'available' : 'current',
      pending: newer,
      canApply: newer,
      method: 'release',
      branch: 'main',
      currentVersion,
      nextVersion: newer ? nextVersion : null,
      notes: newer ? notes : '',
      downloadUrl: newer ? String(latest.url || latest.downloadUrl || '') : null,
      feedUrl,
      writable,
      message: newer ? 'Version ' + nextVersion + ' is available' : 'Up to date',
      phase: '',
      error: null,
      checkedAt: Date.now(),
    });
  } catch (error) {
    return setUpdateState({
      status: 'error', pending: false, canApply: false, method: 'release', currentVersion,
      phase: '', message: 'Update check failed', error: String(error?.message || error || 'Could not reach GitHub'),
      checkedAt: Date.now(),
    });
  }
}

async function applyReleaseUpdate() {
  if (updateBusy) return;
  updateBusy = true;
  const phase = (label, status = 'downloading') => setUpdateState({ status, phase: label, pending: true, canApply: true, error: null });
  try {
    const currentVersion = app.getVersion();
    const nextVersion = updateState.nextVersion || 'new';
    const downloadUrl = updateState.downloadUrl;
    if (!downloadUrl) throw new Error('The update feed has no download link for AKRA ' + nextVersion + '.');
    const dest = installedAppBundle();
    if (!dest) throw new Error('AKRA could not find its app bundle, so it cannot update itself.');
    const parent = path.dirname(dest);
    try { fs.accessSync(parent, fs.constants.W_OK); } catch (_) {
      throw new Error('AKRA is not writable at ' + parent + '. Move AKRA to a folder you can write to, or install the new version yourself.');
    }
    logUpdate('release update ' + currentVersion + ' -> ' + nextVersion + ' from ' + downloadUrl);
    const workDir = path.join(app.getPath('userData'), 'update-download');
    fs.rmSync(workDir, { recursive: true, force: true });
    fs.mkdirSync(workDir, { recursive: true });
    const zipPath = path.join(workDir, 'AKRA-' + nextVersion + '.zip');
    phase('Downloading AKRA ' + nextVersion + '…', 'downloading');
    await downloadFile(downloadUrl, zipPath);
    const extractDir = path.join(workDir, 'extract');
    fs.mkdirSync(extractDir, { recursive: true });
    phase('Installing AKRA ' + nextVersion + '…', 'updating');
    await runCommand('/usr/bin/ditto', ['-x', '-k', zipPath, extractDir]);
    let extracted = path.join(extractDir, 'AKRA.app');
    if (!fs.existsSync(path.join(extracted, 'Contents', 'MacOS', 'AKRA'))) {
      const found = fs.readdirSync(extractDir, { withFileTypes: true }).find((entry) => entry.isDirectory() && entry.name.endsWith('.app'));
      extracted = found ? path.join(extractDir, found.name) : extracted;
    }
    if (!fs.existsSync(path.join(extracted, 'Contents', 'MacOS', 'AKRA'))) throw new Error('The update zip does not contain a complete AKRA.app.');
    const ombBridge = path.join(extracted, 'Contents', 'Resources', 'app', 'vendor', 'openmausbot', 'dist-server', 'freebuff-acp');
    if (!fs.existsSync(ombBridge)) throw new Error('The update zip does not contain the AKRA app changes, so it was not installed.');
    const staged = dest + '.akra-update';
    fs.rmSync(staged, { recursive: true, force: true });
    try {
      fs.renameSync(extracted, staged);
    } catch (_) {
      execFileSync('/usr/bin/ditto', [extracted, staged], { timeout: 180000 });
    }
    const scriptPath = path.join(app.getPath('userData'), 'apply-akra-release.sh');
    const script = `#!/bin/sh
# Written by AKRA's updater. Waits for AKRA to quit, swaps the staged bundle in
# and reopens AKRA. A failed swap restores the previous bundle.
LOG=${shellQuote(updateLogPath())}
exec >>"$LOG" 2>&1
echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] applying release update"
DEST=${shellQuote(dest)}
NEW=${shellQuote(staged)}
WORK=${shellQuote(workDir)}
BACKUP="$DEST.akra-backup"
i=0
while { kill -0 "$1" 2>/dev/null || kill -0 "$2" 2>/dev/null; } && [ "$i" -lt 120 ]; do sleep 0.5; i=$((i+1)); done
rm -rf "$BACKUP"
if mv "$DEST" "$BACKUP" && mv "$NEW" "$DEST"; then
  rm -rf "$BACKUP" "$WORK"
  xattr -dr com.apple.quarantine "$DEST" 2>/dev/null || true
  echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] swap complete: $DEST"
else
  echo "swap failed; restoring the previous bundle"
  rm -rf "$DEST"
  [ -d "$BACKUP" ] && mv "$BACKUP" "$DEST"
fi
open "$DEST"
`;
    try { fs.writeFileSync(scriptPath, script, { mode: 0o755 }); } catch (error) { throw new Error('Could not write the update script: ' + (error?.message || error)); }
    const child = spawn('/bin/sh', [scriptPath, String(process.ppid), String(process.pid)], { detached: true, stdio: 'ignore' });
    child.unref();
    setUpdateState({ status: 'ready', pending: false, canApply: false, currentVersion, nextVersion, phase: 'Restarting into AKRA ' + nextVersion + '…', error: null });
    setTimeout(() => {
      try { process.kill(process.ppid, 'SIGTERM'); } catch (_) {}
      setTimeout(() => { try { app.exit(0); } catch (_) { process.exit(0); } }, 5000);
    }, 500);
  } catch (error) {
    logUpdate('release update failed: ' + (error?.stack || error));
    const message = String(error?.message || error || 'Update failed').split('\n')[0].slice(0, 400);
    setUpdateState({ status: 'error', phase: '', pending: true, canApply: true, message: 'Update failed', error: message });
  } finally {
    updateBusy = false;
  }
}

function setupAutoUpdater() {
  if (!autoUpdater) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.on('checking-for-update', () =>
    setUpdateState({ status: 'checking', phase: '', error: null, method: 'release' }));
  autoUpdater.on('update-available', (info) => setUpdateState({
    status: 'available',
    pending: true,
    canApply: false,
    method: 'release',
    nextVersion: info?.version || null,
    phase: 'Downloading the release…',
    error: null,
  }));
  autoUpdater.on('update-not-available', () => setUpdateState({
    status: 'current', pending: false, canApply: false, method: 'release', phase: '', error: null,
  }));
  autoUpdater.on('download-progress', (progress) => setUpdateState({
    status: 'downloading',
    pending: true,
    method: 'release',
    phase: `Downloading ${Math.round(progress?.percent || 0)}%`,
    progress: { percent: Math.round(progress?.percent || 0) },
  }));
  autoUpdater.on('update-downloaded', (info) => setUpdateState({
    status: 'ready',
    pending: true,
    canApply: true,
    method: 'release',
    nextVersion: info?.version || null,
    phase: 'Ready to restart',
    error: null,
  }));
  autoUpdater.on('error', (error) => setUpdateState({
    status: 'error',
    pending: false,
    canApply: false,
    phase: '',
    error: String(error?.message || error || 'Update failed'),
  }));
}

async function checkForUpdates(options = {}) {
  if (updateBusy) return updateState;
  const now = Date.now();
  if (!options.force && now - lastUpdateCheckAt < UPDATE_CHECK_MIN_MS) return updateState;
  lastUpdateCheckAt = now;

  if (hasReleaseUpdates()) {
    setUpdateState({ status: 'checking', phase: '', error: null, method: 'release' });
    try {
      await autoUpdater.checkForUpdates();
    } catch (error) {
      setUpdateState({
        status: 'error', pending: false, canApply: false, error: String(error?.message || error),
      });
    }
    return updateState;
  }

  if (isReleaseApp()) return checkReleaseUpdate();

  const repo = resolveRepo();
  const branch = updateBranch(repo);
  const current = localCommit(repo);
  setUpdateState({
    status: 'checking', method: 'checkout', branch, phase: '', error: null, currentCommit: current,
  });
  try {
    const remote = await remoteCommit(repo, branch);
    if (!remote) throw new Error('Could not read the latest commit on GitHub');
    const pending = !!repo && (updaterRules.updateAvailable(current, remote) || !current);
    return setUpdateState({
      status: pending ? 'available' : 'current',
      pending,
      canApply: pending,
      method: 'checkout',
      branch,
      currentCommit: current,
      remoteCommit: remote,
      nextCommit: updaterRules.shortSha(remote),
      phase: '',
      message: pending ? 'New changes on GitHub' : 'Up to date',
      error: null,
      checkedAt: Date.now(),
    });
  } catch (error) {
    return setUpdateState({
      status: 'error',
      pending: false,
      canApply: false,
      currentCommit: current,
      phase: '',
      message: 'Update check failed',
      error: String(error?.message || error || 'Could not reach GitHub'),
      checkedAt: Date.now(),
    });
  }
}

function npmBin() {
  if (npmBinCache) return npmBinCache;
  const home = app.getPath('home');
  const guesses = [
    path.join(home, '.local/bin/npm'),
    path.join(home, '.npm-global/bin/npm'),
    '/opt/homebrew/bin/npm',
    '/usr/local/bin/npm',
    '/usr/bin/npm',
  ];
  for (const guess of guesses) {
    try {
      fs.accessSync(guess, fs.constants.X_OK);
      npmBinCache = guess;
      return guess;
    } catch (_) {}
  }
  try {
    const found = execFileSync('/bin/zsh', ['-lc', 'command -v npm'], {
      encoding: 'utf8', timeout: 15000,
    }).trim().split(/\r?\n/).pop();
    if (found) {
      npmBinCache = found;
      return found;
    }
  } catch (_) {}
  throw new Error('npm was not found on this Mac, so AKRA cannot build the update.');
}

function npmEnv(npm) {
  const env = { ...process.env };
  const dirs = [path.dirname(npm), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']
    .concat(String(env.PATH || '').split(':'));
  env.PATH = Array.from(new Set(dirs.filter(Boolean))).join(':');
  if (!env.HOME) env.HOME = app.getPath('home');
  return env;
}

function runCommand(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    let output = '';
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env || process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const collect = (chunk) => { output = (output + chunk.toString()).slice(-4000); };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', (error) => reject(new Error(`${command}: ${error.message}`)));
    child.on('close', (code) => {
      if (code === 0) {
        resolve(output);
      } else {
        const detail = output.trim().split('\n').filter(Boolean).slice(-6).join('\n');
        reject(new Error(`${command} ${args.join(' ')} exited with code ${code}${detail ? '\n' + detail : ''}`));
      }
    });
  });
}

function installedAppBundle() {
  if (!app.isPackaged) return null;
  try {
    const exe = fs.realpathSync(app.getPath('exe'));
    const bundle = path.resolve(exe, '..', '..', '..');
    return bundle.endsWith('.app') ? bundle : null;
  } catch (_) {
    return null;
  }
}

function builtAppPath(repo) {
  const candidates = [
    path.join(repo, 'dist', process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'AKRA.app'),
    path.join(repo, 'dist', 'mac-arm64', 'AKRA.app'),
    path.join(repo, 'dist', 'mac', 'AKRA.app'),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) || null;
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function cleanStaleUpdateArtifacts() {
  const bundle = installedAppBundle();
  if (!bundle) return;
  if (!fs.existsSync(bundle)) return;
  for (const suffix of ['.akra-update', '.akra-backup']) {
    try { fs.rmSync(bundle + suffix, { recursive: true, force: true }); } catch (_) {}
  }
}

function relaunchSoon(message) {
  setUpdateState({
    status: 'ready', phase: message || 'Restarting…', pending: false, canApply: false, error: null,
  });
  setTimeout(() => {
    app.relaunch();
    app.exit(0);
  }, 700);
}

// The running bundle cannot be replaced while it is open, so a detached script
// waits for AKRA to exit, swaps the staged build in, and reopens the app.
function scheduleBundleSwap(built, repo) {
  const dest = installedAppBundle();
  let realBuilt = built;
  let realDest = dest;
  try {
    realBuilt = fs.realpathSync(built);
    realDest = dest ? fs.realpathSync(dest) : null;
  } catch (_) {}
  if (!realDest || realDest === realBuilt || realDest.startsWith(path.join(repo, 'dist') + path.sep)) {
    relaunchSoon('Restarting…');
    return;
  }

  const staged = realDest + '.akra-update';
  try {
    fs.accessSync(path.dirname(realDest), fs.constants.W_OK);
    fs.rmSync(staged, { recursive: true, force: true });
    execFileSync('/usr/bin/ditto', [realBuilt, staged], { timeout: 120000 });
  } catch (error) {
    throw new Error(`Could not stage the new build beside ${realDest}: ${error?.message || error}`);
  }

  const scriptPath = path.join(app.getPath('userData'), 'apply-akra-update.sh');
  const script = `#!/bin/sh
# Written by AKRA's updater. Waits for the app to quit, swaps the staged
# build in, and reopens AKRA. A failed swap restores the previous build.
LOG=${shellQuote(updateLogPath())}
exec >>"$LOG" 2>&1
echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] applying update"
DEST=${shellQuote(realDest)}
NEW=${shellQuote(staged)}
BACKUP="$DEST.akra-backup"
i=0
while kill -0 "$1" 2>/dev/null && [ "$i" -lt 240 ]; do sleep 0.5; i=$((i+1)); done
rm -rf "$BACKUP"
if mv "$DEST" "$BACKUP" && mv "$NEW" "$DEST"; then
  rm -rf "$BACKUP"
else
  echo "swap failed; restoring the previous build"
  rm -rf "$DEST"
  [ -d "$BACKUP" ] && mv "$BACKUP" "$DEST"
fi
open "$DEST"
`;
  try {
    fs.writeFileSync(scriptPath, script, { mode: 0o755 });
  } catch (error) {
    throw new Error('Could not write the update script: ' + (error?.message || error));
  }
  logUpdate(`swapping in ${realBuilt} -> ${realDest}`);
  const child = spawn('/bin/sh', [scriptPath, String(process.pid)], {
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  setUpdateState({
    status: 'ready', phase: 'Restarting into the new build…', pending: false, canApply: false, error: null,
  });
  setTimeout(() => app.exit(0), 800);
}

async function applyCheckoutUpdate() {
  const repo = resolveRepo() || resolveRepo(true);
  if (!repo) {
    throw new Error('AKRA could not find its source checkout on this Mac. Reinstall AKRA once, then updates can run from the app.');
  }
  updateBusy = true;
  const branch = updateBranch(repo);
  const phase = (label, status = 'updating', extra = {}) => setUpdateState({
    status, phase: label, pending: true, canApply: true, error: null, ...extra,
  });
  try {
    logUpdate(`update started in ${repo} on ${branch}`);
    phase('Fetching changes from GitHub…');
    await runCommand('git', ['-C', repo, 'fetch', '--prune', 'origin', branch]);
    const before = gitSync(repo, ['rev-parse', 'HEAD']);
    phase('Pulling the latest commit…');
    await runCommand('git', ['-C', repo, 'merge', '--ff-only', 'origin/' + branch]);
    const after = gitSync(repo, ['rev-parse', 'HEAD']);

    let lockChanged = false;
    if (before !== after) {
      try { lockChanged = !!gitSync(repo, ['diff', '--name-only', before, after, '--', 'package-lock.json']); } catch (_) {}
    }

    const npm = npmBin();
    const env = npmEnv(npm);
    if (lockChanged) {
      phase('Installing dependencies…');
      await runCommand(npm, ['install', '--no-audit', '--no-fund'], { cwd: repo, env });
    }

    if (app.isPackaged) {
      phase('Building AKRA — a few minutes…', 'building');
      await runCommand(npm, ['run', 'build:dir', '--', process.arch === 'arm64' ? '--arm64' : '--x64'], {
        cwd: repo,
        env,
      });
      const built = builtAppPath(repo);
      if (!built) throw new Error('The build finished but dist/ has no AKRA.app.');
      phase('Installing the new build…', 'building');
      scheduleBundleSwap(built, repo);
      return;
    }

    phase('Rebuilding the preload bundle…');
    await runCommand(npm, ['run', 'build:preload'], { cwd: repo, env });
    relaunchSoon('Restarting…');
  } catch (error) {
    logUpdate('update failed: ' + (error?.stack || error));
    setUpdateState({
      status: 'error',
      phase: '',
      pending: true,
      canApply: true,
      message: 'Update failed — press to retry',
      error: String(error?.message || error || 'Update failed').split('\n')[0].slice(0, 300),
    });
  } finally {
    updateBusy = false;
  }
}

setupAutoUpdater();

ipcMain.handle('update:status', async () => ({ ok: true, ...updateState }));
ipcMain.handle('update:check', async (_event, options) => ({ ok: true, ...(await checkForUpdates(options && typeof options === 'object' ? options : {})) }));
ipcMain.handle('update:apply', async () => {
  if (updateBusy) return { ok: true, alreadyRunning: true, ...updateState };
  if (!updateState.pending) return { ok: false, error: updateState.error || 'No update is pending.', ...updateState };
  if (isReleaseApp()) {
    if (updateState.status === 'ready') return { ok: true, ...updateState };
    applyReleaseUpdate().catch((error) => logUpdate('release update crashed: ' + (error?.stack || error)));
    return { ok: true, started: true, ...updateState };
  }
  if (hasReleaseUpdates() && updateState.method === 'release') {
    if (updateState.status !== 'ready') {
      return { ok: false, error: 'The release is still downloading.', ...updateState };
    }
    setImmediate(() => {
      try { autoUpdater.quitAndInstall(); } catch (_) {}
    });
    return { ok: true, ...updateState };
  }
  applyCheckoutUpdate().catch((error) => logUpdate('update crashed: ' + (error?.stack || error)));
  return { ok: true, started: true, ...updateState };
});
ipcMain.handle('update:set-channel', async (_event, channel) => {
  const next = channel === 'beta' ? 'beta' : 'stable';
  updateState = { ...updateState, channel: next };
  if (autoUpdater) {
    autoUpdater.channel = next === 'beta' ? 'beta' : 'latest';
    autoUpdater.allowPrerelease = next === 'beta';
  }
  broadcastUpdate();
  return { ok: true, ...updateState };
});

ipcMain.handle('safe-storage:encrypt', async (_event, value) => {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Encryption is not available on this system');
  return safeStorage.encryptString(String(value)).toString('base64');
});

ipcMain.handle('safe-storage:decrypt', async (_event, encoded) => {
  return safeStorage.decryptString(Buffer.from(String(encoded), 'base64'));
});

// ============================================================
// CSP for widget iframes
// ============================================================
// Per-widget network permissions (mirrors each manifest's `permissions`).
// Widgets run same-origin; only explicitly declared hosts are reachable.
function freeLlmApiOrigins() {
  const origins = [];
  for (let port = 31415; port < 31465; port += 1) {
    origins.push('http://127.0.0.1:' + port, 'http://localhost:' + port);
  }
  origins.push('http://127.0.0.1:3001', 'http://localhost:3001');
  // ARGON's embedded ComfyUI (8188), voicebox (17493), hyperframes (5190) and
  // OpenWhispr (5184-5199) tabs.
  for (const port of [8188, 17493, 5190]) {
    origins.push('http://127.0.0.1:' + port, 'http://localhost:' + port);
  }
  for (let port = 5184; port < 5200; port += 1) {
    origins.push('http://127.0.0.1:' + port, 'http://localhost:' + port);
  }
  return origins;
}

const WIDGET_NETWORK = {
  'live-data': ['https://finnhub.io', 'https://api.coingecko.com', 'https://api.open-meteo.com', 'https://news.google.com'],
  'chat-embed': ['https://slack.com', 'https://*.slack.com', 'https://discord.com', 'https://*.discord.com'],
  'email-preview': ['https://gmail.googleapis.com'],
  'ai-image': ['https://api.openai.com', 'https://api.replicate.com'],
  'calendar-tasks': ['https://calendar.google.com', 'https://oauth2.googleapis.com'],
  'web-clipper': ['https:'],
  'media-player': [],
  // ARGON embeds the FreeLLMAPI dashboard in its own sidebar section. The
  // embedded engine binds 31415, scanning the next 49 ports if it is busy.
  'argon': freeLlmApiOrigins(),
  'access-control': [],
};

// FreeLLMAPI sends X-Frame-Options: SAMEORIGIN, so the board cannot show its
// dashboard in a card. Drop only that refusal for the local router; nothing
// else changes. The embedded engine takes 31415, or the next free port up to
// 31464; 3001 stays allowed for an existing standalone server install.
const FREELLMAPI_FRAME_PORT = /^http:\/\/(127\.0\.0\.1|localhost):(3141[5-9]|314[2-5][0-9]|3001|8188|17493|5190|518[4-9]|519[0-9])\//i;

function allowFreeLlmApiEmbed(headers) {
  for (const key of Object.keys(headers)) {
    const lower = key.toLowerCase();
    // These headers forbid framing or cross-origin reads from a different port.
    if (lower === 'x-frame-options' ||
        lower === 'cross-origin-resource-policy' ||
        lower === 'cross-origin-opener-policy' ||
        lower === 'cross-origin-embedder-policy') {
      delete headers[key];
      continue;
    }
    if (lower === 'content-security-policy' && Array.isArray(headers[key])) {
      headers[key] = headers[key].map((value) =>
        String(value).replace(/frame-ancestors[^;]*(;\s*)?/i, '')
      );
    }
  }
  return headers;
}

function widgetCsp(targetUrl) {
  const match = String(targetUrl || '').match(/\/renderer\/widgets\/([^/]+)\//);
  const widgetId = match ? decodeURIComponent(match[1]) : '';
  const hosts = WIDGET_NETWORK[widgetId] || [];
  const connect = ["'self'"].concat(hosts).join(' ');
  const script = ["'self'", "'unsafe-inline'", "'unsafe-eval'"].join(' ');
  const frame = ["'self'", 'blob:'].concat(widgetId === 'chat-embed' || widgetId === 'argon' ? hosts : []).join(' ');
  return "default-src 'self'; script-src " + script + "; style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: blob: https:; font-src 'self' data: https:; " +
    'connect-src ' + connect + '; frame-src ' + frame + "; media-src 'self' blob: https:";
}

function installCspFilter() {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders = { ...details.responseHeaders };
    if (FREELLMAPI_FRAME_PORT.test(details.url)) {
      allowFreeLlmApiEmbed(responseHeaders);
    }
    // The board runs cross-origin isolated so embedded apps like UXDuck get
    // SharedArrayBuffer. Under require-corp every external frame and asset must
    // allow being embedded, and every framed document needs its own COEP header
    // (the parent's policy is not inherited across origins). Mark remote
    // responses as usable everywhere, and isolate framed documents so the apps
    // inside them can use SharedArrayBuffer too.
    if (/^https?:\/\//i.test(details.url)) {
      for (const key of Object.keys(responseHeaders)) {
        if (key.toLowerCase() === 'cross-origin-resource-policy') delete responseHeaders[key];
      }
      responseHeaders['Cross-Origin-Resource-Policy'] = ['cross-origin'];
      const type = details.resourceType;
      const isDocument = !type || type === 'mainFrame' || type === 'subFrame';
      if (isDocument) {
        for (const key of Object.keys(responseHeaders)) {
          const lower = key.toLowerCase();
          if (lower === 'cross-origin-opener-policy' || lower === 'cross-origin-embedder-policy') {
            delete responseHeaders[key];
          }
        }
        responseHeaders['Cross-Origin-Opener-Policy'] = ['same-origin'];
        responseHeaders['Cross-Origin-Embedder-Policy'] = ['require-corp'];
      }
    }
    if (details.url.includes('/renderer/widgets/')) {
      callback({
        responseHeaders: {
          ...responseHeaders,
          'Content-Security-Policy': [widgetCsp(details.url)],
        },
      });
    } else {
      callback({ responseHeaders });
    }
  });
}

/* Embedded hardware apps (UXDuck connects to flight controllers over USB
   serial and USB) need a device picker and a standing permission. Pick the
   first available device so one click in the widget connects. */
function installDeviceAccess() {
  const ses = session.defaultSession;
  ses.on('select-serial-port', (event, portList, _webContents, callback) => {
    event.preventDefault();
    const port = (portList || []).find((entry) => entry && entry.portId);
    try { callback(port ? port.portId : ''); } catch (_) {}
  });
  ses.on('select-usb-device', (event, details, callback) => {
    event.preventDefault();
    const device = details && details.deviceList && details.deviceList[0];
    try { callback(device ? device.deviceId : ''); } catch (_) {}
  });
  ses.on('select-hid-device', (event, details, callback) => {
    event.preventDefault();
    const device = details && details.deviceList && details.deviceList[0];
    try { callback(device ? device.deviceId : ''); } catch (_) {}
  });
  ses.setDevicePermissionHandler((details) => {
    return ['serial', 'usb', 'hid'].includes(String(details && details.deviceType || ''));
  });
}

/* A feature that asks for its permission late can fail without a word. Ask for
   everything the app needs at launch, and send the user to the one place that
   can grant the rest. */
async function requestSystemPermissions() {
  if (process.platform !== 'darwin') return;
  const missing = [];
  const panes = {
    Microphone: SYSTEM_PERMISSION_PANES.microphone,
    Camera: SYSTEM_PERMISSION_PANES.camera,
    'Screen Recording': SYSTEM_PERMISSION_PANES.screen,
    Accessibility: SYSTEM_PERMISSION_PANES.accessibility,
  };

  // macOS shows its own prompt for these two.
  for (const kind of ['microphone', 'camera']) {
    try {
      if (systemPreferences.getMediaAccessStatus(kind) === 'granted') continue;
      const granted = await systemPreferences.askForMediaAccess(kind);
      if (!granted) missing.push(kind === 'microphone' ? 'Microphone' : 'Camera');
    } catch (error) {
      console.warn(`Could not ask for ${kind} access:`, error.message);
    }
  }

  // Screen recording has no prompt of its own: asking for a capture source
  // puts the app in the macOS list, so the user only has to switch it on.
  try {
    if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
      await desktopCapturer
        .getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } })
        .catch(() => []);
      missing.push('Screen Recording');
    }
  } catch (error) {
    console.warn('Could not check screen access:', error.message);
  }

  // The notch readings and the palette hotkeys need Accessibility.
  try {
    if (!systemPreferences.isTrustedAccessibilityClient(false)) {
      systemPreferences.isTrustedAccessibilityClient(true);
      missing.push('Accessibility');
    }
  } catch (error) {
    console.warn('Could not check accessibility access:', error.message);
  }

  if (missing.length === 0) return;
  try {
    const { response } = await dialog.showMessageBox({
      type: 'info',
      buttons: ['Open System Settings', 'Later'],
      defaultId: 0,
      cancelId: 1,
      message: 'AKRA needs a few permissions',
      detail:
        `Switch these on for AKRA so every feature works:\n\n• ${missing.join('\n• ')}` +
        '\n\nKeychain, files and notifications ask on first use.',
    });
    const pane = panes[missing[0]];
    if (response === 0 && pane) shell.openExternal(pane);
  } catch (_) {}
}

app.whenReady().then(async () => {
  // The app started as an accessory process (no Dock icon, no menu bar).
  // Force a normal app so the Dock tile and app switcher entry are present.
  if (process.platform === 'darwin') {
    try {
      app.setActivationPolicy('regular');
      app.dock?.show();
      // A dev launch runs inside Electron.app, so the Dock tile gets Electron's
      // atom icon. Put the AKRA icon on it.
      if (!app.isPackaged && app.dock) {
        const devIcon = nativeImage.createFromPath(path.join(ROOT, 'assets', 'AppIcon.png'));
        if (!devIcon.isEmpty()) app.dock.setIcon(devIcon);
      }
    } catch (error) {
      console.warn('Could not set activation policy:', error.message);
    }
  }

  // Start the embedded FreeLLMAPI router at launch. The person's Claude Code
  // settings, and ARGON's FreeLLMAPI route, point at 127.0.0.1:31415; without
  // the router every Claude turn fails with ECONNREFUSED.
  freeLlmApi.start().then((status) => {
    if (status && status.error) console.warn('[freellmapi] start failed: ' + status.error);
  }).catch((error) => console.warn('[freellmapi] start failed:', error && error.message));

  installCspFilter();
  installDeviceAccess();

  // Initialize services
  await vaultService.initialize();
  // Mail synced before this version still belongs in the unified inbox.
  mailBridge
    .listAccounts()
    .then((accounts) => Promise.all(accounts.map((account) => mirrorInbox(account.id))))
    .catch((error) => console.warn('Could not mirror the inbox:', error.message));
  await supabaseService.initialize();
  await clipboardHistory.start();
  await startCallbackServer();
  
  // Start servers
  await startTypingBarServer();

  // Bring the local bot stack up at launch so the notch can list the tasks
  // the bots are still answering right away.
  if (rakazoInstalled()) refreshRakazoStatus(true).catch(() => {});

  // The bot stack logs every local request. Trim its log so it never fills the disk.
  try {
    const stackLog = path.join(app.getPath('userData'), 'akra-stack.log');
    const timer = setInterval(() => {
      try {
        if (fs.statSync(stackLog).size > 10 * 1024 * 1024) fs.truncateSync(stackLog, 0);
      } catch (_) {}
    }, 10000);
    if (typeof timer.unref === 'function') timer.unref();
  } catch (_) {}
  
  // The notch reads its edge and visibility from this file, so it must be
  // known before the notch window is created: creating the window first used
  // the built-in default edge and put the notch at the top of the screen.
  notchProviders.setSettingsFile(path.join(app.getPath('userData'), 'notch-settings.json'));

  // Create UI
  createMainWindow();
  createNotchWindow();
  createMenuBar();
  createTray();

  // The tray mirrors ARGON's active tasks rather than model/provider usage.
  notchProviders.start(() => {
    argonActiveTasks().then(updateTrayMenu).catch(() => {});
  });
  argonActiveTasks().then(updateTrayMenu).catch(() => {});
  updateTrayMenu();
  applyNotchVisibility();
  watchScreenLock();

  // Updates: clean up any half-finished swap, then watch GitHub on launch and
  // every five minutes. The typing bar also asks once a minute.
  cleanStaleUpdateArtifacts();
  setTimeout(() => { checkForUpdates().catch(() => {}); }, 5000);
  updateTimer = setInterval(() => { checkForUpdates().catch(() => {}); }, 5 * 60 * 1000);

  // Reliability: process supervision + metrics IPC (widget:*, app:get-metrics)
  try {
    processManager.initialize(mainWindow);
  } catch (error) {
    console.warn('Process manager not started:', error.message);
  }

  // Start the MCP bridge (stdio) — failures must not block startup
  try {
    await startMcpServer(boardRequest, mainWindow);
  } catch (error) {
    console.warn('MCP server not started:', error.message);
  }

  // HTTP MCP endpoint (127.0.0.1:54322/mcp) — the ARGON app's "argon"
  // integration connects here. Failures must not block startup.
  try {
    startMcpHttpServer(boardRequest, Number(process.env.AKRA_MCP_HTTP_PORT) || 54322);
  } catch (error) {
    console.warn('MCP HTTP server not started:', error.message);
  }

  // FreeLLMAPI is part of OpenMausBot now: its dashboard lives in the
  // OpenMausBot AI settings, the OpenMausBot stack starts its server with the
  // stack, and the launch start above keeps existing Claude Code setups on
  // 127.0.0.1:31415 working before ARGON is opened.

  // Embedded ComfyUI, voicebox, hyperframes and OpenWhispr are started on
  // demand: the ARGON rail boots a service only when its tab is opened and
  // stops it again after it has been idle. Starting all four at launch kept
  // Python and Bun runtimes alive even when nobody used them.

  // Permissions are opt-in: the drawer's Permissions button asks for them
  // through the permissions:request IPC, so launch never shows a prompt.

  // Initialize sync engine
  try {
    syncEngine.start();
  } catch (error) {
    console.warn('Sync engine not started:', error.message);
  }
  
  // Global shortcuts
  globalShortcut.register('Alt+Space', () => {
    summonWindow();
    // Focus typing bar
    mainWindow?.webContents.send('global-shortcut', 'summon');
  });
  globalShortcut.register('Alt+Shift+Space', () => {
    // Hold-to-talk handled by keydown/up in renderer
    mainWindow?.webContents.send('global-shortcut', 'hold-to-talk');
  });
  
  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) createMainWindow();
    summonWindow();
  });
}).catch((error) => {
  console.error('AKRA startup failed:', error);
  dialog.showErrorBox('AKRA could not start', String(error && error.stack ? error.stack : error));
});

// A widget frame whose page does not load keeps Chromium's own error page, which
// looks like a crash. Tell the board which URL failed so it can show a card.
app.on('web-contents-created', (_event, contents) => {
  contents.on('did-fail-load', (_e, code, description, failedUrl, isMainFrame) => {
    // -3 is ERR_ABORTED: a normal cancel, not a failure.
    if (isMainFrame || code === -3 || !failedUrl) return;
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('widget-load-failed', { url: failedUrl, code, description });
  });
});

app.on('window-all-closed', () => {
  app.quit();
});

// Closing the board closes AKRA and the notch. No headless copy stays behind.
app.on('before-quit', () => {
  isQuitting = true;
  if (notchWindow && !notchWindow.isDestroyed()) {
    try { notchWindow.destroy(); } catch (_) {}
    notchWindow = null;
  }
});

function cleanupChildren() {
  try { stopRakazo(); } catch (_) {}
  try { freeLlmApi.stop(); } catch (_) {}
  try { argonEmbedded.stopAll(); } catch (_) {}
  try { comfyuiService.stop(); } catch (_) {}
  try { openwhisprService.stop(); } catch (_) {}
  try { clipboardHistory.stop(); } catch (_) {}
  try { processManager.shutdown(); } catch (_) {}
}

app.on('will-quit', () => {
  cleanupChildren();
  try { notchProviders.stop(); } catch (_) {}
  clearTimeout(notchHideTimer);
  if (notchSettingsWindow && !notchSettingsWindow.isDestroyed()) {
    try { notchSettingsWindow.destroy(); } catch (_) {}
    notchSettingsWindow = null;
  }
  if (updateTimer) clearInterval(updateTimer);
  globalShortcut.unregisterAll();
  try { syncEngine.stop(); } catch (_) {}
  if (tbServer) tbServer.close();
  if (callbackServer) callbackServer.close();
  if (mcpServer) mcpServer.kill();
  // Safety net: a stuck child must not keep a windowless AKRA alive.
  const guard = setTimeout(() => app.exit(0), 1500);
  if (guard && typeof guard.unref === 'function') guard.unref();
});

// The Swift shell terminates this process when the window closes. Without
// these handlers Node exits at once and the detached Python/Bun sidecars stay
// behind, so clean them up explicitly first.
let cleaningUp = false;
const SIDECAR_PATTERNS = [
  'ARGON/comfyui-runtime/venv/bin/python',
  'ARGON/services/voicebox/',
  'ARGON/services/hyperframes',
  'ARGON/services/openwhispr',
];
function killLeftoverSidecars() {
  for (const pattern of SIDECAR_PATTERNS) {
    try { execFileSync('/usr/bin/pkill', ['-9', '-f', pattern], { stdio: 'ignore' }); } catch (_) {}
  }
}
function shutdownHost(signal) {
  if (cleaningUp) return;
  cleaningUp = true;
  console.log('[akra-host] shutting down (' + signal + ')');
  cleanupChildren();
  // Python services can ignore SIGTERM while shutting down; make sure nothing
  // outlives the app, then exit once the polite kills have had a moment.
  setTimeout(killLeftoverSidecars, 900);
  setTimeout(() => process.exit(0), 1400);
}
process.on('SIGTERM', () => shutdownHost('SIGTERM'));
process.on('SIGINT', () => shutdownHost('SIGINT'));
process.on('SIGHUP', () => shutdownHost('SIGHUP'));

module.exports = { supabaseService, vaultService, syncEngine };