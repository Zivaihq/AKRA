// tests/unit/clipboard-history.test.js
// Clipboard history engine used by the Orbit clipboard view.

import { describe, it, expect, beforeEach } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { createClipboardHistory, normalizeText } = require('../../services/clipboard-history.js');

function fakeClipboard(initial = '') {
  let value = initial;
  return {
    readText: () => value,
    writeText: (next) => { value = next; },
    peek: () => value,
  };
}

describe('Clipboard history', () => {
  let clipboard;
  let history;

  beforeEach(() => {
    clipboard = fakeClipboard('');
    history = createClipboardHistory({ clipboard, intervalMs: 50 });
  });

  it('normalizes text and ignores blanks', () => {
    expect(normalizeText('a\r\nb')).toBe('a\nb');
    expect(normalizeText('   ')).toBe('');
    expect(normalizeText(null)).toBe('');
    expect(normalizeText(42)).toBe('');
  });

  it('records new clipboard text once per change', () => {
    history.record('hello');
    history.record('hello');
    history.record('world');
    const items = history.list();
    expect(items).toHaveLength(2);
    expect(items[0].text).toBe('world');
    expect(items[1].text).toBe('hello');
  });

  it('moves a repeated value back to the top instead of duplicating', () => {
    history.record('one');
    history.record('two');
    history.record('one');
    const items = history.list();
    expect(items).toHaveLength(2);
    expect(items[0].text).toBe('one');
  });

  it('polls the clipboard and remembers what it saw', async () => {
    clipboard.writeText('from system');
    await history.poll();
    await history.poll();
    expect(history.list()).toHaveLength(1);
  });

  it('works with the Promise-based clipboard API in Electron 45', async () => {
    let value = 'async system text';
    const asyncClipboard = {
      readText: async () => value,
      writeText: async (next) => { value = next; },
    };
    const asyncHistory = createClipboardHistory({ clipboard: asyncClipboard });
    await asyncHistory.start();
    expect(asyncHistory.list()).toHaveLength(1);
    expect(asyncHistory.list()[0].text).toBe('async system text');
    asyncHistory.stop();
  });

  it('copies an entry back to the clipboard and reorders it', async () => {
    const first = history.record('first');
    history.record('second');
    expect(await history.copy(first.id)).toBe(true);
    expect(clipboard.peek()).toBe('first');
    expect(history.list()[0].id).toBe(first.id);
  });

  it('rejects unknown ids', async () => {
    expect(await history.copy('missing')).toBe(false);
    expect(history.remove('missing')).toBe(false);
    expect(history.togglePin('missing')).toBe(false);
  });

  it('keeps pinned entries when clearing', () => {
    const pinned = history.record('keep me');
    history.record('drop me');
    history.togglePin(pinned.id, true);
    history.clear();
    const items = history.list();
    expect(items).toHaveLength(1);
    expect(items[0].text).toBe('keep me');
    expect(items[0].pinned).toBe(true);
  });

  it('drops the oldest unpinned entries beyond the limit', () => {
    const small = createClipboardHistory({ clipboard, limit: 3 });
    small.record('a');
    small.record('b');
    small.record('c');
    small.record('d');
    const texts = small.list().map((entry) => entry.text);
    expect(texts).toEqual(['d', 'c', 'b']);
  });

  it('never trims pinned entries first', () => {
    const small = createClipboardHistory({ clipboard, limit: 2 });
    const pinned = small.record('pinned');
    small.togglePin(pinned.id, true);
    small.record('two');
    small.record('three');
    const texts = small.list().map((entry) => entry.text);
    expect(texts).toContain('pinned');
    expect(texts).toHaveLength(2);
  });

  it('removes entries on request', () => {
    const entry = history.record('bye');
    expect(history.remove(entry.id)).toBe(true);
    expect(history.list()).toHaveLength(0);
  });
});
