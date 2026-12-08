// tests/unit/unified-feed.test.js

import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'module';
import os from 'os';
import fsp from 'fs/promises';
import path from 'path';

const require = createRequire(import.meta.url);
const {
  parseFeed,
  createFeedStore,
  createFeedService,
  isAllowedFeedUrl,
  stripTags,
} = require('../../services/unified-feed.js');

const RSS = `<?xml version="1.0"?>
<rss version="2.0"><channel>
  <title>Example &amp; Friends</title>
  <item>
    <title><![CDATA[First <b>post</b>]]></title>
    <link>https://example.com/first</link>
    <guid>guid-1</guid>
    <pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate>
    <description><![CDATA[<p>Hello <img src="https://example.com/a.png"> world</p>]]></description>
    <dc:creator>Ada</dc:creator>
  </item>
  <item>
    <title>Second</title>
    <link>https://youtube.com/watch?v=abc</link>
    <pubDate>Mon, 30 Nov 2026 10:00:00 GMT</pubDate>
    <description>Clip</description>
    <enclosure url="https://i.ytimg.com/vi/abc/hq.jpg" type="image/jpeg" />
  </item>
</channel></rss>`;

const ATOM = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Atom Feed</title>
  <entry>
    <title>Entry one</title>
    <id>urn:1</id>
    <link rel="alternate" href="https://example.org/one"/>
    <updated>2026-12-01T09:00:00Z</updated>
    <summary>Summary text</summary>
    <author><name>Grace</name></author>
  </entry>
