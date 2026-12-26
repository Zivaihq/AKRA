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

function binaryResponse(bytes, type = 'image/png', status = 200) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => (String(name).toLowerCase() === 'content-type' ? type : null) },
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
  };
}

describe('AI hub image generation', () => {
  const pngBase64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64');

  it('generates with OpenAI gpt-image-1 and returns a data URL', async () => {
    const calls = [];
    const fetchImpl = vi.fn(async (url, init) => {
      calls.push({ url, init });
      return jsonResponse({ data: [{ b64_json: pngBase64, revised_prompt: 'a tabby cat' }] });
    });
    const hub = createAiHub({ vault: fakeVault({ 'api:openai': 'sk-test' }), fetchImpl });
    const result = await hub.image({ provider: 'openai', prompt: 'a cat', model: 'gpt-image-1', size: '1024x1024', quality: 'high' });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.openai.com/v1/images/generations');
    expect(calls[0].init.headers.authorization).toBe('Bearer sk-test');
    const body = JSON.parse(calls[0].init.body);
    expect(body).toMatchObject({ model: 'gpt-image-1', prompt: 'a cat', n: 1, size: '1024x1024', quality: 'high' });
    expect(body.response_format).toBeUndefined();
    expect(result.images[0].dataUrl).toBe('data:image/png;base64,' + pngBase64);
    expect(result.images[0].revisedPrompt).toBe('a tabby cat');
    expect(result.provider).toBe('openai');
    expect(result.model).toBe('gpt-image-1');
    expect(result.prompt).toBe('a cat');
  });

  it('sends DALL·E 3 b64_json, size, quality and style options', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ data: [{ b64_json: pngBase64 }] }));
    const hub = createAiHub({ vault: fakeVault({ 'api:openai': 'sk-test' }), fetchImpl });
    const result = await hub.image({ provider: 'openai', prompt: 'harbor', model: 'dall-e-3', size: '1792x1024', quality: 'hd', style: 'natural' });
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body).toMatchObject({ model: 'dall-e-3', response_format: 'b64_json', size: '1792x1024', quality: 'hd', style: 'natural' });
    expect(result.size).toBe('1792x1024');
    expect(result.quality).toBe('hd');
    expect(result.style).toBe('natural');
  });

  it('falls back to a valid size for an unsupported DALL·E size', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ data: [{ b64_json: pngBase64 }] }));
    const hub = createAiHub({ vault: fakeVault({ 'api:openai': 'sk-test' }), fetchImpl });
    await hub.image({ provider: 'openai', prompt: 'harbor', model: 'dall-e-3', size: '1536x1024' });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).size).toBe('1024x1024');
  });

  it('surfaces provider error messages and never leaks the key', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: { message: 'invalid api key' } }, 401));
    const hub = createAiHub({ vault: fakeVault({ 'api:openai': 'sk-secret' }), fetchImpl });
    const error = await hub.image({ provider: 'openai', prompt: 'x' }).catch((e) => e);
    expect(error.message).toBe('invalid api key');
    expect(error.message).not.toContain('sk-secret');
  });

  it('refuses image generation without a key', async () => {
    const hub = createAiHub({ vault: fakeVault(), fetchImpl: vi.fn() });
    await expect(hub.image({ provider: 'replicate', prompt: 'x' })).rejects.toThrow(/needs an API key/i);
  });

  it('runs a Replicate prediction, polls until it succeeds and downloads the output', async () => {
    const calls = [];
    let polls = 0;
    const fetchImpl = vi.fn(async (url, init) => {
      calls.push({ url, init });
      if (url === 'https://api.replicate.com/v1/models/black-forest-labs/flux-schnell/predictions') {
        return jsonResponse({ id: 'p1', status: 'starting', urls: { get: 'https://api.replicate.com/v1/predictions/p1' } });
      }
      if (url === 'https://api.replicate.com/v1/predictions/p1') {
        polls += 1;
        if (polls === 1) return jsonResponse({ id: 'p1', status: 'processing', urls: { get: 'https://api.replicate.com/v1/predictions/p1' } });
        return jsonResponse({ id: 'p1', status: 'succeeded', output: ['https://replicate.delivery/out.webp'] });
      }
      if (url === 'https://replicate.delivery/out.webp') return binaryResponse(Buffer.from('RIFFxxxxWEBP'), 'image/webp');
      throw new Error('unexpected fetch ' + url);
    });
    const vault = fakeVault({ 'api:replicate': 'r8-token' });
    const hub = createAiHub({ vault, fetchImpl, imagePollMs: 1 });
    const result = await hub.image({ provider: 'replicate', prompt: 'a lighthouse', model: 'black-forest-labs/flux-schnell', aspectRatio: '16:9' });

    const create = calls[0];
    expect(create.init.headers.authorization).toBe('Bearer r8-token');
    expect(JSON.parse(create.init.body)).toEqual({ input: { prompt: 'a lighthouse', aspect_ratio: '16:9', output_format: 'webp', num_outputs: 1 } });
    expect(calls.filter((c) => c.url === 'https://api.replicate.com/v1/predictions/p1')).toHaveLength(2);
    expect(result.images[0].dataUrl).toBe('data:image/webp;base64,' + Buffer.from('RIFFxxxxWEBP').toString('base64'));
    expect(result.aspectRatio).toBe('16:9');
    expect(result.provider).toBe('replicate');
  });

  it('reports a failed Replicate prediction', async () => {
    const fetchImpl = vi.fn(async (url) => {
      if (url.includes('/models/')) return jsonResponse({ id: 'p2', status: 'starting', urls: { get: 'https://api.replicate.com/v1/predictions/p2' } });
      return jsonResponse({ id: 'p2', status: 'failed', error: 'NSFW content detected' });
    });
    const hub = createAiHub({ vault: fakeVault({ 'api:replicate': 'r8-token' }), fetchImpl, imagePollMs: 1 });
    await expect(hub.image({ provider: 'replicate', prompt: 'x' })).rejects.toThrow('NSFW content detected');
  });

  it('saves, lists and clears image provider keys and options', async () => {
    const vault = fakeVault();
    const hub = createAiHub({ vault, fetchImpl: vi.fn() });
    await hub.configureImage({ provider: 'replicate', apiKey: 'r8-abc', model: 'black-forest-labs/flux-dev' });
    expect(vault.store.get('api:replicate')).toBe('r8-abc');
    expect(vault.store.get('ai:image-config').replicate.model).toBe('black-forest-labs/flux-dev');
    let list = await hub.listImageProviders();
    let replicate = list.find((p) => p.id === 'replicate');
    expect(replicate.hasKey).toBe(true);
    expect(replicate.model).toBe('black-forest-labs/flux-dev');
    expect(list.find((p) => p.id === 'openai').hasKey).toBe(false);

    await hub.configureImage({ provider: 'replicate', apiKey: '' });
    list = await hub.listImageProviders();
    replicate = list.find((p) => p.id === 'replicate');
    expect(replicate.hasKey).toBe(false);
    expect(vault.store.has('api:replicate')).toBe(false);
  });

  it('uses the legacy openai-api-key vault entry when present', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ data: [{ b64_json: pngBase64 }] }));
    const hub = createAiHub({ vault: fakeVault({ 'openai-api-key': 'sk-legacy' }), fetchImpl });
    const providers = await hub.listImageProviders();
    expect(providers.find((p) => p.id === 'openai').hasKey).toBe(true);
    await hub.image({ provider: 'openai', prompt: 'x' });
    expect(fetchImpl.mock.calls[0][1].headers.authorization).toBe('Bearer sk-legacy');
  });
});
