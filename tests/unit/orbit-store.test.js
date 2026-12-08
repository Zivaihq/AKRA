// tests/unit/orbit-store.test.js
// Pure helpers behind the Orbit panel backend.

import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const {
  classifyExt,
  safeName,
  extOf,
  hashBuffer,
  isInside,
  parseLinkMeta,
  isBlockedHost,
} = require('../../services/orbit-store.js');

describe('Orbit store helpers', () => {
  it('classifies extensions into Orbit kinds', () => {
    expect(classifyExt('png')).toBe('image');
    expect(classifyExt('JPG')).toBe('image');
    expect(classifyExt('mp4')).toBe('video');
    expect(classifyExt('m4a')).toBe('audio');
    expect(classifyExt('pdf')).toBe('pdf');
    expect(classifyExt('md')).toBe('text');
    expect(classifyExt('dmg')).toBe('file');
    expect(classifyExt('')).toBe('file');
    expect(classifyExt(undefined)).toBe('file');
  });

  it('reads the extension from a path, ignoring dotfiles', () => {
    expect(extOf('/tmp/photo.JPEG')).toBe('jpeg');
    expect(extOf('C:\\Users\\me\\notes.md')).toBe('md');
    expect(extOf('.env')).toBe('');
    expect(extOf('archive.tar.gz')).toBe('gz');
    expect(extOf('noext')).toBe('');
  });

  it('keeps stored names readable but filesystem safe', () => {
    expect(safeName('My Screenshot 2026.png')).toBe('My-Screenshot-2026.png');
    expect(safeName('../../etc/passwd')).toBe('passwd');
    expect(safeName('')).toBe('file');
    expect(safeName('***')).toBe('file');
    expect(safeName('a'.repeat(200)).length).toBeLessThanOrEqual(80);
  });

  it('hashes identical content identically', () => {
    const a = Buffer.from('same');
    const b = Buffer.from('same');
    expect(hashBuffer(a)).toBe(hashBuffer(b));
    expect(hashBuffer(a)).toHaveLength(64);
    expect(hashBuffer(Buffer.from('other'))).not.toBe(hashBuffer(a));
  });

  it('only treats paths strictly inside the store as removable', () => {
    const base = '/Users/me/Library/Application Support/ARGON/orbit';
    expect(isInside(base, base + '/abc-photo.png')).toBe(true);
    expect(isInside(base, base + '-evil/photo.png')).toBe(false);
    expect(isInside(base, base)).toBe(false);
    expect(isInside(base, '/tmp/photo.png')).toBe(false);
    expect(isInside(base, '')).toBe(false);
  });

  it('blocks loopback and private link targets', () => {
    expect(isBlockedHost('localhost')).toBe(true);
    expect(isBlockedHost('127.0.0.1')).toBe(true);
    expect(isBlockedHost('10.0.0.5')).toBe(true);
    expect(isBlockedHost('192.168.1.4')).toBe(true);
    expect(isBlockedHost('172.20.1.1')).toBe(true);
    expect(isBlockedHost('169.254.1.1')).toBe(true);
    expect(isBlockedHost('[::1]')).toBe(true);
    expect(isBlockedHost('example.com')).toBe(false);
    expect(isBlockedHost('sub.example.co.uk')).toBe(false);
  });

  it('extracts Open Graph metadata and falls back to <title>', () => {
    const html = `
      <html><head>
        <title>  Fallback &amp; title </title>
        <meta property="og:title" content="Real Title" />
        <meta name="description" content="A  long
          description" />
        <meta property="og:image" content="/preview.png" />
      </head></html>`;
    expect(parseLinkMeta(html, 'https://example.com/post')).toEqual({
      title: 'Real Title',
      description: 'A long description',
      image: 'https://example.com/preview.png',
    });
  });

  it('returns null when a page has nothing worth saving', () => {
    expect(parseLinkMeta('<html><body>hi</body></html>', 'https://example.com')).toBeNull();
    expect(parseLinkMeta('', 'https://example.com')).toBeNull();
  });

  it('drops non-http image URLs', () => {
    const html = '<meta property="og:title" content="T" /><meta property="og:image" content="javascript:alert(1)" />';
    const meta = parseLinkMeta(html, 'https://example.com');
    expect(meta.title).toBe('T');
    expect(meta.image).toBe('');
  });
});
