// native/cloud-pool-fs.js
// Cloud Pool Finder backend: lazy directory listing, search, rename, duplicate,
// trash/restore, move, favorites, tags, on-demand local Vision analysis, and
// the OpenMausBot setup bot. All file work stays under ~/CloudPool.

const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const POOL_ROOT = path.join(os.homedir(), 'CloudPool');
const POOL_INBOX = path.join(POOL_ROOT, '_Pool_Inbox');
const POOL_SHARED = path.join(POOL_ROOT, 'Shared');
const POOL_TRASH = path.join(POOL_ROOT, '.Trash');
const POOL_CACHE = path.join(POOL_ROOT, '.cache');
const CATEGORIES = ['Photos', 'Videos', 'Docs', 'Archives', 'Other'];

const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'tiff', 'tif', 'bmp']);
const TEXT_EXTS = new Set(['txt', 'md', 'json', 'csv', 'log', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'css', 'html', 'xml', 'yml', 'yaml', 'sh', 'py', 'rb', 'go', 'rs', 'c', 'h', 'swift']);
const IMAGE_MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
  heic: 'image/heic', heif: 'image/heif', tiff: 'image/tiff', tif: 'image/tiff', bmp: 'image/bmp', svg: 'image/svg+xml',
};

const PROVIDERS = [
  { name: 'Blomp', gb: 40, key: 'blomp', backend: 'swift' },
  { name: 'TeraBox', gb: 30, key: 'terabox', backend: null },
  { name: 'Drime', gb: 20, key: 'drime', backend: 'drime' },
  { name: 'Google Drive', gb: 15, key: 'drive', backend: 'drive' },
  { name: 'kDrive', gb: 15, key: 'kdrive', backend: 'kdrive' },
  { name: 'Filen', gb: 10, key: 'filen', backend: 'filen' },
  { name: 'Icedrive', gb: 10, key: 'icedrive', backend: null },
  { name: 'pCloud', gb: 4, key: 'pcloud', backend: 'pcloud' },
];

function kindOf(name) {
  const value = String(name || '');
  const index = value.lastIndexOf('.');
  const ext = index > 0 ? value.slice(index + 1).toLowerCase() : '';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'tiff', 'tif', 'bmp', 'svg'].includes(ext)) return 'image';
  if (['mp4', 'mov', 'mkv', 'avi', 'webm', 'm4v'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'm4a', 'flac', 'aac', 'ogg'].includes(ext)) return 'audio';
  if (ext === 'pdf') return 'pdf';
  if (['doc', 'docx', 'txt', 'md', 'rtf', 'pages', 'xls', 'xlsx', 'numbers', 'ppt', 'pptx', 'key', 'csv', 'json'].includes(ext)) return 'doc';
  if (['zip', 'rar', '7z', 'dmg', 'tar', 'gz', 'tgz'].includes(ext)) return 'archive';
  return 'other';
}

function extOf(name) {
  const value = String(name || '');
  const index = value.lastIndexOf('.');
  return index > 0 ? value.slice(index + 1).toLowerCase() : '';
}

// Resolve a user supplied path and confirm it stays inside the pool root.
function safePoolPath(input, options = {}) {
  const raw = String(input || '');
  if (!raw) throw new Error('Missing path');
  const resolved = path.resolve(raw);
  const root = path.resolve(options.root || POOL_ROOT);
  if (resolved === root && options.allowRoot) return resolved;
  if (!resolved.startsWith(root + path.sep)) throw new Error('That path is outside Cloud Pool');
  if (!options.allowHidden) {
    const rel = path.relative(root, resolved);
    const hidden = rel.split(path.sep).some((part) => part.startsWith('.') && part !== '_Pool_Inbox');
    if (hidden) throw new Error('That folder is managed by Cloud Pool');
  }
  return resolved;
}

function uniquePathIn(dir, name) {
  const base = path.basename(String(name || 'file'));
  let candidate = path.join(dir, base);
  if (!fs.existsSync(candidate)) return candidate;
  const ext = path.extname(base);
  const stem = base.slice(0, base.length - ext.length);
  for (let index = 2; index < 10000; index += 1) {
    candidate = path.join(dir, `${stem} (${index})${ext}`);
    if (!fs.existsSync(candidate)) return candidate;
  }
  return path.join(dir, `${stem}-${Date.now()}${ext}`);
}

function ensurePoolDirs() {
  try { fs.mkdirSync(POOL_ROOT, { recursive: true }); } catch (_) {}
  for (const category of CATEGORIES) {
    try { fs.mkdirSync(path.join(POOL_INBOX, category), { recursive: true }); } catch (_) {}
  }
  try { fs.mkdirSync(POOL_TRASH, { recursive: true }); } catch (_) {}
  try { fs.mkdirSync(POOL_CACHE, { recursive: true }); } catch (_) {}
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; }
}

