/* ARGON local services: host computer use, virtual devices simulators and the wallet stack.
 *
 * Everything here runs in the Electron main process. The board and ARGON reach
 * it through IPC and the local MCP endpoint, so no part of the UI needs Node
 * access. Native helpers are detected at runtime; nothing is downloaded unless
 * the user explicitly sets a service up.
 */
const { app, ipcMain, shell, session, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const fsp = require('fs/promises');
const { execFile, spawn } = require('child_process');
const http = require('http');
const net = require('net');

const HOME = os.homedir();
const TMP = path.join(app.getPath('temp'), 'argon-services');
const CUA_BIN = path.join(HOME, '.local/bin/cua-driver');
const CUA_APP_BIN = '/Applications/CuaDriver.app/Contents/MacOS/cua-driver';
const TERMINAL_MAC = path.join(HOME, '.local/bin/terminal-mac');
const TERMINAL_PHONE = path.join(HOME, '.local/bin/terminal-phone');
const DUOREX_BIN = path.join(HOME, '.local/bin/duorex');
const ATLAS_BINS = [
  path.join(HOME, '.local/bin/atlas'),
  '/opt/homebrew/bin/atlas',
  '/usr/local/bin/atlas',
  '/Applications/Atlas.app/Contents/MacOS/atlas',
];
const DUOREX_INSTALL = 'curl -fsSL https://raw.githubusercontent.com/InsaneArts/duorex/main/install.sh | sh';
const TERMINAL_MAC_INSTALL = 'curl -fsSL https://github.com/govijr/terminal-mac/releases/latest/download/get.sh | bash';
const TERMINAL_PHONE_INSTALL = 'curl -fsSL https://raw.githubusercontent.com/govijr/terminal-phone/main/install.sh | bash';
const ATLAS_INSTALL = 'curl -fsSL https://atlas.insanearts.io/install.sh | sh';
const ATLAS_APP = '/Applications/Atlas.app';

/* Every simulator ARGON can start from one press. `label` is what the widget
   and typing bar show; `install` is the vendor's own installer. */
const SIM_PROVIDERS = {
  duorex: {
    label: 'iPhone Duo',
    vendor: 'duorex',
    install: DUOREX_INSTALL,
    defaultDevice: 'auto',
  },
  'terminal-phone': {
    label: 'iPhone',
    vendor: 'terminal-phone',
    install: TERMINAL_PHONE_INSTALL,
    defaultDevice: 'auto',
  },
  'terminal-mac': {
    label: 'macOS VM',
    vendor: 'terminal-mac',
    install: TERMINAL_MAC_INSTALL,
    defaultDevice: 'default',
  },
  atlas: {
    label: 'Atlas',
    vendor: 'atlas',
    install: ATLAS_INSTALL,
    defaultDevice: 'helper',
  },
};

function simProvider(provider) {
  return SIM_PROVIDERS[provider] || null;
}

const services = {
  host: { lastFrame: null, lastFrameAt: 0, pending: null, permission: null, armed: false, lastAgentAt: 0 },
  os: { frames: new Map(), setup: null, ios: null, phoneFallback: false, atlasMeta: null },
  wallet: { child: null, server: null, setup: null, lastError: '' },
};

function run(file, args, options = {}) {
  return new Promise((resolve) => {
    const child = execFile(
      file,
      args,
      {
        timeout: options.timeout === 0 ? 0 : (options.timeout || 25000),
        maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, ...(options.env || {}) },
        cwd: options.cwd || HOME,
      },
      (error, stdout, stderr) => {
        resolve({
          ok: !error,
          code: error && typeof error.code === 'number' ? error.code : error ? 1 : 0,
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
          error: error ? String(error.message || error) : '',
        });
      },
    );
    if (options.input) {
      child.stdin.end(options.input);
    }
  });
}

function parseJson(text) {
  if (!text) return null;
  const trimmed = String(text).trim();
  try {
    return JSON.parse(trimmed);
  } catch (_) {}
  // Helpers print a human line before the JSON payload; take the last object.
  const start = trimmed.lastIndexOf('\n{');
  if (start >= 0) {
    try {
      return JSON.parse(trimmed.slice(start + 1));
    } catch (_) {}
  }
  const first = trimmed.indexOf('{');
  if (first >= 0) {
    try {
      return JSON.parse(trimmed.slice(first));
    } catch (_) {}
  }
  return null;
}

function pngSize(buffer) {
  if (!buffer || buffer.length < 24) return null;
  if (buffer[0] !== 0x89 || buffer[1] !== 0x50 || buffer[2] !== 0x4e || buffer[3] !== 0x47) return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function dataUrl(buffer, ext = 'png') {
  const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/png';
  return `data:${mime};base64,${buffer.toString('base64')}`;
}

async function readImage(filePath) {
  const buffer = await fsp.readFile(filePath);
  const size = pngSize(buffer);
  return { dataUrl: dataUrl(buffer), width: size ? size.width : 0, height: size ? size.height : 0 };
}

/* ---------------------------------------------------------------- CuaDriver */

async function cuaWindows() {
  try {
    const result = await cuaCall('list_windows', {});
    const list = Array.isArray(result.windows) ? result.windows : [];
    if (list.length) return list;
  } catch (_) {}
  try {
    const tree = await cuaCall('get_accessibility_tree', {}, 20000);
    return Array.isArray(tree.windows) ? tree.windows : [];
  } catch (_) {
    return [];
  }
}

async function hostWindows() {
  const list = await cuaWindows();
  return {
    ok: true,
    windows: list.map((w) => ({
      pid: w.pid,
      windowId: w.window_id || w.windowId,
      app: w.app_name || w.owner_name || w.owner || '',
      title: w.title || w.window_title || '',
      onScreen: w.is_on_screen !== false,
      bounds: w.bounds || null,
    })),
  };
}

async function hostOpenApp(name) {
  const appName = String(name || '').trim();
  if (!appName) return { ok: false, error: 'No application name given.' };
  const result = await run('open', ['-a', appName], { timeout: 15000 });
  return result.ok ? { ok: true, app: appName } : { ok: false, error: result.stderr || result.error };
}

function cuaBinary() {
  if (fs.existsSync(CUA_BIN)) return CUA_BIN;
  if (fs.existsSync(CUA_APP_BIN)) return CUA_APP_BIN;
  return '';
}

async function cuaCall(tool, args, timeout = 25000) {
  const bin = cuaBinary();
  if (!bin) throw new Error('cua-driver is not installed.');
  const result = await run(bin, ['call', tool, JSON.stringify(args || {})], { timeout });
  const payload = parseJson(result.stdout);
  if (!result.ok) {
    const reason =
      (payload && (payload.error || payload.message)) ||
      result.stderr.split('\n').filter(Boolean).pop() ||
      result.error ||
      `cua-driver ${tool} failed`;
    const err = new Error(reason);
    err.needsPermission = /permission/i.test(reason);
    throw err;
  }
  return payload || {};
}

async function ensureCuaDaemon() {
  const bin = cuaBinary();
  if (!bin) return null;
  const status = await run(bin, ['status'], { timeout: 8000 });
  if (!/daemon is running/i.test(status.stdout)) {
    // Start through the signed app binary itself. LaunchServices (`open`)
    // gives the daemon a different responsible process, which macOS then
    // reports as ungranted even when the user allowed CuaDriver.
    spawn(bin, ['serve'], { detached: true, stdio: 'ignore' }).unref();
    await new Promise((resolve) => setTimeout(resolve, 2500));
  }
  const check = await run(bin, ['permissions', 'status', '--json'], { timeout: 10000 });
  const payload = parseJson(check.stdout) || {};
  services.host.permission = payload;
  return payload;
}

async function hostStatus() {
  const installed = !!cuaBinary();
  if (!installed) return { ok: true, installed: false, accessibility: false, screen: false };
  let payload = services.host.permission;
  try {
    const result = await run(cuaBinary(), ['permissions', 'status', '--json'], { timeout: 10000 });
    payload = parseJson(result.stdout) || parseJson(result.stderr) || {};
    services.host.permission = payload;
  } catch (_) {}
  const text = JSON.stringify(payload || {});
  const accessibility = /"accessibility"\s*:\s*(true|"granted"|"ok")/.test(text) || /accessibility:\s*(granted|true|ok)/i.test(text);
  const screen = /"screen[^"]*"\s*:\s*(true|"granted"|"ok")/.test(text) || /screen recording:\s*(granted|true|ok)/i.test(text);
  return {
    ok: true,
    installed: true,
    accessibility,
    screen,
    granted: accessibility && screen,
    armed: !!services.host.armed,
    lastAgentAt: services.host.lastAgentAt,
    raw: payload,
  };
}

async function hostGrant() {
  const bin = cuaBinary();
  if (!bin) return { ok: false, error: 'cua-driver is not installed.' };
  spawn(bin, ['permissions', 'grant'], { detached: true, stdio: 'ignore' }).unref();
  return { ok: true, pending: true };
}

