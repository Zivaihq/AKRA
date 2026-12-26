// services/argon-embedded-services.js
// Embedded voicebox + hyperframes services for the ARGON widget tabs.
// The complete upstream source ships inside AKRA under vendor/<id>. On first
// use it is copied into <userData>/services/<id>, built there, then runs as a
// local loopback server. If a bundled copy is missing, it falls back to a
// shallow git clone. ComfyUI is handled by services/comfyui.js and exposed
// through the same unified IPC surface.

const fs = require('fs');
const http = require('http');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { app } = require('electron');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.wasm': 'application/wasm',
  '.map': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
};
// Static UI servers that sit in front of a service API.
const uiServers = new Map();

const SERVICES_ROOT = path.join(app.getPath('userData'), 'services');

const SERVICE_SPECS = {
  voicebox: {
    id: 'voicebox',
    name: 'voicebox',
    repo: 'https://github.com/jamiepine/voicebox.git',
    branch: 'main',
    port: 17493,
    healthPath: '/health',
    readyMarker: 'voicebox-ready',
    url: 'http://127.0.0.1:17493',
  },
  hyperframes: {
    id: 'hyperframes',
    name: 'hyperframes',
    repo: 'https://github.com/heygen-com/hyperframes.git',
    branch: 'main',
    port: 5190,
    // The production UI is served as plain files on 5191 and its API calls are
    // relayed to the Vite server on 5190. A Vite dev page cannot load inside
    // the board's widget host; a built page can.
    uiPort: 5191,
    apiUrl: 'http://127.0.0.1:5190',
    healthPath: '/api/projects',
    readyMarker: 'hyperframes-ready',
    url: 'http://127.0.0.1:5191',
  },
};

const states = {};
const processes = new Map();
const installPromises = new Map();
const startPromises = new Map();

function log(...args) {
  console.log('[embedded]', ...args);
}

function initialState() {
  return {
    installing: false,
    installStep: '',
    installProgress: 0,
    running: false,
    healthy: false,
    starting: false,
    error: '',
  };
}
Object.keys(SERVICE_SPECS).forEach((id) => { states[id] = initialState(); });

function buildEnv(extra = {}) {
  const home = process.env.HOME || '';
  const dirs = [
    path.join(home, '.local', 'bin'),
    path.join(home, '.bun', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
  ].concat(String(process.env.PATH || '').split(':'));
  const env = {
    ...process.env,
    PATH: Array.from(new Set(dirs.filter(Boolean))).join(':'),
    GIT_LFS_SKIP_SMUDGE: '1',
    ...extra,
  };
  // Never inherit debug flags: Vite would otherwise flood the service log.
  delete env.DEBUG;
  delete env.NODE_DEBUG;
  delete env.VITE_DEBUG_FILTER;
  return env;
}

function findBinary(name, candidates = []) {
  const home = process.env.HOME || '';
  const list = candidates
    .map((p) => p.replace(/^~/, home))
    .concat(String(buildEnv().PATH).split(':').map((dir) => path.join(dir, name)));
  for (const file of list) {
    try { if (file && fs.existsSync(file)) return file; } catch (_) {}
  }
  return '';
}

function findUv() {
  return findBinary('uv', ['~/.local/bin/uv', '~/.cargo/bin/uv', '/opt/homebrew/bin/uv', '/usr/local/bin/uv']);
}

function findBun() {
  return findBinary('bun', ['~/.bun/bin/bun', '/opt/homebrew/bin/bun', '/usr/local/bin/bun']);
}

function serviceDir(id) {
  return path.join(SERVICES_ROOT, id);
}

// Source that ships inside the app: vendor/<id> in development, or
// <Resources>/vendor/<id> in a packaged build.
function vendoredSource(id) {
  const roots = [];
  try { roots.push(path.join(app.getAppPath(), 'vendor', id)); } catch (_) {}
  try { if (process.resourcesPath) roots.push(path.join(process.resourcesPath, 'vendor', id)); } catch (_) {}
  return roots.find((dir) => {
    try { return fs.existsSync(dir) && fs.statSync(dir).isDirectory(); } catch (_) { return false; }
  }) || '';
}

function markerPath(id) {
  return path.join(serviceDir(id), SERVICE_SPECS[id].readyMarker);
}

function isInstalled(id) {
  return fs.existsSync(markerPath(id));
}

function runCommand(cmd, args, options = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, {
      cwd: options.cwd,
      env: buildEnv(options.env || {}),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let tail = '';
    const collect = (chunk) => {
      const text = String(chunk || '');
      tail = (tail + text).slice(-8000);
      if (options.onLine) options.onLine(text);
    };
    proc.stdout.on('data', collect);
    proc.stderr.on('data', collect);
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0 || options.allowFailure) resolve({ code, tail });
      else reject(new Error(cmd + ' ' + args.slice(0, 5).join(' ') + ' exited ' + code + ': ' + tail.slice(-500)));
    });
  });
}