function writeJson(file, value) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(value));
    fs.renameSync(tmp, file);
  } catch (_) {}
}

const cacheFile = (name) => path.join(POOL_CACHE, name);
const readFavorites = () => {
  const value = readJson(cacheFile('favorites.json'), []);
  return new Set(Array.isArray(value) ? value : []);
};
const writeFavorites = (set) => writeJson(cacheFile('favorites.json'), Array.from(set));
const readTags = () => {
  const value = readJson(cacheFile('tags.json'), {});
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
};
const readTrashIndex = () => {
  const value = readJson(cacheFile('trash.json'), []);
  return Array.isArray(value) ? value : [];
};
const readVisionCache = () => {
  const value = readJson(cacheFile('vision.json'), {});
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
};

function placeLabel(vision) {
  if (!vision) return '';
  const place = vision.place || {};
  const named = [place.city, place.region, place.country].filter(Boolean);
  if (named.length) return named.join(', ');
  const gps = vision.gps;
  if (gps && Number.isFinite(gps.lat) && Number.isFinite(gps.lon)) {
    const ns = gps.lat >= 0 ? 'N' : 'S';
    const ew = gps.lon >= 0 ? 'E' : 'W';
    return Math.abs(gps.lat).toFixed(2) + '° ' + ns + ', ' + Math.abs(gps.lon).toFixed(2) + '° ' + ew;
  }
  return '';
}

function makeItem(fullPath, info, context) {
  const name = path.basename(fullPath);
  const vision = context.vision[fullPath];
  return {
    path: fullPath,
    name,
    isDir: info.isDirectory(),
    size: info.isDirectory() ? 0 : info.size,
    modified: info.mtimeMs,
    kind: info.isDirectory() ? 'folder' : kindOf(name),
    ext: info.isDirectory() ? '' : extOf(name),
    favorite: context.favorites.has(fullPath),
    tags: context.tags[fullPath] || [],
    placeLabel: placeLabel(vision),
    vision: vision && vision.ok ? vision : undefined,
    trashed: context.trashed && context.trashed[fullPath] ? context.trashed[fullPath] : undefined,
  };
}

async function itemForPath(fullPath, context) {
  try {
    const info = await fsp.stat(fullPath);
    const item = makeItem(fullPath, info, context);
    if (context.trashed && !context.trashed[fullPath]) {
      delete item.trashed;
    }
    return item;
  } catch (_) {
    return null;
  }
}

function resolvePlace(place) {
  const value = String(place || 'all');
  if (value === 'all' || value === 'pool') return POOL_INBOX;
  if (value === 'shared') return POOL_SHARED;
  if (CATEGORIES.includes(value)) return path.join(POOL_INBOX, value);
  throw new Error('Unknown place: ' + value);
}

async function listDirectory(dir, context) {
  let entries = [];
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }
  const visible = entries.filter((entry) => !entry.name.startsWith('.')).slice(0, 2000);
  const items = await Promise.all(visible.map(async (entry) => {
    const full = path.join(dir, entry.name);
    try {
      let info = await fsp.stat(full);
      if (entry.isSymbolicLink()) {
        try { info = await fsp.stat(full); } catch (_) { return null; }
      }
      return makeItem(full, info, context);
    } catch (_) {
      return null;
    }
  }));
  return items.filter(Boolean);
}

function buildContext() {
  return {
    favorites: readFavorites(),
    tags: readTags(),
    vision: readVisionCache(),
    trashed: {},
  };
}

async function listRecents(context) {
  const items = [];
  for (const category of CATEGORIES) {
    const dir = path.join(POOL_INBOX, category);
    let entries = [];
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch (_) { continue; }
    for (const entry of entries.slice(0, 400)) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      try {
        const info = await fsp.stat(full);
        items.push(makeItem(full, info, context));
      } catch (_) {}
    }
  }
  items.sort((a, b) => b.modified - a.modified);
  return items.slice(0, 200);
}

async function listFavorites(context) {
  const items = [];
  for (const full of context.favorites) {
    if (!fs.existsSync(full)) continue;
    try {
      const item = await itemForPath(full, context);
      if (item) items.push({ ...item, favorite: true });
    } catch (_) {}
  }
  return items;
}

