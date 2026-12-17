// services/argon-embedded-services.js
// On-demand install + process manager for ComfyUI, voicebox, hyperframes.
// Runs once on first launch; installs into ARGON services dir and starts loopback servers.
// Each service gets a native widget kind ('comfyui' | 'voicebox' | 'hyperframes') that
// the ARGON widget renders as an iframe card.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { promisify } = require('util');
const { app } = require('electron');

const execFileAsync = promisify(execFile);

const SERVICES_ROOT = path.join(app.getPath('userData'), '..', 'ARGON', 'services');
const SERVICE_PORTS = {
  comfyui: 8188,
  voicebox: 8189,
  hyperframes: 8190,
};

const SERVICE_SPECS = {
  comfyui: {
    name: 'ComfyUI',
    repo: 'https://github.com/Comfy-Org/ComfyUI.git',
    branch: 'master',
    kind: 'python',
    installCmd: 'pip',
    installArgs: ['install', '-r', 'requirements.txt'],
    startScript: 'main.py',
    startArgs: ['--listen', '127.0.0.1', '--port', String(SERVICE_PORTS.comfyui)],
    healthPath: '/',
    readyMarker: 'comfyui-ready',
    estimatedSize: '3-5 GB (Python + PyTorch + models)',
  },
  voicebox: {
    name: 'voicebox',
    repo: 'https://github.com/jamiepine/voicebox.git',
    branch: 'main',
    kind: 'python',
    installCmd: 'pip',
    installArgs: ['install', '-e', '.'],
    startScript: 'voicebox/server.py',
    startArgs: ['--host', '127.0.0.1', '--port', String(SERVICE_PORTS.voicebox)],
    healthPath: '/health',
    readyMarker: 'voicebox-ready',
    estimatedSize: '2-4 GB (Python + voice models)',
  },
  hyperframes: {
    name: 'hyperframes',
    repo: 'https://github.com/heygen-com/hyperframes.git',
    branch: 'main',
    kind: 'node',
    installCmd: 'npm',
    installArgs: ['ci'],
    startScript: 'server.js',
    startArgs: ['--port', String(SERVICE_PORTS.hyperframes), '--host', '127.0.0.1'],
    healthPath: '/health',
    readyMarker: 'hyperframes-ready',
    estimatedSize: '1-2 GB (node_modules + build)',
  },
};

const runningProcesses = new Map();
const installState = new Map();

function getServiceDir(serviceId) {
  return path.join(SERVICES_ROOT, serviceId);
}

function getMarkerPath(serviceId) {
  const spec = SERVICE_SPECS[serviceId];
  return path.join(getServiceDir(serviceId), spec.readyMarker);
}

function isInstalled(serviceId) {
  const marker = getMarkerPath(serviceId);
  return fs.existsSync(marker);
}

