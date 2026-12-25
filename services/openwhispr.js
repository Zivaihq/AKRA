// services/openwhispr.js
// Embedded OpenWhispr Control Panel. The upstream MIT renderer is vendored
// under vendor/openwhispr/client; AKRA serves it in-process on loopback so the
// ARGON sidebar can show OpenWhispr in an iframe, the same way FreeLLMAPI is
// embedded. A small browser shim supplies the Electron preload surface the
// panel expects (local notes/folders/spaces stored in localStorage), so no
// separate app, native process, or account is needed.

const fs = require('fs');
const http = require('http');
const path = require('path');

const DEFAULT_PORT = 5184;
const PORT_SCAN = 16;
const OPENWHISPR_VERSION = '1.12.7';
const SHIM_PATH = '/__openwhispr_shim.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

let config = null;
let serverHandle = null;
let startPromise = null;
let shimSource = '';
let state = {
  running: false,
  starting: false,
  port: 0,
  url: '',
  error: '',
};

function resolvePaths(options) {
  const appPath = options.appPath;
  const isPackaged = Boolean(options.isPackaged);
  const sourceRoot = isPackaged
    ? path.join(options.resourcesPath || '', 'vendor', 'openwhispr')
    : path.join(appPath, 'vendor', 'openwhispr');
  return {
    clientDir: path.join(sourceRoot, 'client'),
    shimPath: path.join(sourceRoot, 'shim.js'),
    preferredPort: options.preferredPort || DEFAULT_PORT,
  };
}

function init(options) {
  config = resolvePaths(options || {});
  shimSource = '';
  return snapshot();
}

function snapshot() {
  return {
    id: 'openwhispr',
    name: 'Zivai',
    version: OPENWHISPR_VERSION,
    installed: true,
    installing: false,
    installStep: '',
    installProgress: 100,
    running: state.running,
    healthy: state.running,
    starting: state.starting,
    port: state.port,
    url: state.url,
    error: state.error,
  };
}

function send(res, status, headers, body) {
  res.writeHead(status, headers);
  if (body && body.length) res.end(body);
  else res.end();
}

function baseHeaders(extra) {
  return {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    // The board mounts this client natively, so its assets are fetched from
    // the board's origin.
    'Access-Control-Allow-Origin': '*',
    ...extra,
  };
}

function createRequestHandler() {
  return (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return send(res, 405, baseHeaders({ Allow: 'GET, HEAD' }), 'Method Not Allowed');
    }
    let url;
    try {
      url = new URL(req.url || '/', 'http://127.0.0.1');
    } catch (_) {
      return send(res, 400, baseHeaders(), 'Bad Request');
    }
    const pathname = url.pathname;

    if (pathname === '/health' || pathname === '/api/health') {
      return send(res, 200, baseHeaders({ 'Content-Type': 'application/json; charset=utf-8' }), '{"ok":true}');
    }

    if (pathname === SHIM_PATH) {
      return send(res, 200, baseHeaders({ 'Content-Type': 'text/javascript; charset=utf-8' }), shimSource);
    }

    // The vendored renderer picks its Control Panel route from ?panel=true.
    // Root visits are redirected there so the iframe (and manual visits) never
    // land on the dictation-panel route.
    if ((pathname === '/' || pathname === '/index.html') && url.searchParams.get('panel') !== 'true') {
      return send(res, 302, baseHeaders({ Location: '/?panel=true' }));
    }

    let decoded;
    try {
      decoded = decodeURIComponent(pathname);
    } catch (_) {
      return send(res, 400, baseHeaders(), 'Bad Request');
    }
    if (decoded.includes('\0')) return send(res, 400, baseHeaders(), 'Bad Request');
    const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
    const filePath = path.resolve(config.clientDir, relative);
    const root = path.resolve(config.clientDir);
    if (filePath !== root && !filePath.startsWith(root + path.sep)) {
      return send(res, 403, baseHeaders(), 'Forbidden');
    }

    let stat;
    try {
      stat = fs.statSync(filePath);
    } catch (_) {
      return send(res, 404, baseHeaders(), 'Not Found');
    }
    if (!stat.isFile()) return send(res, 404, baseHeaders(), 'Not Found');

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    let body;
    try {
      body = fs.readFileSync(filePath);
    } catch (_) {
      return send(res, 500, baseHeaders(), 'Internal Server Error');
    }

    if (relative === 'index.html') {
      const html = body.toString('utf8');
      const tag = '<script src="' + SHIM_PATH + '"></script>';
      const injected = /<head(\s[^>]*)?>/i.test(html)
        ? html.replace(/<head(\s[^>]*)?>/i, (match) => match + '\n    ' + tag)
        : tag + '\n' + html;
      body = Buffer.from(injected, 'utf8');
    }

    const headers = baseHeaders({ 'Content-Type': contentType, 'Content-Length': body.length });
    if (req.method === 'HEAD') return send(res, 200, headers);
    return send(res, 200, headers, body);
  };
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (error) => {
      server.removeListener('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve(port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

async function bindServer(server, preferredPort) {
  let lastError = null;
  for (let offset = 0; offset < PORT_SCAN; offset += 1) {
    const port = preferredPort + offset;
    try {
      return await listen(server, port);
    } catch (error) {
      lastError = error;
      if (!error || error.code !== 'EADDRINUSE') throw error;
    }
  }
  throw lastError || new Error('No free loopback port for OpenWhispr');
}

async function start() {
  if (state.running && serverHandle) return snapshot();
  if (startPromise) return startPromise;
  if (!config) {
    state = { ...state, error: 'OpenWhispr is not configured' };
    return snapshot();
  }

  state = { ...state, starting: true, error: '' };
  startPromise = (async () => {
    try {
      if (!fs.existsSync(path.join(config.clientDir, 'index.html'))) {
        throw new Error('Embedded OpenWhispr client is missing: ' + config.clientDir);
      }
      if (!shimSource) {
        if (!fs.existsSync(config.shimPath)) {
          throw new Error('Embedded OpenWhispr shim is missing: ' + config.shimPath);
        }
        shimSource = fs.readFileSync(config.shimPath, 'utf8');
      }
      const server = http.createServer(createRequestHandler());
      const port = await bindServer(server, config.preferredPort);
      serverHandle = server;
      state = {
        running: true,
        starting: false,
        port,
        url: 'http://127.0.0.1:' + port,
        error: '',
      };
      console.log('[openwhispr] embedded Control Panel running at ' + state.url);
    } catch (error) {
      serverHandle = null;
      state = {
        running: false,
        starting: false,
        port: 0,
        url: '',
        error: String((error && error.message) || error || 'Could not start OpenWhispr'),
      };
      console.warn('[openwhispr] embedded Control Panel failed to start: ' + state.error);
    } finally {
      startPromise = null;
    }
    return snapshot();
  })();

  return startPromise;
}

async function status() {
  if (startPromise) return startPromise;
  return snapshot();
}

async function restart() {
  if (state.running && serverHandle) return snapshot();
  return start();
}

function stop() {
  const server = serverHandle;
  serverHandle = null;
  startPromise = null;
  state = { ...state, running: false, starting: false };
  if (server) {
    try { server.close(); } catch (_) {}
  }
}

module.exports = {
  DEFAULT_PORT,
  OPENWHISPR_VERSION,
  SHIM_PATH,
  init,
  start,
  status,
  restart,
  stop,
  snapshot,
};