async function listTrash(context) {
  const index = readTrashIndex();
  const existing = [];
  for (const entry of index) {
    if (!entry || !entry.trashPath || !fs.existsSync(entry.trashPath)) continue;
    const info = await fsp.stat(entry.trashPath).catch(() => null);
    if (!info) continue;
    const item = makeItem(entry.trashPath, info, context);
    item.name = entry.name || path.basename(entry.trashPath);
    item.originalPath = entry.originalPath;
    item.trashedAt = entry.at;
    item.trashId = entry.id;
    existing.push(item);
  }
  existing.sort((a, b) => (b.trashedAt || 0) - (a.trashedAt || 0));
  return existing;
}

function searchItems(query, context) {
  const terms = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const results = [];
  let visited = 0;
  const walk = async (dir, depth) => {
    if (depth > 8 || visited >= 5000 || results.length >= 400) return;
    let entries = [];
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const entry of entries) {
      if (visited >= 5000 || results.length >= 400) return;
      if (entry.name.startsWith('.')) continue;
      visited += 1;
      const full = path.join(dir, entry.name);
      let info;
      try { info = await fsp.stat(full); } catch (_) { continue; }
      const item = makeItem(full, info, context);
      if (!info.isDirectory()) {
        const vision = context.vision[full];
        const haystack = [
          item.name, item.kind, item.ext, item.placeLabel,
          (item.tags || []).join(' '),
          vision && Array.isArray(vision.labels) ? vision.labels.map((label) => label.name || label).join(' ') : '',
        ].filter(Boolean).join(' ').toLowerCase();
        if (terms.every((term) => haystack.includes(term))) results.push(item);
      }
      if (info.isDirectory()) await walk(full, depth + 1);
    }
  };
  return walk(POOL_INBOX, 0).then(() => results);
}

function visionHelperPath() {
  const candidates = [];
  if (process.env.AKRA_VISION_HELPER) candidates.push(process.env.AKRA_VISION_HELPER);
  candidates.push(path.join(__dirname, '..', 'build', 'akra-vision'));
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'bin', 'akra-vision'));
  candidates.push(path.join(__dirname, '..', '..', 'bin', 'akra-vision'));
  for (const candidate of candidates) {
    try {
      if (candidate && fs.existsSync(candidate)) return candidate;
    } catch (_) {}
  }
  return '';
}

function roundDescriptor(list) {
  return Array.isArray(list) ? list.map((value) => Number(Number(value).toFixed(4))) : [];
}

function normalizeVision(result) {
  if (!result || !result.ok) return { ok: false, error: (result && result.error) || 'unreadable' };
  const out = { ok: true };
  out.labels = (Array.isArray(result.labels) ? result.labels : [])
    .filter((label) => label && typeof label.name === 'string')
    .map((label) => ({ name: label.name, confidence: Number(label.confidence) || 0 }));
  out.faces = (Array.isArray(result.faces) ? result.faces : [])
    .filter((face) => face && Array.isArray(face.descriptor))
    .map((face) => ({ x: face.x, y: face.y, w: face.w, h: face.h, descriptor: roundDescriptor(face.descriptor) }));
  out.animals = (Array.isArray(result.animals) ? result.animals : [])
    .filter((animal) => animal && Array.isArray(animal.descriptor))
    .map((animal) => ({
      label: animal.label || 'Animal', confidence: Number(animal.confidence) || 0,
      x: animal.x, y: animal.y, w: animal.w, h: animal.h, descriptor: roundDescriptor(animal.descriptor),
    }));
  if (result.gps && Number.isFinite(result.gps.lat) && Number.isFinite(result.gps.lon)) out.gps = result.gps;
  if (result.place && typeof result.place === 'object') out.place = result.place;
  if (result.camera) out.camera = result.camera;
  return out;
}

function runVisionBatch(helper, paths) {
  return new Promise((resolve) => {
    if (!helper || !paths.length) return resolve({});
    let child;
    try {
      child = spawn(helper, ['batch'], { stdio: ['pipe', 'pipe', 'ignore'] });
    } catch (_) {
      return resolve({});
    }
    const results = new Map();
    let buffer = '';
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(results);
    };
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch (_) {} finish(); }, 180000);
    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let index = buffer.indexOf('\n');
      while (index !== -1) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (line) {
          const parsed = (() => { try { return JSON.parse(line); } catch (_) { return null; } })();
          const target = paths[results.size];
          if (target) results.set(target, parsed);
        }
        index = buffer.indexOf('\n');
      }
    });
    child.on('error', finish);
    child.on('close', () => {
      if (buffer.trim()) {
        const target = paths[results.size];
        if (target) {
          try { results.set(target, JSON.parse(buffer.trim())); } catch (_) {}
        }
      }
      finish();
    });
    for (const file of paths) child.stdin.write(file + '\n');
    child.stdin.end();
  });
}