async function hostFrame(force = false) {
  const now = Date.now();
  if (!force && services.host.lastFrame && now - services.host.lastFrameAt < 700) {
    return services.host.lastFrame;
  }
  if (services.host.pending) return services.host.pending;
  services.host.pending = (async () => {
    await fsp.mkdir(TMP, { recursive: true });
    const file = path.join(TMP, `host-${Date.now()}.png`);
    const info = await cuaCall('get_desktop_state', { screenshot_out_file: file }, 30000);
    const image = await readImage(file);
    try { await fsp.unlink(file); } catch (_) {}
    const frame = {
      ok: true,
      dataUrl: image.dataUrl,
      width: info.width || info.screen_width || image.width,
      height: info.height || info.screen_height || image.height,
      scale: info.scale || info.backing_scale || 1,
    };
    services.host.lastFrame = frame;
    services.host.lastFrameAt = Date.now();
    return frame;
  })();
  try {
    return await services.host.pending;
  } finally {
    services.host.pending = null;
  }
}

async function hostInput(input) {
  const kind = String(input && input.kind || '');
  if (kind === 'click') {
    const x = Math.max(0, Math.round(Number(input.x) || 0));
    const y = Math.max(0, Math.round(Number(input.y) || 0));
    const args = { x, y, scope: 'desktop', button: input.button === 'right' ? 'right' : 'left' };
    if (Number(input.count) > 1) args.count = Math.round(Number(input.count));
    await cuaCall('click', args);
    return { ok: true };
  }
  if (kind === 'move') {
    await cuaCall('move_cursor', { x: Math.round(Number(input.x) || 0), y: Math.round(Number(input.y) || 0) });
    return { ok: true };
  }
  if (kind === 'type') {
    await cuaCall('type_text', { text: String(input.text || ''), scope: 'desktop' }, 60000);
    return { ok: true };
  }
  if (kind === 'key') {
    await cuaCall('press_key', {
      key: String(input.key || 'return'),
      modifiers: Array.isArray(input.modifiers) ? input.modifiers : undefined,
      scope: 'desktop',
    });
    return { ok: true };
  }
  if (kind === 'scroll') {
    const args = {
      direction: input.direction === 'up' ? 'up' : 'down',
      amount: Math.max(1, Math.min(50, Number(input.amount) || 3)),
      by: 'line',
    };
    if (Number.isFinite(Number(input.x)) && Number.isFinite(Number(input.y))) {
      args.x = Math.round(Number(input.x));
      args.y = Math.round(Number(input.y));
      args.scope = 'desktop';
      await cuaCall('scroll', args);
    } else {
      const list = await cuaWindows();
      const front = list.find((w) => w && w.is_on_screen !== false && w.pid);
      if (!front) return { ok: false, error: 'No foreground window to scroll.' };
      await cuaCall('scroll', { ...args, pid: front.pid, window_id: front.window_id });
    }
    return { ok: true };
  }
  return { ok: false, error: `Unknown host input "${kind}".` };
}

/* --------------------------------------------------------- Agent guardrails */

// ARGON (and any other MCP client) can observe the Mac freely, but it cannot
// move the mouse or type until the user turns the switch on in My Computer.
// Every agent action is broadcast so the board can show who is in control.
function broadcast(channel, payload) {
  BrowserWindow.getAllWindows().forEach((win) => {
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
  });
}

function agentActivity(kind, detail) {
  services.host.lastAgentAt = Date.now();
  broadcast('host:agent-activity', {
    ok: true,
    kind,
    detail: String(detail || ''),
    at: services.host.lastAgentAt,
    armed: !!services.host.armed,
  });
}

function agentArmingRefusal() {
  return {
    ok: false,
    error: 'AKRA is not allowed to control this Mac. Turn on “Let AKRA control” in the My Computer widget.',
    needsArming: true,
  };
}

async function hostAgentInput(input) {
  if (!services.host.armed) return agentArmingRefusal();
  const status = await hostStatus();
  if (!status.granted) {
    return { ok: false, error: 'Screen Recording and Accessibility are not granted for CuaDriver.', needsPermission: true };
  }
  agentActivity('input', input && input.kind);
  return hostInput(input);
}

async function hostAgentOpenApp(name) {
  if (!services.host.armed) return agentArmingRefusal();
  agentActivity('open-app', name);
  return hostOpenApp(name);
}

/* ----------------------------------------------- Virtual devices simulators */

function atlasBin() {
  return ATLAS_BINS.find((file) => fs.existsSync(file)) || '';
}

function providerAvailable(provider) {
  if (provider === 'duorex') return fs.existsSync(DUOREX_BIN);
  if (provider === 'terminal-mac') return fs.existsSync(TERMINAL_MAC);
  if (provider === 'terminal-phone') return fs.existsSync(TERMINAL_PHONE);
  if (provider === 'atlas') return !!atlasBin();
  return false;
}

function providerState() {
  return {
    duorex: { available: providerAvailable('duorex'), path: DUOREX_BIN, label: 'iPhone Duo', installable: true },
    'terminal-mac': { available: providerAvailable('terminal-mac'), path: TERMINAL_MAC, label: 'macOS VM', installable: true },
    'terminal-phone': { available: providerAvailable('terminal-phone'), path: TERMINAL_PHONE, label: 'iPhone', installable: true },
    atlas: { available: providerAvailable('atlas'), path: atlasBin(), label: 'Atlas', installable: true },
  };
}

async function atlasRun(args, timeout = 60000) {
  const bin = atlasBin();
  if (!bin) return { ok: false, stdout: '', stderr: 'Atlas is not installed yet. Press Start to set it up.', error: 'not installed' };
  return run(bin, args, {
    timeout,
    env: { PATH: [`${HOME}/.local/bin`, '/opt/homebrew/bin', '/usr/local/bin', process.env.PATH || ''].join(':') },
  });
}

async function atlasDoctor() {
  const result = await atlasRun(['doctor', '--json'], 30000);
  const payload = parseJson(result.stdout) || parseJson(result.stderr) || {};
  const steps = Array.isArray(payload.nextSteps) ? payload.nextSteps : [];
  return {
    ok: result.ok,
    installed: !!atlasBin(),
    ready: payload.ready === true,
    checks: Array.isArray(payload.checks) ? payload.checks : [],
    nextSteps: steps,
    message: steps[0] || payload.message || '',
    error: result.ok ? '' : (steps[0] || payload.error || result.stderr.split('\n').filter(Boolean).pop() || 'Atlas is not ready.'),
  };
}

/* An iPhone simulator needs an iOS runtime installed for this Xcode. duorex and
   the terminal-phone helper both drive simulators, so the widget reports it. */
async function hasIosRuntime(force = false) {
  const cached = services.os.ios;
  if (!force && cached && Date.now() - cached.at < 30000) return cached.value;
  const result = await run('xcrun', ['simctl', 'list', 'runtimes'], { timeout: 20000 });
  const value = result.ok && /\biOS\b/.test(result.stdout);
  services.os.ios = { value, at: Date.now() };
  return value;
}

/* duorex's 3D iPhone Duo needs a runtime that lists the Duo device type;
   older iOS images can be installed and still refuse it. */
async function hasDuoRuntime(force = false) {
  const cached = services.os.duo;
  if (!force && cached && Date.now() - cached.at < 30000) return cached.value;
  const result = await run('xcrun', ['simctl', 'list', 'runtimes', '--json'], { timeout: 20000 });
  const payload = parseJson(result.stdout);
  let value = false;
  if (payload && Array.isArray(payload.runtimes)) {
    value = payload.runtimes.some((runtime) => {
      if (!runtime || runtime.isAvailable === false) return false;
      const types = Array.isArray(runtime.supportedDeviceTypes) ? runtime.supportedDeviceTypes : [];
      return types.some((type) => type && type.identifier === 'com.apple.CoreSimulator.SimDeviceType.iPhone-Duo');
    });
  }
  services.os.duo = { value, at: Date.now() };
  return value;
}

/* terminal-phone needs an ordinary iPhone device type. A Duo-only runtime is
   technically "an iOS runtime" but terminal-phone cannot read its display. */
async function hasPhoneRuntime(force = false) {
  const cached = services.os.phone;
  if (!force && cached && Date.now() - cached.at < 30000) return cached.value;
  const result = await run('xcrun', ['simctl', 'list', 'runtimes', '--json'], { timeout: 20000 });
  const payload = parseJson(result.stdout);
  let value = false;
  if (payload && Array.isArray(payload.runtimes)) {
    value = payload.runtimes.some((runtime) => {
      if (!runtime || runtime.isAvailable === false) return false;
      const types = Array.isArray(runtime.supportedDeviceTypes) ? runtime.supportedDeviceTypes : [];
      return types.some((type) => {
        const name = String((type && type.name) || '');
        return /^iPhone/i.test(name) && !/Duo/i.test(name);
      });
    });
  }
  services.os.phone = { value, at: Date.now() };
  return value;
}

function duorexDeviceArgs(id) {
  // `auto` lets duorex pick (and create) its own "duorex Duo" simulator.
  return id && id !== 'auto' ? ['--device', String(id)] : [];
}

function duorexCall(command, args, id, timeout = 90000) {
  return run(DUOREX_BIN, [command, ...args, ...duorexDeviceArgs(id)], { timeout });
}

async function terminalMacList() {
  if (!providerAvailable('terminal-mac')) return [];
  const result = await run(TERMINAL_MAC, ['ls'], { timeout: 15000 });
  const payload = parseJson(result.stdout);
  if (Array.isArray(payload)) {
    const devices = payload.map((item) => ({ id: String(item.name || item.id || item), name: String(item.name || item.id || item) }));
    return devices.length ? devices : [{ id: 'default', name: 'macOS VM (default)' }];
  }
  if (payload && Array.isArray(payload.vms)) {
    const devices = payload.vms.map((item) => ({ id: String(item.name || item.id), name: String(item.name || item.id) }));
    return devices.length ? devices : [{ id: 'default', name: 'macOS VM (default)' }];
  }
  if (result.ok && result.stdout.trim()) {
    return result.stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !/^name\b/i.test(line))
      .map((line) => ({ id: line.split(/\s+/)[0], name: line.split(/\s+/)[0] }));
  }
  // A configured install always has at least its default machine.
  return [{ id: 'default', name: 'macOS VM (default)' }];
}

