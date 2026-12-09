const { app, BrowserWindow, session, ipcMain, dialog, shell, clipboard, Menu, Tray, nativeImage, systemPreferences, safeStorage, globalShortcut, screen } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { execFileSync, spawn } = require('child_process');
const https = require('https');
const express = require('express');
let autoUpdater = null;
try {
  // electron-updater must never crash a dev launch; only act when packaged.
  ({ autoUpdater } = require('electron-updater'));
} catch (error) {
  console.warn('electron-updater unavailable:', error.message);
}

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

loadEnvFile();

const { supabaseService, syncEngine } = require('./services/supabase');
const { vaultService } = require('./services/vault');
const { processManager } = require('./services/process-manager');
const { startMcpServer } = require('./mcp-server');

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
  : path.join(__dirname, 'resources', 'typing-bar');
const rendererDir = path.join(__dirname, 'renderer');
const assetsDir = path.join(__dirname, 'assets');

// Windows
let mainWindow = null;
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
  const { agentPermissions } = require('./services/agent-permissions');
  return agentPermissions.getPermissions();
});

ipcMain.handle('agent-permissions:set-tool', async (_event, tool, enabled) => {
  const { agentPermissions } = require('./services/agent-permissions');
  agentPermissions.setToolEnabled(tool, enabled);
  return { success: true };
});

ipcMain.handle('agent-permissions:set-approval-mode', async (_event, mode) => {
  const { agentPermissions } = require('./services/agent-permissions');
  agentPermissions.setApprovalMode(mode);
  return { success: true };
});

ipcMain.handle('agent-permissions:request-approval', async (_event, action, tool, details) => {
  const { agentPermissions } = require('./services/agent-permissions');
  return agentPermissions.requestApproval(action, tool, details);
});

ipcMain.handle('agent-permissions:respond-approval', async (_event, requestId, approved) => {
  const { agentPermissions } = require('./services/agent-permissions');
  agentPermissions.respondApproval(requestId, approved);
  return { success: true };
});

// ============================================================
// PLAN GATING IPC
// ============================================================
ipcMain.handle('plan:check', async (_event, feature) => {
  const { requirePlan, checkLimit, getUpgradeMessage } = require('./services/agent-permissions');
  // Get user's plan from profile
  const profile = supabaseService.getCurrentUser()?.profile || { plan: 'free' };
  const allowed = requirePlan(profile.plan || 'free', feature);
  const limit = checkLimit(profile.plan || 'free', feature, 0);
  return { allowed, limit, message: getUpgradeMessage(feature) };
});

