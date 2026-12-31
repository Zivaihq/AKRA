// services/freellmapi.js
// Embedded FreeLLMAPI router. The upstream MIT server bundle and dashboard are
// vendored under vendor/freellmapi; AKRA starts the server in-process on
// loopback at launch, with no window, tray item, or separate install. The
// dashboard iframe signs in automatically through the server's loopback
// desktop-session endpoint (FREEAPI_DESKTOP=1 is set by the upstream host).

const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const DEFAULT_PORT = 31415;
const EMBED_PORT_LAST = 31464;
const FREELLMAPI_VERSION = '0.16.74';

let config = null;
let serverHandle = null;
let embedServer = null;
let startPromise = null;
let state = {
  running: false,
  starting: false,
  port: 0,
  endpoint: '',
  embedEndpoint: '',
  error: '',
};

// FreeLLMAPI refuses to be framed (X-Frame-Options: SAMEORIGIN and CSP
// frame-ancestors 'self'). The native WKWebView does not run Electron's
// onHeadersReceived filter, so AKRA cannot strip those headers from the
// upstream response. The dashboard is therefore framed through a tiny loopback
// reverse proxy on the same port range: it forwards everything to the real
// server, drops the framing refusal, and marks responses safe to embed in
// AKRA's cross-origin-isolated board. The API itself stays on 127.0.0.1:31415,
// so existing Claude Code and OpenAI-compatible clients do not change.
function stripFrameHeaders(headers) {
  const out = {};
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (lower === 'x-frame-options' ||
        lower === 'cross-origin-resource-policy' ||
        lower === 'cross-origin-opener-policy' ||
        lower === 'cross-origin-embedder-policy') {
      continue;
    }
    if (lower === 'content-security-policy') {
      const scrub = (entry) => String(entry)
        .split(';')
        .map((part) => part.trim())
        .filter((part) => part && !/^frame-ancestors\b/i.test(part))
        .join('; ');
      out[key] = Array.isArray(value) ? value.map(scrub).filter(Boolean) : scrub(value);
      const stripped = out[key];
      if (!stripped || (Array.isArray(stripped) && !stripped.length)) delete out[key];
      continue;
    }
    out[key] = value;
  }
  // AKRA's board runs cross-origin isolated (COEP require-corp). WebKit will
  // not load a framed document's scripts or styles under that parent unless
  // the frame itself is cross-origin isolated too and every response it
  // fetches allows cross-origin embedding. Keep the dashboard's own COEP and
  // CORP so it loads inside both the board's Shadow DOM and a normal page.
  out['Cross-Origin-Resource-Policy'] = 'cross-origin';
  out['Cross-Origin-Embedder-Policy'] = 'require-corp';
  out['Cross-Origin-Opener-Policy'] = 'same-origin';
  return out;
}

