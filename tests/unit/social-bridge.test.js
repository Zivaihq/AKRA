// tests/unit/social-bridge.test.js

import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { createSocialBridge, pullBluesky, pullFacebook, pullYouTube } = require('../../services/social-bridge.js');

function fakeVault() {
  const store = new Map();
  return {
    store,
    get: vi.fn(async (key) => (store.has(key) ? store.get(key) : null)),
    set: vi.fn(async (key, value) => {
      store.set(key, value);
    }),
    delete: vi.fn(async (key) => store.delete(key)),
  };
}

function reply(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

const account = {
  id: 'acct-1',
  platform: 'bluesky',
  label: 'Me',
  handle: 'me.bsky.social',
  targetId: '',
};

describe('Social bridge accounts', () => {
  it('stores the secret in the vault, never in the account list', async () => {
    const vault = fakeVault();
    const bridge = createSocialBridge({ vault, fetchImpl: vi.fn() });
    const created = await bridge.addAccount({ platform: 'bluesky', handle: 'me.bsky.social', secret: 'app-pass' });
    expect(created.id).toBeTruthy();
    expect(JSON.stringify(await bridge.listAccounts())).not.toContain('app-pass');
    expect(vault.store.get('social:secret:' + created.id)).toEqual({ secret: 'app-pass' });
    expect(vault.store.get('social:accounts')).toHaveLength(1);
  });

  it('needs the fields the platform asks for', async () => {
    const bridge = createSocialBridge({ vault: fakeVault(), fetchImpl: vi.fn() });
    await expect(bridge.addAccount({ platform: 'bluesky', secret: 'x' })).rejects.toThrow(/handle/i);
    await expect(bridge.addAccount({ platform: 'facebook', secret: 'x' })).rejects.toThrow(/page id/i);
    await expect(bridge.addAccount({ platform: 'nope', secret: 'x' })).rejects.toThrow(/platform/i);
    await expect(bridge.addAccount({ platform: 'bluesky', handle: 'me', secret: '' })).rejects.toThrow(/password/i);
  });

  it('removes the account and its secret', async () => {
    const vault = fakeVault();
    const bridge = createSocialBridge({ vault, fetchImpl: vi.fn() });
    const created = await bridge.addAccount({ platform: 'bluesky', handle: 'me.bsky.social', secret: 's' });
    expect(await bridge.removeAccount(created.id)).toBe(true);
    expect(await bridge.listAccounts()).toHaveLength(0);
    expect(vault.store.has('social:secret:' + created.id)).toBe(false);
  });
});

describe('Bluesky driver', () => {
  it('reads mentions, replies and DMs into the shared shape', async () => {
    const fetchImpl = vi.fn(async (url) => {
      if (String(url).includes('createSession')) {
        return reply({ accessJwt: 'jwt', did: 'did:me', handle: 'me.bsky.social' });
      }
      if (String(url).includes('listNotifications')) {
        return reply({
          notifications: [
            {
              reason: 'reply',
              uri: 'at://did:me/app.bsky.feed.post/abc',
              cid: 'cid-1',
              indexedAt: '2026-12-01T10:00:00Z',
              author: { handle: 'ada.bsky.social', displayName: 'Ada' },
              record: { text: 'Nice post', reply: { root: { uri: 'at://did:me/app.bsky.feed.post/root', cid: 'root-cid' } } },
            },
            { reason: 'like', uri: 'at://x', author: { handle: 'x' }, record: {} },
          ],
        });
      }
      if (String(url).includes('listConvs')) {
        return reply({
          convs: [
            {
              id: 'conv-1',
              members: [{ did: 'did:me', handle: 'me.bsky.social' }, { did: 'did:other', handle: 'grace.bsky.social', displayName: 'Grace' }],
              lastMessage: { text: 'Hi there', sentAt: '2026-12-02T09:00:00Z' },
            },
          ],
        });
      }
      return reply({});
    });

    const messages = await pullBluesky(account, 'app-pass', fetchImpl);
    expect(messages).toHaveLength(2);
    const comment = messages.find((message) => message.kind === 'comment');
    expect(comment.author).toBe('Ada');
    expect(comment.text).toBe('Nice post');
    expect(comment.url).toContain('bsky.app/profile/ada.bsky.social');
    expect(comment.raw.rootCid).toBe('root-cid');
    const dm = messages.find((message) => message.kind === 'dm');
    expect(dm.author).toBe('Grace');
    expect(dm.raw.convoId).toBe('conv-1');
  });

  it('reports an API error instead of a silent empty sync', async () => {
    const fetchImpl = vi.fn(async () => reply({ error: 'Invalid identifier or password' }, 401));
    await expect(pullBluesky(account, 'bad', fetchImpl)).rejects.toThrow(/Invalid identifier/);
  });
});

describe('Meta and YouTube drivers', () => {
  it('reads Facebook page comments', async () => {
    const fetchImpl = vi.fn(async () =>
      reply({
        data: [
          {
            id: 'post-1',
            permalink_url: 'https://facebook.com/p',
            comments: {
              data: [{ id: 'c-1', message: 'Great', from: { name: 'Ada' }, created_time: '2026-12-01T10:00:00Z' }],
            },
          },
        ],
      }),
    );
    const messages = await pullFacebook({ id: 'a', platform: 'facebook', targetId: 'page-1' }, 'token', fetchImpl);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ platform: 'facebook', kind: 'comment', author: 'Ada', text: 'Great' });
    expect(messages[0].raw.commentId).toBe('c-1');
  });

  it('reads YouTube comments', async () => {
    const fetchImpl = vi.fn(async () =>
      reply({
        items: [
          {
            id: 'thread-1',
            snippet: {
              videoId: 'vid',
              topLevelComment: {
                id: 'yc-1',
                snippet: { authorDisplayName: 'Grace', textDisplay: 'Nice video', publishedAt: '2026-12-03T08:00:00Z' },
              },
            },
          },
        ],
      }),
    );
    const messages = await pullYouTube({ platform: 'youtube', targetId: 'chan-1' }, 'key', fetchImpl);
    expect(messages[0]).toMatchObject({ platform: 'youtube', author: 'Grace', text: 'Nice video' });
  });
});

