// services/social-bridge.js
// Social inbox engine. Reads DMs, comments and mentions from the platforms'
// official APIs and answers where the platform allows it.
//
// Every driver returns the same shape as the feed engine, so the inbox can put
// a Bluesky reply next to an email. Secrets live in the vault; the account list
// only holds labels and ids.

const crypto = require('crypto');

const GRAPH = 'https://graph.facebook.com/v21.0';
const THREADS = 'https://graph.threads.net/v1.0';
const LINKEDIN = 'https://api.linkedin.com/rest';
const YOUTUBE = 'https://www.googleapis.com/youtube/v3';
const BSKY_PUBLIC = 'https://bsky.social';
const CHAT_PROXY = 'did:web:api.bsky.chat#bsky_chat';
const TIMEOUT_MS = 25000;

const PLATFORMS = [
  {
    id: 'bluesky',
    label: 'Bluesky',
    short: 'B',
    handleLabel: 'Handle (you@bsky.social)',
    targetLabel: 'Server (optional)',
    secretLabel: 'App password',
    canReply: true,
    kinds: ['dm', 'comment', 'mention'],
  },
  {
    id: 'facebook',
    label: 'Facebook',
    short: 'f',
    handleLabel: '',
    targetLabel: 'Page id',
    secretLabel: 'Page access token',
    canReply: true,
    kinds: ['comment'],
  },
  {
    id: 'instagram',
    label: 'Instagram',
    short: 'IG',
    handleLabel: '',
    targetLabel: 'Instagram business id',
    secretLabel: 'Access token',
    canReply: true,
    kinds: ['comment'],
  },
  {
    id: 'threads',
    label: 'Threads',
    short: 'T',
    handleLabel: '',
    targetLabel: 'Threads user id',
    secretLabel: 'Access token',
    canReply: true,
    kinds: ['comment'],
  },
  {
    id: 'linkedin',
    label: 'LinkedIn',
    short: 'in',
    handleLabel: '',
    targetLabel: 'Person URN (urn:li:person:…)',
    secretLabel: 'Access token',
    canReply: false,
    kinds: ['comment'],
  },
  {
    id: 'youtube',
    label: 'YouTube',
    short: 'YT',
    handleLabel: '',
    targetLabel: 'Channel id',
    secretLabel: 'API key',
    canReply: false,
    kinds: ['comment'],
  },
];

function platformInfo(id) {
  return PLATFORMS.find((entry) => entry.id === id) || null;
}

function clip(value, limit = 8000) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/\r\n/g, '\n')
    .slice(0, limit);
}

function isoDate(value) {
  const time = Date.parse(value || '');
  return Number.isFinite(time) ? new Date(time).toISOString() : '';
}

function shortError(payload, status) {
  const error = payload && (payload.error || payload.errors);
  if (error) {
    if (typeof error === 'string') return error;
    if (Array.isArray(error)) return error.map((item) => (item && (item.message || item.reason)) || '').filter(Boolean).join('; ') || 'Request failed';
    return error.message || error.detail || error.error || 'Request failed';
  }
  return 'The platform returned HTTP ' + status;
}

async function fetchJson(url, options, fetchImpl) {
  const runner = fetchImpl || globalThis.fetch;
  if (typeof runner !== 'function') throw new Error('This app cannot reach the network');
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), TIMEOUT_MS) : null;
  try {
    const response = await runner(url, { ...options, signal: controller ? controller.signal : undefined });
    const body = await response.text();
    let data = null;
    try {
      data = body ? JSON.parse(body) : {};
    } catch (_) {
      data = null;
    }
    if (!response.ok) throw new Error(clip(shortError(data, response.status), 300));
    if (!data) throw new Error('The platform returned an answer this app cannot read');
    return data;
  } catch (error) {
    if (error && error.name === 'AbortError') throw new Error('The platform took too long to answer');
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function formBody(values) {
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => params.set(key, String(value)));
  return { body: params.toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } };
}

/* ------------------------------------------------------------------ Bluesky */

async function blueskySession(account, secret, fetchImpl) {
  const base = (account.targetId || BSKY_PUBLIC).replace(/\/+$/, '');
  const data = await fetchJson(
    base + '/xrpc/com.atproto.server.createSession',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: account.handle, password: secret }),
    },
    fetchImpl,
  );
  if (!data.accessJwt) throw new Error('Bluesky did not return a session');
  return { base, did: data.did, token: data.accessJwt, handle: data.handle || account.handle };
}