async function terminalPhoneList() {
  if (!providerAvailable('terminal-phone')) return [];
  const result = await run(TERMINAL_PHONE, ['list'], { timeout: 30000 });
  const payload = parseJson(result.stdout);
  const list = Array.isArray(payload) ? payload : payload && (payload.devices || payload.phones || payload.items);
  if (Array.isArray(list)) {
    return list.map((item) => ({
      id: String(item.name || item.id || item.udid || item),
      name: String(item.name || item.device || item.id || item),
      running: /booted/i.test(String(item.state || '')),
    }));
  }
  // Before the first boot there is no phone; the provider still gets an entry
  // so one Start can create it.
  return [{ id: 'auto', name: 'iPhone (new)' }];
}

async function duorexList() {
  if (!providerAvailable('duorex')) return [];
  const result = await run('xcrun', ['simctl', 'list', 'devices', 'available', '--json'], { timeout: 20000 });
  const payload = parseJson(result.stdout);
  const devices = [];
  if (payload && payload.devices && typeof payload.devices === 'object') {
    Object.keys(payload.devices).forEach((runtime) => {
      if (!/iOS/i.test(runtime)) return;
      const list = payload.devices[runtime];
      if (!Array.isArray(list)) return;
      list.forEach((item) => {
        if (!item || !/duo/i.test(String(item.name || ''))) return;
        devices.push({ id: String(item.udid || item.name), name: String(item.name || item.udid) });
      });
    });
  }
  // Before duorex's first run its "duorex Duo" simulator does not exist yet; the
  // provider still gets an entry so one Start can create and boot it.
  if (!devices.length) return [{ id: 'auto', name: 'iPhone Duo' }];
  return devices;
}

async function terminalPhoneUdid(name) {
  const list = parseJson((await run(TERMINAL_PHONE, ['list'], { timeout: 30000 })).stdout);
  const items = Array.isArray(list) ? list : [];
  const found = items.find((item) => item && String(item.name || '') === name);
  return found ? String(found.udid || '') : '';
}

/* Xcode 27 iPhone bundles do not expose the screen dimensions terminal-phone
   expects. duorex drives the same Simulator UDID, so it can capture and control
   the phone while terminal-phone keeps owning setup and lifecycle. */
function duorexPhoneArgs(action, input, nx, ny) {
  if (action === 'click') return ['tap', String(nx), String(ny)];
  if (action === 'double-click') return ['tap', String(nx), String(ny)];
  if (action === 'type') return ['type', String(input.text || '')];
  if (action === 'scroll') {
    const from = input.direction === 'up' ? 0.35 : 0.65;
    const to = input.direction === 'up' ? 0.65 : 0.35;
    return ['swipe', '0.5', String(from), '0.5', String(to)];
  }
  if (action === 'key') {
    const key = String(input.key || '').toLowerCase();
    if (key === 'home' || key === 'escape') return ['home'];
    if (key === 'return' || key === 'enter') return ['type', '\n'];
    if (['power', 'volume-up', 'volume-down', 'camera'].includes(key)) return ['press', key];
    return ['home'];
  }
  return null;
}

async function osList() {
  const state = providerState();
  const ios = await hasIosRuntime();
  const duo = ios ? await hasDuoRuntime() : false;
  const groups = [];
  const placeholder = (provider) => [{
    id: SIM_PROVIDERS[provider].defaultDevice,
    name: SIM_PROVIDERS[provider].label + ' (not installed)',
    provider,
    missing: true,
  }];
  // All three one-press providers stay in the list even before their helper is
  // installed, so the dropdown itself can trigger the install.
  groups.push({
    provider: 'duorex',
    label: 'iPhone Duo (duorex)',
    devices: state.duorex.available
      ? (await duorexList()).map((d) => ({ ...d, provider: 'duorex' }))
      : placeholder('duorex'),
  });
  groups.push({
    provider: 'terminal-phone',
    label: 'iPhone (terminal-phone)',
    devices: state['terminal-phone'].available
      ? (await terminalPhoneList()).map((d) => ({ ...d, provider: 'terminal-phone' }))
      : placeholder('terminal-phone'),
  });
  groups.push({
    provider: 'terminal-mac',
    label: 'macOS VM (terminal-mac)',
    devices: state['terminal-mac'].available
      ? (await terminalMacList()).map((d) => ({ ...d, provider: 'terminal-mac' }))
      : placeholder('terminal-mac'),
  });
  groups.push({
    provider: 'atlas',
    label: 'Atlas (hidden desktop)',
    devices: state.atlas.available
      ? [{ id: 'helper', name: 'Atlas helper desktop', provider: 'atlas' }]
      : placeholder('atlas'),
  });
  return {
    ok: true,
    providers: state,
    groups,
    setup: services.os.setup,
    simulator: { ios, duo, xcode: fs.existsSync('/Applications/Xcode.app') },
  };
}

async function osFrame(device, force = false) {
  const provider = String(device && device.provider || '');
  const id = String(device && device.id || '');
  if (!provider || !id) return { ok: false, error: 'No virtual device selected.' };
  if (SIM_PROVIDERS[provider] && !providerAvailable(provider)) {
    return { ok: false, needsSetup: true, error: `The ${SIM_PROVIDERS[provider].label} simulator is not installed yet. Press Start to set it up.` };
  }
  const key = `${provider}:${id}`;
  const cached = services.os.frames.get(key);
  if (!force && cached && Date.now() - cached.at < 500) return cached.frame;

  await fsp.mkdir(TMP, { recursive: true });
  const file = path.join(TMP, `os-${provider}-${Date.now()}.png`);

  if (provider === 'duorex') {
    // The first call creates and boots the "duorex Duo" simulator, which takes
    // a minute or two, so it gets longer than a steady screenshot.
    const result = await duorexCall('screenshot', [file], id, 900000);
    if (!result.ok) {
      const reason = result.stderr.split('\n').filter(Boolean).pop() || result.stdout.split('\n').filter(Boolean).pop() || '';
      const needsRuntime = /runtime/i.test(reason);
      return {
        ok: false,
        needsSetup: true,
        error: needsRuntime
          ? (/duo/i.test(reason)
            ? 'The iPhone Duo simulator runtime needs installing. Press Start to set it up.'
            : 'The iOS simulator runtime is not installed yet. Press Start to install it.')
          : (reason || 'Could not capture the iPhone Duo. Press Start to boot it.'),
      };
    }
    const image = await readImage(file);
    const frame = { ok: true, ...image, provider, id };
    services.os.frames.set(key, { at: Date.now(), frame });
    try { await fsp.unlink(file); } catch (_) {}
    return frame;
  }

  if (provider === 'terminal-mac') {
    const result = await run(TERMINAL_MAC, ['action', id, 'screenshot', '--output', file], { timeout: 45000 });
    if (!result.ok) {
      return { ok: false, error: (parseJson(result.stdout) || {}).error || result.stderr.split('\n').pop() || 'Could not capture the virtual Mac. Is it running?' };
    }
    const image = await readImage(file);
    const frame = { ok: true, ...image, provider, id };
    services.os.frames.set(key, { at: Date.now(), frame });
    try { await fsp.unlink(file); } catch (_) {}
    return frame;
  }

  if (provider === 'terminal-phone') {
    const name = id === 'auto' ? 'argon' : id;
    let usedFallback = false;
    if (!services.os.phoneFallback) {
      const result = await run(TERMINAL_PHONE, ['action', name, 'screenshot', '--output', file], { timeout: 120000 });
      const payload = parseJson(result.stdout);
      if (result.ok && fs.existsSync(file)) {
        const image = await readImage(file);
        const frame = { ok: true, ...image, provider, id };
        services.os.frames.set(key, { at: Date.now(), frame });
        try { await fsp.unlink(file); } catch (_) {}
        return frame;
      }
      const reason = (payload && payload.error && (payload.error.message || payload.error)) || result.stderr.split('\n').filter(Boolean).pop() || '';
      if (/display scale/i.test(String(reason))) services.os.phoneFallback = true;
      else {
        const needsSetup = !providerAvailable('terminal-phone') || /does not exist|runtime|boot/i.test(String(reason));
        return {
          ok: false,
          needsSetup,
          error: needsSetup
            ? 'The iPhone simulator is not ready yet. Press Start to set it up.'
            : (String(reason) || 'Could not capture the iPhone.'),
        };
      }
    }
    const udid = await terminalPhoneUdid(name);
    if (!udid) return { ok: false, needsSetup: true, error: 'The iPhone simulator is not ready yet. Press Start to set it up.' };
    const fallback = await duorexCall('screenshot', [file], udid, 120000);
    usedFallback = true;
    if (!fallback.ok || !fs.existsSync(file)) {
      return { ok: false, error: fallback.stderr.split('\n').filter(Boolean).pop() || fallback.stdout.split('\n').filter(Boolean).pop() || 'Could not capture the iPhone.' };
    }
    const image = await readImage(file);
    const frame = { ok: true, ...image, provider, id, via: usedFallback ? 'duorex' : 'terminal-phone' };
    services.os.frames.set(key, { at: Date.now(), frame });
    try { await fsp.unlink(file); } catch (_) {}
    return frame;
  }

  if (provider === 'atlas') {
    const bin = atlasBin();
    if (!bin) return { ok: false, needsSetup: true, error: 'Atlas is not installed yet. Press Start to set it up.' };
    const result = await atlasRun(['screenshot', '--new-file', '--json'], 45000);
    const payload = parseJson(result.stdout) || parseJson(result.stderr) || {};
    if (!result.ok || !payload.path || !fs.existsSync(payload.path)) {
      const steps = Array.isArray(payload.nextSteps) ? payload.nextSteps : [];
      const reason = steps[0] || payload.error || payload.message || result.stderr.split('\n').filter(Boolean).pop() || '';
      return {
        ok: false,
        needsSetup: true,
        error: reason
          ? `Atlas is not ready: ${reason}`
          : 'Atlas is not ready. Open Atlas, finish its helper setup, then press Start.',
      };
    }
    const origin = payload.origin || {};
    services.os.atlasMeta = {
      originX: Number(origin.x) || 0,
      originY: Number(origin.y) || 0,
      ppu: Number(payload.pointsPerPixel) || 1,
    };
    const image = await readImage(payload.path);
    const frame = { ok: true, ...image, provider, id };
    services.os.frames.set(key, { at: Date.now(), frame });
    try { await fsp.unlink(payload.path); } catch (_) {}
    return frame;
  }

  return { ok: false, error: 'Unknown virtual device provider.' };
}