ipcMain.handle('plan:get-limits', async () => {
  const profile = supabaseService.getCurrentUser()?.profile || { plan: 'free' };
  const { getPlanLimits } = require('./services/agent-permissions');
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
function createMainWindow() {
  // App icon
  const iconPath = path.join(assetsDir, 'AppIcon.png');
  appIcon = nativeImage.createFromPath(iconPath);

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 700,
    title: 'AKRA',
    icon: appIcon,
    show: false,
    backgroundColor: '#f2f2f4',
    webPreferences: {
      preload: path.join(__dirname, 'preload.bundle.js'),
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

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://localhost:') || url.startsWith('http://127.0.0.1:')) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // Load the app. The intro now runs in its own full-screen window, above every app.
  const loadUrl = `http://127.0.0.1:${tbPort}/renderer/index.html?tbport=${tbPort}&nointro=1`;
  mainWindow.loadURL(loadUrl);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    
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
    server.use(express.static(typingBarDir, { index: 'index.html', extensions: ['html'] }));
    server.use('/renderer', express.static(rendererDir, { index: 'index.html', extensions: ['html'] }));
    server.use('/assets', express.static(assetsDir));
    server.use('/orbit', express.static(path.join(app.getPath('userData'), 'orbit')));
    server.use('/registry', express.static(path.join(__dirname, 'registry')));
    server.get('/', (req, res) => {
      res.sendFile(path.join(typingBarDir, 'index.html'));
    });
    
    const listen = (port) => {
      tbServer = server.listen(port, '127.0.0.1', () => {
        tbPort = tbServer.address().port;
        console.log(`Typing bar + board served at http://127.0.0.1:${tbPort}`);
        resolve(tbPort);
      });
    };
    
    listen(TB_FIXED_PORT);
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
    
    callbackServer = server.listen(CALLBACK_PORT, '127.0.0.1', () => {
      console.log(`OAuth callback server on http://127.0.0.1:${CALLBACK_PORT}`);
      resolve();
    });
  });
}

// ============================================================
// INTRO OVERLAY
// One frameless window per display, above every other app, so the title card
// covers the whole Mac screen instead of only the AKRA window.
// ============================================================
let introWindows = [];

function createIntroWindows() {
  if (process.env.AKRA_NO_INTRO === '1' || process.argv.includes('--nointro')) return;
  const introUrl = `http://127.0.0.1:${tbPort}/renderer/intro/screen.html`;

  for (const display of screen.getAllDisplays()) {
    const { x, y, width, height } = display.bounds;
    const win = new BrowserWindow({
      x,
      y,
      width,
      height,
      frame: false,
      transparent: false,
      backgroundColor: '#000000',
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      show: false,
      title: 'AKRA',
      webPreferences: {
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    });

    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.loadURL(introUrl);
    win.once('ready-to-show', () => win.show());
    win.on('closed', () => {
      introWindows = introWindows.filter((item) => item !== win);
      if (!introWindows.length && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show();
        mainWindow.focus();
      }
    });
    introWindows.push(win);
  }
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
        { label: 'AKRA Hub', accelerator: 'Cmd+Shift+H', click: () => openHub() },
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
// AKRA HUB WINDOW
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
    title: 'AKRA Hub',
    backgroundColor: '#f6f6f7',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.bundle.js'),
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
  const iconPath = path.join(assetsDir, 'tray-icon.png');
  const trayIcon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  
  tray = new Tray(trayIcon);
  tray.setToolTip('AKRA');
  
  const contextMenu = Menu.buildFromTemplate([
    { label: 'Summon AKRA', click: () => summonWindow() },
    { type: 'separator' },
    { label: 'New Board', click: () => mainWindow?.webContents.send('menu:new-board') },
    { label: 'Mute Sounds', type: 'checkbox', checked: false, click: () => mainWindow?.webContents.send('menu:toggle-mute') },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]);
  
  tray.setContextMenu(contextMenu);
  tray.on('double-click', summonWindow);
}

function summonWindow() {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  } else {
    createMainWindow();
  }
}

// ============================================================
// APP LIFECYCLE
// ============================================================
// ============================================================
// RENDERER BRIDGE IPC (diagnostics, window, shortcuts, mic, wallet)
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
  shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone');
  return { ok: true };
});

ipcMain.handle('wallet:get-install-info', async () => {
  try {
    const health = await processManager.runHealthCheck?.({ url: 'http://127.0.0.1:3020/health' });
    return { installed: !!health?.ok, running: !!health?.ok, version: health?.version || null };
  } catch (_) {
    return { installed: false, running: false };
  }
});

ipcMain.handle('wallet:start-service', async () => {
  return { ok: false, error: 'Wallet runtime is not bundled in this build.' };
});

ipcMain.handle('wallet:uninstall', async () => {
  return { ok: true, note: 'Wallet is not installed by this build.' };
});

ipcMain.handle('wallet:install-complete', async () => {
  return { ok: false, error: 'Wallet runtime is not bundled in this build.' };
});

// ============================================================
// ACCESS REGISTRY (local fallback — no cloud required)
// ============================================================
const accessFile = () => path.join(app.getPath('userData'), 'access.json');

function readAccess() {
  try {
    return JSON.parse(fs.readFileSync(accessFile(), 'utf8')) || {};
  } catch (_) {
    return {};
  }
}

function writeAccess(data) {
  try {
    fs.mkdirSync(path.dirname(accessFile()), { recursive: true });
    fs.writeFileSync(accessFile(), JSON.stringify(data, null, 2));
  } catch (error) {
    console.warn('Could not persist access registry:', error.message);
  }
}