function progressStep(id, step, progress) {
  const st = states[id];
  st.installStep = step;
  if (typeof progress === 'number') st.installProgress = progress;
}

function pipLineParser(id) {
  let last = '';
  return (text) => {
    const line = String(text || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean).pop() || '';
    if (!line) return;
    let next = '';
    const collected = /^Installing collected packages:\s*(.*)$/i.exec(line);
    if (collected) {
      const names = collected[1].split(',').map((s) => s.trim()).filter(Boolean);
      next = names.length > 3
        ? 'Installing ' + names.slice(0, 3).join(', ') + ' (+' + (names.length - 3) + ' more)'
        : 'Installing ' + names.join(', ');
    } else if (/^(Downloading|Using cached)\s+/i.test(line)) {
      const m = /^(Downloading|Using cached)\s+(\S+)/i.exec(line);
      next = (m[1].toLowerCase() === 'downloading' ? 'Fetching ' : 'Using ') + m[2];
    } else if (/^(Building wheels?|Resolved \d+ packages|Prepared \d+ packages)/i.test(line)) {
      next = line.replace(/^.*(Resolved \d+ packages).*$/i, '$1');
    } else if (/^Installing collected packages/i.test(line)) {
      next = line;
    }
    if (next && next !== last) {
      last = next;
      states[id].installStep = next;
    }
  };
}

async function gitSync(id) {
  const spec = SERVICE_SPECS[id];
  const dir = serviceDir(id);
  fs.mkdirSync(SERVICES_ROOT, { recursive: true });
  const vendored = vendoredSource(id);
  if (vendored) {
    // Use the bundled source. Re-copy only when the services folder is empty
    // or the bundled path changed, so build output stays in userData.
    const stampFile = path.join(dir, '.bundled-source');
    let stamp = '';
    try { stamp = fs.readFileSync(stampFile, 'utf8'); } catch (_) {}
    if (stamp === vendored && fs.existsSync(dir)) {
      progressStep(id, 'Using bundled ' + spec.name + ' source', 8);
      return;
    }
    progressStep(id, 'Copying bundled ' + spec.name + ' source', 6);
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    // Do not copy build caches. The e-wallet runs from its prebuilt frontend
    // and its own Maven wrapper, so its `node_modules` is never needed here
    // (it was about 460 MB in every profile).
    const skipCache = (src) => !/(^|\/)\.git(\/|$)/.test(src)
      && !(id === 'e-wallet' && /(^|\/)node_modules(\/|$)/.test(src))
      && !/(^|\/)(__pycache__|\.venv|venv|target|\.next)(\/|$)/.test(src);
    fs.cpSync(vendored, dir, { recursive: true, filter: skipCache });
    try { fs.writeFileSync(stampFile, vendored); } catch (_) {}
    return;
  }
  const gitDir = path.join(dir, '.git');
  if (fs.existsSync(gitDir)) {
    progressStep(id, 'Updating ' + spec.name + ' source', 8);
    await runCommand('git', ['fetch', '--depth', '1', 'origin', spec.branch], { cwd: dir, allowFailure: true });
    await runCommand('git', ['reset', '--hard', 'FETCH_HEAD'], { cwd: dir, allowFailure: true });
    await runCommand('git', ['clean', '-fd'], { cwd: dir, allowFailure: true });
    return;
  }
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  progressStep(id, 'Downloading ' + spec.name + ' source', 4);
  await runCommand('git', ['clone', '--depth', '1', '--branch', spec.branch, spec.repo, dir], {
    cwd: SERVICES_ROOT,
    env: { GIT_LFS_SKIP_SMUDGE: '1' },
  });
}

