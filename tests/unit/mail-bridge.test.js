// tests/unit/mail-bridge.test.js

import { describe, it, expect, beforeEach } from 'vitest';
import { createRequire } from 'module';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

const require = createRequire(import.meta.url);
const { createMailBridge, normalizeParsedMail, normalizeAddress } = require('../../services/mail-bridge.js');

function fakeVault() {
  const store = new Map();
  return {
    get: async (key) => (store.has(key) ? store.get(key) : null),
    set: async (key, value) => { store.set(key, value); },
    delete: async (key) => { store.delete(key); },
    store,
  };
}

describe('Mail bridge', () => {
  let vault;
  let bridge;

  beforeEach(() => {
    vault = fakeVault();
    bridge = createMailBridge({ vault });
  });

  it('normalizes addresses', () => {
    expect(normalizeAddress('a@b.com')).toEqual({ name: '', address: 'a@b.com' });
    expect(normalizeAddress([{ name: 'Ada', address: 'ada@x.com' }])).toEqual({ name: 'Ada', address: 'ada@x.com' });
    expect(normalizeAddress(null)).toEqual({ name: '', address: '' });
  });

  it('normalizes a parsed mail into the inbox shape', () => {
    const message = normalizeParsedMail({
      from: { name: 'Ada', address: 'ada@example.com' },
      to: [{ address: 'me@example.com' }],
      subject: 'Hello',
      date: new Date('2026-12-01T10:00:00Z'),
      text: '  Body text  ',
      html: '<p>Body text</p>',
      messageId: '<abc@example.com>',
    }, 'acc1', '42');

    expect(message.id).toBe('acc1:42');
    expect(message.subject).toBe('Hello');
    expect(message.from.address).toBe('ada@example.com');
    expect(message.date).toBe('2026-12-01T10:00:00.000Z');
    expect(message.snippet).toBe('Body text');
    expect(message.text).toBe('Body text');
  });

  it('falls back to HTML for the snippet and to a placeholder subject', () => {
    const message = normalizeParsedMail({ html: '<p>Only  HTML</p>' }, 'acc', '1');
    expect(message.subject).toBe('(no subject)');
    expect(message.snippet).toBe('Only HTML');
  });

  it('requires email, host and password to add an account', async () => {
    await expect(bridge.addAccount({ email: 'me@x.com' })).rejects.toThrow(/required/i);
  });

  it('stores the password in the vault, not in the account list', async () => {
    const created = await bridge.addAccount({
      email: 'me@x.com',
      host: 'imap.x.com',
      password: 'hunter2',
      label: 'Work',
    });
    expect(created.id).toBeTruthy();
    const accounts = await bridge.listAccounts();
    expect(accounts).toHaveLength(1);
    expect(JSON.stringify(accounts)).not.toContain('hunter2');
    expect(vault.store.get('inbox:secret:' + created.id)).toEqual({ password: 'hunter2' });
  });

  it('defaults to secure IMAP and SMTP ports', async () => {
    const created = await bridge.addAccount({ email: 'me@x.com', host: 'imap.x.com', password: 'p' });
    const stored = vault.store.get('inbox:accounts').find((account) => account.id === created.id);
    expect(stored.port).toBe(993);
    expect(stored.smtpPort).toBe(465);
    expect(stored.secure).toBe(true);
  });

  it('removes an account', async () => {
    const created = await bridge.addAccount({ email: 'me@x.com', host: 'imap.x.com', password: 'p' });
    expect(await bridge.removeAccount(created.id)).toBe(true);
    expect(await bridge.listAccounts()).toHaveLength(0);
    expect(await bridge.removeAccount(created.id)).toBe(false);
  });

  it('returns no messages before the first sync', async () => {
    expect(await bridge.messages('missing')).toEqual([]);
  });

  it('rejects sending without a recipient', async () => {
    await expect(bridge.send({ accountId: 'x', to: '' })).rejects.toThrow(/recipient/i);
  });

  it('reports an unknown account clearly', async () => {
    await expect(bridge.sync('nope')).rejects.toThrow(/Unknown mail account/);
  });
});

