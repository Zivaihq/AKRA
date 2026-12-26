// Verifies that the vendored upstream UIs mount natively in AKRA's Shadow DOM
// widget host: no iframe, no webview, scripts run, and the UI renders.
// Usage: node scripts/verify-vendored-ui.cjs
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 54323;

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

function serveStatic(root, port) {
  const server = http.createServer((req, res) => {
    let rel = '/';
    try { rel = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); } catch (_) {}
    let file = path.normalize(path.join(root, rel));
    if (!file.startsWith(root)) file = path.join(root, 'index.html');
    fs.stat(file, (err, stat) => {
      if (err || !stat.isFile()) {
        if (path.extname(rel)) {
          res.writeHead(404, { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*' });
          res.end('not found');
          return;
        }
        file = path.join(root, 'index.html');
      }
      fs.readFile(file, (readErr, data) => {
        if (readErr) {
          res.writeHead(404, { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*' });
          res.end('not found');
          return;
        }
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
          'Access-Control-Allow-Origin': '*',
          'Cross-Origin-Resource-Policy': 'cross-origin',
          'Cache-Control': 'no-cache',
        });
        res.end(data);
      });
    });
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

const apps = [
  { id: 'comfyui', label: 'ComfyUI frontend', root: path.join(ROOT, 'vendor/comfyui_frontend/dist'), port: 18189 },
  { id: 'openwhispr', label: 'OpenWhispr client', root: path.join(ROOT, 'vendor/openwhispr/client'), port: 18188 },
  { id: 'voicebox', label: 'voicebox web', root: path.join(ROOT, 'vendor/voicebox/web/dist'), port: 18187 },
  { id: 'openmausbot', label: 'OpenMausBot UI', root: path.join(ROOT, 'vendor/openmausbot/dist'), port: 18186 },
  { id: 'freellmapi', label: 'FreeLLMAPI client', root: path.join(ROOT, 'vendor/freellmapi/client'), port: 18185 },
  { id: 'wallet', label: 'e-wallet app', root: path.join(ROOT, 'vendor/e-wallet/frontend/build'), port: 18184 },
];

async function main() {
  const shells = [];
  const e2e = spawn(process.execPath, ['scripts/e2e-server.cjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  shells.push(e2e);
  await new Promise((r) => setTimeout(r, 1200));

  for (const app of apps) shells.push(await serveStatic(app.root, app.port));

  const { chromium } = require(path.join(ROOT, 'node_modules/playwright-core'));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.goto(`http://127.0.0.1:${PORT}/renderer/index.html?tbport=${PORT}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.NF && window.NF.NativeWidgetHost, null, { timeout: 30000 });
  await page.waitForTimeout(1500);

  const results = [];
  for (const app of apps) {
    const url = `http://127.0.0.1:${app.port}/`;
    const result = await page.evaluate(async ({ url, id }) => {
      const host = document.createElement('div');
      host.id = 'verify-' + id;
      host.style.cssText = 'position:fixed;left:0;top:0;width:900px;height:640px;z-index:9999';
      document.body.appendChild(host);
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        const html = await res.text();
        await window.NF.NativeWidgetHost.mountHtml(host, html, {
          baseUrl: url,
          widgetId: id,
          widgetName: id,
          fill: true,
        });
        await new Promise((r) => setTimeout(r, 3500));
        const shadow = host.shadowRoot || host;
        const iframes = shadow.querySelectorAll('iframe, webview').length;
        const bodyText = (shadow.textContent || '').replace(/\s+/g, ' ').trim();
        const canvas = shadow.querySelectorAll('canvas').length;
        host.remove();
        return { ok: true, iframes, textLength: bodyText.length, sample: bodyText.slice(0, 80), canvas };
      } catch (err) {
        try { host.remove(); } catch (_) {}
        return { ok: false, error: String((err && err.message) || err) };
      }
    }, { url, id: app.id });
    results.push({ app: app.label, url, ...result });
  }

  console.log(JSON.stringify({ results, pageErrors: errors.slice(0, 10) }, null, 2));
  await browser.close();
  shells.forEach((s) => { try { s.close(); } catch (_) {} try { s.kill(); } catch (_) {} });
}

main().then(() => process.exit(0)).catch((err) => {
  console.error(err);
  process.exit(1);
});
