// Static UI server for the bundled OpenMausBot (AKRA / ARGON) web app.
//
// The built single-page app lives in <OMB_DIR>/dist. This server serves it on
// 127.0.0.1:5199, forwards /api and /.well-known requests (including WebSocket
// upgrades) to the local OpenMausBot API server on 8799, and adds CORS headers.
// The CORS headers let AKRA's native widget host mount the UI in Shadow DOM on
// the board origin instead of an iframe or a separate window.
const http = require('http');
const fs = require('fs');
const net = require('net');
const path = require('path');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

let server = null;

function corsHeaders(extra) {
  return Object.assign({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Cache-Control': 'no-cache',
  }, extra || {});
}

function isApiPath(pathname) {
  return pathname === '/api'
    || pathname.startsWith('/api/')
    || pathname === '/ws'
    || pathname.startsWith('/ws/')
    || pathname.startsWith('/.well-known/openmausbot/');
}

function forwardHeaders(headers, ownerToken, apiPort) {
  const out = {};
  for (const [key, value] of Object.entries(headers || {})) {
    const lower = key.toLowerCase();
    // The API server trusts a loopback non-browser caller carrying the
    // desktop capability. Strip browser provenance and any caller-supplied
    // capability so only this proxy can assert it.
    if (lower === 'host' || lower === 'origin' || lower === 'referer' || lower === 'x-openmausbot-desktop-owner'
      || lower.startsWith('sec-fetch-') || lower.startsWith('x-forwarded-')) continue;
    out[lower] = value;
  }
  out.host = '127.0.0.1:' + apiPort;
  if (ownerToken) out['x-openmausbot-desktop-owner'] = ownerToken;
  return out;
}

function upgradeHeaderLines(rawHeaders, ownerToken, apiPort) {
  const skip = new Set(['host', 'origin', 'referer', 'x-openmausbot-desktop-owner']);
  const lines = [];
  for (let i = 0; i < rawHeaders.length; i += 2) {
    const name = rawHeaders[i];
    const lower = String(name).toLowerCase();
    if (skip.has(lower) || lower.startsWith('sec-fetch-') || lower.startsWith('x-forwarded-')) continue;
    lines.push(name + ': ' + rawHeaders[i + 1]);
  }
  lines.push('Host: 127.0.0.1:' + apiPort);
  if (ownerToken) lines.push('X-OpenMausBot-Desktop-Owner: ' + ownerToken);
  return lines;
}

function start({ root, port = 5199, apiPort = 8799, ownerToken = '', log = () => {} } = {}) {
  if (server) return server;
  const indexPath = path.join(root, 'index.html');
  if (!fs.existsSync(indexPath)) {
    throw new Error('OpenMausBot UI build is missing at ' + root);
  }
  server = http.createServer((req, res) => {
    let u;
    try { u = new URL(req.url, 'http://127.0.0.1'); } catch (_) {
      res.writeHead(400);
      res.end();
      return;
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders());
      res.end();
      return;
    }
    if (isApiPath(u.pathname)) {
      const headers = forwardHeaders(req.headers, ownerToken, apiPort);
      const preq = http.request({
        host: '127.0.0.1',
        port: apiPort,
        method: req.method,
        path: u.pathname + u.search,
        headers,
      }, (pres) => {
        const out = Object.assign({}, pres.headers, {
          'access-control-allow-origin': '*',
          'cross-origin-resource-policy': 'cross-origin',
        });
        res.writeHead(pres.statusCode || 502, out);
        pres.pipe(res);
      });
      preq.on('error', () => {
        if (!res.headersSent) res.writeHead(502, corsHeaders({ 'Content-Type': 'text/plain' }));
        res.end('OpenMausBot API is not running');
      });
      req.pipe(preq);
      return;
    }
    let rel;
    try { rel = decodeURIComponent(u.pathname); } catch (_) { rel = '/'; }
    let file = path.normalize(path.join(root, rel));
    if (!file.startsWith(root)) {
      res.writeHead(403, corsHeaders({ 'Content-Type': 'text/plain' }));
      res.end('Forbidden');
      return;
    }
    fs.stat(file, (err, stat) => {
      if (err || !stat.isFile()) {
        if (path.extname(rel)) {
          res.writeHead(404, corsHeaders({ 'Content-Type': 'text/plain' }));
          res.end('Not found');
          return;
        }
        file = indexPath;
      }
      fs.readFile(file, (readErr, data) => {
        if (readErr) {
          res.writeHead(404, corsHeaders({ 'Content-Type': 'text/plain' }));
          res.end('Not found');
          return;
        }
        res.writeHead(200, corsHeaders({
          'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        }));
        res.end(data);
      });
    });
  });
  server.on('upgrade', (req, socket, head) => {
    let u;
    try { u = new URL(req.url, 'http://127.0.0.1'); } catch (_) { try { socket.destroy(); } catch (_) {} return; }
    if (!isApiPath(u.pathname)) { try { socket.destroy(); } catch (_) {} return; }
    const upstream = net.connect(apiPort, '127.0.0.1', () => {
      let raw = req.method + ' ' + req.url + ' HTTP/1.1\r\n';
      raw += upgradeHeaderLines(req.rawHeaders, ownerToken, apiPort).join('\r\n') + '\r\n\r\n';
      upstream.write(raw);
      if (head && head.length) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    upstream.on('error', () => { try { socket.destroy(); } catch (_) {} });
    socket.on('error', () => { try { upstream.destroy(); } catch (_) {} });
  });
  server.on('error', (err) => {
    log('server error:', err && err.message);
    server = null;
  });
  server.listen(port, '127.0.0.1', () => log('on 127.0.0.1:' + port));
  return server;
}

function stop() {
  if (!server) return;
  try { server.close(); } catch (_) {}
  server = null;
}

module.exports = { start, stop };
