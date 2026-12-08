// services/mail-bridge.js
// Unified inbox transport: IMAP in, SMTP out, one normalized message shape.
//
// imapflow/mailparser/nodemailer are optional at runtime: if they are missing
// the bridge reports a clear setup error instead of taking the app down.
// Passwords live in the vault, never in mail-accounts.json.

const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const MAX_STORED_MESSAGES = 500;

function lazyRequire(name) {
  try {
    return require(name);
  } catch (_) {
    return null;
  }
}

function normalizeAddress(value) {
  if (!value) return { name: '', address: '' };
  if (typeof value === 'string') return { name: '', address: value };
  const first = Array.isArray(value) ? value[0] : value;
  return { name: String((first && first.name) || ''), address: String((first && first.address) || '') };
}

function normalizeParsedMail(parsed, accountId, uid) {
  const from = normalizeAddress(parsed.from);
  const to = Array.isArray(parsed.to) ? parsed.to : parsed.to ? [parsed.to] : [];
  const text = String(parsed.text || '').trim();
  const snippetSource = text || String(parsed.html || '').replace(/<[^>]+>/g, ' ');
  return {
    id: accountId + ':' + (uid || parsed.messageId || crypto.randomUUID()),
    accountId,
    uid: uid || '',
    messageId: String(parsed.messageId || ''),
    subject: String(parsed.subject || '(no subject)'),
    from,
    to: to.map((entry) => normalizeAddress(entry)),
    date: parsed.date instanceof Date && Number.isFinite(parsed.date.getTime()) ? parsed.date.toISOString() : '',
    snippet: snippetSource.replace(/\s+/g, ' ').trim().slice(0, 240),
    text: text.slice(0, 20000),
    html: String(parsed.html || '').slice(0, 200000),
    unread: true,
  };
}