// A fake IMAP client that records what the bridge asks it for.
function fakeMailModules(seed = []) {
  const state = {
    ranges: [],
    flagged: [],
    list: seed.slice(),
  };
  class FakeImapFlow {
    constructor(options) {
      this.options = options;
      this.mailbox = { exists: 0, uidNext: 1 };
    }
    async connect() {
      this.mailbox = {
        exists: state.list.length,
        uidNext: state.list.reduce((max, item) => Math.max(max, item.uid), 0) + 1,
      };
    }
    async getMailboxLock() {
      return { release: () => {} };
    }
    async logout() {}
    async messageFlagsAdd(target, flags, options) {
      state.flagged.push({ target, flags, options });
    }
    async *fetch(range, query, options) {
      state.ranges.push({ range, options });
      for (const item of state.list) {
        if (item.skip) continue;
        yield item;
      }
    }
  }
  const simpleParser = async (source) => {
    const parsed = JSON.parse(source);
    if (parsed.date) parsed.date = new Date(parsed.date);
    return parsed;
  };
  const nodemailer = { createTransport: () => ({ sendMail: async () => ({ messageId: '<x@y>' }) }) };
  return { state, modules: { ImapFlow: FakeImapFlow, simpleParser, nodemailer } };
}

function mailSource(subject, date) {
  return JSON.stringify({
    from: { name: 'Ada', address: 'ada@example.com' },
    to: [{ address: 'me@example.com' }],
    subject,
    date,
    text: 'Body of ' + subject,
    messageId: '<' + subject + '@example.com>',
  });
}

describe('Mail bridge sync', () => {
  let vault;
  let storageDir;

  async function makeBridge(messages) {
    vault = fakeVault();
    storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'akra-mail-'));
    const fake = fakeMailModules(messages);
    const bridge = createMailBridge({ vault, storageDir, modules: fake.modules });
    await bridge.addAccount({ email: 'me@x.com', host: 'imap.x.com', password: 'p' });
    const [account] = await bridge.listAccounts();
    return { bridge, account, fake };
  }

  it('stores unread from IMAP flags', async () => {
    const { bridge, account } = await makeBridge([
      { uid: 10, source: mailSource('Seen one', '2026-12-01T10:00:00Z'), flags: new Set(['\\Seen']) },
      { uid: 11, source: mailSource('New one', '2026-12-02T10:00:00Z'), flags: new Set([]) },
    ]);
    const result = await bridge.sync(account.id);
    expect(result.added).toBe(2);
    const messages = await bridge.messages(account.id);
    const bySubject = Object.fromEntries(messages.map((message) => [message.subject, message.unread]));
    expect(bySubject['Seen one']).toBe(false);
    expect(bySubject['New one']).toBe(true);
  });

  it('asks only for new mail on the second sync', async () => {
    const { bridge, account, fake } = await makeBridge([
      { uid: 10, source: mailSource('First', '2026-12-01T10:00:00Z'), flags: new Set(['\\Seen']) },
    ]);
    await bridge.sync(account.id);
    expect(fake.state.ranges[0].range).toBe('1:*');

    // New mail arrives between the two syncs.
    fake.state.list.push({ uid: 12, source: mailSource('Second', '2026-12-03T10:00:00Z'), flags: new Set([]) });
    const second = await bridge.sync(account.id);
    expect(fake.state.ranges[1]).toEqual({ range: '11:*', options: { uid: true } });
    expect(second.added).toBe(1);
    const subjects = (await bridge.messages(account.id)).map((message) => message.subject).sort();
    expect(subjects).toEqual(['First', 'Second']);
  });

  it('skips the fetch when nothing new arrived', async () => {
    const { bridge, account, fake } = await makeBridge([
      { uid: 10, source: mailSource('Only', '2026-12-01T10:00:00Z'), flags: new Set(['\\Seen']) },
    ]);
    await bridge.sync(account.id);
    const before = fake.state.ranges.length;
    const again = await bridge.sync(account.id);
    expect(again.added).toBe(0);
    expect(fake.state.ranges.length).toBe(before);
  });

  it('marks a message read locally and on the server', async () => {
    const { bridge, account, fake } = await makeBridge([
      { uid: 21, source: mailSource('Unread', '2026-12-04T10:00:00Z'), flags: new Set([]) },
    ]);
    await bridge.sync(account.id);
    const result = await bridge.markRead(account.id, 21);
    expect(result.ok).toBe(true);
    expect(result.server).toBe(true);
    expect(fake.state.flagged[0].target).toEqual({ uid: 21 });
    expect(fake.state.flagged[0].flags).toEqual(['\\Seen']);
    const [message] = await bridge.messages(account.id);
    expect(message.unread).toBe(false);
  });
});
