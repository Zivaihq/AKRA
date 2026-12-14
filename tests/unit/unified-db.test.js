// tests/unit/unified-db.test.js

import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import os from 'os';
import fsp from 'fs/promises';
import path from 'path';

const require = createRequire(import.meta.url);
const { createUnifiedDb, normalize } = require('../../services/unified-db.js');

describe('Unified database', () => {
  it('normalizes one message shape and builds a stable id', () => {
    const row = normalize({
      platform: 'Bluesky',
      accountId: 'acct',
      kind: 'dm',
      sourceId: 'conv-1',
      text: '  Hello\nworld ',
      date: '2026-12-01T10:00:00Z',
      unread: false,
    });
    expect(row.platform).toBe('bluesky');
    expect(row.id).toBe('bluesky:acct:dm:conv-1');
    expect(row.date).toBe('2026-12-01T10:00:00.000Z');
    expect(row.snippet).toBe('Hello world');
    expect(row.unread).toBe(false);
  });

  it('stores, lists, filters, searches and marks messages read', async () => {
    const db = createUnifiedDb();
    await db.upsertMessages([
      { platform: 'email', accountId: 'mail', sourceId: '1', author: 'Ada', subject: 'Hello', text: 'Body one', date: '2026-01-01T00:00:00Z' },
      { platform: 'bluesky', accountId: 'bsky', kind: 'dm', sourceId: 'c1', author: 'Grace', subject: 'Direct message', text: 'Ping', date: '2026-02-01T00:00:00Z' },
    ]);
    expect(await db.listMessages()).toHaveLength(2);
    expect(await db.listMessages({ platform: 'bluesky' })).toHaveLength(1);
    expect(await db.listMessages({ query: 'ping' })).toHaveLength(1);
    expect(await db.listMessages({ accountId: 'mail' })).toHaveLength(1);

    const counts = await db.counts();
    expect(counts.find((entry) => entry.platform === 'email').unread).toBe(1);

    const [newest] = await db.listMessages();
    expect(newest.author).toBe('Grace');
    expect(await db.markRead(newest.id)).toBe(true);
    expect((await db.getMessage(newest.id)).unread).toBe(false);

    // A second sync must not bring the read flag back.
    await db.upsertMessages([{ platform: 'bluesky', accountId: 'bsky', kind: 'dm', sourceId: 'c1', author: 'Grace', subject: 'Direct message', text: 'Ping', date: '2026-02-01T00:00:00Z', unread: true }]);
    expect((await db.getMessage(newest.id)).unread).toBe(false);

    expect(await db.removeAccount('bsky')).toBe(1);
    expect(await db.listMessages({ platform: 'bluesky' })).toHaveLength(0);
  });

  it('persists to disk', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'akra-unified-'));
    const file = path.join(dir, 'inbox.sqlite');
    try {
      const db = createUnifiedDb({ filePath: file });
      await db.upsertMessages([
        { platform: 'email', accountId: 'mail', sourceId: '9', author: 'Ada', subject: 'Saved', text: 'Body', date: '2026-03-01T00:00:00Z' },
      ]);
      db.close();
      const reopened = createUnifiedDb({ filePath: file });
      const list = await reopened.listMessages();
      expect(list).toHaveLength(1);
      expect(list[0].subject).toBe('Saved');
      reopened.close();
    } finally {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });
});
