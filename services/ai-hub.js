// services/ai-hub.js
// ARGON AI hub: one interface over every model endpoint AKRA can talk to.
//
// FreeLLMAPI, ZivaiBot and Clove all speak (or proxy) the OpenAI chat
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
  zivaibot: {
    id: 'zivaibot',
    label: 'ZivaiBot',
    kind: 'openai',
    baseUrl: 'http://127.0.0.1:8787/v1',
    defaultModel: 'gpt-4o-mini',
    requiresKey: false,
    local: true,
    hint: 'ZivaiBot exposes an OpenAI-compatible endpoint on its own port.',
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

// Image generation providers. Keys share the same vault slots as the chat hub
// (api:openai, api:replicate) so a key saved once works for both.
const IMAGE_PROVIDER_DEFS = {
  openai: {
    id: 'openai',
    label: 'OpenAI Images',
    kind: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-image-1',
    models: ['gpt-image-1', 'dall-e-3', 'dall-e-2'],
    sizes: ['1024x1024', '1536x1024', '1024x1536', 'auto'],
    requiresKey: true,
    keyHint: 'Uses the OpenAI API key stored as api:openai (shared with ARGON AI).',
    keyUrl: 'https://platform.openai.com/api-keys',
    hint: 'gpt-image-1, DALL·E 3 and DALL·E 2 through the OpenAI Images API.',
  },
  replicate: {
    id: 'replicate',
    label: 'Replicate',
    kind: 'replicate',
    baseUrl: 'https://api.replicate.com/v1',
    defaultModel: 'black-forest-labs/flux-schnell',
    models: [
      'black-forest-labs/flux-schnell',
      'black-forest-labs/flux-dev',
      'black-forest-labs/flux-1.1-pro',
      'black-forest-labs/flux-1.1-pro-ultra',
      'stability-ai/stable-diffusion-3.5-large',
    ],
    aspectRatios: ['1:1', '16:9', '9:16', '3:2', '2:3', '4:3', '3:4', '5:4', '4:5'],
    requiresKey: true,
    keyHint: 'Needs a Replicate API token stored as api:replicate.',
    keyUrl: 'https://replicate.com/account/api-tokens',
    hint: 'FLUX and Stable Diffusion 3.5 models run on Replicate.',
  },
};

const IMAGE_TIMEOUT_MS = 240000;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_IMAGE_RESPONSE_BYTES = 40 * 1024 * 1024;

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

function createAiHub({ vault, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS, imageTimeoutMs = IMAGE_TIMEOUT_MS, imagePollMs = 1200 } = {}) {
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
    // The embedded FreeLLMAPI router can be stopped when the OpenMausBot stack
    // stops; bring it back on demand for any request that targets it.
    if (provider === 'freellmapi') {
      try { await require('./freellmapi').start(); } catch (_) {}
    }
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

  /* ---------------- image generation ---------------- */

  async function imageConfig() {
    if (!vault) return {};
    try {
      return (await vault.get('ai:image-config')) || {};
    } catch (_) {
      return {};
    }
  }

  async function saveImageConfig(config) {
    if (!vault) throw new Error('The vault is not available');
    await vault.set('ai:image-config', config, { metadata: { type: 'ai-image-config' } });
  }

  // Reuse the chat hub key slot first, then the standalone image key names.
  async function imageApiKey(id) {
    const shared = await apiKeyFor(id);
    if (shared) return shared;
    if (!vault) return '';
    const legacy = id === 'replicate' ? 'replicate-api-key' : 'openai-api-key';
    try {
      return (await vault.get(legacy)) || '';
    } catch (_) {
      return '';
    }
  }

  async function resolveImageProvider(id) {
    const def = IMAGE_PROVIDER_DEFS[id];
    if (!def) throw new Error('Unknown image provider: ' + id);
    const chatConfig = await storedConfig();
    const imgConfig = await imageConfig();
    const chatOverride = (chatConfig && chatConfig[id]) || {};
    const imgOverride = (imgConfig && imgConfig[id]) || {};
    const baseUrl = normalizeBaseUrl(imgOverride.baseUrl || chatOverride.baseUrl || def.baseUrl);
    return {
      ...def,
      baseUrl,
      model: imgOverride.model || def.defaultModel,
      apiKey: await imageApiKey(id),
    };
  }

  async function listImageProviders() {
    const chatConfig = await storedConfig();
    const imgConfig = await imageConfig();
    const list = [];
    for (const def of Object.values(IMAGE_PROVIDER_DEFS)) {
      const chatOverride = (chatConfig && chatConfig[def.id]) || {};
      const imgOverride = (imgConfig && imgConfig[def.id]) || {};
      const key = await imageApiKey(def.id);
      list.push({
        id: def.id,
        label: def.label,
        kind: def.kind,
        requiresKey: true,
        hasKey: !!key,
        model: imgOverride.model || def.defaultModel,
        models: def.models.slice(),
        sizes: def.sizes ? def.sizes.slice() : null,
        aspectRatios: def.aspectRatios ? def.aspectRatios.slice() : null,
        baseUrl: imgOverride.baseUrl || chatOverride.baseUrl || def.baseUrl,
        defaultBaseUrl: def.baseUrl,
        keyUrl: def.keyUrl,
        keyHint: def.keyHint,
        hint: def.hint,
      });
    }
    return list;
  }

  async function configureImage({ provider, apiKey, model, baseUrl } = {}) {
    const def = IMAGE_PROVIDER_DEFS[provider];
    if (!def) throw new Error('Unknown image provider: ' + provider);
    if (!vault) throw new Error('The vault is not available');
    if (apiKey !== undefined) {
      const key = String(apiKey || '').trim();
      if (key) {
        await vault.set('api:' + provider, key, { metadata: { type: 'api-key', provider } });
      } else {
        await vault.delete('api:' + provider);
        try {
          await vault.delete(provider === 'replicate' ? 'replicate-api-key' : 'openai-api-key');
        } catch (_) {}
      }
    }
    const config = { ...(await imageConfig()) };
    const next = { ...(config[provider] || {}) };
    if (model !== undefined) next.model = String(model || '').trim();
    if (baseUrl !== undefined) next.baseUrl = baseUrl ? normalizeBaseUrl(baseUrl) : '';
    config[provider] = next;
    await saveImageConfig(config);
    return listImageProviders();
  }

  async function readJson(url, options, label) {
    let response;
    try {
      response = await fetchImpl(url, options);
    } catch (error) {
      if (error && error.name === 'AbortError') throw error;
      throw new Error('Could not reach ' + label + (error && error.message ? ' (' + error.message + ')' : ''));
    }
    const raw = await response.text();
    if (raw.length > MAX_IMAGE_RESPONSE_BYTES) throw new Error(label + ' returned too much data');
    let payload = null;
    try {
      payload = raw ? JSON.parse(raw) : null;
    } catch (_) {
      payload = null;
    }
    return { response, payload };
  }

  async function fetchAsDataUrl(url, signal) {
    let response;
    try {
      response = await fetchImpl(url, signal ? { signal } : {});
    } catch (error) {
      if (error && error.name === 'AbortError') throw error;
      throw new Error('Could not download the generated image');
    }
    if (!response || !response.ok) throw new Error('Image download returned HTTP ' + (response ? response.status : 'error'));
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length) throw new Error('The provider returned an empty image');
    if (buffer.length > MAX_IMAGE_BYTES) throw new Error('The generated image is larger than 25 MB');
    const header = typeof response.headers?.get === 'function' ? response.headers.get('content-type') : '';
    const type = String(header || 'image/png').split(';')[0].trim() || 'image/png';
    return 'data:' + type + ';base64,' + buffer.toString('base64');
  }

  function base64Mime(b64) {
    const raw = String(b64 || '');
    if (raw.startsWith('iVBOR')) return 'image/png';
    if (raw.startsWith('/9j/')) return 'image/jpeg';
    if (raw.startsWith('UklGR')) return 'image/webp';
    if (raw.startsWith('R0lGOD')) return 'image/gif';
    return 'image/png';
  }

  async function openAiImage(resolved, { prompt, model, size, quality, style, signal }) {
    const endpoint = resolved.baseUrl + '/images/generations';
    const body = { model, prompt, n: 1 };
    const isDallE3 = /^dall-e-3/i.test(model);
    const isDallE2 = /^dall-e-2/i.test(model);
    if (isDallE3) {
      body.response_format = 'b64_json';
      body.size = ['1024x1024', '1792x1024', '1024x1792'].includes(size) ? size : '1024x1024';
      body.quality = quality === 'hd' ? 'hd' : 'standard';
      body.style = style === 'natural' ? 'natural' : 'vivid';
    } else if (isDallE2) {
      body.response_format = 'b64_json';
      body.size = ['256x256', '512x512', '1024x1024'].includes(size) ? size : '1024x1024';
    } else {
      body.size = ['1024x1024', '1536x1024', '1024x1536', 'auto'].includes(size) ? size : '1024x1024';
      if (['low', 'medium', 'high', 'auto'].includes(quality)) body.quality = quality;
    }
    const { response, payload } = await readJson(endpoint, {
      method: 'POST',
      headers: buildHeaders(resolved, resolved.apiKey),
      body: JSON.stringify(body),
      signal,
    }, resolved.label);
    if (!response.ok) {
      const detail = payload && payload.error && (payload.error.message || payload.error.code || payload.error.type);
      throw new Error(detail ? String(detail) : resolved.label + ' returned HTTP ' + response.status);
    }
    const list = payload && Array.isArray(payload.data) ? payload.data : [];
    const images = [];
    for (const entry of list) {
      if (!entry) continue;
      if (entry.b64_json) {
        images.push({ dataUrl: 'data:' + base64Mime(entry.b64_json) + ';base64,' + entry.b64_json, revisedPrompt: entry.revised_prompt || '' });
      } else if (entry.url) {
        images.push({ dataUrl: await fetchAsDataUrl(entry.url, signal), revisedPrompt: entry.revised_prompt || '' });
      }
    }
    if (!images.length) throw new Error(resolved.label + ' returned no image');
    return { images, size: body.size, quality: body.quality || '', style: body.style || '' };
  }

  function replicateInput(model, prompt, aspectRatio) {
    const ratio = IMAGE_PROVIDER_DEFS.replicate.aspectRatios.includes(aspectRatio) ? aspectRatio : '1:1';
    if (/^black-forest-labs\/flux/i.test(model)) {
      return { prompt, aspect_ratio: ratio, output_format: 'webp', num_outputs: 1 };
    }
    if (/^stability-ai\/stable-diffusion/i.test(model)) {
      return { prompt, aspect_ratio: ratio, output_format: 'webp' };
    }
    return { prompt };
  }

  function abortableDelay(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) {
        reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        return;
      }
      const timer = setTimeout(() => {
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      function onAbort() {
        clearTimeout(timer);
        reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
      }
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  async function replicateImage(resolved, { prompt, model, aspectRatio, signal }) {
    const slug = String(model || '').trim();
    if (!slug) throw new Error(resolved.label + ' needs a model');
    const authHeaders = { authorization: 'Bearer ' + resolved.apiKey, 'content-type': 'application/json' };
    const body = { input: replicateInput(slug, prompt, aspectRatio) };
    let endpoint;
    if (/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(slug)) {
      endpoint = resolved.baseUrl + '/models/' + slug + '/predictions';
    } else {
      endpoint = resolved.baseUrl + '/predictions';
      body.version = slug;
    }
    const created = await readJson(endpoint, { method: 'POST', headers: authHeaders, body: JSON.stringify(body), signal }, resolved.label);
    if (!created.response.ok) {
      const detail = created.payload && (created.payload.detail || (created.payload.error && created.payload.error.message));
      const text = typeof detail === 'string' ? detail : (detail ? JSON.stringify(detail) : '');
      throw new Error(text || resolved.label + ' returned HTTP ' + created.response.status);
    }
    let prediction = created.payload || {};
    const deadline = Date.now() + imageTimeoutMs;
    let waitMs = Math.max(1, Number(imagePollMs) || 1200);
    while (!prediction.status || !['succeeded', 'failed', 'canceled'].includes(prediction.status)) {
      const nextUrl = prediction.urls && (prediction.urls.get || prediction.urls.poll);
      if (!nextUrl) throw new Error(resolved.label + ' did not return a prediction to poll');
      if (Date.now() > deadline) throw new Error(resolved.label + ' is still rendering after ' + Math.round(imageTimeoutMs / 1000) + ' seconds');
      await abortableDelay(waitMs, signal);
      waitMs = Math.min(4000, Math.round(waitMs * 1.5) + 100);
      const polled = await readJson(nextUrl, { headers: { authorization: 'Bearer ' + resolved.apiKey, accept: 'application/json' }, signal }, resolved.label);
      if (!polled.response.ok) {
        throw new Error(resolved.label + ' polling returned HTTP ' + polled.response.status);
      }
      prediction = polled.payload || {};
    }
    if (prediction.status !== 'succeeded') {
      throw new Error(prediction.error ? String(prediction.error) : 'Replicate could not render the image (' + prediction.status + ')');
    }
    let output = prediction.output;
    if (Array.isArray(output)) output = output[0];
    if (output && typeof output === 'object' && typeof output.url === 'string') output = output.url;
    if (typeof output !== 'string' || !/^https?:\/\//i.test(output)) throw new Error(resolved.label + ' returned no image URL');
    const dataUrl = await fetchAsDataUrl(output, signal);
    return { images: [{ dataUrl, revisedPrompt: '' }], aspectRatio: IMAGE_PROVIDER_DEFS.replicate.aspectRatios.includes(aspectRatio) ? aspectRatio : '1:1' };
  }

  async function image({ provider = 'openai', prompt, model, size, quality, style, aspectRatio } = {}) {
    const text = String(prompt || '').trim();
    if (!text) throw new Error('Describe the image you want to generate');
    if (text.length > 4000) throw new Error('The prompt is too long (4000 characters max)');
    if (typeof fetchImpl !== 'function') throw new Error('No fetch implementation available');
    const resolved = await resolveImageProvider(provider);
    if (!resolved.apiKey) throw new Error(resolved.label + ' needs an API key — ' + resolved.keyHint);
    const useModel = String(model || resolved.model || resolved.defaultModel).trim() || resolved.defaultModel;
    const startedAt = Date.now();
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), imageTimeoutMs) : null;
    try {
      const result = resolved.kind === 'replicate'
        ? await replicateImage(resolved, { prompt: text, model: useModel, aspectRatio, signal: controller ? controller.signal : undefined })
        : await openAiImage(resolved, { prompt: text, model: useModel, size, quality, style, signal: controller ? controller.signal : undefined });
      return {
        ...result,
        provider: resolved.id,
        model: useModel,
        prompt: text,
        createdAt: Date.now(),
        elapsedMs: Date.now() - startedAt,
      };
    } catch (error) {
      if (error && error.name === 'AbortError') {
        throw new Error(resolved.label + ' timed out after ' + Math.round(imageTimeoutMs / 1000) + ' seconds');
      }
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  return {
    providers: PROVIDER_DEFS,
    listProviders,
    configure,
    resolveProvider,
    chat,
    test,
    image,
    listImageProviders,
    configureImage,
  };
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
  IMAGE_PROVIDER_DEFS,
  normalizeBaseUrl,
  buildHeaders,
  toOpenAiBody,
  toAnthropicBody,
  extractText,
};