function startEmbedProxy(upstreamPort) {
  const forwardHeaders = (req) => {
    const headers = { ...req.headers, host: '127.0.0.1:' + upstreamPort };
    return headers;
  };
  const server = http.createServer((req, res) => {
    if (process.env.AKRA_DEBUG_FREELLMAPI) {
      console.log('[freellmapi] embed ' + req.method + ' ' + req.url + ' from ' + (req.headers.origin || req.headers.referer || 'direct'));
    }
    const upstream = http.request({
      host: '127.0.0.1',
      port: upstreamPort,
      method: req.method,
      path: req.url,
      headers: forwardHeaders(req),
    }, (upRes) => {
      res.writeHead(upRes.statusCode || 502, stripFrameHeaders(upRes.headers));
      upRes.pipe(res);
    });
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('FreeLLMAPI is not reachable');
    });
    req.pipe(upstream);
  });
  server.on('upgrade', (req, socket, head) => {
    const upstream = net.connect(upstreamPort, '127.0.0.1', () => {
      const lines = [req.method + ' ' + req.url + ' HTTP/1.1'];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const name = req.rawHeaders[i];
        if (name.toLowerCase() === 'host') continue;
        lines.push(name + ': ' + req.rawHeaders[i + 1]);
      }
      lines.push('Host: 127.0.0.1:' + upstreamPort);
      upstream.write(lines.join('\r\n') + '\r\n\r\n');
      if (head && head.length) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
  });

  const tryListen = (port, lastPort) => new Promise((resolve, reject) => {
    const onError = (error) => {
      server.removeListener('listening', onListening);
      if (error && error.code === 'EADDRINUSE' && port < lastPort) {
        tryListen(port + 1, lastPort).then(resolve, reject);
        return;
      }
      if (error && error.code === 'EADDRINUSE' && port >= lastPort) {
        // Every port in the embedded range is busy; the OS can pick any free
        // loopback port for the dashboard proxy.
        tryListen(0, 0).then(resolve, reject);
        return;
      }
      reject(error);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve(server);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });

  const first = upstreamPort >= DEFAULT_PORT && upstreamPort < EMBED_PORT_LAST ? upstreamPort + 1 : DEFAULT_PORT;
  return tryListen(first, EMBED_PORT_LAST);
}

function stopEmbedProxy() {
  const server = embedServer;
  embedServer = null;
  if (!server) return;
  try { server.close(); } catch (_) {}
  try {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
  } catch (_) {}
}

// The standalone FreeLLMAPI desktop app keeps its database and encryption key
// under <appData>/FreeLLMAPI. When that install exists, AKRA's embedded engine
// uses the same files in place so every provider key, routing profile, setting
// and usage history is shared live between both apps (and survives AKRA
// reinstalls). A fresh AKRA-only directory is used when there is no desktop app.
function legacyDataDir(options) {
  if (options.databaseDir) return options.databaseDir;
  const appData = options.appDataDir || path.join(os.homedir(), 'Library', 'Application Support');
  const legacy = path.join(appData, 'FreeLLMAPI');
  return fs.existsSync(path.join(legacy, 'freeapi.db')) ? legacy : '';
}

function resolvePaths(options) {
  const appPath = options.appPath;
  const isPackaged = Boolean(options.isPackaged);
  const unpackedApp = isPackaged && /app\.asar$/.test(appPath) ? appPath + '.unpacked' : appPath;
  const ownDataDir = path.join(options.userDataDir, 'freellmapi');
  const legacy = legacyDataDir(options);
  return {
    serverPath: path.join(unpackedApp, 'vendor', 'freellmapi', 'server.mjs'),
    clientDist: isPackaged
      ? path.join(options.resourcesPath, 'freellmapi-client')
      : path.join(appPath, 'vendor', 'freellmapi', 'client'),
    dataDir: legacy || ownDataDir,
    ownDataDir,
    legacy: Boolean(legacy),
    preferredPort: options.preferredPort || DEFAULT_PORT,
  };
}

// One-time safety copy of the desktop app's database before the embedded
// (newer) server runs its migrations against the shared files.
function backupLegacyData() {
  if (!config || !config.legacy) return;
  const backupDir = path.join(config.ownDataDir, 'legacy-backup');
  if (fs.existsSync(path.join(backupDir, 'freeapi.db'))) return;
  try {
    fs.mkdirSync(backupDir, { recursive: true });
    for (const name of ['freeapi.db', 'freeapi.db-wal', 'freeapi.db-shm', '.encryption-key']) {
      const from = path.join(config.dataDir, name);
      if (!fs.existsSync(from)) continue;
      const to = path.join(backupDir, name);
      fs.copyFileSync(from, to);
      try { fs.chmodSync(to, 0o600); } catch (_) {}
    }
    console.log('[freellmapi] backed up existing FreeLLMAPI data to ' + backupDir);
  } catch (error) {
    console.warn('[freellmapi] could not back up existing FreeLLMAPI data: ' + (error && error.message));
  }
}

function init(options) {
  config = resolvePaths(options || {});
  return snapshot();
}

function snapshot() {
  return {
    running: state.running,
    starting: state.starting,
    port: state.port,
    endpoint: state.endpoint,
    embedEndpoint: state.embedEndpoint,
    error: state.error,
    dataDir: config ? config.dataDir : '',
    syncedWithDesktopApp: Boolean(config && config.legacy),
  };
}

async function start() {
  if (state.running && serverHandle) return snapshot();
  if (startPromise) return startPromise;
  if (!config) {
    state = { ...state, error: 'FreeLLMAPI is not configured' };
    return snapshot();
  }

  state = { ...state, starting: true, error: '' };
  // A start that runs after a stop may still hold the previous embed server.
  stopEmbedProxy();
  startPromise = (async () => {
    try {
      if (!fs.existsSync(config.serverPath)) {
        throw new Error('Embedded engine is missing: ' + config.serverPath);
      }
      if (!fs.existsSync(path.join(config.clientDist, 'index.html'))) {
        throw new Error('Embedded dashboard is missing: ' + config.clientDist);
      }
      fs.mkdirSync(config.dataDir, { recursive: true });
      fs.mkdirSync(config.ownDataDir, { recursive: true });
      backupLegacyData();

      // The dashboard shows this as the running version; keep it on the
      // vendored upstream version rather than AKRA's own version.
      if (!process.env.FREEAPI_VERSION) process.env.FREEAPI_VERSION = FREELLMAPI_VERSION;

      // AKRA loads its own .env (which may set NODE_ENV=development) into the
      // process. The vendored server's initDb() exits in development unless the
      // database was pre-migrated by its own CLI, its crypto refuses to
      // auto-generate a key when NODE_ENV is production, and its bundle would
      // otherwise read AKRA's .env from two directories above vendor/freellmapi.
      // Use a neutral env (as the upstream desktop app does with none set) so
      // migrations run on first boot and a 0600 key file is created next to
      // the database, and point dotenv at a file that is not there.
      process.env.NODE_ENV = 'desktop';
      process.env.FREEAPI_ENV_PATH = path.join(config.dataDir, '.env');

      const engine = await import(pathToFileURL(config.serverPath).href);
      const handle = await engine.startServer({
        dbPath: path.join(config.dataDir, 'freeapi.db'),
        clientDist: config.clientDist,
        host: '127.0.0.1',
        preferredPort: config.preferredPort,
      });
      serverHandle = handle;
      embedServer = await startEmbedProxy(handle.port);
      const embedPort = embedServer.address().port;
      state = {
        running: true,
        starting: false,
        port: handle.port,
        endpoint: 'http://127.0.0.1:' + handle.port,
        embedEndpoint: 'http://127.0.0.1:' + embedPort,
        error: '',
      };
      console.log('[freellmapi] embedded engine running at ' + state.endpoint + ' (dashboard ' + state.embedEndpoint + ')');
    } catch (error) {
      stopEmbedProxy();
      try { if (serverHandle && serverHandle.server) serverHandle.server.close(); } catch (_) {}
      serverHandle = null;
      state = {
        running: false,
        starting: false,
        port: 0,
        endpoint: '',
        embedEndpoint: '',
        error: String((error && error.message) || error || 'Could not start FreeLLMAPI'),
      };
      console.warn('[freellmapi] embedded engine failed to start: ' + state.error);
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
  const handle = serverHandle;
  serverHandle = null;
  stopEmbedProxy();
  state = { ...state, running: false, starting: false, embedEndpoint: '' };
  if (handle && handle.server) {
    try { handle.server.close(); } catch (_) {}
  }
}

module.exports = {
  DEFAULT_PORT,
  FREELLMAPI_VERSION,
  init,
  start,
  status,
  restart,
  stop,
  snapshot,
};