function accessUser(account) {
  if (!account) return null;
  const id = account.identifier || account.email || account.id || 'local';
  const users = readAccess();
  if (!users[id]) {
    users[id] = {
      id,
      identifier: id,
      name: account.name || id,
      role: 'owner',
      status: 'active',
      createdAt: Date.now(),
      lastSeenAt: Date.now(),
    };
    writeAccess(users);
  }
  users[id].lastSeenAt = Date.now();
  writeAccess(users);
  return users[id];
}

ipcMain.handle('access:status', async (_event, identifier) => {
  const users = readAccess();
  const user = users[identifier];
  return { ok: true, known: !!user, owner: user?.role === 'owner' ? identifier : null, status: user?.status || 'active' };
});

ipcMain.handle('access:record', async (_event, account) => {
  const user = accessUser(account);
  return { ok: true, user };
});

ipcMain.handle('access:touch', async (_event, account) => {
  const user = accessUser(account);
  return { ok: true, user };
});

ipcMain.handle('access:list', async () => ({ ok: true, users: Object.values(readAccess()) }));

ipcMain.handle('access:set-status', async (_event, payload = {}) => {
  const users = readAccess();
  const key = payload.identifier || payload.id;
  if (users[key]) {
    users[key].status = payload.status || users[key].status;
    writeAccess(users);
  }
  return { ok: true };
});

ipcMain.handle('access:sync-now', async () => ({ ok: true, syncedAt: Date.now() }));
ipcMain.handle('access:sync-status', async () => ({ ok: true, lastSync: Date.now(), online: true }));

// ============================================================
// MISC RENDERER CHANNELS (legacy feature surfaces)
// ============================================================
ipcMain.handle('get-rakazo-status', async () => ({ installed: false, running: false, version: null }));
ipcMain.handle('rakazo-pages-list', async () => ({ ok: true, pages: [] }));
ipcMain.handle('rakazo-page-document', async () => ({ ok: false, error: 'Rakazo is not installed.' }));
ipcMain.handle('restart-rakazo', async () => ({ ok: false, error: 'Rakazo is not installed.' }));

ipcMain.handle('wallet:status', async () => ({ installed: false, running: false, version: null }));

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
const { createOrbitStore } = require('./services/orbit-store');
const { createClipboardHistory } = require('./services/clipboard-history');

const orbitStore = createOrbitStore({ app, dialog, shell, clipboard });
const clipboardHistory = createClipboardHistory({
  clipboard,
  storagePath: path.join(app.getPath('userData'), 'clipboard-history.json'),
});

ipcMain.handle('orbit:pick', async () => orbitStore.pickFiles(mainWindow));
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
const { createMacCleaner } = require('./services/mac-cleaner');
const { createAiHub } = require('./services/ai-hub');
const { createFeedStore, createFeedService } = require('./services/unified-feed');
const { createMailBridge } = require('./services/mail-bridge');

const macCleaner = createMacCleaner();
const aiHub = createAiHub({ vault: vaultService });
const feedStore = createFeedStore({ filePath: path.join(app.getPath('userData'), 'feed-store.json') });
const feedService = createFeedService({ store: feedStore });
const mailBridge = createMailBridge({
  vault: vaultService,
  storageDir: path.join(app.getPath('userData'), 'inbox'),
});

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

ipcMain.handle('feed:list', safeHandler(async () => ({ feeds: await feedStore.listFeeds() })));
ipcMain.handle('feed:add', safeHandler(async (feed) => ({ feed: await feedStore.addFeed(feed) })));
ipcMain.handle('feed:remove', safeHandler(async (id) => ({ removed: await feedStore.removeFeed(id) })));
ipcMain.handle('feed:refresh', safeHandler(async (id) => ({ summary: await feedService.refresh(id) })));
ipcMain.handle('feed:items', safeHandler(async (query) => ({ items: await feedStore.listItems(query) })));

ipcMain.handle('inbox:accounts', safeHandler(async () => ({ accounts: await mailBridge.listAccounts() })));
ipcMain.handle('inbox:add-account', safeHandler((account) => mailBridge.addAccount(account)));
ipcMain.handle('inbox:remove-account', safeHandler(async (id) => ({ removed: await mailBridge.removeAccount(id) })));
ipcMain.handle('inbox:sync', safeHandler((id, options) => mailBridge.sync(id, options)));
ipcMain.handle('inbox:messages', safeHandler(async (id) => ({ messages: await mailBridge.messages(id) })));
ipcMain.handle('inbox:mark-read', safeHandler((id, uid) => mailBridge.markRead(id, uid)));
ipcMain.handle('inbox:send', safeHandler((message) => mailBridge.send(message)));

