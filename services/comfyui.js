// services/comfyui.js
// Embedded ComfyUI. The upstream source is vendored under vendor/comfyui and
// runs as a child Python process on loopback, like FreeLLMAPI runs its Node
// engine in-process: installed once and started hidden at launch. Python +
// PyTorch are installed once into a venv under <userData>/comfyui-runtime, so
// app updates never re-download them.

const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');

const PORT = 8188;
const BASE_URL = 'http://127.0.0.1:' + PORT;

let config = null;
let child = null;
let startPromise = null;
let depsPromise = null;
let state = {
  installed: false,
  installing: false,
  installStep: '',
  installProgress: 0,
  running: false,
  healthy: false,
  starting: false,
  port: 0,
  url: BASE_URL,
  error: '',
};

function log(...args) {
  console.log('[comfyui]', ...args);
}

function buildEnv() {
  const home = process.env.HOME || '';
  const dirs = [
    path.join(home, '.local', 'bin'),
    path.join(home, '.bun', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
  ].concat(String(process.env.PATH || '').split(':'));
  return {
    ...process.env,
    PATH: Array.from(new Set(dirs.filter(Boolean))).join(':'),
  };
}

function findUv() {
  const home = process.env.HOME || '';
  const candidates = [
    path.join(home, '.local', 'bin', 'uv'),
    path.join(home, '.cargo', 'bin', 'uv'),
    '/opt/homebrew/bin/uv',
    '/usr/local/bin/uv',
  ];
  for (const file of candidates) {
    try { if (fs.existsSync(file)) return file; } catch (_) {}
  }
  for (const dir of String(buildEnv().PATH).split(':')) {
    const file = path.join(dir, 'uv');
    try { if (fs.existsSync(file)) return file; } catch (_) {}
  }
  return '';
}

function resolvePaths(options) {
  const appPath = options.appPath;
  const isPackaged = Boolean(options.isPackaged);
  // extraResources copies vendor/comfyui/** to <Resources>/vendor/comfyui.
  const sourceRoot = isPackaged
    ? path.join(options.resourcesPath || '', 'vendor', 'comfyui')
    : path.join(appPath, 'vendor', 'comfyui');
  const runtimeRoot = path.join(options.userDataDir, 'comfyui-runtime');
  return {
    sourceRoot,
    runtimeRoot,
    venvDir: path.join(runtimeRoot, 'venv'),
    venvPython: path.join(runtimeRoot, 'venv', 'bin', 'python3'),
    venvPip: path.join(runtimeRoot, 'venv', 'bin', 'pip'),
    markerPath: path.join(runtimeRoot, 'deps-ready'),
    userDir: path.join(options.userDataDir, 'comfyui'),
    logPath: path.join(runtimeRoot, 'comfyui.log'),
  };
}

function init(options) {
  config = resolvePaths(options || {});
  fs.mkdirSync(config.runtimeRoot, { recursive: true });
  fs.mkdirSync(config.userDir, { recursive: true });
  state.installed = Boolean(fs.existsSync(path.join(config.sourceRoot, 'main.py')));
  return snapshot();
}

// Built frontend assets that ship with the app: <vendor>/comfyui_frontend/dist.
// In development that is vendor/comfyui_frontend/dist; in a packaged build the
// source folder is copied into <Resources>/vendor/comfyui_frontend.
function frontendRoot() {
  if (!config) return '';
  const candidates = [
    path.join(config.sourceRoot, '..', 'comfyui_frontend', 'dist'),
    path.join(config.sourceRoot, 'web'),
  ];
  for (const dir of candidates) {
    try { if (fs.existsSync(path.join(dir, 'index.html'))) return dir; } catch (_) {}
  }
  return '';
}

function depsReady() {
  return Boolean(config && fs.existsSync(config.markerPath) && fs.existsSync(config.venvPython));
}

function snapshot() {
  return {
    id: 'comfyui',
    name: 'ComfyUI',
    ok: true,
    installed: depsReady(),
    sourceInstalled: Boolean(config && fs.existsSync(path.join(config.sourceRoot, 'main.py'))),
    installing: state.installing,
    installStep: state.installStep,
    installProgress: state.installProgress,
    running: state.running,
    healthy: state.healthy,
    starting: state.starting,
    port: state.port,
    url: state.url || BASE_URL,
    error: state.error,
  };
}

function probe(url, timeoutMs = 2500) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => { if (!done) { done = true; resolve(ok); } };
    const req = http.get(url, (res) => finish(res.statusCode >= 200 && res.statusCode < 500));
    req.on('error', () => finish(false));
    req.setTimeout(timeoutMs, () => { req.destroy(); finish(false); });
  });
}