async function pullBluesky(account, secret, fetchImpl) {
  const session = await blueskySession(account, secret, fetchImpl);
  const headers = { authorization: 'Bearer ' + session.token };
  const out = [];

  const notes = await fetchJson(
    session.base + '/xrpc/app.bsky.notification.listNotifications?limit=40',
    { headers },
    fetchImpl,
  );
  for (const note of notes.notifications || []) {
    if (!note || !['reply', 'mention', 'quote'].includes(note.reason)) continue;
    const record = note.record || {};
    const author = note.author || {};
    const rkey = String(note.uri || '').split('/').pop();
    out.push({
      platform: 'bluesky',
      kind: note.reason === 'mention' ? 'mention' : 'comment',
      sourceId: String(note.uri || ''),
      threadId: String((record.reply && record.reply.root && record.reply.root.uri) || note.uri || ''),
      author: author.displayName || author.handle || 'Bluesky',
      handle: author.handle || '',
      subject: note.reason === 'mention' ? 'Mention' : 'Reply to you',
      text: clip(record.text),
      url: author.handle ? 'https://bsky.app/profile/' + author.handle + '/post/' + rkey : '',
      date: isoDate(note.indexedAt),
      raw: {
        uri: note.uri || '',
        cid: note.cid || '',
        rootUri: (record.reply && record.reply.root && record.reply.root.uri) || note.uri || '',
        rootCid: (record.reply && record.reply.root && record.reply.root.cid) || note.cid || '',
      },
    });
  }

  // Chat needs its own service proxy. Some accounts do not have it enabled;
  // mentions above must still arrive when this call fails.
  try {
    const chatHeaders = { ...headers, 'atproto-proxy': CHAT_PROXY };
    const convs = await fetchJson(
      session.base + '/xrpc/chat.bsky.convo.listConvs?limit=30',
      { headers: chatHeaders },
      fetchImpl,
    );
    for (const conv of convs.convs || []) {
      const last = conv.lastMessage || {};
      const others = (conv.members || []).filter((member) => member && member.did !== session.did);
      const who = others[0] || {};
      out.push({
        platform: 'bluesky',
        kind: 'dm',
        sourceId: String(conv.id || ''),
        threadId: String(conv.id || ''),
        author: who.displayName || who.handle || 'Bluesky',
        handle: who.handle || '',
        subject: 'Direct message',
        text: clip(last.text),
        url: '',
        date: isoDate(last.sentAt),
        raw: { convoId: conv.id || '' },
      });
    }
  } catch (_) {}

  return out;
}

async function replyBluesky(account, secret, message, text, fetchImpl) {
  const session = await blueskySession(account, secret, fetchImpl);
  const raw = message.raw || {};
  const headers = { authorization: 'Bearer ' + session.token, 'content-type': 'application/json' };

  if (message.kind === 'dm') {
    if (!raw.convoId) throw new Error('This message has no conversation id');
    await fetchJson(
      session.base + '/xrpc/chat.bsky.convo.sendMessage',
      {
        method: 'POST',
        headers: { ...headers, 'atproto-proxy': CHAT_PROXY },
        body: JSON.stringify({ convoId: raw.convoId, message: { text } }),
      },
      fetchImpl,
    );
    return { ok: true };
  }

  if (!raw.uri || !raw.cid) throw new Error('This post cannot be answered from here');
  await fetchJson(
    session.base + '/xrpc/com.atproto.repo.createRecord',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        repo: session.did,
        collection: 'app.bsky.feed.post',
        record: {
          $type: 'app.bsky.feed.post',
          text,
          createdAt: new Date().toISOString(),
          reply: {
            root: { uri: raw.rootUri || raw.uri, cid: raw.rootCid || raw.cid },
            parent: { uri: raw.uri, cid: raw.cid },
          },
        },
      }),
    },
    fetchImpl,
  );
  return { ok: true };
}

/* --------------------------------------------------------------------- Meta */

