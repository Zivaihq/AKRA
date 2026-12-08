// services/orbit-store.js
// Main-process backend for the Orbit panel.
//
// Orbit files live in <userData>/orbit and are served to the board at /orbit.
// Content is addressed by SHA-256, so importing the same file twice reuses the
// stored copy instead of filling the disk with duplicates.

const crypto = require('crypto');
const fsp = require('fs/promises');
const path = require('path');
const http = require('http');
const https = require('https');
const { URL } = require('url');

const MAX_FILE_BYTES = 1024 * 1024 * 1024; // 1 GiB per file
const MAX_BUFFER_BYTES = 256 * 1024 * 1024; // per renderer-supplied payload
const MAX_META_BYTES = 2 * 1024 * 1024;
const META_TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;

const KIND_BY_EXT = {
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
  avif: 'image',
  svg: 'image',
  bmp: 'image',
  heic: 'image',
  tif: 'image',
  tiff: 'image',
  mp4: 'video',
  mov: 'video',
  m4v: 'video',
  webm: 'video',
  mkv: 'video',
  avi: 'video',
  mp3: 'audio',
  wav: 'audio',
  m4a: 'audio',
  aac: 'audio',
  flac: 'audio',
  ogg: 'audio',
  opus: 'audio',
  pdf: 'pdf',
  txt: 'text',
  md: 'text',
  markdown: 'text',
  rtf: 'text',
  csv: 'text',
  json: 'text',
  log: 'text',
};

const MIME_BY_EXT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  heic: 'image/heic',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  m4v: 'video/x-m4v',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  opus: 'audio/opus',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  rtf: 'application/rtf',
  csv: 'text/csv',
  json: 'application/json',
  log: 'text/plain',
};

function extOf(name) {
  const base = String(name || '').split(/[\\/]/).pop() || '';
  const index = base.lastIndexOf('.');
  return index > 0 ? base.slice(index + 1).toLowerCase() : '';
}

function classifyExt(ext) {
  return KIND_BY_EXT[String(ext || '').toLowerCase()] || 'file';
}

// Keep the original name readable while making it safe on disk.
function safeName(name) {
  const base = String(name || 'file').split(/[\\/]/).pop() || 'file';
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80);
  return cleaned || 'file';
}

function hashBuffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

// True only for paths strictly inside dir (prefix checks alone would let
// "/orbit-evil" through).
function isInside(dir, target) {
  if (typeof target !== 'string' || !target) return false;
  const base = path.resolve(dir);
  const resolved = path.resolve(target);
  return resolved !== base && resolved.startsWith(base + path.sep);
}

