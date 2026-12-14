// services/unified-db.js
// One local database for every message: email, social DMs, comments and
// mentions. Electron 45 ships Node 24, so `node:sqlite` is built in and the app
// needs no native module. If `node:sqlite` is missing, the same API is served
// from a JSON file so the inbox still works.

const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

let DatabaseSync = null;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch (_) {
  DatabaseSync = null;
}

const MAX_STORED = 5000;

function clip(value, limit) {
  return String(value === undefined || value === null ? '' : value).slice(0, limit);
}

function normalize(entry = {}) {
  const platform = clip(entry.platform, 40).toLowerCase() || 'email';
  const accountId = clip(entry.accountId, 200);
  const kind = clip(entry.kind, 30) || 'message';
  const sourceId = clip(entry.sourceId, 800);
  const id =
    clip(entry.id, 900) ||
    [platform, accountId, kind, sourceId || crypto.randomUUID()].join(':');
  const date = (() => {
    const time = Date.parse(entry.date || '');
    return Number.isFinite(time) ? new Date(time).toISOString() : '';
  })();
  return {
    id,
    platform,
    kind,
    accountId,
    accountLabel: clip(entry.accountLabel, 200),
    sourceId,
    threadId: clip(entry.threadId, 800),
    author: clip(entry.author, 300),
    handle: clip(entry.handle, 300),
    subject: clip(entry.subject, 500),
    text: clip(entry.text, 8000),
    snippet: clip(entry.text, 240).replace(/\s+/g, ' ').trim(),
    url: clip(entry.url, 2000),
    date,
    unread: entry.unread !== false,
    raw: entry.raw && typeof entry.raw === 'object' ? entry.raw : null,
  };
}