async function osInput(device, input) {
  const provider = String(device && device.provider || '');
  const id = String(device && device.id || '');
  if (!provider || !id) return { ok: false, error: 'No virtual device selected.' };
  const action = String(input && input.action || '');
  const scaleX = Number(input && input.frameWidth) || 0;
  const scaleY = Number(input && input.frameHeight) || 0;
  const px = Math.round((Number(input.x) || 0) * scaleX);
  const py = Math.round((Number(input.y) || 0) * scaleY);

  if (provider === 'duorex') {
    // duorex takes points from 0 to 1 on its screenshot, which is exactly what
    // the widget sends; the pixel conversion above is for the other providers.
    const nx = scaleX ? Math.min(1, Math.max(0, px / scaleX)) : Math.min(1, Math.max(0, Number(input && input.x) || 0));
    const ny = scaleY ? Math.min(1, Math.max(0, py / scaleY)) : Math.min(1, Math.max(0, Number(input && input.y) || 0));
    let args = null;
    if (action === 'click') args = ['tap', String(nx), String(ny)];
    else if (action === 'double-click') {
      await duorexCall('tap', [String(nx), String(ny)], id, 60000);
      args = ['tap', String(nx), String(ny)];
    } else if (action === 'scroll') {
      const from = input.direction === 'up' ? 0.35 : 0.65;
      const to = input.direction === 'up' ? 0.65 : 0.35;
      args = ['swipe', '0.5', String(from), '0.5', String(to)];
    } else if (action === 'type') args = ['type', String(input.text || '')];
    else if (action === 'key') {
      const key = String(input.key || '').toLowerCase();
      if (key === 'home' || key === 'escape') args = ['home'];
      else if (key === 'return' || key === 'enter') args = ['type', '\n'];
      else if (['power', 'volume-up', 'volume-down', 'camera'].includes(key)) args = ['press', key];
      else args = ['home'];
    }
    if (!args) return { ok: false, error: `The iPhone Duo cannot do "${action}".` };
    const result = await duorexCall(args[0], args.slice(1), id, 120000);
    return result.ok
      ? { ok: true }
      : { ok: false, error: result.stderr.split('\n').filter(Boolean).pop() || result.stdout.split('\n').filter(Boolean).pop() || 'The simulator did not accept that.' };
  }

  if (provider === 'terminal-mac') {
    let args = null;
    if (action === 'click') args = ['action', id, 'click', String(px), String(py)];
    else if (action === 'double-click') args = ['action', id, 'click', String(px), String(py), '--double'];
    else if (action === 'right-click') args = ['action', id, 'click', String(px), String(py), '--button', 'right'];
    else if (action === 'type') args = ['action', id, 'type', String(input.text || '')];
    else if (action === 'key') args = ['action', id, 'key', String(input.key || 'return')];
    else if (action === 'scroll') args = ['action', id, 'scroll', '--dy', String(input.direction === 'up' ? 300 : -300), '--x', String(px), '--y', String(py)];
    if (!args) return { ok: false, error: `Unsupported action "${action}".` };
    const result = await run(TERMINAL_MAC, args, { timeout: 45000 });
    return result.ok ? { ok: true } : { ok: false, error: result.stderr.split('\n').pop() || result.stdout };
  }

  if (provider === 'terminal-phone') {
    const name = id === 'auto' ? 'argon' : id;
    const nx = scaleX ? Math.min(1, Math.max(0, px / scaleX)) : Math.min(1, Math.max(0, Number(input && input.x) || 0));
    const ny = scaleY ? Math.min(1, Math.max(0, py / scaleY)) : Math.min(1, Math.max(0, Number(input && input.y) || 0));
    let args = null;
    if (action === 'click') args = ['action', name, 'tap', String(px), String(py)];
    else if (action === 'double-click') args = ['action', name, 'tap', String(px), String(py)];
    else if (action === 'type') args = ['action', name, 'type', '--', String(input.text || '')];
    else if (action === 'key') {
      const key = String(input.key || '').toLowerCase();
      if (key === 'home' || key === 'escape') args = ['action', name, 'button', 'HOME'];
      else if (key === 'return' || key === 'enter' || key === 'backspace' || key === 'tab') args = ['action', name, 'key', key === 'enter' ? 'return' : key];
      else args = ['action', name, 'key', key || 'return'];
    } else if (action === 'scroll') {
      // terminal-phone swipes in phone pixels; a vertical drag centred in the
      // image scrolls a page the same way the wheel does on the other devices.
      const w = scaleX || 1170;
      const h = scaleY || 2532;
      const cx = Math.round(w / 2);
      const from = input.direction === 'up' ? Math.round(h * 0.35) : Math.round(h * 0.65);
      const to = input.direction === 'up' ? Math.round(h * 0.65) : Math.round(h * 0.35);
      args = ['action', name, 'swipe', String(cx), String(from), String(cx), String(to)];
    }
    if (!args) return { ok: false, error: `The iPhone simulator cannot do "${action}".` };

    const fallbackArgs = duorexPhoneArgs(action, input, nx, ny);
    if (services.os.phoneFallback && fallbackArgs) {
      const udid = await terminalPhoneUdid(name);
      if (!udid) return { ok: false, error: 'The iPhone simulator is not ready yet. Press Start to set it up.' };
      const result = await duorexCall(fallbackArgs[0], fallbackArgs.slice(1), udid, 120000);
      if (!result.ok) return { ok: false, error: result.stderr.split('\n').filter(Boolean).pop() || result.stdout.split('\n').filter(Boolean).pop() || 'The simulator did not accept that.' };
      if (action === 'double-click') await duorexCall(fallbackArgs[0], fallbackArgs.slice(1), udid, 120000);
      return { ok: true };
    }

    const result = await run(TERMINAL_PHONE, args, { timeout: 60000 });
    const payload = parseJson(result.stdout);
    if (result.ok) {
      if (action === 'double-click') {
        await run(TERMINAL_PHONE, args, { timeout: 60000 });
      }
      return { ok: true };
    }
    const err = payload && payload.error && (payload.error.message || payload.error);
    const reason = String(err || result.stderr.split('\n').filter(Boolean).pop() || '');
    if (/display scale/i.test(reason) && fallbackArgs) {
      services.os.phoneFallback = true;
      const udid = await terminalPhoneUdid(name);
      if (!udid) return { ok: false, error: 'The iPhone simulator is not ready yet. Press Start to set it up.' };
      const retry = await duorexCall(fallbackArgs[0], fallbackArgs.slice(1), udid, 120000);
      if (!retry.ok) return { ok: false, error: retry.stderr.split('\n').filter(Boolean).pop() || 'The simulator did not accept that.' };
      if (action === 'double-click') await duorexCall(fallbackArgs[0], fallbackArgs.slice(1), udid, 120000);
      return { ok: true };
    }
    return { ok: false, error: reason || 'The simulator did not accept that.' };
  }

  if (provider === 'atlas') {
    if (!providerAvailable('atlas')) {
      return { ok: false, needsSetup: true, error: 'Atlas is not installed yet. Press Start to set it up.' };
    }
    const meta = services.os.atlasMeta || { originX: 0, originY: 0, ppu: 1 };
    const ax = Math.round((meta.originX + px * meta.ppu) * 100) / 100;
    const ay = Math.round((meta.originY + py * meta.ppu) * 100) / 100;
    let args = null;
    if (action === 'click') args = ['click', String(ax), String(ay), '--json'];
    else if (action === 'double-click') args = ['input', JSON.stringify([{ type: 'click', x: ax, y: ay, count: 2 }]), '--json'];
    else if (action === 'right-click') args = ['input', JSON.stringify([{ type: 'click', x: ax, y: ay, button: 'right' }]), '--json'];
    else if (action === 'type') {
      const text = String(input.text || '');
      if (!text) return { ok: true };
      const parts = text.match(/[\s\S]{1,256}/g) || [];
      args = ['input', JSON.stringify(parts.map((part) => ({ type: 'type', text: part }))), '--json'];
    } else if (action === 'key') {
      const raw = String(input.key || 'return').toLowerCase();
      const map = { enter: 'return', esc: 'escape', del: 'backspace', delete: 'backspace', space: 'space' };
      const key = map[raw] || (/^[a-z0-9]$/.test(raw) ? raw : ['return', 'escape', 'tab', 'space', 'backspace', 'forwarddelete', 'left', 'right', 'up', 'down', 'home', 'end', 'pageup', 'pagedown'].includes(raw) ? raw : 'return');
      args = ['key', key, '--json'];
    } else if (action === 'scroll') {
      const dy = input.direction === 'up' ? -3 : 3;
      args = ['scroll', String(ax), String(ay), '--dy', String(dy), '--json'];
    }
    if (!args) return { ok: false, error: `Atlas cannot do "${action}".` };
    const result = await atlasRun(args, 45000);
    if (result.ok) return { ok: true };
    const payload = parseJson(result.stdout) || parseJson(result.stderr) || {};
    return { ok: false, error: payload.error || payload.message || result.stderr.split('\n').filter(Boolean).pop() || 'Atlas did not accept that.' };
  }

  return { ok: false, error: 'Unknown virtual device provider.' };
}

