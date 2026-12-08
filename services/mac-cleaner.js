// services/mac-cleaner.js
// Allowlist-only macOS cleanup: scans known cache/log locations, reports how
// much they hold, and empties only what the user explicitly selects.
//
// Nothing outside TARGETS can ever be removed, symlinks are unlinked rather
// than followed, and a clean requires { confirm: true }.

const path = require('path');
const fsp = require('fs/promises');
const { execFile } = require('child_process');

const TARGET_DEFS = [
  { id: 'user-cache', label: 'Application caches', rel: 'Library/Caches', detail: 'Rebuilt automatically by apps', risk: 'safe' },
  { id: 'user-logs', label: 'Application logs', rel: 'Library/Logs', detail: 'Old diagnostic logs', risk: 'safe' },
  { id: 'trash', label: 'Trash', rel: '.Trash', detail: 'Everything currently in the Trash', risk: 'safe' },
  { id: 'xcode-derived', label: 'Xcode derived data', rel: 'Library/Developer/Xcode/DerivedData', detail: 'Build intermediates; rebuilt on next build', risk: 'safe' },
  { id: 'xcode-device-support', label: 'iOS device support', rel: 'Library/Developer/Xcode/iOS DeviceSupport', detail: 'Symbols for iOS versions you may still need', risk: 'caution' },
  { id: 'simulator-cache', label: 'Simulator caches', rel: 'Library/Developer/CoreSimulator/Caches', detail: 'Simulator runtime caches', risk: 'safe' },
  { id: 'npm-cache', label: 'npm cache', rel: '.npm/_cacache', detail: 'Download cache; packages re-download', risk: 'safe' },
  { id: 'node-gyp', label: 'node-gyp headers', rel: '.node-gyp', detail: 'Native build headers', risk: 'safe' },
  { id: 'mail-downloads', label: 'Mail downloads', rel: 'Library/Containers/com.apple.mail/Data/Library/Mail Downloads', detail: 'Attachments already saved in Mail', risk: 'caution' },
  { id: 'ios-backups', label: 'iOS backups', rel: 'Library/Application Support/MobileSync/Backup', detail: 'Local iPhone/iPad backups — cannot be undone', risk: 'danger' },
];

const DU_TIMEOUT_MS = 15000;
const MAX_DELETE_ENTRIES = 50000;

function expandHome(rel, home) {
  return path.join(home, rel);
}

function resolveTargets(home) {
  return TARGET_DEFS.map((def) => ({
    ...def,
    path: expandHome(def.rel, home),
  }));
}

// `du -sk` is dramatically faster than walking a 20 GB cache in JS.
function duBytes(target) {
  return new Promise((resolve) => {
    execFile('du', ['-sk', target], { timeout: DU_TIMEOUT_MS, maxBuffer: 1024 * 1024 }, (error, stdout) => {
      if (error) {
        // A folder that is too slow behaves like an empty one for this scan.
        resolve(0);
        return;
      }
      const kb = Number(String(stdout).trim().split(/\s+/)[0]);
      resolve(Number.isFinite(kb) ? kb * 1024 : 0);
    });
  });
}

async function exists(target) {
  try {
    await fsp.lstat(target);
    return true;
  } catch (_) {
    return false;
  }
}

function createMacCleaner({ home = require('os').homedir(), measure = duBytes } = {}) {
  const targets = resolveTargets(home);

  // Only the inside of an allowlisted target may be touched.
  function assertAllowed(targetPath) {
    const resolved = path.resolve(targetPath);
    const match = targets.find((target) => {
      const base = path.resolve(target.path);
      return resolved !== base && resolved.startsWith(base + path.sep);
    });
    if (!match) throw new Error('Refusing to touch a path outside the cleaner allowlist');
    return match;
  }

  async function scan(ids) {
    const selected = ids && ids.length ? targets.filter((t) => ids.includes(t.id)) : targets;
    // Measure in parallel: these folders are independent, and a sequential du
    // over ten of them can take minutes (and time out the UI bridge).
    const results = await Promise.all(selected.map(async (target) => {
      const present = await exists(target.path);
      const bytes = present ? await measure(target.path) : 0;
      return {
        id: target.id,
        label: target.label,
        detail: target.detail,
        risk: target.risk,
        path: target.path,
        exists: present,
        bytes,
      };
    }));
    return { results, totalBytes: results.reduce((sum, item) => sum + item.bytes, 0) };
  }

  async function emptyDirectory(dir) {
    let removed = 0;
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch (_) {
      return removed;
    }
    for (const entry of entries) {
      if (removed >= MAX_DELETE_ENTRIES) break;
      const full = path.join(dir, entry.name);
      assertAllowed(full);
      try {
        if (entry.isSymbolicLink()) await fsp.unlink(full);
        else await fsp.rm(full, { recursive: true, force: true, maxRetries: 1 });
        removed += 1;
      } catch (_) {
        // Locked files (Full Disk Access, running app) are skipped, not fatal.
      }
    }
    return removed;
  }

  async function clean(ids, options = {}) {
    if (!options.confirm) return { ok: false, error: 'Cleanup needs explicit confirmation' };
    const selected = ids && ids.length ? targets.filter((t) => ids.includes(t.id)) : [];
    if (!selected.length) return { ok: false, error: 'Select at least one item to clean' };

    const before = await scan(selected.map((target) => target.id));
    const results = [];
    for (const target of selected) {
      const empty = await exists(target.path);
      if (!empty) {
        results.push({ id: target.id, removed: 0, skipped: true });
        continue;
      }
      const removed = await emptyDirectory(target.path);
      results.push({ id: target.id, removed, skipped: false });
    }
    const after = await scan(selected.map((target) => target.id));
    return {
      ok: true,
      freedBytes: Math.max(0, before.totalBytes - after.totalBytes),
      beforeBytes: before.totalBytes,
      afterBytes: after.totalBytes,
      results,
    };
  }

  return { targets, scan, clean };
}

module.exports = {
  createMacCleaner,
  resolveTargets,
  TARGET_DEFS,
  MAX_DELETE_ENTRIES,
};
