// services/unified-feed.js
// Unified feed engine. One normalized item shape for RSS, Atom and JSON Feed,
// so YouTube/Bluesky/X timelines served through RSSHub sit next to articles.
//
// The store is plain JSON on disk: no native module, no daemon, and it survives
// a crash mid-write because writes go through a temp file + rename.

const fsp = require('fs/promises');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { URL } = require('url');

const MAX_FEED_BYTES = 4 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15000;
const MAX_ITEMS = 3000;
const MAX_ITEMS_PER_FEED = 300;

function decodeEntities(value) {
  return String(value)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function stripTags(value) {
  return decodeEntities(String(value || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function isoDate(value) {
  if (!value) return '';
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : '';
}

function firstTag(block, names) {
  for (const name of names) {
    const re = new RegExp('<' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b[^>]*>([\\s\\S]*?)</' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '>', 'i');
    const match = re.exec(block);
    if (match) return decodeEntities(match[1]).trim();
  }
  return '';
}

function attrValue(tagText, name) {
  const re = new RegExp(name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i');
  const match = re.exec(tagText);
  return match ? decodeEntities(match[1] ?? match[2] ?? match[3] ?? '') : '';
}

function firstImage(html) {
  const match = /<img[^>]+src\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(String(html || ''));
  return match ? (match[1] || match[2] || '') : '';
}

function itemId(feedId, link, guid, title) {
  const seed = guid || link || title || '';
  return feedId + ':' + crypto.createHash('sha1').update(String(seed)).digest('hex').slice(0, 16);
}

function parseRss(body, sourceUrl) {
  const channelTitle = firstTag(body, ['title']);
  const channelImage = firstTag(body, ['url']);
  const blocks = body.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) || [];
  const feedId = sourceUrl;
  return {
    title: stripTags(channelTitle),
    image: channelImage,
    items: blocks.map((block) => {
      const title = stripTags(firstTag(block, ['title']));
      const link = firstTag(block, ['link']).trim() || attrValue(/<link\b[^>]*>/i.exec(block)?.[0] || '', 'href');
      const guid = firstTag(block, ['guid', 'id']);
      const summaryHtml = firstTag(block, ['description', 'summary', 'content:encoded', 'content']);
      const enclosure = /<enclosure\b[^>]*>/i.exec(block)?.[0] || '';
      const media = /<media:content\b[^>]*>/i.exec(block)?.[0] || '';
      const image = attrValue(media, 'url') || (/image\//i.test(attrValue(enclosure, 'type')) ? attrValue(enclosure, 'url') : '') || firstImage(summaryHtml);
      const published = isoDate(firstTag(block, ['pubDate', 'published', 'updated', 'dc:date']));
      return {
        id: itemId(feedId, link, guid, title),
        feedId,
        title: title || '(untitled)',
        link,
        author: stripTags(firstTag(block, ['dc:creator', 'author', 'name'])),
        published,
        summary: stripTags(summaryHtml).slice(0, 600),
        image,
        kind: /youtube|vimeo|video/i.test(link + ' ' + title) ? 'video' : 'article',
      };
    }),
  };
}

function parseAtom(body, sourceUrl) {
  const feedTitle = firstTag(body, ['title']);
  const blocks = body.match(/<entry\b[^>]*>[\s\S]*?<\/entry>/gi) || [];
  const feedId = sourceUrl;
  return {
    title: stripTags(feedTitle),
    image: '',
    items: blocks.map((block) => {
      const links = block.match(/<link\b[^>]*>/gi) || [];
      const alternate = links.find((tag) => /rel\s*=\s*["']alternate["']/i.test(tag)) || links[0] || '';
      const link = attrValue(alternate, 'href');
      const title = stripTags(firstTag(block, ['title']));
      const id = firstTag(block, ['id']);
      const summaryHtml = firstTag(block, ['summary', 'content']);
      return {
        id: itemId(feedId, link, id, title),
        feedId,
        title: title || '(untitled)',
        link,
        author: stripTags(firstTag(block, ['name', 'author'])),
        published: isoDate(firstTag(block, ['published', 'updated'])),
        summary: stripTags(summaryHtml).slice(0, 600),
        image: firstImage(summaryHtml),
        kind: /youtube|vimeo|video/i.test(link + ' ' + title) ? 'video' : 'article',
      };
    }),
  };
}

function parseJsonFeed(body, sourceUrl) {
  let data;
  try {
    data = JSON.parse(body);
  } catch (_) {
    return null;
  }
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const feedId = sourceUrl;
  return {
    title: String(data.title || ''),
    image: String(data.icon || data.favicon || ''),
    items: rawItems.map((item) => {
      const link = String(item.url || item.external_url || '');
      const title = String(item.title || '');
      const content = String(item.content_html || item.content_text || item.summary || '');
      return {
        id: itemId(feedId, link, String(item.id || ''), title),
        feedId,
        title: title || '(untitled)',
        link,
        author: String((item.author && item.author.name) || ''),
        published: isoDate(item.date_published || item.date_modified),
        summary: stripTags(content).slice(0, 600),
        image: String(item.image || item.banner_image || firstImage(content)),
        kind: 'article',
      };
    }),
  };
}

function parseFeed(body, sourceUrl = '') {
  const text = String(body || '').trim();
  if (!text) return null;
  if (text.startsWith('{')) return parseJsonFeed(text, sourceUrl);
  if (/<feed\b/i.test(text)) return parseAtom(text, sourceUrl);
  if (/<rss\b|<channel\b|<rdf:RDF/i.test(text)) return parseRss(text, sourceUrl);
  return null;
}

function isAllowedFeedUrl(value) {
  try {
    const parsed = new URL(value);
    return /^https?:$/.test(parsed.protocol);
  } catch (_) {
    return false;
  }
}

function fetchText(target, redirects = 0) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(target);
    } catch (_) {
      reject(new Error('Not a valid URL'));
      return;
    }
    if (!/^https?:$/.test(parsed.protocol)) {
      reject(new Error('Feeds must use http or https'));
      return;
    }
    const lib = parsed.protocol === 'https:' ? https : http;
    const request = lib.get(
      parsed,
      {
        headers: {
          'user-agent': 'AKRA-Feed/1.0 (+https://github.com/Zivaihq/AKRA)',
          accept: 'application/rss+xml,application/atom+xml,application/feed+json,application/json,text/xml;q=0.9,*/*;q=0.5',
        },
      },
      (response) => {
        const status = response.statusCode || 0;
        if (status >= 300 && status < 400 && response.headers.location && redirects < 3) {
          response.resume();
          let next;
          try {
            next = new URL(response.headers.location, parsed).toString();
          } catch (_) {
            reject(new Error('Bad redirect'));
            return;
          }
          resolve(fetchText(next, redirects + 1));
          return;
        }
        if (status < 200 || status >= 300) {
          response.resume();
          reject(new Error('Feed returned HTTP ' + status));
          return;
        }
        const chunks = [];
        let size = 0;
        response.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_FEED_BYTES) {
            response.destroy();
            reject(new Error('Feed is too large'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        response.on('error', () => reject(new Error('Could not read the feed')));
      },
    );
    request.setTimeout(FETCH_TIMEOUT_MS, () => {
      request.destroy();
      reject(new Error('Feed timed out'));
    });
    request.on('error', () => reject(new Error('Could not reach the feed')));
  });
}

function createFeedStore({ filePath = '' } = {}) {
  let feeds = [];
  let items = [];
  let loaded = false;
  let writeChain = Promise.resolve();

  async function load() {
    if (loaded) return;
    loaded = true;
    if (!filePath) return;
    try {
      const raw = await fsp.readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      feeds = Array.isArray(parsed.feeds) ? parsed.feeds : [];
      items = Array.isArray(parsed.items) ? parsed.items : [];
      // Heal stores written before items were keyed by the feed's own id.
      const byUrl = new Map(feeds.map((feed) => [feed.url, feed.id]));
      items = items.map((item) => (byUrl.has(item.feedId) ? { ...item, feedId: byUrl.get(item.feedId) } : item));
    } catch (_) {}
  }

  function persist() {
    if (!filePath) return writeChain;
    const payload = JSON.stringify({ feeds, items });
    const temp = filePath + '.tmp';
    writeChain = writeChain
      .then(async () => {
        await fsp.mkdir(path.dirname(filePath), { recursive: true });
        await fsp.writeFile(temp, payload);
        await fsp.rename(temp, filePath);
      })
      .catch(() => {});
    return writeChain;
  }

  async function listFeeds() {
    await load();
    return feeds.map((feed) => ({ ...feed }));
  }

  async function addFeed({ url, title = '', kind = 'feed' }) {
    await load();
    if (!isAllowedFeedUrl(url)) throw new Error('Feed URL must be http(s)');
    const existing = feeds.find((feed) => feed.url === url);
    if (existing) return existing;
    const feed = { id: crypto.randomUUID(), url, title, kind, addedAt: Date.now(), fetchedAt: 0, error: '' };
    feeds.unshift(feed);
    await persist();
    return feed;
  }

  async function removeFeed(id) {
    await load();
    const before = feeds.length;
    feeds = feeds.filter((feed) => feed.id !== id);
    items = items.filter((item) => item.feedId !== id);
    if (feeds.length !== before) await persist();
    return feeds.length !== before;
  }

  async function mergeItems(feedId, nextItems) {
    await load();
    const seen = new Set(items.map((item) => item.id));
    // Parsed items carry the source URL; the store keys feeds by their own id,
    // so re-stamp them here or per-feed filtering silently returns nothing.
    const fresh = nextItems
      .filter((item) => item && item.id && !seen.has(item.id))
      .map((item) => ({ ...item, feedId }))
      .slice(0, MAX_ITEMS_PER_FEED);
    items = fresh.concat(items);
    items.sort((a, b) => String(b.published || '').localeCompare(String(a.published || '')));
    if (items.length > MAX_ITEMS) items = items.slice(0, MAX_ITEMS);
    await persist();
    return fresh.length;
  }

  async function markFetched(feedId, { error = '' } = {}) {
    await load();
    const feed = feeds.find((entry) => entry.id === feedId);
    if (!feed) return;
    feed.fetchedAt = Date.now();
    feed.error = error;
    await persist();
  }

  async function listItems({ feedId = '', limit = 200, query = '' } = {}) {
    await load();
    const q = String(query || '').trim().toLowerCase();
    return items
      .filter((item) => (!feedId || item.feedId === feedId))
      .filter((item) => {
        if (!q) return true;
        return (item.title + ' ' + item.summary + ' ' + item.author).toLowerCase().includes(q);
      })
      .slice(0, Math.max(1, Math.min(Number(limit) || 200, 500)))
      .map((item) => ({ ...item }));
  }

  return { listFeeds, addFeed, removeFeed, mergeItems, markFetched, listItems };
}

function createFeedService({ store, fetchImpl = fetchText } = {}) {
  async function refresh(id = '') {
    const feeds = await store.listFeeds();
    const targets = id ? feeds.filter((feed) => feed.id === id) : feeds;
    const summary = [];
    for (const feed of targets) {
      try {
        const body = await fetchImpl(feed.url);
        const parsed = parseFeed(body, feed.url);
        if (!parsed) throw new Error('That URL is not an RSS, Atom or JSON feed');
        const added = await store.mergeItems(feed.id, parsed.items);
        await store.markFetched(feed.id, { error: '' });
        summary.push({ id: feed.id, ok: true, added, title: parsed.title || feed.title });
      } catch (error) {
        await store.markFetched(feed.id, { error: error.message });
        summary.push({ id: feed.id, ok: false, error: error.message });
      }
    }
    return summary;
  }

  return { refresh };
}

module.exports = {
  parseFeed,
  parseRss,
  parseAtom,
  parseJsonFeed,
  createFeedStore,
  createFeedService,
  isAllowedFeedUrl,
  stripTags,
};
