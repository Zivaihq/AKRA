// tests/unit/mail-bridge.test.js

import { describe, it, expect, beforeEach } from 'vitest';
import { createRequire } from 'module';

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