function createMailBridge({ vault, storageDir = '' } = {}) {
  const modules = {
    ImapFlow: null,
    simpleParser: null,
    nodemailer: null,
  };

  function loadModules() {
    if (!modules.ImapFlow) {
      const imap = lazyRequire('imapflow');
      modules.ImapFlow = imap && imap.ImapFlow;
    }
    if (!modules.simpleParser) {
      const parser = lazyRequire('mailparser');
      modules.simpleParser = parser && parser.simpleParser;
    }
    if (!modules.nodemailer) {
      modules.nodemailer = lazyRequire('nodemailer');
    }
    const missing = [];
    if (!modules.ImapFlow) missing.push('imapflow');
    if (!modules.simpleParser) missing.push('mailparser');
    if (!modules.nodemailer) missing.push('nodemailer');
    if (missing.length) {
      throw new Error('Mail engine not installed: run npm install ' + missing.join(' '));
    }
  }

  async function readAccounts() {
    if (!vault) return [];
    try {
      const list = await vault.get('inbox:accounts');
      return Array.isArray(list) ? list : [];
    } catch (_) {
      return [];
    }
  }

  async function writeAccounts(list) {
    if (!vault) throw new Error('The vault is not available');
    await vault.set('inbox:accounts', list, { metadata: { type: 'inbox-accounts' } });
  }

  async function accountSecret(id) {
    if (!vault) return null;
    try {
      return await vault.get('inbox:secret:' + id);
    } catch (_) {
      return null;
    }
  }

  async function listAccounts() {
    const accounts = await readAccounts();
    return accounts.map((account) => ({
      id: account.id,
      label: account.label,
      email: account.email,
      host: account.host,
      smtpHost: account.smtpHost || account.host,
      addedAt: account.addedAt,
      hasSecret: true,
    }));
  }

  async function addAccount(input = {}) {
    const email = String(input.email || '').trim();
    const host = String(input.host || '').trim();
    const password = String(input.password || '');
    if (!email || !host || !password) throw new Error('Email, IMAP host and password are required');
    const id = crypto.randomUUID();
    const accounts = await readAccounts();
    const account = {
      id,
      label: String(input.label || email),
      email,
      host,
      port: Number(input.port) || 993,
      secure: input.secure !== false,
      user: String(input.user || email),
      smtpHost: String(input.smtpHost || host).trim(),
      smtpPort: Number(input.smtpPort) || 465,
      smtpSecure: input.smtpSecure !== false,
      addedAt: Date.now(),
    };
    await vault.set('inbox:secret:' + id, { password }, { metadata: { type: 'inbox-secret', accountId: id } });
    accounts.push(account);
    await writeAccounts(accounts);
    return { id, label: account.label, email: account.email };
  }

  async function removeAccount(id) {
    const accounts = await readAccounts();
    const next = accounts.filter((account) => account.id !== id);
    if (next.length === accounts.length) return false;
    await writeAccounts(next);
    if (messagesPath(id)) await fsp.rm(messagesPath(id), { force: true }).catch(() => {});
    return true;
  }

  function messagesPath(id) {
    if (!storageDir) return '';
    return path.join(storageDir, 'inbox-' + id + '.json');
  }

  async function readMessages(id) {
    const file = messagesPath(id);
    if (!file) return [];
    try {
      const raw = await fsp.readFile(file, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  async function writeMessages(id, messages) {
    const file = messagesPath(id);
    if (!file) return;
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(file, JSON.stringify(messages.slice(0, MAX_STORED_MESSAGES)));
  }

  async function sync(id, { limit = 30 } = {}) {
    loadModules();
    const accounts = await readAccounts();
    const account = accounts.find((entry) => entry.id === id);
    if (!account) throw new Error('Unknown mail account');
    const secret = await accountSecret(id);
    if (!secret || !secret.password) throw new Error('This account has no stored password');

    const client = new modules.ImapFlow({
      host: account.host,
      port: account.port,
      secure: account.secure,
      auth: { user: account.user, pass: secret.password },
      logger: false,
    });

    const fetched = [];
    await client.connect();
    try {
      const lock = await client.getMailboxLock('INBOX');
      try {
        const mailbox = client.mailbox;
        const total = mailbox && typeof mailbox.exists === 'number' ? mailbox.exists : 0;
        const start = Math.max(1, total - Math.max(1, Math.min(Number(limit) || 30, 100)) + 1);
        if (total > 0) {
          for await (const message of client.fetch(start + ':*', { source: true, uid: true })) {
            try {
              const parsed = await modules.simpleParser(message.source);
              fetched.push(normalizeParsedMail(parsed, id, String(message.uid || '')));
            } catch (_) {}
          }
        }
      } finally {
        lock.release();
      }
    } finally {
      await client.logout().catch(() => {});
    }

    const previous = await readMessages(id);
    const seen = new Set(fetched.map((message) => message.id));
    const merged = fetched.concat(previous.filter((message) => !seen.has(message.id)));
    merged.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    await writeMessages(id, merged);
    return { ok: true, added: fetched.length, total: merged.length };
  }

  async function messages(id) {
    const stored = await readMessages(id);
    return stored.slice(0, MAX_STORED_MESSAGES);
  }

  async function send({ accountId, to, subject, text } = {}) {
    loadModules();
    if (!to || !String(to).includes('@')) throw new Error('A recipient address is required');
    const accounts = await readAccounts();
    const account = accounts.find((entry) => entry.id === accountId);
    if (!account) throw new Error('Unknown mail account');
    const secret = await accountSecret(accountId);
    if (!secret || !secret.password) throw new Error('This account has no stored password');

    const transport = modules.nodemailer.createTransport({
      host: account.smtpHost || account.host,
      port: account.smtpPort || 465,
      secure: account.smtpSecure !== false,
      auth: { user: account.user, pass: secret.password },
    });
    const info = await transport.sendMail({
      from: account.email,
      to: String(to),
      subject: String(subject || '(no subject)'),
      text: String(text || ''),
    });
    return { ok: true, messageId: info.messageId || '' };
  }

  return { listAccounts, addAccount, removeAccount, sync, messages, send, normalizeParsedMail };
}

module.exports = {
  createMailBridge,
  normalizeParsedMail,
  normalizeAddress,
  MAX_STORED_MESSAGES,
};