function ensurePython312Venv(id, venvDir, label) {
  const py = path.join(venvDir, 'bin', 'python');
  const valid = () => {
    try {
      const out = execFileSync(py, ['-c', 'import sys; print(sys.version_info[0]*100+sys.version_info[1])'], {
        encoding: 'utf8', env: buildEnv(), timeout: 15000,
      }).trim();
      return out === '312';
    } catch (_) { return false; }
  };
  return (async () => {
    if (valid()) return py;
    if (fs.existsSync(venvDir)) fs.rmSync(venvDir, { recursive: true, force: true });
    const uv = findUv();
    if (uv) {
      progressStep(id, 'Creating a Python 3.12 environment for ' + label, 30);
      await runCommand(uv, ['venv', '--python', '3.12', '--seed', venvDir], { cwd: serviceDir(id) });
      if (valid()) return py;
    }
    const py312 = findBinary('python3.12', ['/opt/homebrew/bin/python3.12', '/usr/local/bin/python3.12']);
    if (!py312) {
      throw new Error('Python 3.12 is required for ' + label + '. Install uv or Python 3.12, then retry.');
    }
    progressStep(id, 'Creating a Python 3.12 environment for ' + label, 30);
    await runCommand(py312, ['-m', 'venv', venvDir], { cwd: serviceDir(id) });
    if (!valid()) throw new Error('Could not create a Python 3.12 virtual environment for ' + label);
    return py;
  })();
}

async function installVoicebox() {
  const id = 'voicebox';
  const dir = serviceDir(id);
  await gitSync(id);

  const venvDir = path.join(dir, 'backend', 'venv');
  const python = await ensurePython312Venv(id, venvDir, 'voicebox');
  const uv = findUv();
  const pipRunner = async (args, options = {}) => {
    if (uv) {
      return runCommand(uv, ['pip', 'install', '--python', python, ...args], options);
    }
    return runCommand(python, ['-m', 'pip', 'install', ...args], options);
  };

  const onLine = pipLineParser(id);
  progressStep(id, 'Installing voicebox Python dependencies', 40);
  await pipRunner(['-r', path.join('backend', 'requirements.txt')], { cwd: dir, onLine });
  progressStep(id, 'Installing voicebox no-deps extras', 56);
  await pipRunner(['--no-deps', '-r', path.join('backend', 'requirements-nodeps.txt')], { cwd: dir, onLine, allowFailure: true });
  if (process.platform === 'darwin' && process.arch === 'arm64') {
    progressStep(id, 'Installing Apple Silicon MLX backend', 62);
    await pipRunner(['-r', path.join('backend', 'requirements-mlx.txt')], { cwd: dir, onLine });
    await pipRunner(['--no-deps', 'mlx-lm==0.31.1', 'mlx-audio==0.4.1', 'parakeet-mlx==0.8.1'], { cwd: dir, onLine, allowFailure: true });
  }
  progressStep(id, 'Installing voice model support', 68);
  await pipRunner(['git+https://github.com/QwenLM/Qwen3-TTS.git'], { cwd: dir, onLine, allowFailure: true });

  // Fetch the default speech-to-text model now, so the first transcription in
  // the board does not need a long download. The app's download button uses the
  // same cache.
  progressStep(id, 'Downloading the speech-to-text model', 71);
  await runCommand(python, ['-c', [
    'from huggingface_hub import snapshot_download',
    "snapshot_download('openai/whisper-base', allow_patterns=['*.json','*.txt','*.safetensors','*.bin'])",
  ].join('; ')], { cwd: dir, allowFailure: true, onLine });

  // Build the web frontend so the FastAPI backend serves the full UI on 17493.
  progressStep(id, 'Installing voicebox web dependencies', 74);
  const bun = findBun();
  if (!bun) throw new Error('bun is required to build the voicebox web UI. Install bun, then retry.');
  await runCommand(bun, ['install'], { cwd: dir, onLine: (text) => {
    const line = String(text || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean).pop();
    if (line && /install|resolved|package/i.test(line)) states[id].installStep = 'voicebox web: ' + line.slice(0, 80);
  } });
  progressStep(id, 'Building the voicebox web UI', 88);
  await runCommand(bun, ['run', 'build:web'], { cwd: dir });
  const dist = path.join(dir, 'web', 'dist');
  const frontend = path.join(dir, 'frontend');
  if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error('voicebox web build did not produce web/dist/index.html');
  fs.rmSync(frontend, { recursive: true, force: true });
  fs.cpSync(dist, frontend, { recursive: true });
}

