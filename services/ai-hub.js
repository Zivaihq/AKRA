// services/ai-hub.js
// ARGON AI hub: one interface over every model endpoint AKRA can talk to.
//
// FreeLLMAPI, OpenMausBot and Clove all speak (or proxy) the OpenAI chat
// completions shape, so they share one adapter. Anthropic gets its own wire
// format. Keys never leave the vault: callers pass a key resolver, never a key.

const DEFAULT_TIMEOUT_MS = 120000;
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

const PROVIDER_DEFS = {
  freellmapi: {
    id: 'freellmapi',
    label: 'FreeLLM API',
    kind: 'openai',
    baseUrl: 'http://127.0.0.1:31415/v1',
    defaultModel: 'gpt-4o-mini',
    requiresKey: false,
    local: true,
    hint: 'The FreeLLMAPI router built into AKRA: one key for every provider.',
  },
  openmaus: {
    id: 'openmaus',
    label: 'OpenMausBot',
    kind: 'openai',
    baseUrl: 'http://127.0.0.1:8787/v1',
    defaultModel: 'gpt-4o-mini',
    requiresKey: false,
    local: true,
    hint: 'OpenMausBot exposes an OpenAI-compatible endpoint on its own port.',
  },
  clove: {
    id: 'clove',
    label: 'Clove',
    kind: 'openai',
    baseUrl: 'http://127.0.0.1:11435/v1',
    defaultModel: 'clove',
    requiresKey: false,
    local: true,
    hint: 'Clove runs locally and speaks the OpenAI chat shape.',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    kind: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    requiresKey: true,
    local: false,
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic',
    kind: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-5',
    requiresKey: true,
    local: false,
  },
  ollama: {
    id: 'ollama',
    label: 'Ollama (local)',
    kind: 'openai',
    baseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'llama3.2',
    requiresKey: false,
    local: true,
  },
  custom: {
    id: 'custom',
    label: 'Custom OpenAI-compatible',
    kind: 'openai',
    baseUrl: '',
    defaultModel: '',
    requiresKey: false,
    local: false,
  },
};

function normalizeBaseUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  let parsed;
  try {
    parsed = new URL(raw);
  } catch (_) {
    throw new Error('Base URL must be a full http(s) URL');
  }
  const protocol = String(parsed.protocol || '').toLowerCase();
  if (protocol !== 'http:' && protocol !== 'https:') throw new Error('Base URL must use http or https');
  return parsed.toString().replace(/\/+$/, '');
}

function buildHeaders(provider, apiKey) {
  const headers = { 'content-type': 'application/json' };
  if (provider.kind === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01';
    if (apiKey) headers['x-api-key'] = apiKey;
  } else if (apiKey) {
    headers.authorization = 'Bearer ' + apiKey;
  }
  return headers;
}

// Anthropic takes a system string plus user/assistant turns.
function toAnthropicBody(messages, options) {
  const system = messages
    .filter((message) => message.role === 'system')
    .map((message) => message.content)
    .join('\n\n');
  const turns = messages
    .filter((message) => message.role !== 'system')
    .map((message) => ({ role: message.role === 'assistant' ? 'assistant' : 'user', content: String(message.content || '') }));
  const body = {
    model: options.model,
    max_tokens: options.maxTokens || 1024,
    messages: turns,
  };
  if (system) body.system = system;
  if (typeof options.temperature === 'number') body.temperature = options.temperature;
  return body;
}

function toOpenAiBody(messages, options) {
  const body = {
    model: options.model,
    messages: messages.map((message) => ({ role: message.role, content: String(message.content || '') })),
    stream: false,
  };
  if (typeof options.temperature === 'number') body.temperature = options.temperature;
  if (options.maxTokens) body.max_tokens = options.maxTokens;
  return body;
}

function extractText(provider, payload) {
  if (!payload || typeof payload !== 'object') return '';
  if (provider.kind === 'anthropic') {
    const parts = Array.isArray(payload.content) ? payload.content : [];
    return parts.map((part) => (part && part.type === 'text' ? part.text : '')).join('').trim();
  }
  const choice = Array.isArray(payload.choices) ? payload.choices[0] : null;
  if (!choice) return '';
  if (choice.message && typeof choice.message.content === 'string') return choice.message.content.trim();
  if (typeof choice.text === 'string') return choice.text.trim();
  return '';
}

function defaultBaseUrl(id, def) {
  if (id !== 'freellmapi') return def.baseUrl;
  try {
    const embedded = require('./freellmapi').snapshot();
    if (embedded && embedded.running && embedded.endpoint) return embedded.endpoint + '/v1';
  } catch (_) {}
  return def.baseUrl;
}