async function runCommand(cmd, args, cwd, env = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '';
    proc.stdout.on('data', (d) => (stdout += d.toString()));
    proc.stderr.on('data', (d) => (stderr += d.toString()));
    proc.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${cmd} ${args.join(' ')} exited ${code}: ${stderr.slice(-500)}`));
    });
    proc.on('error', reject);
  });
}

async function gitClone(repo, branch, targetDir) {
  if (fs.existsSync(path.join(targetDir, '.git'))) {
    await runCommand('git', ['fetch', 'origin'], targetDir);
    await runCommand('git', ['checkout', branch], targetDir);
    await runCommand('git', ['pull', 'origin', branch], targetDir);
    return;
  }
  await runCommand('git', ['clone', '--branch', branch, '--depth', '1', repo, targetDir], path.dirname(targetDir));
}

async function installService(serviceId, progressCb) {
  const spec = SERVICE_SPECS[serviceId];
  const svcDir = getServiceDir(serviceId);
  fs.mkdirSync(svcDir, { recursive: true });

  installState.set(serviceId, { status: 'cloning', progress: 0 });
  progressCb?.(serviceId, 'cloning', 0);
  await gitClone(spec.repo, spec.branch, svcDir);

  installState.set(serviceId, { status: 'installing', progress: 30 });
  progressCb?.(serviceId, 'installing', 30);
  if (spec.kind === 'python') {
    // Ensure Python3 + pip
    await runCommand('python3', ['-m', 'ensurepip', '--upgrade'], svcDir).catch(() => {});
    await runCommand('python3', ['-m', 'pip', 'install', '--upgrade', 'pip'], svcDir);
    await runCommand('python3', ['-m', 'pip', ...spec.installArgs], svcDir);
  } else {
    await runCommand('npm', spec.installArgs, svcDir);
    await runCommand('npm', ['run', 'build'], svcDir).catch(() => {}); // some have build
  }

  installState.set(serviceId, { status: 'ready', progress: 100 });
  progressCb?.(serviceId, 'ready', 100);
  fs.writeFileSync(getMarkerPath(serviceId), Date.now().toString());
}

async function startService(serviceId) {
  if (runningProcesses.has(serviceId)) return { ok: true, running: true };
  const spec = SERVICE_SPECS[serviceId];
  const svcDir = getServiceDir(serviceId);
  if (!isInstalled(serviceId)) return { ok: false, error: 'not installed' };

  const proc = spawn(
    spec.kind === 'python' ? 'python3' : 'node',
    [spec.startScript, ...spec.startArgs],
    { cwd: svcDir, env: { ...process.env }, detached: false, stdio: ['ignore', 'pipe', 'pipe'] }
  );

  let output = '';
  proc.stdout.on('data', (d) => (output += d.toString()));
  proc.stderr.on('data', (d) => (output += d.toString()));

  runningProcesses.set(serviceId, { proc, startTime: Date.now(), output });

  // wait for health
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    try {
      const res = await fetch(`http://127.0.0.1:${SERVICE_PORTS[serviceId]}${spec.healthPath}`);
      if (res.ok) return { ok: true, running: true };
    } catch (_) {}
  }
  // give it more time for heavy python services
  await new Promise((r) => setTimeout(r, 10000));
  try {
    const res = await fetch(`http://127.0.0.1:${SERVICE_PORTS[serviceId]}${spec.healthPath}`);
    if (res.ok) return { ok: true, running: true };
  } catch (_) {}
  return { ok: false, error: 'health check timeout', output: output.slice(-1000) };
}

async function stopService(serviceId) {
  const entry = runningProcesses.get(serviceId);
  if (!entry) return { ok: true };
  entry.proc.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 500));
  if (!entry.proc.killed) entry.proc.kill('SIGKILL');
  runningProcesses.delete(serviceId);
  return { ok: true };
}

async function serviceStatus(serviceId) {
  const spec = SERVICE_SPECS[serviceId];
  const installed = isInstalled(serviceId);
  const running = runningProcesses.has(serviceId);
  let healthy = false;
  if (running) {
    try {
      const res = await fetch(`http://127.0.0.1:${SERVICE_PORTS[serviceId]}${spec.healthPath}`, { timeout: 2000 });
      healthy = res.ok;
    } catch (_) {}
  }
  return { installed, running, healthy, port: SERVICE_PORTS[serviceId], url: `http://127.0.0.1:${SERVICE_PORTS[serviceId]}` };
}

async function ensureAllServices(progressCb) {
  // install missing in parallel
  const missing = Object.keys(SERVICE_SPECS).filter((id) => !isInstalled(id));
  if (missing.length) {
    await Promise.all(missing.map((id) => installService(id, progressCb)));
  }
  // start all
  const results = await Promise.all(Object.keys(SERVICE_SPECS).map((id) => startService(id)));
  return results;
}

function registerIpc(ipcMain) {
  ipcMain.handle('argon-embedded:status', async () => {
    const out = {};
    for (const id of Object.keys(SERVICE_SPECS)) out[id] = await serviceStatus(id);
    return out;
  });
  ipcMain.handle('argon-embedded:start', async (_e, id) => startService(id));
  ipcMain.handle('argon-embedded:stop', async (_e, id) => stopService(id));
  ipcMain.handle('argon-embedded:install', async (_e, id) => installService(id));
  ipcMain.handle('argon-embedded:install-all', async () => ensureAllServices());
}

module.exports = {
  SERVICES_ROOT,
  SERVICE_PORTS,
  SERVICE_SPECS,
  installService,
  startService,
  stopService,
  serviceStatus,
  ensureAllServices,
  registerIpc,
  isInstalled,
  getServiceDir,
};