async function pullFacebook(account, secret, fetchImpl) {
  const fields =
    'id,message,created_time,permalink_url,comments.limit(25){id,message,from,created_time,permalink_url}';
  const data = await fetchJson(
    GRAPH +
      '/' +
      encodeURIComponent(account.targetId) +
      '/feed?fields=' +
      encodeURIComponent(fields) +
      '&access_token=' +
      encodeURIComponent(secret),
    {},
    fetchImpl,
  );
  const out = [];
  for (const post of data.data || []) {
    for (const comment of (post.comments && post.comments.data) || []) {
      out.push({
        platform: 'facebook',
        kind: 'comment',
        sourceId: String(comment.id || ''),
        threadId: String(post.id || ''),
        author: (comment.from && comment.from.name) || 'Facebook',
        handle: '',
        subject: 'Comment on a post',
        text: clip(comment.message),
        url: comment.permalink_url || post.permalink_url || '',
        date: isoDate(comment.created_time),
        raw: { commentId: comment.id || '' },
      });
    }
  }
  return out;
}

async function pullInstagram(account, secret, fetchImpl) {
  const fields = 'id,caption,permalink,timestamp,comments.limit(25){id,text,username,timestamp}';
  const data = await fetchJson(
    GRAPH +
      '/' +
      encodeURIComponent(account.targetId) +
      '/media?fields=' +
      encodeURIComponent(fields) +
      '&access_token=' +
      encodeURIComponent(secret),
    {},
    fetchImpl,
  );
  const out = [];
  for (const media of data.data || []) {
    for (const comment of (media.comments && media.comments.data) || []) {
      out.push({
        platform: 'instagram',
        kind: 'comment',
        sourceId: String(comment.id || ''),
        threadId: String(media.id || ''),
        author: comment.username || 'Instagram',
        handle: comment.username ? '@' + comment.username : '',
        subject: 'Comment on a post',
        text: clip(comment.text),
        url: media.permalink || '',
        date: isoDate(comment.timestamp),
        raw: { commentId: comment.id || '' },
      });
    }
  }
  return out;
}

async function pullThreads(account, secret, fetchImpl) {
  const fields = 'id,text,permalink,timestamp,replies.limit(25){id,text,username,timestamp,permalink}';
  const data = await fetchJson(
    THREADS +
      '/' +
      encodeURIComponent(account.targetId) +
      '/threads?fields=' +
      encodeURIComponent(fields) +
      '&access_token=' +
      encodeURIComponent(secret),
    {},
    fetchImpl,
  );
  const out = [];
  for (const thread of data.data || []) {
    for (const reply of (thread.replies && thread.replies.data) || []) {
      out.push({
        platform: 'threads',
        kind: 'comment',
        sourceId: String(reply.id || ''),
        threadId: String(thread.id || ''),
        author: reply.username || 'Threads',
        handle: reply.username ? '@' + reply.username : '',
        subject: 'Reply on a thread',
        text: clip(reply.text),
        url: reply.permalink || thread.permalink || '',
        date: isoDate(reply.timestamp),
        raw: { replyId: reply.id || '' },
      });
    }
  }
  return out;
}

/* ----------------------------------------------------------------- LinkedIn */

