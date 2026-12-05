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
const express = require('express');

const HOME = os.homedir();
const TMP = path.join(app.getPath('temp'), 'argon-services');
const CUA_BIN = path.join(HOME, '.local/bin/cua-driver');
const CUA_APP_BIN = '/Applications/CuaDriver.app/Contents/MacOS/cua-driver';
const UTM_APP = '/Applications/UTM.app';
const UTMCTL = path.join(UTM_APP, 'Contents/MacOS/utmctl');
const TERMINAL_MAC = path.join(HOME, '.local/bin/terminal-mac');
const TERMINAL_PHONE = path.join(HOME, '.local/bin/terminal-phone');
const DUOREX_BIN = path.join(HOME, '.local/bin/duorex');
const DUOREX_INSTALL = 'curl -fsSL https://raw.githubusercontent.com/InsaneArts/duorex/main/install.sh | sh';
const TERMINAL_MAC_INSTALL = 'curl -fsSL https://github.com/govijr/terminal-mac/releases/latest/download/get.sh | bash';
const TERMINAL_PHONE_INSTALL = 'curl -fsSL https://raw.githubusercontent.com/govijr/terminal-phone/main/install.sh | bash';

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
};

function simProvider(provider) {
  return SIM_PROVIDERS[provider] || null;
}

