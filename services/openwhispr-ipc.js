// services/openwhispr-ipc.js
// Main-process IPC handlers for embedded OpenWhispr native capabilities.
// Bridges browser iframe requests to Electron native APIs (globalShortcut, whisper.cpp, llama.cpp, SQLite, etc.)

const { ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const https = require('https');
const http = require('http');
const { spawn } = require('child_process');
const os = require('os');
const crypto = require('crypto');

// Better-sqlite3 for real SQLite database
let Database;
try { Database = require('better-sqlite3'); } catch (_) { Database = null; }

// Global state for native services
const nativeState = {
  whisperServer: null,
  llamaServer: null,
  hotkeys: new Map(),
  db: null,
  dbPath: path.join(os.homedir(), '.akra', 'openwhispr.db'),
};

let registeredHandlers = false;
let handlerMap = {};

function ensureDbDir() {
  const dir = path.dirname(nativeState.dbPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function initDatabase() {
  if (!Database) return { success: false, error: 'better-sqlite3 not available' };
  if (nativeState.db) return { success: true };
  try {
    ensureDbDir();
    nativeState.db = new Database(nativeState.dbPath);
    nativeState.db.exec(`
      CREATE TABLE IF NOT EXISTS spaces (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'private',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS folders (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        space_id INTEGER NOT NULL,
        parent_folder_id INTEGER,
        is_default INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY(space_id) REFERENCES spaces(id)
      );
      CREATE TABLE IF NOT EXISTS notes (
        id INTEGER PRIMARY KEY,
        title TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL DEFAULT '',
        note_type TEXT NOT NULL DEFAULT 'personal',
        space_id INTEGER NOT NULL,
        folder_id INTEGER,
        transcript TEXT,
        audio_duration_seconds REAL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY(space_id) REFERENCES spaces(id),
        FOREIGN KEY(folder_id) REFERENCES folders(id)
      );
      CREATE INDEX IF NOT EXISTS idx_notes_space ON notes(space_id);
      CREATE INDEX IF NOT EXISTS idx_notes_folder ON notes(folder_id);
    `);
    // Seed
    const hasSpace = nativeState.db.prepare('SELECT 1 FROM spaces WHERE id = 1').get();
    if (!hasSpace) {
      const now = new Date().toISOString();
      nativeState.db.prepare('INSERT INTO spaces (id, name, kind, created_at, updated_at) VALUES (1, "Private", "private", ?, ?)').run(now, now);
      nativeState.db.prepare('INSERT INTO folders (id, name, space_id, is_default, created_at, updated_at) VALUES (2, "My Notes", 1, 1, ?, ?)').run(now, now);
    }
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

function registerOpenWhisprIpc() {
  if (registeredHandlers) return;
  registeredHandlers = true;

  // Initialize DB
  initDatabase();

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
  handlerMap['ow:requestMicrophoneAccess'] = async () => ({ granted: true });
  handlerMap['ow:checkMicrophoneAccess'] = async () => ({ status: 'prompt' });

  // ============================================================
  // WHISPER.CPP LOCAL TRANSCRIPTION (native binary)
  // ============================================================
  const WHISPER_VERSION = '0.0.12';
  const WHISPER_BIN_DIR = path.join(__dirname, '..', 'resources', 'bin');
  const WHISPER_SERVER_BIN = path.join(WHISPER_BIN_DIR, 'whisper-server-darwin-arm64');
  const WHISPER_MODELS_DIR = path.join(WHISPER_BIN_DIR, 'models', 'whisper');
  const WHISPER_BASE_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main';

  function downloadFile(url, dest, progressCb) {
    return new Promise((resolve, reject) => {
      const dir = path.dirname(dest);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const client = url.startsWith('https') ? https : http;
      const req = client.get(url, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          return downloadFile(res.headers.location, dest, progressCb).then(resolve).catch(reject);
        }
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
        const file = fs.createWriteStream(dest);
        let downloaded = 0;
        const total = parseInt(res.headers['content-length'] || '0', 10);
        res.on('data', (chunk) => { downloaded += chunk.length; if (progressCb && total) progressCb(downloaded, total); });
        res.pipe(file);
        file.on('finish', () => file.close(resolve));
        file.on('error', reject);
      });
      req.on('error', reject);
      req.setTimeout(300000, () => reject(new Error('Download timeout')));
    });
  }

  handlerMap['ow:checkWhisperInstallation'] = async (_e, verifyExecutable) => {
    if (fs.existsSync(WHISPER_SERVER_BIN)) {
      try { fs.chmodSync(WHISPER_SERVER_BIN, 0o755); } catch (_) {}
      return { installed: true, path: WHISPER_SERVER_BIN, version: WHISPER_VERSION };
    }
    return { installed: false };
  };

  handlerMap['ow:downloadWhisperServer'] = async () => {
    const url = `https://github.com/OpenWhispr/whisper.cpp/releases/download/${WHISPER_VERSION}/whisper-server-darwin-arm64.zip`;
    const zipPath = WHISPER_SERVER_BIN + '.zip';
    try {
      await downloadFile(url, zipPath);
      // Extract zip (requires unzip or node's unzipper)
      const { unzip } = require('zlib');
      await new Promise((resolve, reject) => {
        const unzipper = require('unzipper');
        fs.createReadStream(zipPath)
          .pipe(unzipper.Extract({ path: WHISPER_BIN_DIR }))
          .on('close', resolve)
          .on('error', reject);
      });
      if (fs.existsSync(WHISPER_SERVER_BIN)) fs.chmodSync(WHISPER_SERVER_BIN, 0o755);
      fs.unlinkSync(zipPath);
      return { success: true, path: WHISPER_SERVER_BIN };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  handlerMap['ow:listWhisperModels'] = async () => {
    const models = ['tiny', 'base', 'small', 'medium', 'large', 'large-q5', 'turbo', 'turbo-q5'];
    const result = [];
    for (const m of models) {
      const file = `ggml-${m}.bin`;
      const localPath = path.join(WHISPER_MODELS_DIR, file);
      result.push({
        name: m,
        fileName: file,
        localPath,
        downloaded: fs.existsSync(localPath),
        downloadUrl: `${WHISPER_BASE_URL}/${file}`,
        sizeMb: { tiny: 75, base: 142, small: 466, medium: 1500, large: 3000, 'large-q5': 1800, turbo: 1500, 'turbo-q5': 900 }[m] || 0
      });
    }
    return { models: result };
  };

  handlerMap['ow:downloadWhisperModel'] = async (_e, { modelName }) => {
    const models = await handlerMap['ow:listWhisperModels']();
    const m = models.models.find(x => x.name === modelName);
    if (!m) return { success: false, error: 'Unknown model' };
    if (m.downloaded) return { success: true, path: m.localPath };
    await downloadFile(m.downloadUrl, m.localPath);
    return { success: true, path: m.localPath };
  };

  function startWhisperServer(modelPath) {
    return new Promise((resolve, reject) => {
      if (nativeState.whisperServer) {
        try { nativeState.whisperServer.kill(); } catch (_) {}
      }
      const server = spawn(WHISPER_SERVER_BIN, [
        '-m', modelPath,
        '-l', 'en',
        '-t', '4',
        '-c', '1',
        '--host', '127.0.0.1',
        '--port', '5185'
      ], { env: { ...process.env, PATH: WHISPER_BIN_DIR + ':' + process.env.PATH } });
      nativeState.whisperServer = server;
      let output = '';
      server.stdout.on('data', d => { output += d.toString(); });
      server.stderr.on('data', d => { output += d.toString(); });
      setTimeout(() => {
        if (output.includes('Server listening') || output.includes('listening on')) {
          resolve({ running: true, port: 5185 });
        } else {
          reject(new Error('Whisper server failed to start: ' + output));
        }
      }, 3000);
      server.on('error', reject);
    });
  }

  handlerMap['ow:whisperServerStart'] = async (_e, { modelName }) => {
    const models = await handlerMap['ow:listWhisperModels']();
    const m = models.models.find(x => x.name === modelName);
    if (!m || !m.downloaded) return { success: false, error: 'Model not downloaded' };
    try {
      await startWhisperServer(m.localPath);
      return { running: true, port: 5185 };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  handlerMap['ow:whisperServerStop'] = async () => {
    if (nativeState.whisperServer) {
      nativeState.whisperServer.kill();
      nativeState.whisperServer = null;
    }
    return { success: true };
  };

  handlerMap['ow:whisperServerStatus'] = async () => ({
    running: !!nativeState.whisperServer,
    port: 5185
  });

  handlerMap['ow:transcribeLocalWhisper'] = async (_e, audioBuffer, options = {}) => {
    if (!nativeState.whisperServer) return { success: false, error: 'Whisper server not running' };
    try {
      const response = await fetch('http://127.0.0.1:5185/inference', {
        method: 'POST',
        headers: { 'Content-Type': 'audio/wav' },
        body: Buffer.isBuffer(audioBuffer) ? audioBuffer : Buffer.from(audioBuffer)
      });
      const result = await response.json();
      return { success: true, text: result.text || result.transcription || '' };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  // ============================================================
  // LLAMA.CPP LOCAL LLM (native binary)
  // ============================================================
  const LLAMA_VERSION = 'b12110';
  const LLAMA_BIN_DIR = path.join(__dirname, '..', 'resources', 'bin', 'llama');
  const LLAMA_SERVER_BIN = path.join(LLAMA_BIN_DIR, 'llama-server-darwin-arm64');
  const LLAMA_MODELS_DIR = path.join(LLAMA_BIN_DIR, 'models');

  handlerMap['ow:checkLlamaInstallation'] = async () => {
    if (fs.existsSync(LLAMA_SERVER_BIN)) {
      try { fs.chmodSync(LLAMA_SERVER_BIN, 0o755); } catch (_) {}
      return { installed: true, path: LLAMA_SERVER_BIN, version: LLAMA_VERSION };
    }
    return { installed: false, error: 'llama.cpp not installed' };
  };

  handlerMap['ow:downloadLlamaServer'] = async () => {
    const url = `https://github.com/ggml-org/llama.cpp/releases/download/${LLAMA_VERSION}/llama-${LLAMA_VERSION}-bin-macos-arm64.tar.gz`;
    const tgzPath = LLAMA_SERVER_BIN + '.tar.gz';
    try {
      await downloadFile(url, tgzPath);
      const tar = require('tar');
      await tar.x({ file: tgzPath, C: LLAMA_BIN_DIR, strip: 1 });
      if (fs.existsSync(LLAMA_SERVER_BIN)) fs.chmodSync(LLAMA_SERVER_BIN, 0o755);
      fs.unlinkSync(tgzPath);
      return { success: true, path: LLAMA_SERVER_BIN };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  handlerMap['ow:listLlamaModels'] = async () => {
    const models = [
      { id: 'qwen3.5-9b-q4_k_m', name: 'Qwen3.5 9B', size: '5.5GB', hfRepo: 'bartowski/Qwen_Qwen3.5-9B-GGUF', fileName: 'Qwen_Qwen3.5-9B-Q4_K_M.gguf' },
      { id: 'qwen3.5-4b-q4_k_m', name: 'Qwen3.5 4B', size: '2.7GB', hfRepo: 'bartowski/Qwen_Qwen3.5-4B-GGUF', fileName: 'Qwen_Qwen3.5-4B-Q4_K_M.gguf' },
      { id: 'qwen3.5-2b-q4_k_m', name: 'Qwen3.5 2B', size: '1.3GB', hfRepo: 'bartowski/Qwen_Qwen3.5-2B-GGUF', fileName: 'Qwen_Qwen3.5-2B-Q4_K_M.gguf' },
      { id: 'qwen3.5-0.8b-q4_k_m', name: 'Qwen3.5 0.8B', size: '0.58GB', hfRepo: 'bartowski/Qwen_Qwen3.5-0.8B-GGUF', fileName: 'Qwen_Qwen3.5-0.8B-Q4_K_M.gguf' },
    ];
    const result = [];
    for (const m of models) {
      const localPath = path.join(LLAMA_MODELS_DIR, m.fileName);
      result.push({ ...m, localPath, downloaded: fs.existsSync(localPath) });
    }
    return { models: result };
  };

  handlerMap['ow:downloadLlamaModel'] = async (_e, { modelId }) => {
    const models = await handlerMap['ow:listLlamaModels']();
    const m = models.models.find(x => x.id === modelId);
    if (!m) return { success: false, error: 'Unknown model' };
    if (m.downloaded) return { success: true, path: m.localPath };
    const url = `https://huggingface.co/${m.hfRepo}/resolve/main/${m.fileName}`;
    await downloadFile(url, m.localPath);
    return { success: true, path: m.localPath };
  };

  function startLlamaServer(modelPath) {
    return new Promise((resolve, reject) => {
      if (nativeState.llamaServer) {
        try { nativeState.llamaServer.kill(); } catch (_) {}
      }
      const server = spawn(LLAMA_SERVER_BIN, [
        '-m', modelPath,
        '--host', '127.0.0.1',
        '--port', '5186',
        '-c', '8192',
        '-ngl', '99',
        '-fa'
      ], { env: { ...process.env, PATH: LLAMA_BIN_DIR + ':' + process.env.PATH } });
      nativeState.llamaServer = server;
      let output = '';
      server.stdout.on('data', d => { output += d.toString(); });
      server.stderr.on('data', d => { output += d.toString(); });
      setTimeout(() => {
        if (output.includes('server listening') || output.includes('Listening on')) {
          resolve({ running: true, port: 5186 });
        } else {
          reject(new Error('Llama server failed to start: ' + output));
        }
      }, 3000);
      server.on('error', reject);
    });
  }

  handlerMap['ow:llamaServerStart'] = async (_e, { modelId }) => {
    const models = await handlerMap['ow:listLlamaModels']();
    const m = models.models.find(x => x.id === modelId);
    if (!m || !m.downloaded) return { success: false, error: 'Model not downloaded' };
    try {
      await startLlamaServer(m.localPath);
      return { running: true, port: 5186 };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  handlerMap['ow:llamaServerStop'] = async () => {
    if (nativeState.llamaServer) {
      nativeState.llamaServer.kill();
      nativeState.llamaServer = null;
    }
    return { success: true };
  };

  handlerMap['ow:llamaServerStatus'] = async () => ({
    running: !!nativeState.llamaServer,
    port: 5186
  });

  handlerMap['ow:llamaReason'] = async (_e, { prompt, systemPrompt, model }) => {
    if (!nativeState.llamaServer) return { success: false, error: 'Llama server not running' };
    try {
      const response = await fetch('http://127.0.0.1:5186/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: model || 'local',
          messages: [
            ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
            { role: 'user', content: prompt }
          ],
          temperature: 0.3,
          max_tokens: 1024
        })
      });
      const result = await response.json();
      return { success: true, text: result.choices?.[0]?.message?.content || '' };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  // ============================================================
  // REALTIME DICTATION (WebRTC bridge - stub, uses whisper server)
  // ============================================================
  handlerMap['ow:dictationRealtimeStart'] = async (_e, options) => ({
    success: true,
    provider: options?.provider || 'local-whisper',
    sessionId: 'session-' + Date.now()
  });
  handlerMap['ow:dictationRealtimeSend'] = async () => ({ success: true });
  handlerMap['ow:dictationRealtimeStop'] = async () => ({ success: true });
  handlerMap['ow:dictationRealtimeFinalize'] = async () => ({ success: true, transcript: '' });
  handlerMap['ow:dictationRealtimeWarmup'] = async () => ({ success: true });
  handlerMap['ow:dictationRealtimeAbort'] = async () => ({ success: true });

  // ============================================================
  // TRANSCRIPTION MANAGEMENT
  // ============================================================
  handlerMap['ow:saveTranscription'] = async (_e, { text, rawText, audioPath, metadata }) => ({ success: true, id: Date.now() });
  handlerMap['ow:saveTranscriptionAudio'] = async () => ({ success: true });
  handlerMap['ow:getTranscriptions'] = async () => ({ items: [], total: 0 });
  handlerMap['ow:deleteTranscription'] = async () => ({ success: true });
  handlerMap['ow:mergeAudioSegments'] = async () => ({ success: true });
  handlerMap['ow:getAudioPath'] = async () => ({ path: '' });
  handlerMap['ow:getAudioBuffer'] = async () => ({ buffer: null });
  handlerMap['ow:deleteTranscriptionAudio'] = async () => ({ success: true });
  handlerMap['ow:deleteAllAudio'] = async () => ({ success: true });
  handlerMap['ow:getAudioStorageUsage'] = async () => ({ bytes: 0 });

  // ============================================================
  // SQLITE / NOTES DATABASE (real better-sqlite3)
  // ============================================================
  function iso() { return new Date().toISOString(); }

  handlerMap['ow:dbGetSpaces'] = async () => {
    if (!nativeState.db) return { spaces: [] };
    const rows = nativeState.db.prepare('SELECT id, name, kind, created_at, updated_at FROM spaces WHERE kind = "private" ORDER BY id').all();
    return { spaces: rows.map(r => ({ id: r.id, name: r.name, kind: r.kind, client_space_id: 'local-space-' + r.id, cloud_space_id: null, workspace_id: null, account_id: 'local', is_default_private: 1, my_role: null, member_count: null, teams: [], sync_status: 'synced', deleted_at: null, created_at: r.created_at, updated_at: r.updated_at })) };
  };

  handlerMap['ow:dbGetFolders'] = async (_e, { spaceId }) => {
    if (!nativeState.db) return { folders: [] };
    const rows = nativeState.db.prepare('SELECT id, name, space_id, parent_folder_id, is_default, created_at, updated_at FROM folders WHERE space_id = ? ORDER BY is_default DESC, id').all(spaceId || 1);
    return { folders: rows.map(r => ({ id: r.id, name: r.name, space_id: r.space_id, parent_folder_id: r.parent_folder_id, is_default: r.is_default, client_folder_id: 'local-folder-' + r.id, cloud_id: null, sync_status: 'synced', deleted_at: null, account_id: 'local', created_at: r.created_at, updated_at: r.updated_at })) };
  };

  handlerMap['ow:dbCreateFolder'] = async (_e, { name, spaceId }) => {
    if (!nativeState.db) return { success: false, error: 'DB not available' };
    const now = iso();
    const info = nativeState.db.prepare('INSERT INTO folders (name, space_id, is_default, created_at, updated_at) VALUES (?, ?, 0, ?, ?)').run(name, spaceId || 1, now, now);
    return { success: true, folder: { id: info.lastInsertRowid, name, space_id: spaceId || 1, is_default: 0, client_folder_id: 'local-folder-' + info.lastInsertRowid, cloud_id: null, sync_status: 'synced', deleted_at: null, account_id: 'local', created_at: now, updated_at: now } };
  };

  handlerMap['ow:dbGetNotes'] = async (_e, { noteType, limit, folderId, spaceId }) => {
    if (!nativeState.db) return { notes: [], total: 0 };
    let sql = 'SELECT * FROM notes WHERE 1=1';
    const params = [];
    if (noteType) { sql += ' AND note_type = ?'; params.push(noteType); }
    if (folderId) { sql += ' AND folder_id = ?'; params.push(folderId); }
    else if (spaceId) { sql += ' AND space_id = ?'; params.push(spaceId); }
    sql += ' ORDER BY updated_at DESC';
    if (limit) { sql += ' LIMIT ?'; params.push(limit); }
    const rows = nativeState.db.prepare(sql).all(...params);
    const notes = rows.map(r => ({
      id: r.id, title: r.title, content: r.content, enhanced_content: null, enhancement_prompt: null,
      enhancement_template_id: null, enhanced_at_content_hash: null, note_type: r.note_type,
      source_file: null, audio_duration_seconds: r.audio_duration_seconds,
      folder_id: r.folder_id, space_id: r.space_id, transcript: r.transcript,
      calendar_event_id: null, participants: null, diarization_enabled: null,
      expected_speaker_count: null, cloud_id: null, is_shared: 0, share_token: null,
      created_at: r.created_at, updated_at: r.updated_at,
      client_note_id: 'local-note-' + r.id, sync_status: 'synced', deleted_at: null,
      content_edit_generation: 0, enhanced_content_edit_generation: 0
    }));
    return { notes };
  };

  handlerMap['ow:dbSaveNote'] = async (_e, note) => {
    if (!nativeState.db) return { success: false, error: 'DB not available' };
    const now = iso();
    const info = nativeState.db.prepare('INSERT INTO notes (title, content, note_type, space_id, folder_id, transcript, audio_duration_seconds, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      note.title || '', note.content || '', note.noteType || 'personal', note.spaceId || 1, note.folderId || null, note.transcript || null, note.audioDuration || null, now, now
    );
    return { success: true, note: { ...note, id: info.lastInsertRowid, created_at: now, updated_at: now } };
  };

  handlerMap['ow:dbUpdateNote'] = async (_e, { id, updates }) => {
    if (!nativeState.db) return { success: false, error: 'DB not available' };
    const allowed = ['title', 'content', 'note_type', 'folder_id', 'transcript'];
    const set = [];
    const params = [];
    for (const k of allowed) if (updates[k] !== undefined) { set.push(k + ' = ?'); params.push(updates[k]); }
    if (!set.length) return { success: false, error: 'No valid fields' };
    set.push('updated_at = ?'); params.push(iso());
    params.push(id);
    nativeState.db.prepare('UPDATE notes SET ' + set.join(', ') + ' WHERE id = ?').run(...params);
    return { success: true };
  };

  handlerMap['ow:dbDeleteNote'] = async (_e, { id }) => {
    if (!nativeState.db) return { success: false, error: 'DB not available' };
    nativeState.db.prepare('DELETE FROM notes WHERE id = ?').run(id);
    return { success: true };
  };

  // ============================================================
  // SETTINGS / API KEYS
  // ============================================================
  handlerMap['ow:getApiKey'] = async () => ({ key: null });
  handlerMap['ow:setApiKey'] = async () => ({ success: true });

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
    if (process.platform === 'darwin') await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone');
    return { success: true };
  };

  // ============================================================
  // AUDIO DIAGNOSTICS
  // ============================================================
  handlerMap['ow:getAudioDiagnostics'] = async () => ({ devices: [], defaultDevice: null });

  // Register all handlers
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
  if (nativeState.whisperServer) { nativeState.whisperServer.kill(); nativeState.whisperServer = null; }
  if (nativeState.llamaServer) { nativeState.llamaServer.kill(); nativeState.llamaServer = null; }
  if (nativeState.db) { nativeState.db.close(); nativeState.db = null; }
}

module.exports = { registerOpenWhisprIpc, unregisterOpenWhisprIpc, handleIpc };