async function osLifecycle(device, action) {
  const provider = String(device && device.provider || '');
  const id = String(device && device.id || '');
  if (!provider || !id) return { ok: false, error: 'No virtual device selected.' };
  if (provider === 'duorex') {
    const name = id === 'auto' ? 'duorex Duo' : id;
    if (action === 'stop') {
      const result = await run('xcrun', ['simctl', 'shutdown', name], { timeout: 60000 });
      return result.ok
        ? { ok: true, output: 'Shut down the iPhone Duo.' }
        : { ok: false, error: result.stderr.split('\n').filter(Boolean).pop() || 'Could not shut the simulator down.' };
    }
    if (action === 'status') {
      const result = await run('xcrun', ['simctl', 'list', 'devices'], { timeout: 20000 });
      const line = result.stdout.split('\n').find((row) => row.includes(name)) || '';
      return { ok: true, running: /Booted/.test(line), output: line.trim() || 'Not created yet.' };
    }
    // Start = make the simulator exist, boot it, and prove it answers with a picture.
    const shot = await osFrame({ provider: 'duorex', id }, true);
    if (shot.ok) {
      // A fresh Duo is folded shut (cover screen). Open it so the widget shows
      // the big inner screen the Duo is about; a later fold of the user's stays.
      await duorexCall('fold', ['open'], id, 120000);
      services.os.frames.delete(`duorex:${id}`);
      return { ok: true, output: 'The iPhone Duo simulator is running.' };
    }
    return { ok: false, error: shot.error, needsSetup: shot.needsSetup };
  }
  if (provider === 'terminal-mac') {
    if (!providerAvailable('terminal-mac')) {
      return { ok: false, needsSetup: true, error: 'The macOS VM simulator is not installed yet. Press Start to set it up.' };
    }
    const vm = id === 'auto' ? 'default' : id;
    if (action === 'stop') {
      const result = await run(TERMINAL_MAC, ['stop', vm], { timeout: 90000 });
      return { ok: result.ok, output: result.stdout.trim().slice(0, 2000), error: result.ok ? '' : result.stderr };
    }
    if (action === 'status') {
      const result = await run(TERMINAL_MAC, ['status', vm], { timeout: 30000 });
      const payload = parseJson(result.stdout);
      return {
        ok: result.ok,
        running: !!(payload && (payload.running === true || /running|booted|started/i.test(String(payload.state || payload.status || '')))),
        output: result.stdout.trim().slice(0, 2000),
        error: result.ok ? '' : result.stderr,
      };
    }
    const result = await run(TERMINAL_MAC, ['start', vm, '--window'], { timeout: 180000 });
    return { ok: result.ok, output: result.stdout.trim().slice(0, 2000), error: result.ok ? '' : result.stderr };
  }
  if (provider === 'terminal-phone') {
    if (!providerAvailable('terminal-phone')) {
      return { ok: false, needsSetup: true, error: 'The iPhone simulator is not installed yet. Press Start to set it up.' };
    }
    const phone = id === 'auto' ? 'argon' : id;
    if (action === 'stop') {
      const result = await run(TERMINAL_PHONE, ['stop', phone], { timeout: 90000 });
      return { ok: result.ok, output: result.stdout.trim().slice(0, 2000), error: result.ok ? '' : result.stderr };
    }
    if (action === 'status') {
      const result = await run(TERMINAL_PHONE, ['status', phone], { timeout: 30000 });
      const payload = parseJson(result.stdout);
      return {
        ok: result.ok,
        running: !!(payload && /booted/i.test(String(payload.state || ''))),
        output: result.stdout.trim().slice(0, 2000),
        error: result.ok ? '' : result.stderr,
      };
    }
    const list = parseJson((await run(TERMINAL_PHONE, ['list'], { timeout: 30000 })).stdout);
    const exists = Array.isArray(list) && list.some((item) => item && item.name === phone);
    if (!exists) {
      const setup = await osSetupPhone();
      return { ok: !!setup.ok, output: setup.message || '', error: setup.ok ? '' : (setup.error || '') };
    }
    const result = await run(TERMINAL_PHONE, ['up', phone, '--no-view'], { timeout: 0 });
    return { ok: result.ok, output: result.stdout.trim().slice(0, 2000), error: result.ok ? '' : result.stderr };
  }
  if (provider === 'atlas') {
    if (!providerAvailable('atlas')) {
      return { ok: false, needsSetup: true, error: 'Atlas is not installed yet. Press Start to set it up.' };
    }
    const doctor = await atlasDoctor();
    if (action === 'status') {
      return { ok: true, running: doctor.ready, output: doctor.ready ? 'Atlas helper desktop is ready.' : (doctor.message || 'Setup needed.'), error: '' };
    }
    if (action === 'stop') {
      return { ok: true, output: 'Atlas is managed from its own app.' };
    }
    if (doctor.ready) {
      return { ok: true, output: 'Atlas helper desktop is ready.' };
    }
    if (fs.existsSync(ATLAS_APP)) await run('/usr/bin/open', ['-a', ATLAS_APP], { timeout: 15000 });
    return {
      ok: false,
      needsSetup: true,
      error: doctor.message
        ? `Atlas needs one-time setup: ${doctor.message}`
        : 'Open Atlas and finish its one-time helper setup, then press Start again.',
    };
  }
  return { ok: false, error: 'Unknown virtual device provider.' };
}

/* One Start from a fresh Mac for every simulator. The widget and the typing bar
   call os:setup with a provider; the task installs the vendor tool, installs the
   runtime the device needs, then boots it and takes a first picture. The widget
   polls os:setup-status and shows each step as it happens. */
function setOsSetup(patch) {
  services.os.setup = { ...(services.os.setup || {}), ...patch, at: Date.now() };
  services.os.frames.clear();
  return services.os.setup;
}

async function installSimProvider(provider) {
  const meta = simProvider(provider);
  if (providerAvailable(provider)) return;
  const env = { PATH: [`${HOME}/.local/bin`, '/opt/homebrew/bin', '/usr/local/bin', process.env.PATH || ''].join(':') };
  const install = await run('/bin/sh', ['-c', meta.install], { timeout: 0, env });
  if (!install.ok || !providerAvailable(provider)) {
    throw new Error(install.stderr.split('\n').filter(Boolean).pop() || `${meta.vendor} did not install.`);
  }
}

/* terminal-phone cannot read a Duo-only simulator's display scale. Prefer an
   ordinary iPhone device type when the runtime offers one. */
async function pickIphoneDevice() {
  const result = await run('xcrun', ['simctl', 'list', 'devicetypes', '--json'], { timeout: 20000 });
  const payload = parseJson(result.stdout);
  const types = payload && Array.isArray(payload.devicetypes) ? payload.devicetypes : [];
  const phones = types
    .map((type) => String((type && type.name) || ''))
    .filter((name) => /^iPhone/i.test(name) && !/Duo/i.test(name));
  return phones[0] || '';
}

async function phoneRuntimeIdentifier() {
  const result = await run('xcrun', ['simctl', 'list', 'runtimes', '--json'], { timeout: 20000 });
  const payload = parseJson(result.stdout);
  const runtimes = payload && Array.isArray(payload.runtimes) ? payload.runtimes : [];
  const normal = runtimes.find((runtime) => {
    if (!runtime || runtime.isAvailable === false) return false;
    const types = Array.isArray(runtime.supportedDeviceTypes) ? runtime.supportedDeviceTypes : [];
    return types.some((type) => {
      const name = String((type && type.name) || '');
      return /^iPhone/i.test(name) && !/Duo/i.test(name);
    });
  });
  return normal ? String(normal.identifier || '') : '';
}

