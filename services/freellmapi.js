// services/freellmapi.js
// Embedded FreeLLMAPI router. The upstream MIT server bundle and dashboard are
// vendored under vendor/freellmapi; AKRA starts the server in-process on
// loopback at launch, with no window, tray item, or separate install. The
// dashboard iframe signs in automatically through the server's loopback
// desktop-session endpoint (FREEAPI_DESKTOP=1 is set by the upstream host).

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const DEFAULT_PORT = 31415;
const FREELLMAPI_VERSION = '0.16.74';

let config = null;
let serverHandle = null;
let startPromise = null;
let state = {
  running: false,
  starting: false,
  port: 0,
  endpoint: '',
  error: '',
};

function resolvePaths(options) {
  const appPath = options.appPath;
  const isPackaged = Boolean(options.isPackaged);
  const unpackedApp = isPackaged && /app\.asar$/.test(appPath) ? appPath + '.unpacked' : appPath;
  return {
    serverPath: path.join(unpackedApp, 'vendor', 'freellmapi', 'server.mjs'),
    clientDist: isPackaged
      ? path.join(options.resourcesPath, 'freellmapi-client')
      : path.join(appPath, 'vendor', 'freellmapi', 'client'),
    dataDir: path.join(options.userDataDir, 'freellmapi'),
    preferredPort: options.preferredPort || DEFAULT_PORT,
  };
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
    error: state.error,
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
  startPromise = (async () => {
    try {
      if (!fs.existsSync(config.serverPath)) {
        throw new Error('Embedded engine is missing: ' + config.serverPath);
      }
      if (!fs.existsSync(path.join(config.clientDist, 'index.html'))) {
        throw new Error('Embedded dashboard is missing: ' + config.clientDist);
      }
      fs.mkdirSync(config.dataDir, { recursive: true });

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
      state = {
        running: true,
        starting: false,
        port: handle.port,
        endpoint: 'http://127.0.0.1:' + handle.port,
        error: '',
      };
      console.log('[freellmapi] embedded engine running at ' + state.endpoint);
    } catch (error) {
      serverHandle = null;
      state = {
        running: false,
        starting: false,
        port: 0,
        endpoint: '',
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
  state = { ...state, running: false, starting: false };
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
