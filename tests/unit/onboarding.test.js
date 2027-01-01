import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const onb = require('../../native/onboarding.js');

describe('AKRA onboarding native helpers', () => {
  it('normalizes persisted onboarding state safely', () => {
    const base = onb.defaultState();
    expect(base.completed).toBe(false);
    expect(base.skipped).toBe(false);
    expect(base.connectDone).toBe(false);

    const clean = onb.normalizeState({
      completed: true,
      theme: 'dark',
      themeCanvas: 'lines',
      steps: { orbit: { botId: 'b1' } },
    });
    expect(clean.theme).toBe('dark');
    expect(clean.themeCanvas).toBe('lines');
    expect(clean.steps.orbit.botId).toBe('b1');

    const bad = onb.normalizeState({ theme: 'neon', themeCanvas: 'stars', steps: [] });
    expect(bad.theme).toBe('');
    expect(bad.themeCanvas).toBe('');
    expect(bad.steps).toEqual({});
  });

  it('normalizes t3 pool subscriptions and FreeLLMAPI providers as one source of truth', () => {
    const res = onb.normalizeProviders(
      null,
      {
        sources: [
          { instanceId: 'claude-code', driverKind: 'claude', displayName: 'Claude Code', installed: true, enabled: true, availability: 'available', authState: 'signed-in' },
          { instanceId: 'grokBuild', driverKind: 'grokBuild', displayName: 'Grok Build', installed: false, enabled: true, availability: 'unavailable', authState: 'unknown' },
        ],
      },
      // FreeLLMAPI GET /api/keys/providers: the real catalog with key state.
      {
        providers: [
          { platform: 'openrouter', name: 'OpenRouter', kind: 'chat', supportsChat: true, keyless: false, configured: true, keyCount: 1, enabledKeyCount: 1, modelCount: 6, bestRank: 50 },
          { platform: 'groq', name: 'Groq', kind: 'chat', supportsChat: true, keyless: false, configured: false, keyCount: 0, enabledKeyCount: 0, modelCount: 7, bestRank: null },
          { platform: 'kilo', name: 'Kilo Gateway', kind: 'chat', supportsChat: true, keyless: true, configured: false, keyCount: 0, enabledKeyCount: 0, modelCount: 6, bestRank: null },
        ],
      },
      // FreeLLMAPI GET /api/keys: the router's own per-key rows.
      [
        { id: 1, platform: 'openrouter', maskedKey: 'sk-or-…9a2b', status: 'healthy', enabled: true, models: [1, 2, 3], lastHealthError: null },
        { id: 2, platform: 'groq', maskedKey: 'gsk_…77cd', status: 'invalid', enabled: true, models: [], lastHealthError: 'rejected the API key' },
      ],
    );
    expect(res.subscriptions).toHaveLength(2);
    expect(res.subscriptions[0].connected).toBe(true);
    expect(res.subscriptions[0].name).toBe('Claude Code');
    expect(res.subscriptions[1].connected).toBe(false);
    expect(res.subscriptions[1].name).toBe('Grok Build');

    const byId = new Map(res.apiKeys.map((k) => [k.id, k]));
    expect(byId.get('openrouter').connected).toBe(true);
    expect(byId.get('openrouter').status).toBe('healthy');
    expect(byId.get('openrouter').last4).toBe('9a2b');
    expect(byId.get('openrouter').modelCount).toBe(6);
    expect(byId.get('groq').connected).toBe(false);
    expect(byId.get('groq').status).toBe('needs a new key');
    expect(byId.get('groq').needsKey).toBe(true);
    expect(byId.get('kilo').keyless).toBe(true);
    expect(byId.get('kilo').detail).toContain('Keyless');
    expect(res.connectedCount).toBe(2); // 1 subscription + openrouter
  });

  it('caps the unconfigured FreeLLMAPI list and always keeps configured providers', () => {
    const providers = [];
    for (let i = 0; i < onb.MAX_UNCONFIGURED_PROVIDERS + 10; i++) {
      providers.push({ platform: 'prov' + i, name: 'Prov ' + i, kind: 'chat', supportsChat: true, keyless: false, configured: false, keyCount: 0, modelCount: 1 });
    }
    providers.push({ platform: 'openrouter', name: 'OpenRouter', kind: 'chat', supportsChat: true, keyless: false, configured: true, keyCount: 2, modelCount: 6 });
    const res = onb.normalizeProviders(null, { sources: [] }, { providers }, []);
    expect(res.apiKeys.some((k) => k.id === 'openrouter')).toBe(true);
    expect(res.apiKeys.length).toBeLessThanOrEqual(onb.MAX_UNCONFIGURED_PROVIDERS + 1);
  });

  it('detects browsers, password managers, memory sources, and bookmarks lazily', () => {
    const home = mkdtempSync(join(tmpdir(), 'akra-onb-home-'));
    try {
      mkdirSync(join(home, 'Library/Application Support/Google/Chrome/Default'), { recursive: true });
      writeFileSync(join(home, 'Library/Application Support/Google/Chrome/Default/Login Data'), '');
      writeFileSync(join(home, 'Library/Application Support/Google/Chrome/Default/Bookmarks'), '{}');
      mkdirSync(join(home, '.claude'), { recursive: true });

      const detected = onb.detectSources(home);
      expect(detected.passwordSources.some((s) => s.id === 'chrome')).toBe(true);
      expect(detected.bookmarkSources.some((s) => s.id === 'chrome')).toBe(true);
      expect(detected.memorySources.find((s) => s.id === 'claude').found).toBe(true);
      expect(detected.memorySources.find((s) => s.id === 'grok').found).toBe(false);
      // Every supported memory source is always listed even when not found locally.
      expect(detected.memorySources.length).toBe(onb.MEMORY_SOURCES.length);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('parses Chrome JSON, Netscape HTML, and Safari bookmark trees and dedupes URLs', () => {
    const fromJson = onb.parseBookmarksJson({
      roots: {
        bookmark_bar: {
          children: [
            { type: 'url', name: 'Example', url: 'https://example.com' },
            { type: 'url', name: 'Skip JS', url: 'javascript:alert(1)' },
          ],
        },
      },
    });
    expect(fromJson).toEqual([{ title: 'Example', url: 'https://example.com' }]);

    const fromHtml = onb.parseBookmarkHtml('<DT><A HREF="https://openai.com">OpenAI</A><A HREF="about:blank">Blank</A>');
    expect(fromHtml).toEqual([{ title: 'OpenAI', url: 'https://openai.com' }]);

    const fromSafari = onb.parseSafariBookmarks({
      Children: [
        { URLString: 'https://apple.com', URIDictionary: { title: 'Apple' } },
      ],
    });
    expect(fromSafari).toEqual([{ title: 'Apple', url: 'https://apple.com' }]);

    const deduped = onb.dedupeBookmarks([
      { title: 'A', url: 'https://example.com' },
      { title: 'B', url: 'https://example.com' },
      { title: 'C', url: 'https://openai.com' },
    ]);
    expect(deduped).toHaveLength(2);
  });

  it('builds real setup prompts for all five onboarding bots', () => {
    for (const step of onb.STEPS) {
      const prompt = onb.buildStepPrompt(step, {
        sources: ['chrome', 'claude'],
        theme: 'light',
        canvas: 'dots',
        remotes: ['drive'],
      }, { home: '/Users/test', importDir: '/Users/test/onb' });
      expect(prompt.length).toBeGreaterThan(80);
      expect(prompt).toContain('offline and locally');
      expect(prompt).toContain('Do not invent state');
    }
    expect(onb.buildStepPrompt('storage', { remotes: ['drive', 'drime'] })).toContain('drive, drime');
    expect(onb.buildStepPrompt('orbit', { sources: ['chrome'] })).toContain('orbit-bookmarks.json');
  });
});