async function osSetupPhone() {
  setOsSetup({ step: 2, message: 'Checking the iOS simulator runtime…' });
  if (!(await hasPhoneRuntime(true))) {
    setOsSetup({ step: 2, message: 'Downloading the iOS simulator runtime (several GB, this can take a while)…' });
    const download = await run('xcodebuild', ['-downloadPlatform', 'iOS'], { timeout: 0 });
    if (!download.ok && !(await hasPhoneRuntime(true))) {
      throw new Error(download.stderr.split('\n').filter(Boolean).pop() || 'The iOS simulator runtime did not install.');
    }
  }
  // Heal an older ARGON phone that was created on a Duo-only runtime.
  const list = parseJson((await run(TERMINAL_PHONE, ['list'], { timeout: 30000 })).stdout);
  const existing = Array.isArray(list) ? list.find((item) => item && item.name === 'argon') : null;
  if (existing && /iPhone19-4/i.test(String(existing.runtime || ''))) {
    setOsSetup({ step: 3, message: 'Replacing the phone with an iPhone the viewer can read…' });
    await run(TERMINAL_PHONE, ['stop', 'argon'], { timeout: 90000 });
    try { await fsp.rm(path.join(HOME, 'Library', 'Application Support', 'terminal-phone', 'phones', 'argon'), { recursive: true, force: true }); } catch (_) {}
    try { await run('xcrun', ['simctl', 'delete', String(existing.udid || 'argon')], { timeout: 90000 }); } catch (_) {}
  }
  setOsSetup({ step: 3, message: 'Creating and booting the iPhone…' });
  const device = await pickIphoneDevice();
  const runtime = await phoneRuntimeIdentifier();
  const args = ['up', 'argon', '--no-view'];
  if (device) args.push('--device', device);
  if (runtime) args.push('--runtime', runtime);
  const boot = await run(TERMINAL_PHONE, args, { timeout: 0 });
  if (!boot.ok) {
    const payload = parseJson(boot.stdout);
    throw new Error(String((payload && payload.error) || boot.stderr.split('\n').filter(Boolean).pop() || 'The iPhone did not start.'));
  }
  return { ok: true, message: 'Ready' };
}

async function osSetupMac() {
  setOsSetup({ step: 2, message: 'Checking the virtual Mac…' });
  const list = await run(TERMINAL_MAC, ['ls'], { timeout: 30000 });
  const vms = parseJson(list.stdout);
  const exists = Array.isArray(vms) && vms.some((vm) => vm && String(vm.name || '') === 'default');
  setOsSetup({
    step: 2,
    message: exists
      ? 'Opening the virtual Mac…'
      : 'Downloading macOS and installing the virtual Mac (many GB, this can take a while)…',
  });
  const up = exists
    ? await run(TERMINAL_MAC, ['start', 'default', '--window'], { timeout: 180000 })
    : await run(TERMINAL_MAC, ['up', 'default', '--detach'], { timeout: 0 });
  if (!up.ok) {
    throw new Error(up.stderr.split('\n').filter(Boolean).pop() || 'The virtual Mac did not start.');
  }
  if (!exists) await run(TERMINAL_MAC, ['show', 'default'], { timeout: 30000 });
  setOsSetup({ step: 3, message: 'Checking the guest helper…' });
  const status = await run(TERMINAL_MAC, ['action', 'default', 'status'], { timeout: 30000 });
  if (!status.ok) {
    // macOS itself installed and booted; the guest helper is a one-time,
    // in-guest approval that cannot be automated from the host.
    return {
      ok: true,
      needsGuestSetup: true,
      message: 'Ready — finish macOS setup in the virtual Mac window, then open TerminalMacGuest.app inside it.',
    };
  }
  return { ok: true, message: 'Ready' };
}

async function osSetup(provider = 'duorex') {
  if (services.os.setup && services.os.setup.busy) return { ok: true, running: true, setup: services.os.setup };
  const meta = simProvider(provider);
  if (!meta) return { ok: false, error: 'This device simulator cannot install itself.' };
  if (provider === 'terminal-phone') services.os.phoneFallback = false;
  setOsSetup({
    busy: true,
    ok: false,
    error: '',
    provider,
    label: meta.label,
    needsGuestSetup: false,
    step: 1,
    total: 3,
    message: `Preparing the ${meta.label} simulator…`,
  });
  const running = (async () => {
    try {
      if (!providerAvailable(provider)) {
        setOsSetup({ step: 1, message: `Installing ${meta.vendor}…` });
        await installSimProvider(provider);
      }

      if (provider === 'atlas') {
        setOsSetup({ step: 2, message: 'Checking the Atlas helper desktop…' });
        let doctor = await atlasDoctor();
        if (!doctor.ready) {
          setOsSetup({ step: 3, message: 'Finish the one-time Atlas setup in the window that opened…' });
          if (fs.existsSync(ATLAS_APP)) await run('/usr/bin/open', ['-a', ATLAS_APP], { timeout: 15000 });
          doctor = await atlasDoctor();
        }
        setOsSetup({
          busy: false,
          ok: true,
          needsGuestSetup: !doctor.ready,
          step: 3,
          message: doctor.ready
            ? 'Atlas helper desktop is ready.'
            : (doctor.message
              ? `Finish Atlas setup: ${doctor.message} Then press Start again.`
              : 'Finish the one-time Atlas setup in the window that opened, then press Start again.'),
        });
        return;
      }

      if (provider === 'duorex') {
        setOsSetup({ step: 2, message: 'Checking the iOS simulator runtime…' });
        // Xcode can take two downloads to reach a Duo-capable runtime (the iOS
        // image first, then its simulator update), so keep going until the
        // runtime that lists iPhone Duo is installed.
        for (let attempt = 1; attempt <= 3 && !(await hasDuoRuntime(true)); attempt += 1) {
          setOsSetup({
            step: 2,
            message: attempt === 1
              ? 'Downloading the iOS simulator runtime (several GB, this can take a while)…'
              : 'Installing the iPhone Duo runtime update…',
          });
          const download = await run('xcodebuild', ['-downloadPlatform', 'iOS'], { timeout: 0 });
          if (!download.ok && !(await hasDuoRuntime(true))) {
            throw new Error(download.stderr.split('\n').filter(Boolean).pop() || 'The iOS simulator runtime did not install.');
          }
        }
        if (!(await hasDuoRuntime(true))) {
          throw new Error('The iPhone Duo runtime is still installing. Press Start again in a few minutes.');
        }
        setOsSetup({ step: 3, message: 'Starting the iPhone Duo…' });
        const warm = await osFrame({ provider: 'duorex', id: 'auto' }, true);
        if (!warm.ok) throw new Error(warm.error || 'The simulator did not start.');
        setOsSetup({ busy: false, ok: true, step: 3, message: 'Ready' });
        return;
      }

      if (provider === 'terminal-phone') {
        const result = await osSetupPhone();
        setOsSetup({ busy: false, ok: true, step: 3, message: result.message });
        return;
      }

      if (provider === 'terminal-mac') {
        const result = await osSetupMac();
        setOsSetup({
          busy: false,
          ok: true,
          needsGuestSetup: !!result.needsGuestSetup,
          step: 3,
          message: result.message,
        });
        return;
      }

      throw new Error('This device simulator cannot install itself.');
    } catch (err) {
      setOsSetup({ busy: false, ok: false, error: err.message, message: err.message });
    }
  })();
  services.os.setupTask = running;
  return { ok: true, running: true, setup: services.os.setup };
}

async function osSetupStatus() {
  const ios = await hasIosRuntime();
  const phone = ios ? await hasPhoneRuntime() : false;
  return { ok: true, setup: services.os.setup, ios, phone, providers: providerState() };
}

/* ------------------------------------------------------------------- Wallet */

const E_WALLET_REPO = 'https://github.com/yildizmy/e-wallet.git';
const WALLET_BACKEND_PORT = 8080;
const WALLET_FRONTEND_PORT = 3100;

function walletDir() {
  return path.join(app.getPath('userData'), 'services', 'e-wallet');
}

function walletJarPath() {
  const target = path.join(walletDir(), 'backend', 'target');
  try {
    const jars = fs.readdirSync(target).filter((name) => /^e-wallet-.+\.jar$/.test(name) && !name.endsWith('.original'));
    if (jars.length) return path.join(target, jars[0]);
  } catch (_) {}
  return path.join(target, 'e-wallet-0.0.1-SNAPSHOT.jar');
}

function walletFrontendRoot() {
  return path.join(walletDir(), 'frontend', 'build');
}

// The wallet UI is prebuilt from the vendored e-wallet repo and ships inside
// AKRA, so opening the widget never waits for npm on the user's Mac.
function bundledWalletFrontendRoot() {
  const roots = [];
  try { roots.push(path.join(app.getAppPath(), 'vendor', 'e-wallet', 'frontend', 'build')); } catch (_) {}
  try { if (process.resourcesPath) roots.push(path.join(process.resourcesPath, 'vendor', 'e-wallet', 'frontend', 'build')); } catch (_) {}
  return roots.find((root) => {
    try { return fs.existsSync(path.join(root, 'index.html')); } catch (_) { return false; }
  }) || '';
}

function walletFrontendCandidates() {
  const user = walletFrontendRoot();
  const bundled = bundledWalletFrontendRoot();
  // Serve whichever build is newer. An app update ships a new prebuilt UI,
  // and an old copy in the profile must not win over it.
  if (bundled) {
    try {
      const a = fs.statSync(path.join(bundled, 'index.html')).mtimeMs;
      const b = fs.statSync(path.join(user, 'index.html')).mtimeMs;
      if (b >= a) return [user, bundled];
    } catch (_) {}
    return [bundled].concat(user ? [user] : []);
  }
  return [user].filter(Boolean);
}

function walletInstalled() {
  try {
    return fs.existsSync(walletJarPath()) && walletFrontendCandidates().some((dir) => fs.existsSync(path.join(dir, 'index.html')));
  } catch (_) {
    return false;
  }
}