async function pullLinkedIn(account, secret, fetchImpl) {
  const headers = {
    authorization: 'Bearer ' + secret,
    'LinkedIn-Version': '202411',
    'X-Restli-Protocol-Version': '2.0.0',
  };
  const posts = await fetchJson(
    LINKEDIN + '/posts?author=' + encodeURIComponent(account.targetId) + '&q=author&count=10',
    { headers },
    fetchImpl,
  );
  const out = [];
  for (const post of (posts.elements || []).slice(0, 10)) {
    let comments = [];
    try {
      const data = await fetchJson(
        LINKEDIN + '/socialActions/' + encodeURIComponent(post.id) + '/comments',
        { headers },
        fetchImpl,
      );
      comments = data.elements || [];
    } catch (_) {
      comments = [];
    }
    for (const comment of comments) {
      const actor = comment.actor || {};
      out.push({
        platform: 'linkedin',
        kind: 'comment',
        sourceId: String(comment.id || comment.$URN || ''),
        threadId: String(post.id || ''),
        author: actor.name || [actor.firstName, actor.lastName].filter(Boolean).join(' ') || 'LinkedIn',
        handle: '',
        subject: 'Comment on a post',
        text: clip((comment.commentary && (comment.commentary.text || comment.commentary)) || comment.message),
        url: post.permalink || '',
        date: isoDate((comment.created && comment.created.time) || comment.createdAt),
        raw: { commentId: comment.id || comment.$URN || '' },
      });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ YouTube */

async function pullYouTube(account, secret, fetchImpl) {
  const data = await fetchJson(
    YOUTUBE +
      '/commentThreads?part=snippet&allThreadsRelatedToChannelId=' +
      encodeURIComponent(account.targetId) +
      '&maxResults=25&key=' +
      encodeURIComponent(secret),
    {},
    fetchImpl,
  );
  const out = [];
  for (const thread of data.items || []) {
    const snippet = (thread.snippet && thread.snippet.topLevelComment && thread.snippet.topLevelComment.snippet) || {};
    out.push({
      platform: 'youtube',
      kind: 'comment',
      sourceId: String((thread.snippet && thread.snippet.topLevelComment && thread.snippet.topLevelComment.id) || thread.id || ''),
      threadId: String(thread.id || ''),
      author: snippet.authorDisplayName || 'YouTube',
      handle: snippet.authorChannelUrl ? 'YouTube' : '',
      subject: 'Comment on your video',
      text: clip(snippet.textDisplay),
      url: (thread.snippet && thread.snippet.topLevelComment && thread.snippet.topLevelComment.id)
        ? 'https://www.youtube.com/watch?v=' + ((thread.snippet && thread.snippet.videoId) || '')
        : '',
      date: isoDate(snippet.publishedAt),
      raw: { commentId: (thread.snippet && thread.snippet.topLevelComment && thread.snippet.topLevelComment.id) || '' },
    });
  }
  return out;
}

/* ------------------------------------------------------------------ bridge */

function createSocialBridge({ vault, fetchImpl } = {}) {
  async function readAccounts() {
    if (!vault) return [];
    try {
      const list = await vault.get('social:accounts');
      return Array.isArray(list) ? list : [];
    } catch (_) {
      return [];
    }
  }

  async function writeAccounts(list) {
    if (!vault) throw new Error('The vault is not available');
    await vault.set('social:accounts', list, { metadata: { type: 'social-accounts' } });
  }

  async function readSecret(id) {
    if (!vault) return '';
    try {
      const stored = await vault.get('social:secret:' + id);
      return String((stored && stored.secret) || '');
    } catch (_) {
      return '';
    }
  }

  function publicAccount(account) {
    const info = platformInfo(account.platform) || {};
    return {
      id: account.id,
      platform: account.platform,
      platformLabel: info.label || account.platform,
      label: account.label,
      handle: account.handle,
      targetId: account.targetId,
      addedAt: account.addedAt,
      lastSyncAt: account.lastSyncAt || 0,
      error: account.error || '',
      canReply: Boolean(info.canReply),
    };
  }

  async function listAccounts() {
    return (await readAccounts()).map(publicAccount);
  }

  async function addAccount(input = {}) {
    const platform = String(input.platform || '').trim().toLowerCase();
    const info = platformInfo(platform);
    if (!info) throw new Error('Pick a social platform');
    const secret = String(input.secret || '');
    if (!secret) throw new Error(info.secretLabel + ' is required');
    const handle = String(input.handle || '').trim();
    const targetId = String(input.targetId || '').trim();
    if (platform === 'bluesky' && !handle) throw new Error('A Bluesky handle is required');
    if (platform !== 'bluesky' && !targetId) throw new Error(info.targetLabel + ' is required');

    const accounts = await readAccounts();
    if (accounts.some((account) => account.platform === platform && (account.handle === handle) && (account.targetId === targetId))) {
      throw new Error('That account is already added');
    }
    const id = crypto.randomUUID();
    const account = {
      id,
      platform,
      label: String(input.label || handle || targetId || info.label).trim(),
      handle,
      targetId,
      addedAt: Date.now(),
      lastSyncAt: 0,
      error: '',
    };
    await vault.set('social:secret:' + id, { secret }, { metadata: { type: 'social-secret', accountId: id } });
    accounts.push(account);
    await writeAccounts(accounts);
    return publicAccount(account);
  }

  async function removeAccount(id) {
    const accounts = await readAccounts();
    const next = accounts.filter((account) => account.id !== id);
    if (next.length === accounts.length) return false;
    await writeAccounts(next);
    try {
      await vault.delete('social:secret:' + id);
    } catch (_) {}
    return true;
  }

  async function updateAccount(id, patch) {
    const accounts = await readAccounts();
    const account = accounts.find((entry) => entry.id === id);
    if (!account) return;
    Object.assign(account, patch);
    await writeAccounts(accounts);
  }

  async function pull(account) {
    const secret = await readSecret(account.id);
    if (!secret) throw new Error('This account has no stored key');
    if (account.platform === 'bluesky') return pullBluesky(account, secret, fetchImpl);
    if (account.platform === 'facebook') return pullFacebook(account, secret, fetchImpl);
    if (account.platform === 'instagram') return pullInstagram(account, secret, fetchImpl);
    if (account.platform === 'threads') return pullThreads(account, secret, fetchImpl);
    if (account.platform === 'linkedin') return pullLinkedIn(account, secret, fetchImpl);
    if (account.platform === 'youtube') return pullYouTube(account, secret, fetchImpl);
    throw new Error('Unknown social platform "' + account.platform + '"');
  }

  async function sync(id) {
    const accounts = await readAccounts();
    const targets = id ? accounts.filter((account) => account.id === id) : accounts;
    const messages = [];
    const errors = [];
    for (const account of targets) {
      try {
        const pulled = await pull(account);
        messages.push(
          ...pulled.map((message) => ({
            ...message,
            accountId: account.id,
            accountLabel: account.label,
          })),
        );
        await updateAccount(account.id, { lastSyncAt: Date.now(), error: '' });
      } catch (error) {
        const message = error && error.message ? error.message : String(error);
        errors.push({ id: account.id, platform: account.platform, error: message });
        await updateAccount(account.id, { lastSyncAt: Date.now(), error: message });
      }
    }
    return { messages, errors };
  }

  async function reply({ message, text } = {}) {
    if (!message) throw new Error('Pick a message first');
    const body = clip(String(text || '').trim(), 2000);
    if (!body) throw new Error('Write a reply first');
    const accounts = await readAccounts();
    const account = accounts.find((entry) => entry.id === message.accountId);
    if (!account) throw new Error('This account is no longer connected');
    const info = platformInfo(account.platform);
    if (!info || !info.canReply) throw new Error('This platform does not take replies from the app');
    const secret = await readSecret(account.id);
    if (!secret) throw new Error('This account has no stored key');
    const raw = message.raw || {};

    if (account.platform === 'bluesky') return replyBluesky(account, secret, message, body, fetchImpl);

    if (account.platform === 'facebook') {
      if (!raw.commentId) throw new Error('This comment has no id');
      const form = formBody({ message: body, access_token: secret });
      await fetchJson(GRAPH + '/' + encodeURIComponent(raw.commentId) + '/comments', { method: 'POST', ...form }, fetchImpl);
      return { ok: true };
    }

    if (account.platform === 'instagram') {
      if (!raw.commentId) throw new Error('This comment has no id');
      const form = formBody({ message: body, access_token: secret });
      await fetchJson(GRAPH + '/' + encodeURIComponent(raw.commentId) + '/replies', { method: 'POST', ...form }, fetchImpl);
      return { ok: true };
    }

    if (account.platform === 'threads') {
      if (!raw.replyId) throw new Error('This reply has no id');
      const form = formBody({ media_type: 'TEXT', text: body, access_token: secret });
      await fetchJson(THREADS + '/' + encodeURIComponent(raw.replyId) + '/replies', { method: 'POST', ...form }, fetchImpl);
      return { ok: true };
    }

    throw new Error('This platform does not take replies from the app');
  }

  function platforms() {
    return PLATFORMS.map((entry) => ({ ...entry }));
  }

  return { listAccounts, addAccount, removeAccount, sync, reply, platforms };
}

module.exports = {
  createSocialBridge,
  PLATFORMS,
  platformInfo,
  pullBluesky,
  pullFacebook,
  pullInstagram,
  pullThreads,
  pullLinkedIn,
  pullYouTube,
  replyBluesky,
};
