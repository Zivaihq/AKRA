import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const pool = require('../../native/cloud-pool-fs.js');

describe('Cloud Pool native backend helpers', () => {
  it('keeps every path inside the pool root and away from managed folders', () => {
    const root = mkdtempSync(join(tmpdir(), 'cloudpool-test-'));
    try {
      mkdirSync(join(root, '_Pool_Inbox', 'Photos'), { recursive: true });
      expect(pool.safePoolPath(join(root, '_Pool_Inbox', 'Photos', 'a.jpg'), { root }))
        .toBe(join(root, '_Pool_Inbox', 'Photos', 'a.jpg'));
      expect(() => pool.safePoolPath('/etc/passwd', { root })).toThrow(/outside Cloud Pool/);
      expect(() => pool.safePoolPath(join(root, '.cache', 'trash.json'), { root })).toThrow(/managed/);
      expect(pool.safePoolPath(join(root, '.cache', 'trash.json'), { root, allowHidden: true }))
        .toBe(join(root, '.cache', 'trash.json'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('picks unique names instead of overwriting', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cloudpool-name-'));
    try {
      writeFileSync(join(dir, 'file.txt'), 'one');
      expect(pool.uniquePathIn(dir, 'file.txt')).toBe(join(dir, 'file (2).txt'));
      expect(pool.uniquePathIn(dir, 'other.txt')).toBe(join(dir, 'other.txt'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('builds a real setup prompt for the OpenMausBot bot', () => {
    const prompt = pool.buildSetupPrompt();
    expect(prompt).toContain('rclone listremotes');
    expect(prompt).toContain('~/CloudPool/_Scripts/sync-all.sh');
    expect(prompt).toContain('report each step in this chat');
    expect(prompt).toContain('Google Drive');
    expect(prompt).toContain('ask');
    expect(prompt).toContain('Do not invent state');
    expect(prompt).toContain('never deletes anything');
  });

  it('normalizes Vision results and drops bad data', () => {
    const out = pool.normalizeVision({
      ok: true,
      labels: [{ name: 'beach', confidence: 0.9 }, { bad: true }],
      faces: [{ descriptor: [0.1, 0.2], x: 1 }, { descriptor: 'nope' }],
      animals: [],
      gps: { lat: 1, lon: 2 },
    });
    expect(out.labels).toEqual([{ name: 'beach', confidence: 0.9 }]);
    expect(out.faces).toHaveLength(1);
    expect(out.faces[0].descriptor).toEqual([0.1, 0.2]);
    expect(out.gps).toEqual({ lat: 1, lon: 2 });
    expect(pool.normalizeVision({ ok: false, error: 'unreadable' })).toEqual({ ok: false, error: 'unreadable' });
  });

  it('has providers with free plans and no paid gating', () => {
    expect(pool.PROVIDERS.length).toBeGreaterThan(5);
    expect(pool.PROVIDERS.reduce((sum, p) => sum + p.gb, 0)).toBe(144);
  });
});
