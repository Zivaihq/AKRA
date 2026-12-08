// services/clipboard-history.js
// Polls the macOS clipboard and keeps a bounded, de-duplicated history that the
// Orbit panel can browse. Pinned items survive "Clear all" and are trimmed last.

const crypto = require('crypto');
const fsp = require('fs/promises');

const DEFAULT_LIMIT = 120;
const DEFAULT_INTERVAL_MS = 900;
const MAX_TEXT_CHARS = 100000;
const MAX_PINNED = 40;
const SAVE_DEBOUNCE_MS = 400;

// Electron 45 returns Promises from clipboard read/write. Accept both shapes so
// the service works on Promise-based and synchronous Electron builds.
function resolveMaybe(value) {
  return value && typeof value.then === 'function' ? value : Promise.resolve(value);
}

function normalizeText(value) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\r\n/g, '\n');
  if (!text.trim()) return '';
  return text.length > MAX_TEXT_CHARS ? text.slice(0, MAX_TEXT_CHARS) : text;
}

function isValidEntry(entry) {
  return !!entry && typeof entry.id === 'string' && typeof entry.text === 'string' && entry.text.length > 0;
}

function createClipboardHistory({
  clipboard,
  storagePath = '',
  limit = DEFAULT_LIMIT,
  intervalMs = DEFAULT_INTERVAL_MS,
  now = Date.now,
} = {}) {
  let entries = [];
  let timer = null;
  let saveTimer = null;
  let lastSeen = null;
  let loaded = false;

  async function load() {
    if (loaded) return;
    loaded = true;
    if (!storagePath) return;
    try {
      const raw = await fsp.readFile(storagePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        entries = parsed.filter(isValidEntry).slice(0, limit).map((entry) => ({
          id: entry.id,
          text: entry.text,
          copiedAt: Number(entry.copiedAt) || 0,
          pinned: !!entry.pinned,
        }));
      }
    } catch (_) {
      // Missing or corrupt history is not an error: start empty.
    }
  }

  function scheduleSave() {
    if (!storagePath) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      fsp.writeFile(storagePath, JSON.stringify(entries)).catch(() => {});
    }, SAVE_DEBOUNCE_MS);
    if (saveTimer.unref) saveTimer.unref();
  }

  function trim() {
    for (let i = entries.length - 1; i >= 0 && entries.length > limit; i -= 1) {
      if (!entries[i].pinned) entries.splice(i, 1);
    }
    while (entries.length > limit) entries.pop();
  }

  function record(rawText) {
    const text = normalizeText(rawText);
    if (!text) return null;
    const existing = entries.findIndex((entry) => entry.text === text);
    let entry;
    if (existing !== -1) {
      entry = entries.splice(existing, 1)[0];
      entry.copiedAt = now();
    } else {
      entry = { id: crypto.randomUUID(), text, copiedAt: now(), pinned: false };
    }
    entries.unshift(entry);
    trim();
    scheduleSave();
    return entry;
  }

  async function poll() {
    if (!clipboard || typeof clipboard.readText !== 'function') return;
    let text = '';
    try {
      text = (await resolveMaybe(clipboard.readText())) || '';
    } catch (_) {
      return;
    }
    if (typeof text !== 'string' || text === lastSeen) return;
    lastSeen = text;
    record(text);
  }

  async function start() {
    await load();
    await poll();
    if (timer) return;
    timer = setInterval(() => { poll().catch(() => {}); }, intervalMs);
    if (timer.unref) timer.unref();
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
  }

  function list() {
    return entries.map((entry) => ({ ...entry }));
  }

  async function copy(id) {
    const index = entries.findIndex((entry) => entry.id === id);
    if (index === -1) return false;
    try {
      await resolveMaybe(clipboard.writeText(entries[index].text));
    } catch (_) {
      return false;
    }
    const [entry] = entries.splice(index, 1);
    lastSeen = entry.text;
    entry.copiedAt = now();
    entries.unshift(entry);
    scheduleSave();
    return true;
  }

  function remove(id) {
    const next = entries.filter((entry) => entry.id !== id);
    if (next.length === entries.length) return false;
    entries = next;
    scheduleSave();
    return true;
  }

  function togglePin(id, pinned) {
    const entry = entries.find((item) => item.id === id);
    if (!entry) return false;
    const next = typeof pinned === 'boolean' ? pinned : !entry.pinned;
    if (next && !entry.pinned) {
      const pinnedCount = entries.filter((item) => item.pinned).length;
      if (pinnedCount >= MAX_PINNED) return false;
    }
    entry.pinned = next;
    scheduleSave();
    return true;
  }

  function clear() {
    entries = entries.filter((entry) => entry.pinned);
    scheduleSave();
    return true;
  }

  return {
    start,
    stop,
    poll,
    resolveMaybe,
    list,
    copy,
    remove,
    togglePin,
    clear,
    // Exposed for tests and for a future "capture now" action.
    record,
    size: () => entries.length,
  };
}

module.exports = {
  createClipboardHistory,
  normalizeText,
  DEFAULT_LIMIT,
  MAX_PINNED,
};
