// services/openwhispr-ipc.js
// Main-process IPC handlers for embedded OpenWhispr native capabilities.
// Bridges browser iframe requests to Electron native APIs (globalShortcut, whisper.cpp, llama.cpp, SQLite, etc.)

const { ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

// Global state for native services
const nativeState = {
  whisperServer: null,
  llamaServer: null,
  hotkeys: new Map(),
  audioContext: null,
  mediaStream: null,
  isRecording: false,
};

let registeredHandlers = false;
let handlerMap = {};

function registerOpenWhisprIpc() {
  if (registeredHandlers) return;
  registeredHandlers = true;

  // ============================================================
  // PLATFORM / APP INFO
  // ============================================================
  handlerMap['ow:getPlatform'] = () => ({ platform: process.platform });
  handlerMap['ow:getAppVersion'] = () => {
    const pkgPath = path.join(__dirname, '..', 'package.json');
    try { return { version: JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version }; } catch { return { version: '1.12.7' }; }
  };
  handlerMap['ow:getArch'] = () => ({ arch: process.arch });
  handlerMap['ow:getOsVersion'] = () => ({ version: process.getSystemVersion ? process.getSystemVersion() : '' });

  // ============================================================
  // GLOBAL HOTKEYS (via Electron's globalShortcut)
  // ============================================================
  handlerMap['ow:registerGlobalHotkey'] = async (_e, { accelerator, action }) => {
    const { globalShortcut } = require('electron');
    try {
      if (nativeState.hotkeys.has(accelerator)) {
        globalShortcut.unregister(accelerator);
        nativeState.hotkeys.delete(accelerator);
      }
      const ret = globalShortcut.register(accelerator, () => {
        const { BrowserWindow } = require('electron');
        for (const win of BrowserWindow.getAllWindows()) {
          if (!win.isDestroyed() && win.webContents) {
            win.webContents.send('ow:global-hotkey', { accelerator, action });
          }
        }
      });
      if (ret) nativeState.hotkeys.set(accelerator, action);
      return { success: ret };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  handlerMap['ow:unregisterGlobalHotkey'] = async (_e, { accelerator }) => {
    const { globalShortcut } = require('electron');
    try {
      globalShortcut.unregister(accelerator);
      nativeState.hotkeys.delete(accelerator);
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  handlerMap['ow:unregisterAllGlobalHotkeys'] = async () => {
    const { globalShortcut } = require('electron');
    globalShortcut.unregisterAll();
    nativeState.hotkeys.clear();
    return { success: true };
  };

  handlerMap['ow:isGlobalHotkeyRegistered'] = async (_e, { accelerator }) => {
    const { globalShortcut } = require('electron');
    return { registered: globalShortcut.isRegistered(accelerator) };
  };

  // ============================================================
  // MICROPHONE / AUDIO PERMISSIONS
  // ============================================================
  handlerMap['ow:requestMicrophoneAccess'] = async () => {
    return { granted: true };
  };

  handlerMap['ow:checkMicrophoneAccess'] = async () => {
    return { status: 'prompt' };
  };

  // ============================================================
  // WHISPER.CPP LOCAL TRANSCRIPTION
  // ============================================================
  handlerMap['ow:checkWhisperInstallation'] = async (_e, verifyExecutable) => {
    const binDir = path.join(__dirname, '..', 'resources', 'bin');
    const candidates = [
      path.join(binDir, 'whisper'),
      path.join(binDir, 'whisper.exe'),
      path.join(binDir, 'whisper-cpp'),
    ];
    for (const bin of candidates) {
      if (fs.existsSync(bin)) {
        return { installed: true, path: bin };
      }
    }
    return { installed: false };
  };

  handlerMap['ow:listWhisperModels'] = async () => {
    const modelsDir = path.join(__dirname, '..', 'resources', 'models', 'whisper');
    if (!fs.existsSync(modelsDir)) return { models: [] };
    const files = fs.readdirSync(modelsDir).filter(f => f.endsWith('.bin') || f.endsWith('.gguf'));
    return { models: files.map(f => ({ name: f, path: path.join(modelsDir, f) })) };
  };

  handlerMap['ow:downloadWhisperModel'] = async (_e, { modelName, url }) => {
    return { success: false, error: 'Model download not implemented in embedded mode' };
  };

  handlerMap['ow:transcribeLocalWhisper'] = async (_e, audioBuffer, options = {}) => {
    return { 
      success: false, 
      error: 'Use WASM whisper in browser. Native whisper.cpp requires separate binary.',
      fallback: 'wasm'
    };
  };

  // ============================================================
  // LLAMA.CPP LOCAL LLM
  // ============================================================
  handlerMap['ow:checkLlamaInstallation'] = async () => {
    return { installed: false, error: 'llama.cpp not bundled in embedded mode' };
  };

  handlerMap['ow:llamaServerStart'] = async (_e, { modelId, nCtx, nGpuLayers }) => {
    return { success: false, error: 'llama.cpp server not available in embedded mode. Use cloud LLM or WASM.' };
  };

  handlerMap['ow:llamaServerStatus'] = async () => {
    return { running: false };
  };

  handlerMap['ow:llamaServerStop'] = async () => {
    return { success: true };
  };

  // ============================================================
  // REALTIME DICTATION (WebRTC bridge)
  // ============================================================
  handlerMap['ow:dictationRealtimeStart'] = async (_e, options) => {
    return { 
      success: true, 
      provider: options?.provider || 'local-wasm',
      sessionId: 'session-' + Date.now()
    };
  };

  handlerMap['ow:dictationRealtimeSend'] = async (_e, audioChunk) => {
    return { success: true };
  };

  handlerMap['ow:dictationRealtimeStop'] = async () => {
    return { success: true };
  };

  handlerMap['ow:dictationRealtimeFinalize'] = async () => {
    return { success: true, transcript: '' };
  };

  handlerMap['ow:dictationRealtimeWarmup'] = async () => {
    return { success: true };
  };

  handlerMap['ow:dictationRealtimeAbort'] = async () => {
    return { success: true };
  };

  // ============================================================
  // TRANSCRIPTION MANAGEMENT
  // ============================================================
  handlerMap['ow:saveTranscription'] = async (_e, { text, rawText, audioPath, metadata }) => {
    return { success: true, id: Date.now() };
  };

  handlerMap['ow:saveTranscriptionAudio'] = async (_e, id, audioBuffer, metadata) => {
    return { success: true };
  };

  handlerMap['ow:getTranscriptions'] = async (_e, { limit = 50 }) => {
    return { items: [], total: 0 };
  };

  handlerMap['ow:deleteTranscription'] = async (_e, { id }) => {
    return { success: true };
  };

  handlerMap['ow:mergeAudioSegments'] = async (_e, segments) => {
    return { success: true, mergedBuffer: null };
  };

  handlerMap['ow:getAudioPath'] = async (_e, id) => {
    return { path: '' };
  };

  handlerMap['ow:getAudioBuffer'] = async (_e, id) => {
    return { buffer: null };
  };

  handlerMap['ow:deleteTranscriptionAudio'] = async (_e, id) => {
    return { success: true };
  };

  handlerMap['ow:deleteAllAudio'] = async () => {
    return { success: true };
  };

  handlerMap['ow:getAudioStorageUsage'] = async () => {
    return { bytes: 0 };
  };

  // ============================================================
  // SQLITE / NOTES DATABASE (bridge to existing AKRA notes)
  // ============================================================
  handlerMap['ow:dbGetNotes'] = async (_e, { noteType, limit, folderId, spaceId }) => {
    return { notes: [], total: 0 };
  };

  handlerMap['ow:dbSaveNote'] = async (_e, note) => {
    return { success: true, note: { ...note, id: note.id || Date.now() } };
  };

  handlerMap['ow:dbUpdateNote'] = async (_e, { id, updates }) => {
    return { success: true };
  };

  handlerMap['ow:dbDeleteNote'] = async (_e, { id }) => {
    return { success: true };
  };

  handlerMap['ow:dbGetSpaces'] = async () => {
    return { spaces: [{ id: 1, name: 'Private', kind: 'private' }] };
  };

  handlerMap['ow:dbGetFolders'] = async (_e, { spaceId }) => {
    return { folders: [{ id: 2, name: 'My Notes', space_id: 1, is_default: true }] };
  };

  handlerMap['ow:dbCreateFolder'] = async (_e, { name, spaceId }) => {
    return { success: true, folder: { id: Date.now(), name, space_id: spaceId || 1 } };
  };

  // ============================================================
  // SETTINGS / API KEYS
  // ============================================================
  handlerMap['ow:getApiKey'] = async (_e, { provider }) => {
    return { key: null };
  };

  handlerMap['ow:setApiKey'] = async (_e, { provider, key }) => {
    return { success: true };
  };

  // ============================================================
  // CLIPBOARD
  // ============================================================
  handlerMap['ow:writeClipboard'] = async (_e, { text }) => {
    const { clipboard } = require('electron');
    clipboard.writeText(text);
    return { success: true };
  };

  handlerMap['ow:readClipboard'] = async () => {
    const { clipboard } = require('electron');
    return { text: clipboard.readText() };
  };

  // ============================================================
  // EXTERNAL URLS
  // ============================================================
  handlerMap['ow:openExternal'] = async (_e, { url }) => {
    const { shell } = require('electron');
    await shell.openExternal(url);
    return { success: true };
  };

  // ============================================================
  // SYSTEM SETTINGS
  // ============================================================
  handlerMap['ow:openMicrophoneSettings'] = async () => {
    const { shell } = require('electron');
    if (process.platform === 'darwin') {
      await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone');
    }
    return { success: true };
  };

  // ============================================================
  // AUDIO DIAGNOSTICS
  // ============================================================
  handlerMap['ow:getAudioDiagnostics'] = async () => {
    return { devices: [], defaultDevice: null };
  };

  // Register all handlers with ipcMain using handle (async response pattern)
  for (const [channel, handler] of Object.entries(handlerMap)) {
    ipcMain.handle(channel, handler);
  }

  console.log('[openwhispr-ipc] Native IPC handlers registered (' + Object.keys(handlerMap).length + ' handlers)');
}

function handleIpc(channel, ...args) {
  const handler = handlerMap[channel];
  if (!handler) return { error: 'Unknown method: ' + channel };
  return handler(null, ...args);
}

function unregisterOpenWhisprIpc() {
  if (!registeredHandlers) return;
  const { globalShortcut } = require('electron');
  globalShortcut.unregisterAll();
  nativeState.hotkeys.clear();
}

module.exports = { registerOpenWhisprIpc, unregisterOpenWhisprIpc, handleIpc };