function runCommand(cmd, args, options = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, {
      cwd: options.cwd || config.sourceRoot,
      env: { ...buildEnv(), ...(options.env || {}) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let tail = '';
    const collect = (chunk) => {
      const text = String(chunk || '');
      tail = (tail + text).slice(-6000);
      if (options.onLine) options.onLine(text);
    };
    proc.stdout.on('data', collect);
    proc.stderr.on('data', collect);
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve(tail);
      else reject(new Error(cmd + ' ' + args.slice(0, 4).join(' ') + ' exited ' + code + ': ' + tail.slice(-500)));
    });
  });
}

function parsePipLine(text) {
  if (!text) return '';
  const line = String(text).split(/\r?\n/).map((s) => s.trim()).filter(Boolean).pop() || '';
  const collected = /^Installing collected packages:\s*(.*)$/i.exec(line);
  if (collected) {
    const names = collected[1].split(',').map((s) => s.trim()).filter(Boolean);
    return names.length > 3
      ? 'Installing ' + names.slice(0, 3).join(', ') + ' (+' + (names.length - 3) + ' more)'
      : 'Installing ' + names.join(', ');
  }
  const download = /^(Downloading|Using cached)\s+(\S+)/i.exec(line);
  if (download) return 'Fetching ' + download[2];
  const building = /^Building wheels? for\s+(.*)$/i.exec(line);
  if (building) return 'Building ' + building[1];
  return '';
}

async function installDeps() {
  if (depsReady()) return snapshot();
  if (depsPromise) return snapshot();
  state.installing = true;
  state.installStep = 'Preparing the Python environment';
  state.installProgress = 4;
  state.error = '';
  depsPromise = (async () => {
    try {
      const uv = findUv();
      const validVenv = () => {
        try {
          const out = require('child_process').execFileSync(config.venvPython, ['-c', 'import sys; print(sys.version_info[0]*100+sys.version_info[1])'], {
            encoding: 'utf8', env: buildEnv(), timeout: 15000,
          }).trim();
          return Number(out) >= 310;
        } catch (_) { return false; }
      };
      if (!validVenv()) {
        // Recreate stale or wrong-version venvs (for example a previous 3.9 one).
        try { fs.rmSync(config.venvDir, { recursive: true, force: true }); } catch (_) {}
        if (uv) {
          await runCommand(uv, ['venv', '--python', '3.12', '--seed', config.venvDir], { cwd: config.runtimeRoot });
        } else {
          await runCommand('python3', ['-m', 'venv', config.venvDir], { cwd: config.runtimeRoot });
        }
      }
      if (!validVenv()) throw new Error('Could not create a Python 3.10+ virtual environment for ComfyUI');
      const req = path.join(config.sourceRoot, 'requirements.txt');
      if (!fs.existsSync(req)) throw new Error('ComfyUI requirements.txt is missing at ' + req);

      let lastStep = '';
      const onLine = (text) => {
        const step = parsePipLine(text);
        if (step && step !== lastStep) {
          lastStep = step;
          state.installStep = step;
        }
      };
      state.installStep = 'Installing PyTorch and ComfyUI dependencies';
      state.installProgress = 12;
      if (uv) {
        await runCommand(uv, ['pip', 'install', '--python', config.venvPython, '-r', req], { onLine });
      } else {
        await runCommand(config.venvPython, ['-m', 'pip', 'install', '--upgrade', 'pip'], { onLine });
        await runCommand(config.venvPython, ['-m', 'pip', 'install', '-r', req], { onLine });
      }
      fs.writeFileSync(config.markerPath, new Date().toISOString());
      state.installing = false;
      state.installStep = '';
      state.installProgress = 100;
      log('dependencies ready');
    } catch (error) {
      state.installing = false;
      state.installStep = '';
      state.installProgress = 0;
      state.error = String((error && error.message) || error);
      log('install failed:', state.error);
    } finally {
      depsPromise = null;
    }
  })();
  return snapshot();
}