function decodeEntities(value) {
  return String(value)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_match, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function collapse(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

// Pull <title>, og:* and twitter:* out of an HTML document.
function parseLinkMeta(html, baseUrl = '') {
  const source = String(html || '');
  const metas = new Map();
  const metaTags = source.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metaTags) {
    const attrs = {};
    const attrRe = /([a-zA-Z][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>/]+))/g;
    let match = attrRe.exec(tag);
    while (match) {
      attrs[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? '';
      match = attrRe.exec(tag);
    }
    const key = (attrs.property || attrs.name || '').toLowerCase();
    if (key && attrs.content) metas.set(key, attrs.content);
  }

  const pick = (...keys) => {
    for (const key of keys) {
      const value = metas.get(key);
      if (value) return value;
    }
    return '';
  };

  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(source);
  const rawTitle = pick('og:title', 'twitter:title') || (titleTag ? titleTag[1] : '');
  const title = collapse(decodeEntities(rawTitle)).slice(0, 300);
  const description = collapse(decodeEntities(pick('og:description', 'twitter:description', 'description'))).slice(0, 600);

  let image = decodeEntities(pick('og:image', 'og:image:url', 'twitter:image', 'twitter:image:src'));
  if (image) {
    try {
      image = new URL(image, baseUrl || undefined).toString();
    } catch (_) {
      image = '';
    }
    if (image && !/^https?:\/\//i.test(image)) image = '';
  }

  if (!title && !description && !image) return null;
  return { title, description, image };
}

function isBlockedHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (host.includes(':')) return true; // IPv6 literal: not worth the SSRF edge cases
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (match) {
    const [a, b] = [Number(match[1]), Number(match[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

function fetchHtml(target, redirects = 0) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL(target);
    } catch (_) {
      resolve(null);
      return;
    }
    if (!/^https?:$/.test(parsed.protocol) || isBlockedHost(parsed.hostname)) {
      resolve(null);
      return;
    }

    const lib = parsed.protocol === 'https:' ? https : http;
    const request = lib.get(
      parsed,
      {
        headers: {
          'user-agent': 'AKRA-Orbit/1.0 (+https://github.com/Zivaihq/AKRA)',
          accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
        },
      },
      (response) => {
        const status = response.statusCode || 0;
        if (status >= 300 && status < 400 && response.headers.location && redirects < MAX_REDIRECTS) {
          response.resume();
          let next;
          try {
            next = new URL(response.headers.location, parsed).toString();
          } catch (_) {
            resolve(null);
            return;
          }
          resolve(fetchHtml(next, redirects + 1));
          return;
        }
        if (status < 200 || status >= 300) {
          response.resume();
          resolve(null);
          return;
        }

        const chunks = [];
        let received = 0;
        let settled = false;
        const finish = (value) => {
          if (settled) return;
          settled = true;
          resolve(value);
        };

        response.on('data', (chunk) => {
          received += chunk.length;
          if (received > MAX_META_BYTES) {
            response.destroy();
            finish(null);
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => finish(Buffer.concat(chunks).toString('utf8')));
        response.on('error', () => finish(null));
      },
    );

    request.setTimeout(META_TIMEOUT_MS, () => {
      request.destroy();
      resolve(null);
    });
    request.on('error', () => resolve(null));
  });
}

function createOrbitStore({ app, dialog, shell, clipboard }) {
  const orbitDir = () => path.join(app.getPath('userData'), 'orbit');

  async function ensureDir() {
    await fsp.mkdir(orbitDir(), { recursive: true });
  }

  async function saveBuffer(name, buffer) {
    if (!buffer || !buffer.length) return null;
    if (buffer.length > MAX_FILE_BYTES) throw new Error('That file is too large for Orbit');

    await ensureDir();
    const hash = hashBuffer(buffer);
    const safe = safeName(name);
    const storedPath = path.join(orbitDir(), hash.slice(0, 16) + '-' + safe);

    let stored = false;
    try {
      const stat = await fsp.stat(storedPath);
      stored = stat.isFile() && stat.size === buffer.length;
    } catch (_) {
      stored = false;
    }
    if (!stored) await fsp.writeFile(storedPath, buffer);

    const ext = extOf(safe);
    return {
      id: hash.slice(0, 16),
      kind: classifyExt(ext),
      name: safe,
      ext,
      stored: storedPath,
      url: 'file://' + storedPath,
      size: buffer.length,
      mime: MIME_BY_EXT[ext] || 'application/octet-stream',
      hash,
    };
  }

  async function importPaths(paths) {
    const list = Array.isArray(paths) ? paths.filter((item) => typeof item === 'string') : [];
    const records = [];
    for (const filePath of list) {
      try {
        const stat = await fsp.stat(filePath);
        if (!stat.isFile() || stat.size > MAX_FILE_BYTES) continue;
        const buffer = await fsp.readFile(filePath);
        const record = await saveBuffer(path.basename(filePath), buffer);
        if (record) records.push(record);
      } catch (_) {
        // Unreadable or vanished file: skip it, keep importing the rest.
      }
    }
    return records;
  }

  async function importBuffers(items) {
    const list = Array.isArray(items) ? items : [];
    const records = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      try {
        const buffer = Buffer.from(String(item.data || ''), 'base64');
        if (!buffer.length || buffer.length > MAX_BUFFER_BYTES) continue;
        const name = item.name || 'file' + (item.ext ? '.' + item.ext : '');
        const record = await saveBuffer(name, buffer);
        if (record) records.push(record);
      } catch (_) {}
    }
    return records;
  }

  async function captureClipboardImage() {
    let image;
    try {
      // Electron 45 hands back a Promise here; older builds return the image.
      const read = clipboard.readImage();
      image = read && typeof read.then === 'function' ? await read : read;
    } catch (_) {
      return { error: 'unsupported' };
    }
    if (!image || image.isEmpty()) return null;
    let buffer;
    try {
      buffer = image.toPNG();
    } catch (_) {
      return { error: 'unsupported' };
    }
    if (!buffer || !buffer.length) return { error: 'unsupported' };
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    return saveBuffer('clipboard-' + stamp + '.png', buffer);
  }

  async function pickFiles(parentWindow) {
    const options = {
      title: 'Add to Orbit',
      properties: ['openFile', 'multiSelections'],
    };
    const result = parentWindow
      ? await dialog.showOpenDialog(parentWindow, options)
      : await dialog.showOpenDialog(options);
    if (!result || result.canceled) return [];
    return result.filePaths || [];
  }

  async function openFile(target) {
    if (typeof target !== 'string' || !target) return false;
    try {
      await fsp.access(target);
    } catch (_) {
      return false;
    }
    try {
      const error = await shell.openPath(target);
      return !error;
    } catch (_) {
      return false;
    }
  }

  async function revealFile(target) {
    if (typeof target !== 'string' || !target) return false;
    try {
      await fsp.access(target);
    } catch (_) {
      return false;
    }
    shell.showItemInFolder(target);
    return true;
  }

  async function removeFile(target) {
    if (!isInside(orbitDir(), target)) return false;
    try {
      await fsp.unlink(target);
      return true;
    } catch (_) {
      return false;
    }
  }

  async function fetchLinkMeta(target) {
    if (typeof target !== 'string' || !/^https?:\/\//i.test(target)) return null;
    const html = await fetchHtml(target);
    if (!html) return null;
    return parseLinkMeta(html, target);
  }

  return {
    orbitDir,
    saveBuffer,
    importPaths,
    importBuffers,
    captureClipboardImage,
    pickFiles,
    openFile,
    revealFile,
    removeFile,
    fetchLinkMeta,
  };
}

module.exports = {
  createOrbitStore,
  classifyExt,
  safeName,
  extOf,
  hashBuffer,
  isInside,
  parseLinkMeta,
  isBlockedHost,
  MAX_FILE_BYTES,
  MAX_BUFFER_BYTES,
};