async function scanVision(dir, limit) {
  const helper = visionHelperPath();
  const files = [];
  let entries = [];
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch (_) {}
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.')) continue;
    if (!IMAGE_EXTS.has(extOf(entry.name))) continue;
    files.push(path.join(dir, entry.name));
  }
  files.sort();
  const max = Math.min(Math.max(Number(limit) || 120, 1), 200);
  const capped = files.length > max;
  const work = files.slice(0, max);
  const cache = readVisionCache();
  const pending = [];
  const stats = new Map();
  for (const file of work) {
    let info;
    try { info = await fsp.stat(file); } catch (_) { continue; }
    stats.set(file, info);
    const cached = cache[file];
    if (cached && cached.mtime === info.mtimeMs && cached.size === info.size) continue;
    pending.push(file);
  }
  if (!helper) {
    return { available: false, message: 'The local photo helper is not installed in this build.', records: collectRecords(work, cache), total: files.length, scanned: 0, capped };
  }
  let scanned = 0;
  if (pending.length) {
    const raw = await runVisionBatch(helper, pending);
    for (const file of pending) {
      const info = stats.get(file);
      if (!info) continue;
      const result = normalizeVision(raw.get(file));
      cache[file] = { mtime: info.mtimeMs, size: info.size, ...result };
      scanned += 1;
    }
    writeJson(cacheFile('vision.json'), cache);
  }
  return { available: true, records: collectRecords(work, cache), total: files.length, scanned, capped };
}

function collectRecords(files, cache) {
  const records = {};
  for (const file of files) {
    const cached = cache[file];
    if (cached && cached.ok) {
      const { mtime: _mtime, size: _size, ...result } = cached;
      records[file] = result;
    }
  }
  return records;
}

function requestJson(method, url, body, options = {}) {
  return new Promise((resolve) => {
    try {
      const target = new URL(url);
      const data = body !== undefined && body !== null ? JSON.stringify(body) : null;
      const headers = {};
      if (data) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(data);
      }
      if (options.ownerToken) headers['x-openmausbot-desktop-owner'] = options.ownerToken;
      const req = http.request({
        hostname: target.hostname, port: target.port, path: target.pathname + target.search,
        method, headers, timeout: options.timeout || 15000,
      }, (res) => {
        let text = '';
        res.on('data', (chunk) => { text += chunk; });
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(text); } catch (_) {}
          resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json, text });
        });
      });
      req.on('error', (error) => resolve({ ok: false, status: 0, json: null, error: error.message }));
      req.on('timeout', () => { try { req.destroy(); } catch (_) {} resolve({ ok: false, status: 0, json: null, error: 'timeout' }); });
      if (data) req.write(data);
      req.end();
    } catch (error) {
      resolve({ ok: false, status: 0, json: null, error: error.message });
    }
  });
}

function buildSetupPrompt(context = {}) {
  const providers = PROVIDERS.map((provider) => (
    provider.backend
      ? `- ${provider.name} (${provider.gb} GB, rclone backend "${provider.backend}", remote name "${provider.key}")`
      : `- ${provider.name} (${provider.gb} GB, web-only for now: no official rclone backend)`
  )).join('\n');
  return [
    'Set up Cloud Pool on this Mac completely, efficiently, and for real. Do not invent state, do not print fake progress, and do not ask the person to fill in forms. Work in short steps and report each step in this chat as you finish it.',
    '',
    'What Cloud Pool is: a folder pool at ~/CloudPool with _Pool_Inbox/{Photos,Videos,Docs,Archives,Other}, synced to free cloud storage with rclone. It must stay free, local-first, and nothing goes to a service the person did not connect.',
    '',
    'Do this now:',
    '1. Check what already exists: ~/CloudPool (folders, _Scripts/sync-all.sh, config files), `which rclone`, `rclone listremotes`, and `rclone config file`. Reuse anything already there; never delete files or remotes.',
    '2. Make sure ~/CloudPool and the _Pool_Inbox category folders exist (Photos, Videos, Docs, Archives, Other), plus ~/CloudPool/Shared.',
    '3. If rclone is missing, install it (Homebrew `brew install rclone`, or the official install script). If Homebrew is missing, ask in chat before installing it.',
    '4. Create or verify ~/CloudPool/_Scripts/sync-all.sh: copies ~/CloudPool/_Pool_Inbox into every linked rclone remote at <remote>:/CloudPool, never deletes anything (use rclone copy, not sync), and prints a clear per-cloud result.',
    '5. Write ~/CloudPool/config.json describing the pool, the provider list, and the linked remotes that really exist. Keep any existing config keys.',
    '6. Check linked storage remotes. Providers Cloud Pool cares about:',
    providers,
    '   If a provider is not linked, tell me in chat the ONE thing you need: either a sign-in browser flow command to run or an API key/app password. Ask for only one thing at a time, then carry on. Do not store passwords in the config. Web-only providers can only be linked later by hand; say so plainly.',
    '7. Check the available OpenMausBot coding agents and cloud computers if the local API answers at http://127.0.0.1:8799 (GET /api/coding-agents, GET /api/computers/bots, GET /api/bots?messages=0). Report what is ready. If the person already has a cloud computer or remote agent, use it for sync or note it; never create paid resources or pretend one exists.',
    '8. Do not sync yet unless remotes are linked; when at least one remote is linked, verify the script with `bash -n` and tell me how to run the first sync.',
    '9. Finish with a short status list: what is ready, what you changed, and the exact one thing you need from me next (if anything).',
    '',
    'Environment: macOS, home ' + os.homedir() + ', pool root ' + POOL_ROOT + '. The Cloud Pool app will reflect real files on disk; keep notes in ~/CloudPool/.cache/setup-report.json if useful.'
  ].join('\n');
}