function attachChild(proc) {
  child = proc;
  const sink = (chunk) => {
    try { fs.appendFileSync(config.logPath, String(chunk)); } catch (_) {}
  };
  proc.stdout.on('data', sink);
  proc.stderr.on('data', sink);
  proc.on('exit', () => {
    if (child === proc) {
      child = null;
      state.running = false;
      state.healthy = false;
      state.starting = false;
      state.port = 0;
    }
  });
}

async function spawnAndWait() {
  const mainPy = path.join(config.sourceRoot, 'main.py');
  if (!fs.existsSync(mainPy)) {
    state.error = 'Embedded ComfyUI is missing: ' + mainPy;
    state.starting = false;
    return;
  }
  // Adopt a healthy instance already listening (a leftover child).
  if (await probe(BASE_URL + '/system_stats')) {
    state.running = true;
    state.healthy = true;
    state.starting = false;
    state.port = PORT;
    state.url = BASE_URL;
    state.error = '';
    return;
  }
  let proc = child && child.exitCode === null ? child : null;
  if (!proc) {
    // The built ComfyUI frontend ships beside the backend source, so the app
    // never downloads a frontend package at runtime. CORS lets the board mount
    // the UI in Shadow DOM on its own origin instead of an iframe.
    // Models belong to the person, not to the app bundle: a packaged app is
    // read-only, and downloads must survive updates. Keep them under
    // <userData>/comfyui/models next to the user directory.
    const modelsDir = path.join(config.userDir, 'models');
    const modelFolders = ['checkpoints', 'loras', 'vae', 'controlnet', 'upscale_models', 'embeddings', 'clip', 'clip_vision', 'text_encoders', 'diffusion_models'];
    for (const folder of modelFolders) {
      try { fs.mkdirSync(path.join(modelsDir, folder), { recursive: true }); } catch (_) {}
    }
    const args = [mainPy, '--listen', '127.0.0.1', '--port', String(PORT), '--user-directory', config.userDir, '--models-directory', modelsDir, '--disable-auto-launch'];
    const frontend = frontendRoot();
    if (frontend) args.push('--front-end-root', frontend);
    args.push('--enable-cors-header', '*');
    proc = spawn(
      config.venvPython,
      args,
      { cwd: config.sourceRoot, env: { ...buildEnv(), PYTHONUNBUFFERED: '1' } }
    );
  }
  if (child !== proc) attachChild(proc);
  const deadline = Date.now() + 10 * 60 * 1000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      state.running = false;
      state.healthy = false;
      state.starting = false;
      state.error = 'ComfyUI exited during startup (see ' + config.logPath + ')';
      log(state.error);
      return;
    }
    if (await probe(BASE_URL + '/system_stats', 2000)) {
      state.running = true;
      state.healthy = true;
      state.starting = false;
      state.port = PORT;
      state.url = BASE_URL;
      state.error = '';
      log('running at ' + BASE_URL);
      return;
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  // Still booting: keep starting so the tab keeps waiting for it.
  state.starting = true;
}

function start() {
  if (startPromise) return snapshot();
  if (state.running && state.healthy) return snapshot();
  state.starting = true;
  state.error = '';
  startPromise = (async () => {
    try {
      if (!depsReady()) {
        state.starting = false;
        await installDeps();
        // installDeps stores failures in state.error; wait loop below re-checks.
        if (!depsReady()) return;
        state.starting = true;
      }
      await spawnAndWait();
    } catch (error) {
      state.starting = false;
      state.running = false;
      state.error = String((error && error.message) || error);
      log('failed to start:', state.error);
    } finally {
      startPromise = null;
    }
  })();
  return snapshot();
}

// Read-only status; startup is driven by start() at launch or by the tab.
function status() {
  return snapshot();
}

function stop() {
  const proc = child;
  child = null;
  state.running = false;
  state.healthy = false;
  state.starting = false;
  state.port = 0;
  if (proc) {
    try { proc.kill('SIGTERM'); } catch (_) {}
    setTimeout(() => { try { proc.kill('SIGKILL'); } catch (_) {} }, 2000);
  }
  return snapshot();
}

module.exports = { init, start, status, stop, snapshot, installDeps, PORT, BASE_URL };