async function installHyperframes() {
  const id = 'hyperframes';
  const dir = serviceDir(id);
  await gitSync(id);
  const bun = findBun();
  if (!bun) throw new Error('bun is required for hyperframes. Install bun, then retry.');
  progressStep(id, 'Installing hyperframes dependencies', 40);
  let last = '';
  await runCommand(bun, ['install'], { cwd: dir, onLine: (text) => {
    const line = String(text || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean).pop() || '';
    if (line && line !== last && /install|resolved|package|saved/i.test(line)) {
      last = line;
      states[id].installStep = 'hyperframes: ' + line.slice(0, 80);
    }
  } });
  // Studio loads its sibling workspace packages through their built entry
  // points (studio-server, parsers, core, ...), so build the workspace once.
  progressStep(id, 'Building hyperframes workspace packages', 70);
  let lastBuild = '';
  await runCommand(bun, ['run', 'build'], { cwd: dir, onLine: (text) => {
    const line = String(text || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean).pop() || '';
    if (line && line !== lastBuild && /build|built|done|error/i.test(line)) {
      lastBuild = line;
      states[id].installStep = 'hyperframes: ' + line.slice(0, 80);
    }
  } });
  progressStep(id, 'Finishing hyperframes install', 96);
  // Make sure the studio Vite binary is present.
  const candidates = [
    path.join(dir, 'packages', 'studio', 'node_modules', '.bin', 'vite'),
    path.join(dir, 'node_modules', '.bin', 'vite'),
    path.join(dir, 'node_modules', 'vite', 'bin', 'vite.js'),
  ];
  if (!candidates.some((p) => fs.existsSync(p))) {
    throw new Error('hyperframes install finished without a Vite binary');
  }
  await ensureHyperframesProject(dir, bun);
}

// Studio opens the first project in packages/studio/data/projects. Without one
// the UI sits on its "Waiting for preview server" splash forever, so seed a
// blank starter project the first time the service is installed or started.
async function ensureHyperframesProject(dir, bun) {
  const projectsDir = path.join(dir, 'packages', 'studio', 'data', 'projects');
  try {
    if (fs.existsSync(projectsDir)) {
      const hasProject = fs.readdirSync(projectsDir, { withFileTypes: true }).some((entry) => {
        if (!entry.isDirectory() && !entry.isSymbolicLink()) return false;
        return (
          fs.existsSync(path.join(projectsDir, entry.name, 'index.html')) ||
          fs.existsSync(path.join(projectsDir, entry.name, entry.name + '.html'))
        );
      });
      if (hasProject) return;
    }
    fs.mkdirSync(projectsDir, { recursive: true });
    await runCommand(
      bun,
      [path.join(dir, 'packages', 'cli', 'bin', 'hyperframes.mjs'), 'init', 'hello', '--non-interactive', '--example', 'blank', '--skip-skills'],
      { cwd: projectsDir, env: { HYPERFRAMES_SKIP_SKILLS: '1' } },
    );
  } catch (err) {
    log('hyperframes starter project seed skipped:', err && err.message ? err.message : err);
  }
}

async function installService(id) {
  const spec = SERVICE_SPECS[id];
  if (!spec) throw new Error('Unknown embedded service: ' + id);
  if (isInstalled(id)) return statusFor(id);
  if (installPromises.has(id)) return statusFor(id);
  const st = states[id];
  Object.assign(st, initialState(), {
    installing: true,
    installStep: 'Preparing ' + spec.name,
    installProgress: 2,
  });
  const promise = (async () => {
    try {
      if (id === 'voicebox') await installVoicebox();
      else if (id === 'hyperframes') await installHyperframes();
      fs.writeFileSync(markerPath(id), new Date().toISOString());
      st.installing = false;
      st.installStep = '';
      st.installProgress = 100;
      log(id, 'installed');
    } catch (error) {
      st.installing = false;
      st.installStep = '';
      st.installProgress = 0;
      st.error = String((error && error.message) || error);
      log(id, 'install failed:', st.error);
    } finally {
      installPromises.delete(id);
    }
  })();
  installPromises.set(id, promise);
  return statusFor(id);
}

