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

  it('normalizes OpenMausBot subscriptions and all supported API keys', () => {
    const res = onb.normalizeProviders(
      {
        anthropic: { configured: true, last4: '1234' },
        deepseek: { configured: true, last4: 'abcd' },
        opencodeGo: { configured: false },
      },
      {
        sources: [
          { instanceId: 'claude-code', driverKind: 'claude', displayName: 'Claude Code', installed: true, enabled: true, availability: 'available' },
          { instanceId: 'grokBuild', driverKind: 'grokBuild', displayName: 'Grok Build', installed: false, enabled: true, availability: 'unavailable' },
        ],
      },
    );
    expect(res.subscriptions).toHaveLength(2);
    expect(res.subscriptions[0].connected).toBe(true);
    expect(res.subscriptions[0].name).toBe('Claude Code');
    expect(res.subscriptions[1].connected).toBe(false);
    expect(res.subscriptions[1].name).toBe('Grok Build');

    const ids = res.apiKeys.map((k) => k.id);
    for (const expected of ['anthropic', 'openai', 'openrouter', 'xai', 'gemini', 'groq', 'mistral', 'cerebras', 'meta', 'deepseek', 'minimax', 'greenference', 'modelgo', 'opencodeGo']) {
      expect(ids).toContain(expected);
    }
    expect(res.connectedCount).toBe(3); // 1 subscription + anthropic + deepseek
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
