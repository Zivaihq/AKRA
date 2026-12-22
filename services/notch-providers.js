// services/notch-providers.js
// Stores the Codenotch notch's placement and appearance preferences.
// The notch shows ARGON's active tasks; it never reads or displays model or
// provider usage limits. The module keeps its historical filename because the
// main process and settings file already refer to it.

const fs = require('fs');
const path = require('path');

const EDGES = ['top', 'bottom', 'left', 'right'];
const SIZES = ['small', 'medium', 'large'];
const VISIBILITIES = ['always', 'hover', 'hidden'];
const ALLOWED_KEYS = ['visible', 'edge', 'size', 'visibility', 'accent', 'keepOpen', 'positions', 'hideFor'];

const DEFAULTS = {
  visible: true,
  edge: 'right',
  size: 'medium',
  visibility: 'hover',
  accent: 'device',
  keepOpen: false,
  positions: {},
};

let settingsFile = '';
let settings = { ...DEFAULTS };

function setSettingsFile(file) {
  settingsFile = file;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return null;
  }
}

function sanitize(source) {
  const raw = source && typeof source === 'object' ? source : {};
  const next = { ...DEFAULTS };
  next.visible = raw.visible !== false;
  next.edge = EDGES.includes(raw.edge) ? raw.edge : DEFAULTS.edge;
  next.size = SIZES.includes(raw.size) ? raw.size : DEFAULTS.size;
  next.visibility = VISIBILITIES.includes(raw.visibility) ? raw.visibility : DEFAULTS.visibility;
  next.accent = typeof raw.accent === 'string' && raw.accent ? raw.accent : DEFAULTS.accent;
  next.keepOpen = raw.keepOpen === true;
  next.positions = raw.positions && typeof raw.positions === 'object' ? { ...raw.positions } : {};
  if (Number.isFinite(Number(raw.hideFor)) && Number(raw.hideFor) > 0) next.hideFor = Number(raw.hideFor);
  return next;
}

function loadSettings() {
  if (!settingsFile) return settings;
  const stored = readJson(settingsFile);
  if (stored && typeof stored === 'object') settings = sanitize(stored);
  return settings;
}

function saveSettings(patch) {
  const raw = patch && typeof patch === 'object' ? patch : {};
  const next = {};
  for (const key of ALLOWED_KEYS) {
    if (Object.prototype.hasOwnProperty.call(raw, key)) next[key] = raw[key];
  }
  if (next.positions && typeof next.positions === 'object') {
    next.positions = { ...(settings.positions || {}), ...next.positions };
  }
  settings = sanitize({ ...settings, ...next });
  try {
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
  } catch (_) {}
  return settings;
}

// Kept for main.js compatibility. There is no provider data to refresh.
function refresh() {
  return Promise.resolve(snapshot());
}

function snapshot() {
  return { ok: true, settings: { ...settings } };
}

function start(callback) {
  loadSettings();
  if (typeof callback === 'function') callback(snapshot());
}

function stop() {
  /* no background timer */
}

module.exports = {
  start,
  stop,
  refresh,
  snapshot,
  loadSettings,
  saveSettings,
  setSettingsFile,
};