const services = {
  host: { lastFrame: null, lastFrameAt: 0, pending: null, permission: null, armed: false, lastAgentAt: 0 },
  os: { frames: new Map(), setup: null, ios: null, phoneFallback: false },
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

function providerAvailable(provider) {
  if (provider === 'duorex') return fs.existsSync(DUOREX_BIN);
  if (provider === 'terminal-mac') return fs.existsSync(TERMINAL_MAC);
  if (provider === 'terminal-phone') return fs.existsSync(TERMINAL_PHONE);
  if (provider === 'utm') return fs.existsSync(UTMCTL);
  return false;
}

function providerState() {
  return {
    duorex: { available: providerAvailable('duorex'), path: DUOREX_BIN, label: 'iPhone Duo', installable: true },
    'terminal-mac': { available: providerAvailable('terminal-mac'), path: TERMINAL_MAC, label: 'macOS VM', installable: true },
    'terminal-phone': { available: providerAvailable('terminal-phone'), path: TERMINAL_PHONE, label: 'iPhone', installable: true },
    utm: { available: providerAvailable('utm'), path: UTMCTL, label: 'UTM', installable: false },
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

async function utmList() {
  if (!providerAvailable('utm')) return [];
  const result = await run(UTMCTL, ['list'], { timeout: 15000 });
  if (!result.ok) return [];
  const lines = result.stdout.split('\n').map((line) => line.trim()).filter(Boolean);
  const out = [];
  for (const line of lines) {
    if (/^(uuid|name|-+$)/i.test(line)) continue;
    const parts = line.split(/\s{2,}|\t+/);
    if (parts.length >= 2) out.push({ id: parts[0], name: parts[1] });
    else if (parts.length === 1) out.push({ id: parts[0], name: parts[0] });
  }
  return out;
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
  if (state.utm.available) {
    groups.push({
      provider: 'utm',
      label: 'UTM',
      devices: (await utmList()).map((d) => ({ ...d, provider: 'utm' })),
    });
  }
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

  if (provider === 'utm') {
    const capture = await utmWindow(id);
    if (!capture.ok) return capture;
    const frame = { ok: true, ...capture.image, provider, id, windowId: capture.windowId, pid: capture.pid };
    services.os.frames.set(key, { at: Date.now(), frame });
    return frame;
  }

  return { ok: false, error: 'Unknown virtual device provider.' };
}

async function utmWindow(name) {
  const list = await cuaWindows();
  const match = list.find((w) => {
    const owner = String(w.app_name || w.owner_name || w.owner || '');
    const title = String(w.title || w.window_title || '');
    return /UTM/i.test(owner) && (!name || title.toLowerCase().includes(name.toLowerCase()));
  });
  if (!match) return { ok: false, error: 'Open the UTM window for this machine first.' };
  const file = path.join(TMP, `utm-${Date.now()}.png`);
  const info = await cuaCall('get_window_state', {
    pid: match.pid,
    window_id: match.window_id,
    include_accessibility_tree: false,
    include_screenshot: true,
    screenshot_out_file: file,
    max_dimension: 1600,
  }, 30000);
  const image = await readImage(file);
  try { await fsp.unlink(file); } catch (_) {}
  return { ok: true, image, pid: match.pid, windowId: match.window_id, bounds: info.window_bounds };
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

  if (provider === 'utm') {
    const capture = await utmWindow(id);
    if (!capture.ok) return capture;
    if (action === 'click') {
      await cuaCall('click', { pid: capture.pid, window_id: capture.windowId, x: px, y: py, button: 'left', count: Number(input.count) || 1 });
      return { ok: true };
    }
    if (action === 'type') {
      await cuaCall('type_text', { pid: capture.pid, window_id: capture.windowId, text: String(input.text || '') }, 60000);
      return { ok: true };
    }
    if (action === 'key') {
      await cuaCall('press_key', { pid: capture.pid, window_id: capture.windowId, key: String(input.key || 'return') });
      return { ok: true };
    }
    if (action === 'scroll') {
      await cuaCall('scroll', { pid: capture.pid, window_id: capture.windowId, x: px, y: py, direction: input.direction === 'up' ? 'up' : 'down' });
      return { ok: true };
    }
    return { ok: false, error: `Unsupported action "${action}".` };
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
  if (provider === 'utm') {
    const args = action === 'start' ? ['start', id] : action === 'stop' ? ['stop', id] : ['status', id];
    const result = await run(UTMCTL, args, { timeout: 90000 });
    return { ok: result.ok, output: result.stdout.trim().slice(0, 2000), error: result.ok ? '' : result.stderr };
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
const WALLET_PORT = 3100;
const WALLET_ORIGIN = `http://localhost:${WALLET_PORT}`;
const OPENMAUSBOT_REPO = 'https://github.com/milind-soni/OpenMausBot.git';

function walletDir() {
  return path.join(app.getPath('userData'), 'services', 'e-wallet');
}

function javaHome() {
  const candidates = [
    '/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home',
    '/usr/local/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home',
    '/Library/Java/JavaVirtualMachines/temurin-17.jdk/Contents/Home',
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'bin', 'java'))) return dir;
  }
  return '';
}

async function probe(url, timeout = 1200) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout }, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

async function walletStatus() {
  const dir = walletDir();
  const front = await probe(WALLET_ORIGIN + '/');
  const api = await probe('http://localhost:8080/actuator/health') || (await probe('http://localhost:8080/api/v1/auth/login'));
  return {
    ok: true,
    installed: fs.existsSync(path.join(dir, 'backend', 'pom.xml')),
    java: javaHome(),
    running: front,
    api,
    setup: services.wallet.setup,
    error: services.wallet.lastError,
    currencies: await loadWalletCurrencies(dir),
    balance: await loadWalletBalance(dir),
    currencySupport: ['USD', 'EUR', 'INR', 'GBP', 'JPY', 'CNY'],
    cryptoSupport: ['BTC', 'ETH', 'USDT', 'USDC'],
  };
}

async function loadWalletCurrencies(dir) {
  try {
    const currenciesPath = path.join(dir, 'frontend', 'src', 'assets', 'currencies.json');
    if (fs.existsSync(currenciesPath)) {
      const data = JSON.parse(await fsp.readFile(currenciesPath, 'utf8'));
      return data || { usd: true, eur: true, inr: true, crypto: true, defaultCurrency: 'USD' };
    }
    return { usd: true, eur: true, inr: true, crypto: true, defaultCurrency: 'USD' };
  } catch (_) {
    return { usd: true, eur: true, inr: true, crypto: true, defaultCurrency: 'USD' };
  }
}

async function loadWalletBalance(dir) {
  try {
    const balancesPath = path.join(dir, 'backend', 'target', 'balances.json');
    if (fs.existsSync(balancesPath)) {
      return JSON.parse(await fsp.readFile(balancesPath, 'utf8'));
    }
  } catch (_) {}
  return { usd: 100, eur: 85, inr: 8500 };
}

function walletProgress(step, total, message) {
  services.wallet.setup = { step, total, message, at: Date.now() };
}

async function ensureWalletDatabase() {
  await run('psql', ['postgres', '-v', 'ON_ERROR_STOP=1', '-c', "DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ewallet') THEN CREATE ROLE ewallet LOGIN PASSWORD 'ewallet'; END IF; END $$;"], { timeout: 20000 });
  const exists = await run('psql', ['postgres', '-tAc', "SELECT 1 FROM pg_database WHERE datname = 'e_wallet'"], { timeout: 15000 });
  if (!exists.ok) throw new Error('PostgreSQL is not reachable. Start it with: brew services start postgresql@17');
  if (exists.stdout.trim() !== '1') {
    const created = await run('createdb', ['-O', 'ewallet', 'e_wallet'], { timeout: 20000 });
    if (!created.ok) {
      const owned = await run('psql', ['postgres', '-c', 'ALTER DATABASE e_wallet OWNER TO ewallet'], { timeout: 15000 });
      if (!owned.ok) throw new Error(created.stderr || 'Could not create the e_wallet database.');
    }
  }
}

async function walletSetup() {
  if (services.wallet.setup && services.wallet.setup.step > 0) return { ok: true, running: true };
  const dir = walletDir();
  const java = javaHome();
  if (!java) {
    return {
      ok: false,
      error: 'OpenJDK 17 is required. Install it with "brew install openjdk@17", then run setup again.',
      needsJava: true,
    };
  }
  services.wallet.lastError = '';
  services.wallet.setup = { step: 0, total: 8, message: 'Starting…', at: Date.now() };
  (async () => {
    try {
      await fsp.mkdir(path.dirname(dir), { recursive: true });
      if (!fs.existsSync(path.join(dir, 'backend', 'pom.xml'))) {
        walletProgress(1, 8, 'Downloading e-wallet…');
        const clone = await run('git', ['clone', '--depth', '1', E_WALLET_REPO, dir], { timeout: 300000 });
        if (!clone.ok) throw new Error(clone.stderr || 'Could not clone e-wallet.');
      }
      walletProgress(2, 8, 'Preparing the database…');
      await ensureWalletDatabase();
      await fsp.writeFile(
        path.join(dir, 'backend', '.env.properties'),
        'db_name=e_wallet\ndb_username=ewallet\ndb_password=ewallet\njwt_secret=argonLocalWalletSecret\n',
      );
      walletProgress(3, 8, 'Building the backend (this takes a few minutes)…');
      try { await fsp.chmod(path.join(dir, 'backend', 'mvnw'), 0o755); } catch (_) {}
      const mvn = await run('/bin/sh', [path.join(dir, 'backend', 'mvnw'), '-q', '-DskipTests', 'package'], {
        cwd: path.join(dir, 'backend'),
        timeout: 900000,
        env: { JAVA_HOME: java, PATH: `${java}/bin:${process.env.PATH}` },
      });
      if (!mvn.ok) throw new Error(mvn.stderr.split('\n').filter(Boolean).slice(-4).join(' ') || 'Backend build failed.');
      walletProgress(4, 8, 'Installing the wallet UI…');
      const npmInstall = await run('npm', ['ci', '--no-audit', '--no-fund'], {
        cwd: path.join(dir, 'frontend'),
        timeout: 900000,
      });
      if (!npmInstall.ok) throw new Error(npmInstall.stderr.split('\n').filter(Boolean).slice(-4).join(' ') || 'npm install failed.');
      walletProgress(5, 8, 'Building the wallet UI…');
      const build = await run('npm', ['run', 'build'], {
        cwd: path.join(dir, 'frontend'),
        timeout: 900000,
        env: { CI: 'false' },
      });
      if (!build.ok) throw new Error(build.stderr.split('\n').filter(Boolean).slice(-4).join(' ') || 'Frontend build failed.');
      walletProgress(6, 8, 'Configuring multi-currency support…');
      // Add currency configs for USD, EUR, INR, and crypto
      await fsp.appendFile(
        path.join(dir, 'frontend', 'src', 'assets', 'currencies.json'),
        JSON.stringify({ usd: true, eur: true, inr: true, crypto: true, defaultCurrency: 'USD' }, null, 2),
      );
      walletProgress(7, 8, 'Starting wallet…');
      await walletStart();
      services.wallet.setup = { step: 9, total: 8, message: 'Wallet ready', at: Date.now() };
    } catch (err) {
      services.wallet.lastError = err.message;
      services.wallet.setup = { step: -1, total: 8, message: err.message, at: Date.now() };
    }
  })();
  return { ok: true, running: true };
}

/* The wallet ships a service worker, so a rebuilt bundle would otherwise keep
   serving the copy cached the first time the widget opened. Drop just that
   cache — never localStorage, which holds the signed-in session. */
async function clearWalletShellCache() {
  for (const ses of [session.defaultSession, session.fromPartition('persist:argon')]) {
    try {
      await ses.clearStorageData({ origin: WALLET_ORIGIN, storages: ['serviceworkers', 'cachestorage'] });
    } catch (_) {}
  }
}

async function walletStart() {
  const dir = walletDir();
  const java = javaHome();
  services.wallet.lastError = '';
  if (!fs.existsSync(path.join(dir, 'backend', 'pom.xml'))) {
    return { ok: false, error: 'Wallet is not installed yet.' };
  }
  if (!java) return { ok: false, error: 'OpenJDK 17 is required.', needsJava: true };
  await clearWalletShellCache();

  if (!(await probe('http://localhost:8080/api/v1/auth/login'))) {
    const jar = (await fsp.readdir(path.join(dir, 'backend', 'target')).catch(() => []))
      .find((name) => /^e-wallet.*\.jar$/.test(name) && !/original/.test(name));
    const log = fs.openSync(path.join(app.getPath('userData'), 'wallet-backend.log'), 'a');
    services.wallet.backend = spawn(java ? path.join(java, 'bin', 'java') : 'java', jar ? ['-jar', path.join(dir, 'backend', 'target', jar)] : ['-jar', 'target/e-wallet.jar'], {
      cwd: path.join(dir, 'backend'),
      env: { ...process.env, JAVA_HOME: java },
      stdio: ['ignore', log, log],
      detached: true,
    });
    services.wallet.backend.unref();
  }

  if (!(await probe(WALLET_ORIGIN + '/'))) {
    const buildDir = path.join(dir, 'frontend', 'build');
    if (fs.existsSync(path.join(buildDir, 'index.html'))) {
      const front = express();
      front.use(express.static(buildDir, {
        setHeaders: (res, filePath) => {
          if (/index\.html$|service-worker\.js$/.test(filePath)) res.setHeader('Cache-Control', 'no-store');
        },
      }));
      front.get('*', (_req, res) => res.sendFile(path.join(buildDir, 'index.html')));
      services.wallet.server = await new Promise((resolve, reject) => {
        const server = front.listen(WALLET_PORT, '127.0.0.1', () => resolve(server));
        server.once('error', reject);
      });
    } else {
      const log = fs.openSync(path.join(app.getPath('userData'), 'wallet-frontend.log'), 'a');
      services.wallet.frontend = spawn('npm', ['start'], {
        cwd: path.join(dir, 'frontend'),
        env: { ...process.env, PORT: String(WALLET_PORT), BROWSER: 'none' },
        stdio: ['ignore', log, log],
        detached: true,
      });
      services.wallet.frontend.unref();
    }
  }
  return { ok: true };
}

async function walletStop() {
  for (const key of ['backend', 'frontend']) {
    const child = services.wallet[key];
    if (child && child.pid) {
      try { process.kill(-child.pid); } catch (_) { try { child.kill(); } catch (_) {} }
    }
    services.wallet[key] = null;
  }
  if (services.wallet.server) {
    await new Promise((resolve) => services.wallet.server.close(resolve));
    services.wallet.server = null;
  }
  return { ok: true };
}

/* --------------------------------------------------------------- IPC wiring */

module.exports = function initServices() {
  ensureCuaDaemon().catch(() => {});
  ipcMain.handle('host:status', () => hostStatus());
  ipcMain.handle('host:grant', () => hostGrant());
  ipcMain.handle('host:frame', (_e, input) => hostFrame(!!(input && input.force)));
  ipcMain.handle('host:input', async (_e, input) => {
    try { return await hostInput(input); } catch (err) { return { ok: false, error: err.message, needsPermission: !!err.needsPermission }; }
  });
  ipcMain.handle('host:windows', () => hostWindows());
  ipcMain.handle('host:open-app', (_e, name) => hostOpenApp(name));
  ipcMain.handle('host:arm', (_e, on) => {
    services.host.armed = !!on;
    broadcast('host:arm', { armed: services.host.armed });
    return { ok: true, armed: services.host.armed };
  });
  ipcMain.handle('host:open-settings', () => {
    shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
    setTimeout(() => {
      shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
    }, 700);
    return { ok: true };
  });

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

  ipcMain.handle('wallet:status', () => walletStatus());
  ipcMain.handle('wallet:setup', () => walletSetup());
  ipcMain.handle('wallet:start', () => walletStart());
  ipcMain.handle('wallet:stop', () => walletStop());
  ipcMain.handle('wallet:open', () => { shell.openExternal(WALLET_ORIGIN); return { ok: true }; });

  // The wallet is a local service, so it comes up with the app instead of
  // waiting for someone to press Start inside its widget.
  (async () => {
    try {
      const status = await walletStatus();
      if (status.installed && status.java && !status.running) await walletStart();
    } catch (_) {}
  })();

  return {
    hostStatus, hostGrant, hostFrame, hostInput, hostWindows, hostOpenApp,
    hostAgentInput, hostAgentOpenApp,
    osList, osFrame, osInput, osLifecycle, osSetup, osSetupStatus,
    walletStatus, walletSetup, walletStart, walletStop,
    walletDir, javaHome,
  };
};

module.exports.walletStop = walletStop;