function probe(url, timeoutMs = 2000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => { if (!done) { done = true; resolve(ok); } };
    const req = http.get(url, (res) => finish(res.statusCode >= 200 && res.statusCode < 500));
    req.on('error', () => finish(false));
    req.setTimeout(timeoutMs, () => { req.destroy(); finish(false); });
  });
}

function attachProcess(id, proc, logPath) {
  processes.set(id, proc);
  proc.on('error', (error) => {
    const st = states[id];
    st.starting = false;
    st.running = false;
    st.healthy = false;
    st.error = String((error && error.message) || error);
    if (processes.get(id) === proc) processes.delete(id);
  });
  const sink = (chunk) => {
    try {
      const info = fs.statSync(logPath);
      if (info.size > 4 * 1024 * 1024) fs.truncateSync(logPath, 0);
    } catch (_) {}
    try { fs.appendFileSync(logPath, String(chunk)); } catch (_) {}
  };
  proc.stdout.on('data', sink);
  proc.stderr.on('data', sink);
  proc.on('exit', () => {
    if (processes.get(id) === proc) {
      processes.delete(id);
      const st = states[id];
      st.running = false;
      st.healthy = false;
      st.starting = false;
    }
  });
}

async function spawnVoicebox() {
  const spec = SERVICE_SPECS.voicebox;
  const dir = serviceDir('voicebox');
  const python = path.join(dir, 'backend', 'venv', 'bin', 'python');
  if (!fs.existsSync(python)) throw new Error('voicebox Python environment is missing');
  if (await probe(spec.url + '/health')) {
    states.voicebox.running = true;
    states.voicebox.healthy = true;
    states.voicebox.starting = false;
    return;
  }
  const proc = spawn(python, ['-m', 'uvicorn', 'backend.main:app', '--host', '127.0.0.1', '--port', String(spec.port)], {
    cwd: dir,
    env: buildEnv({ PYTHONUNBUFFERED: '1', VOICEBOX_CORS_ORIGINS: '*' }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  attachProcess('voicebox', proc, path.join(dir, 'voicebox.log'));
  await waitHealthy('voicebox', '/health', 180000, proc);
}

function resolveViteBin(dir) {
  const candidates = [
    path.join(dir, 'packages', 'studio', 'node_modules', '.bin', 'vite'),
    path.join(dir, 'node_modules', '.bin', 'vite'),
    path.join(dir, 'node_modules', 'vite', 'bin', 'vite.js'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || '';
}

// Studio's Vite dev server refuses cross-origin reads by default. AKRA reads
// the UI from the board origin to mount it in Shadow DOM, so keep CORS on in
// the installed copy. Older copies wrote `cors: false`.
async function patchHyperframesServeConfig(dir) {
  const configPath = path.join(dir, 'packages', 'studio', 'vite.config.ts');
  try {
    const text = fs.readFileSync(configPath, 'utf8');
    if (!/cors:\s*false/.test(text)) return;
    fs.writeFileSync(configPath, text.replace(/cors:\s*false/, 'cors: { origin: "*" }'));
    log('hyperframes: enabled CORS for the native board mount');
  } catch (error) {
    log('hyperframes: could not enable CORS', error && error.message ? error.message : error);
  }
}

async function spawnHyperframes() {
  const spec = SERVICE_SPECS.hyperframes;
  const dir = serviceDir('hyperframes');
  const bun = findBun();
  if (!bun) throw new Error('bun is required for hyperframes');
  const viteBin = resolveViteBin(dir);
  if (!viteBin) throw new Error('hyperframes Vite binary is missing');
  await patchHyperframesServeConfig(dir);
  if (await probe(spec.apiUrl + '/api/projects')) {
    states.hyperframes.running = true;
    states.hyperframes.healthy = true;
    states.hyperframes.starting = false;
    return;
  }
  await ensureHyperframesProject(dir, bun);
  const proc = spawn(bun, ['--bun', viteBin, '--host', '127.0.0.1', '--port', String(spec.port), '--strictPort'], {
    cwd: path.join(dir, 'packages', 'studio'),
    env: buildEnv({ BROWSER: 'none', DO_NOT_TRACK: '1' }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  attachProcess('hyperframes', proc, path.join(dir, 'hyperframes.log'));
  await waitHealthy('hyperframes', '/api/projects', 120000, proc);
  await serveHyperframesUi(dir);
}

// Static UI for Studio plus a relay to the API routes the Vite plugin adds.
function serveHyperframesUi(dir) {
  const spec = SERVICE_SPECS.hyperframes;
  const root = path.join(dir, 'packages', 'studio', 'dist');
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(path.join(root, 'index.html'))) {
      reject(new Error('hyperframes UI build is missing (packages/studio/dist/index.html)'));
      return;
    }
    const server = http.createServer((req, res) => {
      let pathname = '/';
      try { pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); } catch (_) {}
      const relay = pathname.startsWith('/api/') || pathname === '/__hyperframes_config';
      if (relay) {
        const headers = Object.fromEntries(Object.entries(req.headers)
          .filter(([k]) => k !== 'origin' && k !== 'referer')
          .concat([['host', '127.0.0.1:' + spec.port]]));
        const upstream = http.request({ host: '127.0.0.1', port: spec.port, path: req.url, method: req.method, headers }, (answer) => {
          res.writeHead(answer.statusCode || 502, { ...answer.headers, 'Access-Control-Allow-Origin': '*' });
          answer.pipe(res);
        });
        upstream.on('error', () => { res.writeHead(502, { 'Content-Type': 'text/plain' }); res.end('Studio API is not running'); });
        req.pipe(upstream);
        return;
      }
      let file = path.normalize(path.join(root, pathname));
      if (!file.startsWith(root)) file = path.join(root, 'index.html');
      fs.stat(file, (err, stat) => {
        if (err || !stat.isFile()) {
          if (path.extname(pathname)) { res.writeHead(404); res.end('Not found'); return; }
          file = path.join(root, 'index.html');
        }
        fs.readFile(file, (readErr, data) => {
          if (readErr) { res.writeHead(404); res.end('Not found'); return; }
          res.writeHead(200, {
            'Content-Type': MIME_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
            'Cache-Control': 'no-cache',
            'Access-Control-Allow-Origin': '*',
          });
          res.end(data);
        });
      });
    });
    server.on('error', (error) => { try { server.close(); } catch (_) {} reject(error); });
    server.listen(spec.uiPort, '127.0.0.1', () => { uiServers.set('hyperframes', server); log('hyperframes UI on ' + spec.url); resolve(true); });
  });
}

async function waitHealthy(id, healthPath, timeoutMs, proc) {
  const spec = SERVICE_SPECS[id];
  const st = states[id];
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      st.running = false;
      st.healthy = false;
      st.starting = false;
      st.error = spec.name + ' exited during startup (see ' + path.join(serviceDir(id), id + '.log') + ')';
      return;
    }
    if (await probe((spec.apiUrl || spec.url) + healthPath, 2000)) {
      st.running = true;
      st.healthy = true;
      st.starting = false;
      st.error = '';
      log(id, 'running at ' + spec.url);
      return;
    }
    await new Promise((r) => setTimeout(r, 1200));
  }
  st.starting = true;
}

function beginSpawn(id) {
  const st = states[id];
  st.starting = true;
  const promise = (async () => {
    try {
      if (id === 'voicebox') await spawnVoicebox();
      else if (id === 'hyperframes') await spawnHyperframes();
    } catch (error) {
      st.starting = false;
      st.running = false;
      st.healthy = false;
      st.error = String((error && error.message) || error);
      log(id, 'failed to start:', st.error);
    } finally {
      startPromises.delete(id);
    }
  })();
  startPromises.set(id, promise);
  return promise;
}

function startService(id) {
  const spec = SERVICE_SPECS[id];
  if (!spec) throw new Error('Unknown embedded service: ' + id);
  const st = states[id];
  if (startPromises.has(id)) return statusFor(id);
  if (st.running && st.healthy) return statusFor(id);
  st.error = '';
  if (!isInstalled(id)) {
    if (!installPromises.has(id)) installService(id);
    const install = installPromises.get(id);
    if (!install) return statusFor(id);
    const promise = install.then(() => {
      if (!isInstalled(id)) {
        startPromises.delete(id);
        return null;
      }
      return beginSpawn(id);
    }).catch(() => { startPromises.delete(id); });
    startPromises.set(id, promise);
    return statusFor(id);
  }
  beginSpawn(id);
  return statusFor(id);
}

function stopService(id) {
  const spec = SERVICE_SPECS[id];
  if (!spec) throw new Error('Unknown embedded service: ' + id);
  const proc = processes.get(id);
  processes.delete(id);
  const ui = uiServers.get(id);
  if (ui) { try { ui.close(); } catch (_) {} uiServers.delete(id); }
  const st = states[id];
  st.running = false;
  st.healthy = false;
  st.starting = false;
  if (proc) {
    try { proc.kill('SIGTERM'); } catch (_) {}
    setTimeout(() => { try { proc.kill('SIGKILL'); } catch (_) {} }, 2000);
  }
  return statusFor(id);
}

function statusFor(id) {
  const spec = SERVICE_SPECS[id];
  const st = states[id];
  return {
    id,
    name: spec.name,
    installed: isInstalled(id),
    installing: st.installing,
    installStep: st.installStep,
    installProgress: st.installProgress,
    running: st.running,
    healthy: st.healthy,
    starting: st.starting,
    port: spec.port,
    url: spec.url,
    error: st.error,
  };
}

// All embedded services share one IPC surface. ComfyUI and OpenWhispr are
// passed in so their snapshots/start/stop live alongside voicebox and
// hyperframes.
function registerIpc(ipcMain, comfyui, openwhispr) {
  const serviceStatus = (id) => {
    if (id === 'comfyui') return comfyui ? comfyui.snapshot() : null;
    if (id === 'openwhispr') return openwhispr ? openwhispr.snapshot() : null;
    return SERVICE_SPECS[id] ? statusFor(id) : null;
  };
  const allStatus = () => {
    const out = {};
    if (comfyui) out.comfyui = comfyui.snapshot();
    if (openwhispr) out.openwhispr = openwhispr.snapshot();
    for (const id of Object.keys(SERVICE_SPECS)) out[id] = statusFor(id);
    return out;
  };
  const extras = () => {
    const ids = [];
    if (comfyui) ids.push('comfyui');
    if (openwhispr) ids.push('openwhispr');
    return ids;
  };
  const start = (id) => {
    if (id === 'comfyui') return comfyui ? comfyui.start() : null;
    if (id === 'openwhispr') return openwhispr ? openwhispr.start() : null;
    return startService(id);
  };
  const stop = (id) => {
    if (id === 'comfyui') return comfyui ? comfyui.stop() : null;
    if (id === 'openwhispr') {
      if (openwhispr) openwhispr.stop();
      return openwhispr ? openwhispr.snapshot() : null;
    }
    return stopService(id);
  };
  const install = (id) => {
    if (id === 'comfyui') return comfyui ? comfyui.installDeps() : null;
    if (id === 'openwhispr') return openwhispr ? openwhispr.snapshot() : null;
    return installService(id);
  };

  ipcMain.handle('embedded:status', async () => allStatus());
  ipcMain.handle('embedded:start', async (_e, id) => start(id));
  ipcMain.handle('embedded:stop', async (_e, id) => stop(id));
  ipcMain.handle('embedded:install', async (_e, id) => install(id));
  ipcMain.handle('embedded:install-all', async () => {
    const ids = extras().concat(Object.keys(SERVICE_SPECS));
    ids.forEach((id) => { try { start(id); } catch (_) {} });
    return allStatus();
  });

  const startAll = () => {
    const ids = extras().concat(Object.keys(SERVICE_SPECS));
    for (const id of ids) {
      try { start(id); } catch (error) { log(id, 'bootstrap error:', error && error.message); }
    }
  };
  return { allStatus, start, stop, install, startAll };
}

module.exports = {
  SERVICES_ROOT,
  SERVICE_SPECS,
  installService,
  startService,
  stopService,
  statusFor,
  registerIpc,
  isInstalled,
  serviceDir,
};