ipcMain.handle('pick-attachments', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    title: 'Attach files',
  });
  if (result.canceled || !result.filePaths.length) return { ok: false, files: [] };
  return {
    ok: true,
    files: result.filePaths.map((filePath) => {
      let size = 0;
      try { size = fs.statSync(filePath).size; } catch (_) {}
      return { name: path.basename(filePath), path: filePath, size };
    }),
  };
});

// ============================================================
// UPDATES
// AKRA ships from this GitHub repo. The app watches the branch it was built
// from and raises an update button the moment GitHub has a commit the running
// build does not have. One press pulls that commit, rebuilds, swaps the app
// bundle and reopens AKRA. Installs that came from a GitHub Release keep using
// electron-updater.
// ============================================================
const updaterRules = require('./services/updater');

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
ipcMain.handle('update:check', async () => ({ ok: true, ...(await checkForUpdates()) }));
ipcMain.handle('update:apply', async () => {
  if (updateBusy) return { ok: true, alreadyRunning: true, ...updateState };
  if (!updateState.pending) return { ok: false, error: 'No update is pending.', ...updateState };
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
const WIDGET_NETWORK = {
  'live-data': ['https://finnhub.io', 'https://api.coingecko.com', 'https://api.open-meteo.com', 'https://news.google.com'],
  'chat-embed': ['https://slack.com', 'https://*.slack.com', 'https://discord.com', 'https://*.discord.com'],
  'email-preview': ['https://gmail.googleapis.com'],
  'ai-image': ['https://api.openai.com', 'https://api.replicate.com'],
  'calendar-tasks': ['https://calendar.google.com', 'https://oauth2.googleapis.com'],
  'web-clipper': ['https:'],
  'media-player': [],
};

function widgetCsp(targetUrl) {
  const match = String(targetUrl || '').match(/\/renderer\/widgets\/([^/]+)\//);
  const widgetId = match ? decodeURIComponent(match[1]) : '';
  const hosts = WIDGET_NETWORK[widgetId] || [];
  const connect = ["'self'"].concat(hosts).join(' ');
  const frame = ["'self'", 'blob:'].concat(widgetId === 'chat-embed' ? hosts : []).join(' ');
  return "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: blob: https:; font-src 'self' data: https:; " +
    'connect-src ' + connect + '; frame-src ' + frame + "; media-src 'self' blob: https:";
}

function installCspFilter() {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (details.url.includes('/renderer/widgets/')) {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [widgetCsp(details.url)],
        },
      });
    } else {
      callback({ responseHeaders: details.responseHeaders });
    }
  });
}

app.whenReady().then(async () => {
  installCspFilter();

  // Initialize services
  await vaultService.initialize();
  await supabaseService.initialize();
  await clipboardHistory.start();
  await startCallbackServer();
  
  // Request mic permission for voice input
  try {
    await systemPreferences.askForMediaAccess('microphone');
  } catch (_) {}
  
  // Start servers
  await startTypingBarServer();
  
  // Create UI
  createMainWindow();
  createMenuBar();
  createTray();
  createIntroWindows();

  // Updates: clean up any half-finished swap, then watch GitHub on launch and
  // every five minutes. The typing bar also asks once a minute.
  cleanStaleUpdateArtifacts();
  setTimeout(() => { checkForUpdates().catch(() => {}); }, 5000);
  setInterval(() => { checkForUpdates().catch(() => {}); }, 5 * 60 * 1000);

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
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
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
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  introWindows.forEach((win) => {
    if (!win.isDestroyed()) win.destroy();
  });
  introWindows = [];
  clipboardHistory.stop();
  syncEngine.stop();
  if (tbServer) tbServer.close();
  if (callbackServer) callbackServer.close();
  if (mcpServer) mcpServer.kill();
});

module.exports = { supabaseService, vaultService, syncEngine };