</feed>`;

describe('Feed parsing', () => {
  it('parses RSS items, CDATA, images and dates', () => {
    const feed = parseFeed(RSS, 'https://example.com/rss');
    expect(feed.title).toBe('Example & Friends');
    expect(feed.items).toHaveLength(2);
    const [first, second] = feed.items;
    expect(first.title).toBe('First post');
    expect(first.link).toBe('https://example.com/first');
    expect(first.author).toBe('Ada');
    expect(first.image).toBe('https://example.com/a.png');
    expect(first.published).toBe('2026-12-01T10:00:00.000Z');
    expect(first.summary).toContain('Hello');
    expect(second.kind).toBe('video');
    expect(second.image).toBe('https://i.ytimg.com/vi/abc/hq.jpg');
  });

  it('parses Atom entries', () => {
    const feed = parseFeed(ATOM, 'https://example.org/atom');
    expect(feed.title).toBe('Atom Feed');
    expect(feed.items[0].title).toBe('Entry one');
    expect(feed.items[0].link).toBe('https://example.org/one');
    expect(feed.items[0].author).toBe('Grace');
  });

  it('parses JSON Feed', () => {
    const json = JSON.stringify({
      version: 'https://jsonfeed.org/version/1.1',
      title: 'JSON feed',
      items: [{ id: '1', url: 'https://j.example/1', title: 'J1', content_text: 'Body', date_published: '2026-11-01T00:00:00Z' }],
    });
    const feed = parseFeed(json, 'https://j.example/feed.json');
    expect(feed.title).toBe('JSON feed');
    expect(feed.items[0].summary).toBe('Body');
    expect(feed.items[0].link).toBe('https://j.example/1');
  });

  it('returns null for something that is not a feed', () => {
    expect(parseFeed('<html><body>nope</body></html>', 'https://example.com')).toBeNull();
    expect(parseFeed('', '')).toBeNull();
  });

  it('only accepts http(s) feed URLs', () => {
    expect(isAllowedFeedUrl('https://example.com/rss')).toBe(true);
    expect(isAllowedFeedUrl('http://localhost:1200/youtube/user/x')).toBe(true);
    expect(isAllowedFeedUrl('file:///etc/passwd')).toBe(false);
    expect(isAllowedFeedUrl('nonsense')).toBe(false);
  });

  it('strips tags and decodes entities for summaries', () => {
    expect(stripTags('<p>Tom &amp; Jerry</p>')).toBe('Tom & Jerry');
  });
});

describe('Feed store', () => {
  it('adds feeds, rejects duplicates and refuses non-http URLs', async () => {
    const store = createFeedStore();
    const feed = await store.addFeed({ url: 'https://example.com/rss' });
    expect(feed.id).toBeTruthy();
    const again = await store.addFeed({ url: 'https://example.com/rss' });
    expect(again.id).toBe(feed.id);
    expect(await store.listFeeds()).toHaveLength(1);
    await expect(store.addFeed({ url: 'ftp://nope' })).rejects.toThrow(/http/i);
  });

  it('de-duplicates items and orders newest first', async () => {
    const store = createFeedStore();
    const feed = await store.addFeed({ url: 'https://example.com/rss' });
    const first = await store.mergeItems(feed.id, [
      { id: feed.id + ':a', title: 'A', published: '2026-01-01T00:00:00Z' },
      { id: feed.id + ':b', title: 'B', published: '2026-02-01T00:00:00Z' },
    ]);
    expect(first).toBe(2);
    const second = await store.mergeItems(feed.id, [
      { id: feed.id + ':a', title: 'A', published: '2026-01-01T00:00:00Z' },
      { id: feed.id + ':c', title: 'C', published: '2026-03-01T00:00:00Z' },
    ]);
    expect(second).toBe(1);
    const items = await store.listItems();
    expect(items.map((item) => item.title)).toEqual(['C', 'B', 'A']);
    expect(await store.listItems({ query: 'b' })).toHaveLength(1);
    // Items must be keyed by the store's feed id, not the fetched URL.
    expect(await store.listItems({ feedId: feed.id })).toHaveLength(3);
    expect(await store.listItems({ feedId: 'someone-else' })).toHaveLength(0);
  });

  it('persists to disk and reloads', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'akra-feed-'));
    const file = path.join(dir, 'feeds.json');
    try {
      const store = createFeedStore({ filePath: file });
      const feed = await store.addFeed({ url: 'https://example.com/rss' });
      await store.mergeItems(feed.id, [{ id: 'x:1', title: 'X', published: '2026-01-01T00:00:00Z' }]);
      const reopened = createFeedStore({ filePath: file });
      expect(await reopened.listFeeds()).toHaveLength(1);
      expect(await reopened.listItems()).toHaveLength(1);
    } finally {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });

  it('heals items that were stored under the feed URL', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'akra-feed-migrate-'));
    const file = path.join(dir, 'feeds.json');
    try {
      await fsp.writeFile(file, JSON.stringify({
        feeds: [{ id: 'feed-1', url: 'https://example.com/rss', title: 'T' }],
        items: [{ id: 'x:1', feedId: 'https://example.com/rss', title: 'Old', published: '2026-01-01T00:00:00Z' }],
      }));
      const store = createFeedStore({ filePath: file });
      const items = await store.listItems({ feedId: 'feed-1' });
      expect(items).toHaveLength(1);
      expect(items[0].feedId).toBe('feed-1');
    } finally {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });

  it('records feed errors and keeps other feeds working', async () => {
    const store = createFeedStore();
    const good = await store.addFeed({ url: 'https://example.com/good' });
    const bad = await store.addFeed({ url: 'https://example.com/bad' });
    const fetchImpl = vi.fn(async (url) => {
      if (url.includes('bad')) throw new Error('nope');
      return RSS;
    });
    const service = createFeedService({ store, fetchImpl });
    const summary = await service.refresh();
    expect(summary.find((entry) => entry.id === good.id).ok).toBe(true);
    expect(summary.find((entry) => entry.id === bad.id).ok).toBe(false);
    const feeds = await store.listFeeds();
    expect(feeds.find((feed) => feed.id === bad.id).error).toBe('nope');
    expect(await store.listItems()).toHaveLength(2);
    expect(await store.listItems({ feedId: good.id })).toHaveLength(2);
  });
});