function probeWallet(url, timeout = 1500) {
  return new Promise((resolve) => {
    let req;
    const done = (ok) => {
      try { req.destroy(); } catch (_) {}
      resolve(ok);
    };
    try {
      req = http.get(url, (res) => {
        res.resume();
        done(res.statusCode < 500);
      });
    } catch (_) {
      resolve(false);
      return;
    }
    req.on('error', () => done(false));
    req.setTimeout(timeout, () => done(false));
  });
}

let walletJavaCache;
async function walletJava() {
  if (walletJavaCache !== undefined) return walletJavaCache;
  const candidates = [];
  if (process.env.JAVA_HOME) candidates.push(path.join(process.env.JAVA_HOME, 'bin', 'java'));
  candidates.push('/opt/homebrew/opt/openjdk@17/bin/java', '/usr/local/opt/openjdk@17/bin/java');
  try {
    const home = await run('/usr/libexec/java_home', ['-v', '17'], { timeout: 8000 });
    if (home.ok) candidates.push(path.join(home.stdout.trim(), 'bin', 'java'));
  } catch (_) {}
  for (const candidate of candidates) {
    if (!candidate || !fs.existsSync(candidate)) continue;
    const res = await run(candidate, ['-version'], { timeout: 8000 });
    const text = (res.stderr || '') + (res.stdout || '');
    if (/version "17[.\"]/.test(text)) {
      walletJavaCache = candidate;
      return candidate;
    }
  }
  walletJavaCache = '';
  return '';
}

const WALLET_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

/* Serve the built wallet frontend on 127.0.0.1:3100 with SPA fallback. */
function walletServeFrontend() {
  if (services.wallet.server) return Promise.resolve(true);
  const root = walletFrontendCandidates().find((dir) => fs.existsSync(path.join(dir, 'index.html')));
  return new Promise((resolve) => {
    if (!root) return resolve(false);
    const server = http.createServer((req, res) => {
      let pathname = '/';
      try { pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); } catch (_) {}
      // The UI calls the backend on its own origin (/api/...), so the browser
      // never needs a cross-origin preflight. The request is relayed here.
      if (pathname.startsWith('/api/')) {
        // The board page mounts the wallet, so calls come from the board
        // origin. Answer the preflight here and allow that origin.
        const cors = {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] || 'content-type, authorization',
        };
        if (req.method === 'OPTIONS') {
          res.writeHead(204, { ...cors, 'Access-Control-Max-Age': '600' });
          res.end();
          return;
        }
        const proxied = http.request({
          host: '127.0.0.1', port: WALLET_BACKEND_PORT, path: req.url,
          method: req.method,
          // Drop Origin/Referer: they belong to the board page, and the
          // backend would treat the call as cross-origin and refuse it.
          headers: Object.fromEntries(Object.entries(req.headers)
            .filter(([k]) => k !== 'origin' && k !== 'referer')
            .concat([['host', '127.0.0.1:' + WALLET_BACKEND_PORT]])),
        }, (upstream) => {
          res.writeHead(upstream.statusCode || 502, { ...upstream.headers, ...cors });
          upstream.pipe(res);
        });
        proxied.on('error', () => { res.writeHead(502, { 'Content-Type': 'text/plain' }); res.end('Wallet backend is not running'); });
        req.pipe(proxied);
        return;
      }
      let file = path.normalize(path.join(root, pathname));
      if (!file.startsWith(root)) file = path.join(root, 'index.html');
      fs.stat(file, (err, stat) => {
        if (err || !stat.isFile()) {
          if (path.extname(pathname)) {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('Not found');
            return;
          }
          file = path.join(root, 'index.html');
        }
        fs.readFile(file, (readErr, data) => {
          if (readErr) {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('Not found');
            return;
          }
          res.writeHead(200, {
            'Content-Type': WALLET_MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
            'Cache-Control': 'no-cache',
            // The board is cross-origin isolated; a framed document needs its
            // own COEP/COOP headers to be allowed and to share the isolation.
            'Cross-Origin-Opener-Policy': 'same-origin',
            'Cross-Origin-Embedder-Policy': 'require-corp',
            'Cross-Origin-Resource-Policy': 'cross-origin',
            // AKRA's native widget host fetches these files from the board origin.
            'Access-Control-Allow-Origin': '*',
          });
          res.end(data);
        });
      });
    });
    server.on('error', () => {
      services.wallet.server = null;
      resolve(false);
    });
    server.listen(WALLET_FRONTEND_PORT, '127.0.0.1', () => {
      services.wallet.server = server;
      resolve(true);
    });
  });
}

function walletBackendUrl() {
  return 'http://127.0.0.1:' + WALLET_BACKEND_PORT + '/api/v1/auth/login';
}

/* The wallet backend reads .env.properties for its database login. Older
   installs used the "postgres" role, which some local Postgres servers do not
   have. Pick the first local role that can open the wallet database and save
   it, so Start always connects. */
async function ensureWalletDbConfig(dir) {
  const envFile = path.join(dir, '.env.properties');
  if (!fs.existsSync(envFile)) return;
  const psql = ['/opt/homebrew/opt/postgresql@17/bin/psql', '/opt/homebrew/bin/psql', '/usr/local/bin/psql', '/usr/bin/psql'].find((file) => fs.existsSync(file));
  if (!psql) return;
  const text = await fsp.readFile(envFile, 'utf8');
  const value = (key) => {
    const match = text.match(new RegExp('^' + key + '=(.*)$', 'm'));
    return match ? match[1].trim() : '';
  };
  const dbName = value('db_name') || 'e_wallet';
  const dbPass = value('db_password') || 'pass';
  const current = value('db_username') || 'postgres';
  const works = async (user) => {
    const result = await run(psql, ['-h', 'localhost', '-U', user, '-d', dbName, '-tAc', 'select 1'], { timeout: 8000, env: { PGPASSWORD: dbPass } });
    return result.ok && result.stdout.trim() === '1';
  };
  if (await works(current)) return;
  const candidates = ['ewallet', os.userInfo().username, 'postgres'];
  for (const user of candidates) {
    if (!user || user === current) continue;
    try {
      if (await works(user)) {
        await fsp.writeFile(envFile, text.replace(/^db_username=.*$/m, 'db_username=' + user));
        return;
      }
    } catch (_) {}
  }
}

/* The wallet backend needs the local Postgres server. Start the Homebrew
   service when it is down, so the wallet still opens after a restart. */
