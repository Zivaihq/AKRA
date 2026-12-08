// tests/unit/ai-hub.test.js

import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const {
  createAiHub,
  normalizeBaseUrl,
  toOpenAiBody,
  toAnthropicBody,
  extractText,
} = require('../../services/ai-hub.js');

function fakeVault(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    get: async (key) => (store.has(key) ? store.get(key) : null),
    set: async (key, value) => { store.set(key, value); },
    delete: async (key) => { store.delete(key); },
    store,
  };
}

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload),
  };
}

describe('AI hub', () => {
  it('normalizes base URLs and rejects non-http schemes', () => {
    expect(normalizeBaseUrl('https://api.example.com/v1/')).toBe('https://api.example.com/v1');
    expect(() => normalizeBaseUrl('file:///etc/passwd')).toThrow(/http/i);
    expect(() => normalizeBaseUrl('not a url')).toThrow(/URL/i);
  });

  it('builds OpenAI and Anthropic bodies with the right shapes', () => {
    const messages = [
      { role: 'system', content: 'be brief' },
      { role: 'user', content: 'hi' },
    ];
    expect(toOpenAiBody(messages, { model: 'm' })).toEqual({
      model: 'm',
      messages,
      stream: false,
    });
    const anthropic = toAnthropicBody(messages, { model: 'c', maxTokens: 10 });
    expect(anthropic.system).toBe('be brief');
    expect(anthropic.messages).toEqual([{ role: 'user', content: 'hi' }]);
    expect(anthropic.max_tokens).toBe(10);
  });

  it('extracts text from either provider payload', () => {
    expect(extractText({ kind: 'openai' }, { choices: [{ message: { content: 'hi' } }] })).toBe('hi');
    expect(extractText({ kind: 'anthropic' }, { content: [{ type: 'text', text: 'yo' }] })).toBe('yo');
    expect(extractText({ kind: 'openai' }, {})).toBe('');
  });

  it('routes an OpenAI-compatible provider to /chat/completions', async () => {
    const calls = [];
    const fetchImpl = vi.fn(async (url, init) => {
      calls.push({ url, init });
      return jsonResponse({ model: 'gpt-4o-mini', choices: [{ message: { content: 'ready' } }] });
    });
    const hub = createAiHub({ vault: fakeVault({ 'api:openai': 'sk-test' }), fetchImpl });
    const result = await hub.chat({ provider: 'openai', messages: [{ role: 'user', content: 'ping' }] });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.openai.com/v1/chat/completions');
    expect(calls[0].init.headers.authorization).toBe('Bearer sk-test');
    expect(result.text).toBe('ready');
    expect(result.provider).toBe('openai');
  });

  it('routes Anthropic to /messages with its own auth header', async () => {
    const calls = [];
    const fetchImpl = vi.fn(async (url, init) => {
      calls.push({ url, init });
      return jsonResponse({ model: 'claude-sonnet-4-5', content: [{ type: 'text', text: 'ready' }] });
    });
    const hub = createAiHub({ vault: fakeVault({ 'api:anthropic': 'key-123' }), fetchImpl });
    const result = await hub.chat({
      provider: 'anthropic',
      messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'ping' }],
    });

    expect(calls[0].url).toBe('https://api.anthropic.com/v1/messages');
    expect(calls[0].init.headers['x-api-key']).toBe('key-123');
    expect(calls[0].init.headers.authorization).toBeUndefined();
    expect(result.text).toBe('ready');
  });

  it('refuses a keyed provider with no key', async () => {
    const hub = createAiHub({ vault: fakeVault(), fetchImpl: vi.fn() });
    await expect(
      hub.chat({ provider: 'openai', messages: [{ role: 'user', content: 'x' }] }),
    ).rejects.toThrow(/needs an API key/i);
  });

  it('lets a local provider run without a key', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ choices: [{ message: { content: 'local' } }] }));
    const hub = createAiHub({ vault: fakeVault(), fetchImpl });
    const result = await hub.chat({ provider: 'freellmapi', messages: [{ role: 'user', content: 'x' }] });
    expect(result.text).toBe('local');
  });

  it('surfaces provider error messages without leaking the key', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: { message: 'bad key' } }, 401));
    const hub = createAiHub({ vault: fakeVault({ 'api:openai': 'sk-secret' }), fetchImpl });
    const error = await hub.chat({ provider: 'openai', messages: [{ role: 'user', content: 'x' }] }).catch((e) => e);
    expect(error.message).toBe('bad key');
    expect(error.message).not.toContain('sk-secret');
  });

  it('rejects an empty reply', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ choices: [] }));
    const hub = createAiHub({ vault: fakeVault(), fetchImpl });
    await expect(hub.chat({ provider: 'ollama', messages: [{ role: 'user', content: 'x' }] })).rejects.toThrow(/empty/i);
  });

  it('persists provider overrides through the vault', async () => {
    const vault = fakeVault();
    const hub = createAiHub({ vault, fetchImpl: vi.fn() });
    await hub.configure('custom', { baseUrl: 'https://llm.internal/v1', model: 'x', apiKey: 'abc' });
    expect(vault.store.get('ai:config').custom.baseUrl).toBe('https://llm.internal/v1');
    expect(vault.store.get('api:custom')).toBe('abc');
    const list = await hub.listProviders();
    const custom = list.find((entry) => entry.id === 'custom');
    expect(custom.baseUrl).toBe('https://llm.internal/v1');
    expect(custom.hasKey).toBe(true);
  });
});