function createAiHub({ vault, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  async function storedConfig() {
    if (!vault) return {};
    try {
      return (await vault.get('ai:config')) || {};
    } catch (_) {
      return {};
    }
  }

  async function saveConfig(config) {
    if (!vault) throw new Error('The vault is not available');
    await vault.set('ai:config', config, { metadata: { type: 'ai-config' } });
  }

  async function apiKeyFor(id) {
    if (!vault) return '';
    try {
      return (await vault.get('api:' + id)) || '';
    } catch (_) {
      return '';
    }
  }

  async function resolveProvider(id) {
    const def = PROVIDER_DEFS[id];
    if (!def) throw new Error('Unknown provider: ' + id);
    const config = await storedConfig();
    const override = (config && config[id]) || {};
    const baseUrl = normalizeBaseUrl(override.baseUrl || defaultBaseUrl(id, def));
    if (!baseUrl) throw new Error(def.label + ' needs a base URL');
    return {
      ...def,
      baseUrl,
      model: override.model || def.defaultModel,
      apiKey: await apiKeyFor(id),
    };
  }

  async function listProviders() {
    const config = await storedConfig();
    const list = [];
    for (const def of Object.values(PROVIDER_DEFS)) {
      const override = (config && config[def.id]) || {};
      const key = await apiKeyFor(def.id);
      list.push({
        id: def.id,
        label: def.label,
        kind: def.kind,
        local: !!def.local,
        requiresKey: !!def.requiresKey,
        hint: def.hint || '',
        baseUrl: override.baseUrl || defaultBaseUrl(def.id, def),
        model: override.model || def.defaultModel,
        hasKey: !!key,
        configured: !!normalizeBaseUrlSafe(override.baseUrl || defaultBaseUrl(def.id, def)),
      });
    }
    return list;
  }

  async function configure(id, patch = {}) {
    if (!PROVIDER_DEFS[id]) throw new Error('Unknown provider: ' + id);
    const config = { ...(await storedConfig()) };
    const current = config[id] || {};
    const next = { ...current };
    if (patch.baseUrl !== undefined) next.baseUrl = patch.baseUrl ? normalizeBaseUrl(patch.baseUrl) : '';
    if (patch.model !== undefined) next.model = String(patch.model || '');
    if (patch.apiKey !== undefined) {
      if (vault) {
        if (patch.apiKey) await vault.set('api:' + id, String(patch.apiKey), { metadata: { type: 'api-key', provider: id } });
        else await vault.delete('api:' + id);
      }
    }
    config[id] = next;
    await saveConfig(config);
    return listProviders();
  }

  async function chat({ provider = 'freellmapi', messages, model, temperature, maxTokens } = {}) {
    if (!Array.isArray(messages) || !messages.length) throw new Error('chat() needs at least one message');
    const resolved = await resolveProvider(provider);
    if (resolved.requiresKey && !resolved.apiKey) throw new Error(resolved.label + ' needs an API key (add it in the Vault tab)');
    if (typeof fetchImpl !== 'function') throw new Error('No fetch implementation available');

    const useModel = model || resolved.model;
    const options = { model: useModel, temperature, maxTokens };
    const body = resolved.kind === 'anthropic' ? toAnthropicBody(messages, options) : toOpenAiBody(messages, options);
    const endpoint = resolved.kind === 'anthropic' ? resolved.baseUrl + '/messages' : resolved.baseUrl + '/chat/completions';

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    let response;
    try {
      response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: buildHeaders(resolved, resolved.apiKey),
        body: JSON.stringify(body),
        signal: controller ? controller.signal : undefined,
      });
    } catch (error) {
      if (timer) clearTimeout(timer);
      const message = error && error.name === 'AbortError' ? 'The provider timed out' : 'Could not reach ' + resolved.label;
      throw new Error(message);
    }
    if (timer) clearTimeout(timer);

    const raw = await response.text();
    if (raw.length > MAX_RESPONSE_BYTES) throw new Error('The provider returned too much data');
    let payload = null;
    try {
      payload = raw ? JSON.parse(raw) : null;
    } catch (_) {
      payload = null;
    }

    if (!response.ok) {
      const detail = payload && payload.error && (payload.error.message || payload.error.type);
      throw new Error(detail ? String(detail) : resolved.label + ' returned HTTP ' + response.status);
    }
    const text = extractText(resolved, payload);
    if (!text) throw new Error(resolved.label + ' returned an empty reply');
    return {
      text,
      provider: resolved.id,
      model: (payload && payload.model) || useModel,
      usage: (payload && payload.usage) || null,
    };
  }

  async function test(id) {
    try {
      const result = await chat({ provider: id, messages: [{ role: 'user', content: 'Reply with the single word: ready' }], maxTokens: 16 });
      return { ok: true, reply: result.text.slice(0, 120), model: result.model };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }

  return { providers: PROVIDER_DEFS, listProviders, configure, resolveProvider, chat, test };
}

function normalizeBaseUrlSafe(value) {
  try {
    return normalizeBaseUrl(value);
  } catch (_) {
    return '';
  }
}

module.exports = {
  createAiHub,
  PROVIDER_DEFS,
  normalizeBaseUrl,
  buildHeaders,
  toOpenAiBody,
  toAnthropicBody,
  extractText,
};
