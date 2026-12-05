const { contextBridge, ipcRenderer, webUtils, webFrame } = require('electron');

// Pinch is handled by the board's own camera, so keep Chromium from applying
// page-level visual zoom on top of it.
try { webFrame.setVisualZoomLevelLimits(1, 1); } catch (_) {}

// The board moved from file:// to a localhost HTTP origin so embedded apps
// (ARGON) keep their cookies. Copy the old origin's localStorage across once,
// before any of the board's own scripts run.
const STORAGE_MIGRATED = 'argon:origin:v1';
try {
  if (location.protocol === 'http:' && !localStorage.getItem(STORAGE_MIGRATED)) {
    const legacy = ipcRenderer.sendSync('argon:legacy-storage');
    if (legacy && typeof legacy === 'object') {
      Object.keys(legacy).forEach((key) => {
        try {
          if (localStorage.getItem(key) === null) localStorage.setItem(key, legacy[key]);
        } catch (_) {}
      });
      try { localStorage.setItem(STORAGE_MIGRATED, '1'); } catch (_) {}
    }
  }
} catch (_) {}

contextBridge.exposeInMainWorld('electronAPI', {
  getTypingBarUrl: () => 'http://localhost:54321/',
  // Resolve a dropped File to its path on disk (empty string when unavailable).
  pathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file) || '';
    } catch (_) {
      return '';
    }
  },
  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  send: (channel, ...args) => ipcRenderer.send(channel, ...args),
  on: (channel, func) => {
    const listener = (event, ...args) => func(...args);
    ipcRenderer.on(channel, listener);
    return () => { try { ipcRenderer.removeListener(channel, listener); } catch (_) {} };
  },
  // ARGON's MCP tools ask the board to create/move widgets through here.
  onBoardRpc: (func) => {
    ipcRenderer.on('board:rpc', (_event, message) => func(message));
  },
  respondBoardRpc: (message) => ipcRenderer.send('board:rpc:result', message),
});