async function ensureWalletDbServer() {
  const listening = () => new Promise((resolve) => {
    const socket = net.connect(5432, '127.0.0.1');
    const done = (value) => { socket.destroy(); resolve(value); };
    socket.setTimeout(1500);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
  if (await listening()) return;
  const brew = ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'].find((file) => fs.existsSync(file));
  if (!brew) return;
  const listed = await run(brew, ['services', 'list'], { timeout: 10000 });
  if (!listed.ok) return;
  const service = ['postgresql@17', 'postgresql@16', 'postgresql@15', 'postgresql'].find((name) => listed.stdout.includes(name));
  if (!service) return;
  await run(brew, ['services', 'start', service], { timeout: 30000 });
  for (let i = 0; i < 15; i++) {
    if (await listening()) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

async function walletStartBackend() {
  if (await probeWallet(walletBackendUrl())) return true;
  const java = await walletJava();
  if (!java) throw new Error('OpenJDK 17 is not installed. Run: brew install openjdk@17');
  const jar = walletJarPath();
  if (!fs.existsSync(jar)) throw new Error('The wallet backend is not built yet. Press Set up wallet.');
  if (services.wallet.child && services.wallet.child.exitCode === null) return true;
  const now = Date.now();
  if (services.wallet.lastStartAt && now - services.wallet.lastStartAt < 15000) return true;
  services.wallet.lastStartAt = now;
  await ensureWalletDbServer();
  await ensureWalletDbConfig(walletDir());
  const logPath = path.join(app.getPath('userData'), 'wallet-backend.log');
  let log = null;
  try {
    const stat = fs.statSync(logPath);
    if (stat.size > 5 * 1024 * 1024) fs.truncateSync(logPath, 0);
  } catch (_) {}
  log = fs.createWriteStream(logPath, { flags: 'a' });
  const child = spawn(java, ['-Dlogging.level.root=WARN', '-jar', jar], {
    cwd: walletDir(),
    env: { ...process.env, SERVER_PORT: String(WALLET_BACKEND_PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (child.stdout) child.stdout.pipe(log);
  if (child.stderr) child.stderr.pipe(log);
  child.on('exit', () => {
    if (services.wallet.child === child) services.wallet.child = null;
  });
  child.on('error', (err) => {
    services.wallet.lastError = err.message;
  });
  services.wallet.child = child;
  return true;
}

async function walletWaitReady(ms = 45000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await probeWallet(walletBackendUrl()) && services.wallet.server) return true;
    await new Promise((resolve) => setTimeout(resolve, 800));
  }
  return false;
}

async function walletStatus() {
  const java = await walletJava();
  const installed = walletInstalled();
  let running = false;
  let starting = false;
  if (installed && java) {
    // Always bring the wallet back by itself: serve the frontend and start the
    // backend when it is not up, so the widget never sits on a dead Start.
    await walletServeFrontend();
    if (await probeWallet(walletBackendUrl())) {
      running = !!services.wallet.server;
    } else {
      try {
        await walletStartBackend();
        // The JVM takes a few seconds to answer. Report it as starting so the
        // widget shows progress and retries instead of flashing Start.
        starting = !!(services.wallet.child && services.wallet.child.exitCode === null);
      } catch (err) {
        services.wallet.lastError = err.message;
      }
    }
  }
  return {
    ok: true,
    installed,
    running,
    starting,
    java: !!java,
    version: installed ? 'local' : null,
    setup: services.wallet.setup || null,
    error: services.wallet.lastError || '',
  };
}

async function walletStart() {
  if (!walletInstalled()) return { ok: false, running: false, error: 'The wallet is not installed yet.' };
  const java = await walletJava();
  if (!java) return { ok: false, running: false, error: 'OpenJDK 17 is not installed.' };
  services.wallet.lastError = '';
  const served = await walletServeFrontend();
  if (!served) return { ok: false, running: false, error: 'The wallet frontend is not built yet.' };
  try {
    await walletStartBackend();
  } catch (err) {
    services.wallet.lastError = err.message;
    return { ok: false, running: false, error: err.message };
  }
  const ready = await walletWaitReady();
  if (!ready) services.wallet.lastError = 'The wallet backend did not start. See wallet-backend.log in the app data folder.';
  return { ok: ready, running: ready, error: ready ? '' : services.wallet.lastError };
}

function setWalletSetup(patch) {
  services.wallet.setup = Object.assign({ step: 0, total: 5, message: '', busy: false, ok: false }, services.wallet.setup || {}, patch);
}

/* Keep the board's single sign-on bridge inside the wallet frontend and make
   sure the built bundle carries it, including upgrades of an existing build. */
function walletPatchFrontend(frontendDir) {
  const source = app.isPackaged
    ? path.join(process.resourcesPath || '', 'resources', 'wallet', 'argon-sso.js')
    : path.join(__dirname, '..', 'resources', 'wallet', 'argon-sso.js');
  if (!fs.existsSync(source)) return false;
  try {
    const srcDir = path.join(frontendDir, 'src');
    const target = path.join(srcDir, 'argon-sso.js');
    const bridge = fs.readFileSync(source, 'utf8');
    if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== bridge) {
      fs.writeFileSync(target, bridge);
    }
    const indexFile = path.join(srcDir, 'index.js');
    if (fs.existsSync(indexFile)) {
      const index = fs.readFileSync(indexFile, 'utf8');
      if (!index.includes('argon-sso')) {
        fs.writeFileSync(indexFile, "import './argon-sso';\n" + index);
      }
    }
    return true;
  } catch (_) {
    return false;
  }
}

function walletBuildHasBridge(buildRoot) {
  try {
    const jsDir = path.join(buildRoot || walletFrontendRoot(), 'static', 'js');
    if (!fs.existsSync(jsDir)) return false;
    return fs.readdirSync(jsDir).some((name) => {
      if (!name.endsWith('.js')) return false;
      try {
        return fs.readFileSync(path.join(jsDir, name), 'utf8').includes('argon-auth');
      } catch (_) {
        return false;
      }
    });
  } catch (_) {
    return false;
  }
}

function walletSetup() {
  if (services.wallet.setup && services.wallet.setup.busy) return { ok: true, running: true, setup: services.wallet.setup };
  setWalletSetup({ step: 1, total: 5, message: 'Checking Java 17…', busy: true, ok: false });
  services.wallet.lastError = '';
  (async () => {
    try {
      const java = await walletJava();
      if (!java) throw new Error('OpenJDK 17 is not installed. Run: brew install openjdk@17');

      const dir = walletDir();
      if (!fs.existsSync(path.join(dir, 'backend')) || !fs.existsSync(path.join(dir, 'frontend'))) {
        // The complete e-wallet source ships inside AKRA under vendor/e-wallet.
        const bundledRoots = [];
        try { bundledRoots.push(path.join(app.getAppPath(), 'vendor', 'e-wallet')); } catch (_) {}
        try { if (process.resourcesPath) bundledRoots.push(path.join(process.resourcesPath, 'vendor', 'e-wallet')); } catch (_) {}
        const bundled = bundledRoots.find((root) => {
          try { return fs.existsSync(path.join(root, 'backend')) && fs.existsSync(path.join(root, 'frontend')); } catch (_) { return false; }
        });
        if (bundled) {
          setWalletSetup({ step: 2, message: 'Copying the bundled e-wallet app…' });
          await fsp.mkdir(path.dirname(dir), { recursive: true });
          if (fs.existsSync(dir)) await fsp.rm(dir, { recursive: true, force: true });
          await fsp.cp(bundled, dir, { recursive: true, filter: (src) => !/(^|\/)\.git(\/|$)/.test(src) });
        } else {
          setWalletSetup({ step: 2, message: 'Downloading the e-wallet app…' });
          await fsp.mkdir(path.dirname(dir), { recursive: true });
          if (fs.existsSync(path.join(dir, '.git'))) {
            const pull = await run('git', ['-C', dir, 'pull', '--ff-only'], { timeout: 0 });
            if (!pull.ok) throw new Error(pull.stderr.trim() || 'Could not update the e-wallet app.');
          } else {
            if (fs.existsSync(dir)) await fsp.rm(dir, { recursive: true, force: true });
            const clone = await run('git', ['clone', '--depth', '1', E_WALLET_REPO, dir], { timeout: 0 });
            if (!clone.ok) throw new Error(clone.stderr.trim() || 'Could not download the e-wallet app.');
          }
        }
      }

      setWalletSetup({ step: 3, message: 'Building the wallet backend (first time only)…' });
      const backendDir = path.join(dir, 'backend');
      const envFile = path.join(dir, '.env.properties');
      if (!fs.existsSync(envFile)) {
        const secret = require('crypto').randomBytes(24).toString('hex');
        await fsp.writeFile(envFile, `db_name=e_wallet\ndb_username=postgres\ndb_password=pass\njwt_secret=${secret}\n`);
      }
      await ensureWalletDbConfig(dir);
      if (!fs.existsSync(path.join(backendDir, 'mvnw'))) throw new Error('The e-wallet backend is missing its build script.');
      try { await fsp.chmod(path.join(backendDir, 'mvnw'), 0o755); } catch (_) {}
      const backend = await run(path.join(backendDir, 'mvnw'), ['-q', '-DskipTests', 'package'], { timeout: 0, cwd: backendDir });
      if (!backend.ok) throw new Error(backend.stderr.split('\n').filter(Boolean).slice(-3).join(' ') || 'The wallet backend build failed.');

      setWalletSetup({ step: 4, message: 'Building the wallet app (first time only)…' });
      const frontendDir = path.join(dir, 'frontend');
      walletPatchFrontend(frontendDir);
      const builtRoot = walletFrontendCandidates().find((dir) => fs.existsSync(path.join(dir, 'index.html')) && walletBuildHasBridge(dir));
      if (!builtRoot) {
        if (!fs.existsSync(path.join(frontendDir, 'node_modules'))) {
          const deps = await run('npm', ['ci'], { timeout: 0, cwd: frontendDir });
          if (!deps.ok) throw new Error(deps.stderr.split('\n').filter(Boolean).slice(-3).join(' ') || 'Could not install the wallet frontend packages.');
        }
        const build = await run('npm', ['run', 'build'], { timeout: 0, cwd: frontendDir, env: { CI: 'false' } });
        if (!build.ok) throw new Error(build.stderr.split('\n').filter(Boolean).slice(-3).join(' ') || 'The wallet frontend build failed.');
      }

      setWalletSetup({ step: 5, message: 'Starting the wallet…' });
      const started = await walletStart();
      if (!started.ok) throw new Error(started.error || 'The wallet did not start.');
      setWalletSetup({ step: 5, message: 'Ready', busy: false, ok: true });
    } catch (err) {
      services.wallet.lastError = err.message;
      setWalletSetup({ step: -1, message: err.message, busy: false, ok: false });
    }
  })();
  return { ok: true, running: true, setup: services.wallet.setup };
}

/* --------------------------------------------------------------- IPC wiring */

module.exports = function initVirtualDevices() {
  ipcMain.handle('os:list', () => osList());
  ipcMain.handle('os:frame', async (_e, input) => {
    try { return await osFrame(input && input.device, !!(input && input.force)); } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('os:input', async (_e, input) => {
    try { return await osInput(input && input.device, input || {}); } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('os:lifecycle', async (_e, input) => {
    try { return await osLifecycle(input && input.device, String(input && input.action || 'status')); } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('os:setup', async (_e, input) => {
    try { return await osSetup(String(input && input.provider || 'duorex')); } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('os:setup-status', async () => {
    try { return await osSetupStatus(); } catch (err) { return { ok: false, error: err.message }; }
  });
  const guard = (fn) => async () => {
    try { return await fn(); } catch (err) { return { ok: false, error: err.message }; }
  };
  ipcMain.handle('wallet:status', guard(walletStatus));
  ipcMain.handle('wallet:setup', guard(async () => walletSetup()));
  ipcMain.handle('wallet:start', guard(walletStart));
  ipcMain.handle('wallet:get-install-info', guard(walletStatus));
  ipcMain.handle('wallet:start-service', guard(walletStart));
  ipcMain.handle('wallet:uninstall', guard(async () => ({ ok: true, note: 'The wallet stays installed so it starts again next time.' })));
  ipcMain.handle('wallet:install-complete', guard(walletStart));
  return {
    osList, osFrame, osInput, osLifecycle, osSetup, osSetupStatus,
    walletStatus, walletStart, walletSetup,
  };
};