function registerCloudPool(ipcMain, safeHandler, deps = {}) {
  const OMB_API = 'http://127.0.0.1:' + (deps.ombApiPort || 8799);
  const OMB_UI = 'http://127.0.0.1:' + (deps.ombUiPort || 5199);
  const ownerToken = deps.ownerToken || '';
  const owner = (options = {}) => ({ ownerToken, timeout: 15000, ...options });

  const omb = (method, route, body) => requestJson(method, OMB_API + route, body, owner());

  ipcMain.handle('cloudpool:list', safeHandler(async (args = {}) => {
    ensurePoolDirs();
    const context = buildContext();
    const place = String(args.place || '');
    if (place === 'recents') {
      return { place, dir: '', title: 'Recent', items: await listRecents(context) };
    }
    if (place === 'favourites') {
      return { place, dir: '', title: 'Favourites', items: await listFavorites(context) };
    }
    if (place === 'trash') {
      return { place, dir: '', title: 'Trash', items: await listTrash(context) };
    }
    let dir;
    if (place === 'shared') {
      try { fs.mkdirSync(POOL_SHARED, { recursive: true }); } catch (_) {}
      dir = POOL_SHARED;
    } else if (place) {
      dir = resolvePlace(place);
    } else {
      dir = safePoolPath(args.dir, { allowRoot: true });
    }
    if (!dir) throw new Error('Missing folder');
    const title = dir === POOL_INBOX ? 'Cloud Pool'
      : dir === POOL_SHARED ? 'Shared'
        : path.basename(dir) === '' ? 'Cloud Pool' : path.basename(dir);
    return {
      place, dir, title,
      parent: dir === POOL_INBOX || dir === POOL_SHARED ? '' : path.dirname(dir),
      items: await listDirectory(dir, context),
    };
  }));

  ipcMain.handle('cloudpool:search', safeHandler(async (args = {}) => {
    ensurePoolDirs();
    const query = String(args.query || '').trim();
    if (!query) return { query, items: [] };
    const context = buildContext();
    return { query, items: await searchItems(query, context) };
  }));

  ipcMain.handle('cloudpool:mkdir', safeHandler(async (args = {}) => {
    ensurePoolDirs();
    const dir = safePoolPath(args.dir, { allowRoot: true });
    const name = path.basename(String(args.name || 'New Folder').trim() || 'New Folder');
    if (name.startsWith('.')) throw new Error('That name is not allowed');
    const target = uniquePathIn(dir, name);
    await fsp.mkdir(target);
    return { path: target, name: path.basename(target) };
  }));

  ipcMain.handle('cloudpool:rename', safeHandler(async (args = {}) => {
    ensurePoolDirs();
    const source = safePoolPath(args.path);
    if (source === POOL_INBOX || source === POOL_TRASH) throw new Error('That item cannot be renamed');
    const rawName = String(args.name || '').trim();
    if (!rawName || rawName === '.' || rawName === '..' || rawName.includes('/') || rawName.startsWith('.')) {
      throw new Error('Choose a name without slashes');
    }
    const target = path.join(path.dirname(source), rawName);
    if (target === source) return { path: source, name: rawName };
    if (!fs.existsSync(source)) throw new Error('That item no longer exists');
    if (fs.existsSync(target)) throw new Error('An item with that name already exists');
    await fsp.rename(source, target);
    const favorites = readFavorites();
    if (favorites.has(source)) {
      favorites.delete(source);
      favorites.add(target);
      writeFavorites(favorites);
    }
    const tags = readTags();
    if (tags[source]) { tags[target] = tags[source]; delete tags[source]; writeJson(cacheFile('tags.json'), tags); }
    return { path: target, name: rawName };
  }));

  ipcMain.handle('cloudpool:duplicate', safeHandler(async (args = {}) => {
    ensurePoolDirs();
    const source = safePoolPath(args.path);
    const info = await fsp.stat(source);
    const target = uniquePathIn(path.dirname(source), path.basename(source));
    if (info.isDirectory()) await fsp.cp(source, target, { recursive: true });
    else await fsp.copyFile(source, target);
    return { path: target, name: path.basename(target) };
  }));

  ipcMain.handle('cloudpool:trash', safeHandler(async (args = {}) => {
    ensurePoolDirs();
    const list = Array.isArray(args.paths) ? args.paths : [args.path];
    const index = readTrashIndex();
    const moved = [];
    for (const raw of list) {
      const source = safePoolPath(raw);
      if (source === POOL_TRASH) continue;
      if (!fs.existsSync(source)) continue;
      const name = path.basename(source);
      const target = uniquePathIn(POOL_TRASH, name);
      await fsp.rename(source, target);
      const entry = {
        id: 'trash-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7),
        name, originalPath: source, trashPath: target, at: Date.now(),
      };
      index.push(entry);
      moved.push(entry);
    }
    writeJson(cacheFile('trash.json'), index);
    return { moved: moved.length };
  }));

  ipcMain.handle('cloudpool:restore', safeHandler(async (args = {}) => {
    const ids = new Set(Array.isArray(args.ids) ? args.ids.map(String) : []);
    const index = readTrashIndex();
    const keep = [];
    let restored = 0;
    for (const entry of index) {
      if (!ids.has(String(entry.id))) { keep.push(entry); continue; }
      if (!entry.trashPath || !fs.existsSync(entry.trashPath)) continue;
      let original = entry.originalPath;
      try { original = safePoolPath(original); } catch (_) { original = path.join(POOL_INBOX, 'Other'); }
      await fsp.mkdir(path.dirname(original), { recursive: true });
      const target = uniquePathIn(path.dirname(original), path.basename(original));
      await fsp.rename(entry.trashPath, target);
      restored += 1;
    }
    writeJson(cacheFile('trash.json'), keep);
    return { restored };
  }));

  ipcMain.handle('cloudpool:empty-trash', safeHandler(async (args = {}) => {
    if (args.confirm !== true) throw new Error('Emptying Trash needs confirmation');
    ensurePoolDirs();
    const index = readTrashIndex();
    for (const entry of index) {
      if (!entry || !entry.trashPath) continue;
      try {
        const target = safePoolPath(entry.trashPath, { allowHidden: true });
        await fsp.rm(target, { recursive: true, force: true });
      } catch (_) {}
    }
    writeJson(cacheFile('trash.json'), []);
    return { emptied: index.length };
  }));

  ipcMain.handle('cloudpool:move', safeHandler(async (args = {}) => {
    ensurePoolDirs();
    if (args.place) {
      const value = String(args.place);
      if (value === 'shared') { try { fs.mkdirSync(POOL_SHARED, { recursive: true }); } catch (_) {} }
      args = { ...args, dest: value === 'shared' ? POOL_SHARED : resolvePlace(value) };
    }
    const dest = safePoolPath(args.dest, { allowRoot: true });
    const info = await fsp.stat(dest);
    if (!info.isDirectory()) throw new Error('Drop onto a folder');
    const list = Array.isArray(args.paths) ? args.paths : [args.path];
    let moved = 0;
    for (const raw of list) {
      const source = safePoolPath(raw);
      if (!fs.existsSync(source)) continue;
      if (source === dest) continue;
      if (dest === source || dest.startsWith(source + path.sep)) throw new Error('Cannot move a folder into itself');
      const target = uniquePathIn(dest, path.basename(source));
      await fsp.rename(source, target);
      moved += 1;
    }
    return { moved };
  }));

  ipcMain.handle('cloudpool:delete', safeHandler(async (args = {}) => {
    if (args.confirm !== true) throw new Error('Deleting needs confirmation');
    const list = Array.isArray(args.paths) ? args.paths : [args.path];
    let deleted = 0;
    const index = readTrashIndex();
    const remaining = [];
    const removed = new Set();
    for (const raw of list) {
      const target = safePoolPath(raw, { allowHidden: true });
      if (!target.startsWith(POOL_TRASH + path.sep)) throw new Error('Only items in Trash can be deleted');
      await fsp.rm(target, { recursive: true, force: true });
      removed.add(target);
      deleted += 1;
    }
    for (const entry of index) {
      if (entry && removed.has(entry.trashPath)) continue;
      remaining.push(entry);
    }
    writeJson(cacheFile('trash.json'), remaining);
    return { deleted };
  }));

  ipcMain.handle('cloudpool:open-path', safeHandler(async (args = {}) => {
    if (typeof deps.openPath === 'function') {
      const target = safePoolPath(args.path, { allowHidden: true });
      const error = await deps.openPath(target);
      if (error) throw new Error(error);
      return { opened: true };
    }
    throw new Error('Opening files is not available here');
  }));

  ipcMain.handle('cloudpool:favorite', safeHandler(async (args = {}) => {
    const source = safePoolPath(args.path);
    const favorites = readFavorites();
    if (args.favorite === false) favorites.delete(source);
    else favorites.add(source);
    writeFavorites(favorites);
    return { path: source, favorite: favorites.has(source) };
  }));

  ipcMain.handle('cloudpool:tags', safeHandler(async (args = {}) => {
    const source = safePoolPath(args.path);
    const tags = readTags();
    const clean = Array.from(new Set((Array.isArray(args.tags) ? args.tags : String(args.tags || '').split(','))
      .map((tag) => String(tag || '').trim().toLowerCase())
      .filter((tag) => tag && tag.length <= 32))).slice(0, 12);
    if (clean.length) tags[source] = clean;
    else delete tags[source];
    writeJson(cacheFile('tags.json'), tags);
    return { path: source, tags: clean };
  }));

  ipcMain.handle('cloudpool:preview', safeHandler(async (args = {}) => {
    ensurePoolDirs();
    const source = safePoolPath(args.path, { allowHidden: true });
    const context = buildContext();
    const info = await fsp.stat(source);
    if (info.isDirectory()) {
      const entries = await fsp.readdir(source).catch(() => []);
      return { item: makeItem(source, info, context), count: entries.filter((name) => !name.startsWith('.')).length };
    }
    const item = makeItem(source, info, context);
    const result = { item, tags: context.tags[source] || [] };
    if (context.vision[source] && context.vision[source].ok) result.vision = context.vision[source];
    const ext = item.ext;
    if (IMAGE_EXTS.has(ext) && info.size <= 8 * 1024 * 1024) {
      try {
        const buffer = await fsp.readFile(source);
        result.dataUrl = 'data:' + (IMAGE_MIME[ext] || 'application/octet-stream') + ';base64,' + buffer.toString('base64');
      } catch (_) {}
    } else if (TEXT_EXTS.has(ext) && info.size <= 200 * 1024) {
      try {
        const text = await fsp.readFile(source, 'utf8');
        result.text = text.slice(0, 60000);
        result.truncated = text.length > 60000;
      } catch (_) {}
    }
    return result;
  }));

  ipcMain.handle('cloudpool:vision-scan', safeHandler(async (args = {}) => {
    ensurePoolDirs();
    let dir;
    if (args.place === 'photos') dir = resolvePlace('Photos');
    else dir = safePoolPath(args.dir, { allowRoot: true });
    const result = await scanVision(dir, args.limit);
    return { dir, ...result };
  }));

  ipcMain.handle('cloudpool:environment', safeHandler(async () => {
    const thisMac = {
      hostname: os.hostname(),
      user: os.userInfo().username,
      platform: process.platform + ' ' + os.release(),
      cpus: os.cpus().length,
      memory: os.totalmem(),
    };
    const [computers, agents] = await Promise.all([
      omb('GET', '/api/computers/bots'),
      omb('GET', '/api/coding-agents'),
    ]);
    const bots = await omb('GET', '/api/bots?messages=0');
    const names = new Map();
    if (bots.ok && bots.json && Array.isArray(bots.json.bots)) {
      for (const bot of bots.json.bots) names.set(bot.id, bot.name);
    }
    const rows = computers.ok && computers.json && Array.isArray(computers.json.rows)
      ? computers.json.rows.map((row) => ({
        botId: row.botId, botName: names.get(row.botId) || row.botId,
        kind: row.kind, state: row.state, autoKind: row.autoKind || '', computerId: row.computerId || null,
      }))
      : [];
    const instances = agents.ok && agents.json && Array.isArray(agents.json.instances)
      ? agents.json.instances.map((instance) => ({
        instanceId: instance.instanceId, displayName: instance.displayName || instance.instanceId,
        availability: instance.availability || 'unknown', authState: instance.authState || 'unknown',
        installed: Boolean(instance.installed), enabled: instance.enabled !== false,
      }))
      : [];
    return {
      ombReady: Boolean(computers.ok || agents.ok || bots.ok),
      thisMac,
      computers: rows,
      agents: instances,
      fetchError: computers.ok || agents.ok ? '' : (computers.error || agents.error || 'OpenMausBot is not running'),
    };
  }));

  ipcMain.handle('cloudpool:setup-bot', safeHandler(async () => {
    ensurePoolDirs();
    let ready = await omb('GET', '/api/bots?messages=0');
    if (!ready.ok) {
      if (typeof deps.startStack === 'function') deps.startStack();
      const deadline = Date.now() + 150000;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        ready = await omb('GET', '/api/bots?messages=0');
        if (ready.ok) break;
      }
    }
    if (!ready.ok || !ready.json) throw new Error('OpenMausBot is not answering yet. Open ARGON and press Set up again.');

    const bots = Array.isArray(ready.json.bots) ? ready.json.bots : [];
    let bot = bots.find((entry) => entry && entry.name === 'Cloud Pool');
    let created = false;
    if (!bot) {
      const description = 'Cloud Pool setup agent. Checks this Mac, connects cloud storage with rclone, writes the pool config and reports each step in chat.';
      const response = await omb('POST', '/api/bots', {
        name: 'Cloud Pool',
        title: 'Cloud Pool setup',
        description,
        useDefaults: false,
        // computer "off" keeps the bot on its coding-agent tools (shell/files).
        // This computer's Screen control needs the full OpenMausBot desktop app.
        settings: { approvalMode: 'full', computer: 'off', cwd: POOL_ROOT },
      });
      if (!response.ok || !response.json || !response.json.bot) {
        throw new Error((response.json && response.json.error) || 'Could not create the Cloud Pool bot');
      }
      bot = response.json.bot;
      created = true;
    } else if (bot.computer === 'local') {
      await omb('PATCH', '/api/bots/' + encodeURIComponent(bot.id), { computer: 'off' });
    }
    const prompt = buildSetupPrompt();
    const sent = await omb('POST', '/api/bots/' + encodeURIComponent(bot.id) + '/messages', { text: prompt });
    if (!sent.ok) {
      throw new Error((sent.json && sent.json.error) || 'The Cloud Pool bot was created, but the setup message did not send.');
    }
    writeJson(cacheFile('setup.json'), { botId: bot.id, threadId: bot.threadId || sent.json.threadId || '', at: Date.now() });
    return { botId: bot.id, botName: bot.name, threadId: bot.threadId || (sent.json && sent.json.threadId) || '', created, sent: true, ombUrl: OMB_UI + '/' };
  }));

  ipcMain.handle('cloudpool:setup-status', safeHandler(async (args = {}) => {
    let botId = String(args.botId || '');
    if (!botId) {
      const saved = readJson(cacheFile('setup.json'), null);
      botId = saved && saved.botId ? saved.botId : '';
    }
    if (!botId) return { botId: '', busy: false, activity: 'idle', messages: [] };
    const response = await omb('GET', '/api/bots/' + encodeURIComponent(botId) + '?messages=40');
    if (!response.ok || !response.json || !response.json.bot) {
      return { botId, busy: false, unreachable: true, activity: 'idle', messages: [] };
    }
    const bot = response.json.bot;
    const messages = Array.isArray(bot.messages) ? bot.messages : [];
    const last = messages.length ? messages[messages.length - 1] : null;
    const waitingForReply = Boolean(last && last.role === 'user');
    const failure = last && last.role === 'bot' && last.kind === 'activity' && last.turnSucceeded === false && last.tool && last.tool.ok === false
      ? String(last.tool.name || '')
      : '';
    const steps = messages
      .filter((message) => message && message.role === 'bot' && message.kind === 'text' && message.text && String(message.text).trim())
      .slice(-6)
      .map((message) => ({ role: message.role, text: String(message.text), at: message.at || 0, kind: message.kind || 'text' }));
    return {
      botId,
      name: bot.name || 'Cloud Pool',
      busy: Boolean(bot.busy) || waitingForReply,
      activity: bot.activity || 'idle',
      threadId: bot.threadId || '',
      waitingForReply,
      error: failure,
      messages: steps,
    };
  }));

  ipcMain.handle('cloudpool:open-setup-chat', safeHandler(async () => {
    if (typeof deps.openExternal === 'function') {
      await deps.openExternal(OMB_UI + '/');
      return { opened: true };
    }
    return { opened: false };
  }));
}

module.exports = {
  registerCloudPool,
  buildSetupPrompt,
  safePoolPath,
  uniquePathIn,
  resolvePlace,
  kindOf,
  placeLabel,
  normalizeVision,
  POOL_ROOT,
  POOL_INBOX,
  POOL_SHARED,
  POOL_TRASH,
  PROVIDERS,
  CATEGORIES,
};