function createSqliteStore(filePath) {
  const db = new DatabaseSync(filePath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      platform TEXT NOT NULL,
      kind TEXT NOT NULL,
      account_id TEXT NOT NULL DEFAULT '',
      account_label TEXT NOT NULL DEFAULT '',
      source_id TEXT NOT NULL DEFAULT '',
      thread_id TEXT NOT NULL DEFAULT '',
      author TEXT NOT NULL DEFAULT '',
      handle TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT '',
      date TEXT NOT NULL DEFAULT '',
      unread INTEGER NOT NULL DEFAULT 1,
      raw TEXT,
      updated_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_messages_date ON messages(date DESC);
    CREATE INDEX IF NOT EXISTS idx_messages_platform ON messages(platform, date DESC);
  `);

  const insert = db.prepare(`
    INSERT INTO messages
      (id, platform, kind, account_id, account_label, source_id, thread_id, author, handle, subject, body, url, date, unread, raw, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      platform = excluded.platform,
      kind = excluded.kind,
      account_id = excluded.account_id,
      account_label = excluded.account_label,
      source_id = excluded.source_id,
      thread_id = excluded.thread_id,
      author = excluded.author,
      handle = excluded.handle,
      subject = excluded.subject,
      body = excluded.body,
      url = excluded.url,
      date = excluded.date,
      raw = excluded.raw,
      updated_at = excluded.updated_at
  `);

  function upsertMessages(list) {
    const rows = (Array.isArray(list) ? list : []).map(normalize);
    let added = 0;
    const now = Date.now();
    const existing = db.prepare('SELECT id FROM messages WHERE id = ?');
    db.exec('BEGIN');
    try {
      for (const row of rows) {
        if (!existing.get(row.id)) added += 1;
        insert.run(
          row.id,
          row.platform,
          row.kind,
          row.accountId,
          row.accountLabel,
          row.sourceId,
          row.threadId,
          row.author,
          row.handle,
          row.subject,
          row.text,
          row.url,
          row.date,
          row.unread ? 1 : 0,
          row.raw ? JSON.stringify(row.raw) : null,
          now,
        );
      }
      db.exec('DELETE FROM messages WHERE id NOT IN (SELECT id FROM messages ORDER BY date DESC, updated_at DESC LIMIT ' + MAX_STORED + ')');
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return { added, total: rows.length };
  }

  function rowToMessage(row) {
    if (!row) return null;
    let raw = null;
    try {
      raw = row.raw ? JSON.parse(row.raw) : null;
    } catch (_) {}
    return {
      id: row.id,
      platform: row.platform,
      kind: row.kind,
      accountId: row.account_id,
      accountLabel: row.account_label,
      sourceId: row.source_id,
      threadId: row.thread_id,
      author: row.author,
      handle: row.handle,
      subject: row.subject,
      text: row.body,
      snippet: clip(row.body, 240).replace(/\s+/g, ' ').trim(),
      url: row.url,
      date: row.date,
      unread: Boolean(row.unread),
      raw,
    };
  }

  function listMessages({ platform = '', accountId = '', query = '', limit = 200, unreadOnly = false } = {}) {
    const where = [];
    const params = [];
    if (platform) {
      where.push('platform = ?');
      params.push(String(platform));
    }
    if (accountId) {
      where.push('account_id = ?');
      params.push(String(accountId));
    }
    if (unreadOnly) where.push('unread = 1');
    const q = String(query || '').trim().toLowerCase();
    if (q) {
      where.push('(lower(subject) LIKE ? OR lower(body) LIKE ? OR lower(author) LIKE ? OR lower(handle) LIKE ?)');
      const like = '%' + q + '%';
      params.push(like, like, like, like);
    }
    params.push(Math.max(1, Math.min(Number(limit) || 200, 500)));
    const sql =
      'SELECT * FROM messages' +
      (where.length ? ' WHERE ' + where.join(' AND ') : '') +
      ' ORDER BY date DESC, updated_at DESC LIMIT ?';
    return db.prepare(sql).all(...params).map(rowToMessage);
  }

  function getMessage(id) {
    return rowToMessage(db.prepare('SELECT * FROM messages WHERE id = ?').get(String(id || '')));
  }

  function markRead(id, read = true) {
    const result = db.prepare('UPDATE messages SET unread = ? WHERE id = ?').run(read ? 0 : 1, String(id || ''));
    return Number(result.changes) > 0;
  }

  function markAllRead({ platform = '' } = {}) {
    const result = platform
      ? db.prepare('UPDATE messages SET unread = 0 WHERE platform = ?').run(String(platform))
      : db.prepare('UPDATE messages SET unread = 0').run();
    return Number(result.changes) || 0;
  }

  function counts() {
    const rows = db
      .prepare('SELECT platform, COUNT(*) AS total, SUM(unread) AS unread FROM messages GROUP BY platform')
      .all();
    return rows.map((row) => ({ platform: row.platform, total: Number(row.total) || 0, unread: Number(row.unread) || 0 }));
  }

  function removeAccount(accountId) {
    const result = db.prepare('DELETE FROM messages WHERE account_id = ?').run(String(accountId || ''));
    return Number(result.changes) || 0;
  }

  function close() {
    try {
      db.close();
    } catch (_) {}
  }

  return { backend: 'sqlite', upsertMessages, listMessages, getMessage, markRead, markAllRead, counts, removeAccount, close };
}

function createJsonStore(filePath) {
  let messages = [];
  let loaded = false;
  let chain = Promise.resolve();

  async function load() {
    if (loaded) return;
    loaded = true;
    if (!filePath) return;
    try {
      const parsed = JSON.parse(await fsp.readFile(filePath, 'utf8'));
      messages = Array.isArray(parsed) ? parsed.map(normalize) : [];
    } catch (_) {}
  }

  function persist() {
    if (!filePath) return chain;
    const payload = JSON.stringify(messages.slice(0, MAX_STORED));
    const temp = filePath + '.tmp';
    chain = chain
      .then(async () => {
        await fsp.mkdir(path.dirname(filePath), { recursive: true });
        await fsp.writeFile(temp, payload);
        await fsp.rename(temp, filePath);
      })
      .catch(() => {});
    return chain;
  }

  async function upsertMessages(list) {
    await load();
    const rows = (Array.isArray(list) ? list : []).map(normalize);
    let added = 0;
    for (const row of rows) {
      const index = messages.findIndex((entry) => entry.id === row.id);
      if (index >= 0) {
        const unread = messages[index].unread;
        messages[index] = { ...row, unread };
      } else {
        messages.push(row);
        added += 1;
      }
    }
    messages.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    if (messages.length > MAX_STORED) messages = messages.slice(0, MAX_STORED);
    await persist();
    return { added, total: rows.length };
  }

  async function listMessages({ platform = '', accountId = '', query = '', limit = 200, unreadOnly = false } = {}) {
    await load();
    const q = String(query || '').trim().toLowerCase();
    return messages
      .filter((message) => (!platform || message.platform === platform))
      .filter((message) => (!accountId || message.accountId === accountId))
      .filter((message) => (!unreadOnly || message.unread))
      .filter((message) => {
        if (!q) return true;
        return [message.subject, message.text, message.author, message.handle].join(' ').toLowerCase().includes(q);
      })
      .slice(0, Math.max(1, Math.min(Number(limit) || 200, 500)))
      .map((message) => ({ ...message }));
  }

  async function getMessage(id) {
    await load();
    const found = messages.find((message) => message.id === id);
    return found ? { ...found } : null;
  }

  async function markRead(id, read = true) {
    await load();
    const found = messages.find((message) => message.id === id);
    if (!found) return false;
    found.unread = !read;
    await persist();
    return true;
  }

  async function markAllRead({ platform = '' } = {}) {
    await load();
    let changed = 0;
    messages.forEach((message) => {
      if (message.unread && (!platform || message.platform === platform)) {
        message.unread = false;
        changed += 1;
      }
    });
    if (changed) await persist();
    return changed;
  }

  async function counts() {
    await load();
    const map = new Map();
    messages.forEach((message) => {
      const entry = map.get(message.platform) || { platform: message.platform, total: 0, unread: 0 };
      entry.total += 1;
      if (message.unread) entry.unread += 1;
      map.set(message.platform, entry);
    });
    return Array.from(map.values());
  }

  async function removeAccount(accountId) {
    await load();
    const before = messages.length;
    messages = messages.filter((message) => message.accountId !== accountId);
    if (messages.length !== before) await persist();
    return before - messages.length;
  }

  function close() {}

  return { backend: 'json', upsertMessages, listMessages, getMessage, markRead, markAllRead, counts, removeAccount, close };
}

function createUnifiedDb({ filePath = '' } = {}) {
  if (DatabaseSync && filePath) {
    try {
      return createSqliteStore(filePath);
    } catch (error) {
      console.warn('SQLite store unavailable, using JSON:', error.message);
    }
  }
  return createJsonStore(filePath ? filePath + '.json' : '');
}

module.exports = { createUnifiedDb, normalize, MAX_STORED };
