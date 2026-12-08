// tests/unit/mac-cleaner.test.js

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'module';
import os from 'os';
import fsp from 'fs/promises';
import path from 'path';

const require = createRequire(import.meta.url);
const { createMacCleaner, resolveTargets, TARGET_DEFS } = require('../../services/mac-cleaner.js');

let home;

beforeEach(async () => {
  home = await fsp.mkdtemp(path.join(os.tmpdir(), 'akra-clean-'));
});

afterEach(async () => {
  await fsp.rm(home, { recursive: true, force: true });
});

describe('Mac cleaner', () => {
  it('resolves only the allowlisted locations under home', () => {
    const targets = resolveTargets(home);
    expect(targets).toHaveLength(TARGET_DEFS.length);
    for (const target of targets) {
      expect(target.path.startsWith(home + path.sep)).toBe(true);
    }
  });

  it('reports sizes per target and skips missing folders', async () => {
    await fsp.mkdir(path.join(home, 'Library', 'Caches'), { recursive: true });
    await fsp.writeFile(path.join(home, 'Library', 'Caches', 'blob.bin'), 'x'.repeat(2048));

    const cleaner = createMacCleaner({ home, measure: async (target) => (target.endsWith('Caches') ? 2048 : 0) });
    const scan = await cleaner.scan(['user-cache', 'trash']);
    const cache = scan.results.find((item) => item.id === 'user-cache');
    const trash = scan.results.find((item) => item.id === 'trash');
    expect(cache.exists).toBe(true);
    expect(cache.bytes).toBe(2048);
    expect(trash.exists).toBe(false);
    expect(scan.totalBytes).toBe(2048);
  });

  it('measures targets in parallel instead of one by one', async () => {
    for (const name of ['Library/Caches', 'Library/Logs', '.Trash']) {
      await fsp.mkdir(path.join(home, name), { recursive: true });
    }
    let active = 0;
    let peak = 0;
    const cleaner = createMacCleaner({
      home,
      measure: async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 30));
        active -= 1;
        return 10;
      },
    });
    const scan = await cleaner.scan(['user-cache', 'user-logs', 'trash']);
    expect(scan.results).toHaveLength(3);
    expect(peak).toBeGreaterThan(1);
  });

  it('refuses to clean without explicit confirmation', async () => {
    const cleaner = createMacCleaner({ home, measure: async () => 0 });
    const result = await cleaner.clean(['user-cache']);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/confirmation/i);
  });

  it('refuses to clean when nothing is selected', async () => {
    const cleaner = createMacCleaner({ home, measure: async () => 0 });
    const result = await cleaner.clean([], { confirm: true });
    expect(result.ok).toBe(false);
  });

  it('empties the selected folder but keeps the folder itself', async () => {
    const cacheDir = path.join(home, 'Library', 'Caches');
    await fsp.mkdir(path.join(cacheDir, 'nested'), { recursive: true });
    await fsp.writeFile(path.join(cacheDir, 'a.bin'), 'a');
    await fsp.writeFile(path.join(cacheDir, 'nested', 'b.bin'), 'b');

    const cleaner = createMacCleaner({ home, measure: async () => 0 });
    const result = await cleaner.clean(['user-cache'], { confirm: true });
    expect(result.ok).toBe(true);
    const remaining = await fsp.readdir(cacheDir);
    expect(remaining).toEqual([]);
    const stat = await fsp.stat(cacheDir);
    expect(stat.isDirectory()).toBe(true);
  });

  it('never follows a symlink out of the allowlisted folder', async () => {
    const outside = path.join(home, 'precious.txt');
    await fsp.writeFile(outside, 'keep me');
    const cacheDir = path.join(home, 'Library', 'Caches');
    await fsp.mkdir(cacheDir, { recursive: true });
    await fsp.symlink(outside, path.join(cacheDir, 'link.txt'));

    const cleaner = createMacCleaner({ home, measure: async () => 0 });
    await cleaner.clean(['user-cache'], { confirm: true });

    const contents = await fsp.readFile(outside, 'utf8');
    expect(contents).toBe('keep me');
    expect(await fsp.readdir(cacheDir)).toEqual([]);
  });

  it('ignores unknown target ids instead of deleting arbitrary paths', async () => {
    const cleaner = createMacCleaner({ home, measure: async () => 0 });
    const result = await cleaner.clean(['definitely-not-a-target'], { confirm: true });
    expect(result.ok).toBe(false);
  });
});
