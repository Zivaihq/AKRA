// tests/unit/openwhispr-service.test.js

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createRequire } from 'module';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const openwhispr = require('../../services/openwhispr.js');

// tests/setup.js stubs global.fetch for UI tests; talk to the loopback server
// with Node's http client instead.
function request(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        resolve({
          status: res.statusCode,
          headers: res.headers,
          text: async () => body,
          json: async () => JSON.parse(body),
        });
      });
    });
    req.on('error', reject);
  });
}

describe('embedded OpenWhispr service', () => {
  let snapshot;

  beforeAll(async () => {
    openwhispr.init({
      appPath: path.resolve(__dirname, '../..'),
      isPackaged: false,
      preferredPort: 5284,
    });
    snapshot = await openwhispr.start();
  });

  afterAll(() => {
    openwhispr.stop();
  });

  it('starts the local Control Panel server with a healthy endpoint', async () => {
    expect(snapshot.running).toBe(true);
    expect(snapshot.healthy).toBe(true);
    expect(snapshot.installed).toBe(true);
    expect(snapshot.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);

    const res = await request(snapshot.url + '/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('redirects the root to the Control Panel route', async () => {
    const res = await request(snapshot.url + '/');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/?panel=true');
  });

  it('serves the vendored client with the browser shim injected before the app module', async () => {
    const res = await request(snapshot.url + '/?panel=true');
    expect(res.status).toBe(200);
    expect(res.headers['x-frame-options']).toBeUndefined();
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
    const html = await res.text();
    expect(html).toContain('<script src="/__openwhispr_shim.js"></script>');
    expect(html.indexOf('/__openwhispr_shim.js')).toBeLessThan(html.indexOf('type="module"'));

    const shim = await request(snapshot.url + '/__openwhispr_shim.js');
    expect(shim.status).toBe(200);
    expect(await shim.text()).toContain('window.electronAPI');
  });

  it('serves client assets and rejects path traversal', async () => {
    const env = await request(snapshot.url + '/runtime-env.json');
    expect(env.status).toBe(200);
    expect(env.headers['content-type']).toContain('application/json');

    const traversal = await request(snapshot.url + '/..%2f..%2fpackage.json');
    expect([403, 404]).toContain(traversal.status);
  });

  it('reports stopped state after stop()', () => {
    openwhispr.stop();
    expect(openwhispr.snapshot().running).toBe(false);
  });
});