describe('Replying', () => {
  it('posts a Bluesky reply to the right parent', async () => {
    const calls = [];
    const fetchImpl = vi.fn(async (url, options) => {
      calls.push({ url, options });
      if (String(url).includes('createSession')) return reply({ accessJwt: 'jwt', did: 'did:me' });
      return reply({ uri: 'at://new', cid: 'new-cid' });
    });
    const vault = fakeVault();
    const bridge = createSocialBridge({ vault, fetchImpl });
    const created = await bridge.addAccount({ platform: 'bluesky', handle: 'me.bsky.social', secret: 's' });
    const result = await bridge.reply({
      message: {
        accountId: created.id,
        platform: 'bluesky',
        kind: 'comment',
        raw: { uri: 'at://parent', cid: 'parent-cid', rootUri: 'at://root', rootCid: 'root-cid' },
      },
      text: 'Thanks',
    });
    expect(result.ok).toBe(true);
    const create = calls.find((call) => String(call.url).includes('createRecord'));
    const body = JSON.parse(create.options.body);
    expect(body.record.text).toBe('Thanks');
    expect(body.record.reply.parent).toEqual({ uri: 'at://parent', cid: 'parent-cid' });
    expect(body.record.reply.root).toEqual({ uri: 'at://root', cid: 'root-cid' });
  });

  it('refuses a reply on a read-only platform', async () => {
    const vault = fakeVault();
    const bridge = createSocialBridge({ vault, fetchImpl: vi.fn() });
    const created = await bridge.addAccount({ platform: 'youtube', targetId: 'chan', secret: 'key' });
    await expect(
      bridge.reply({ message: { accountId: created.id, platform: 'youtube', raw: {} }, text: 'Hi' }),
    ).rejects.toThrow(/does not take replies/i);
  });
});
