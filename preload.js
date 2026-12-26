// preload.js
// Secure context bridge with validated IPC (bundled to preload.bundle.js so it
// can run inside a sandboxed renderer without resolving node_modules at runtime).

const { contextBridge, ipcRenderer, webUtils } = require('electron');
const { z } = require('zod');

const opt = (schema) => schema.optional();

// Positional argument validators, keyed by IPC channel.
const validators = {
  'vault:get': [z.string(), opt(z.object({
    includeMetadata: z.boolean().optional(),
    required: z.boolean().optional(),
    defaultValue: z.unknown().optional(),
  }))],
  'vault:set': [z.string(), z.unknown(), opt(z.object({ metadata: z.record(z.string(), z.unknown()).optional() }))],
  'vault:delete': [z.string()],
  'vault:list': [opt(z.string())],
  'vault:set-config': [z.object({
    backend: z.enum(['local', 'infisical']),
    infisical: opt(z.object({
      url: z.string().url(),
      clientId: z.string(),
      clientSecret: z.string(),
      projectId: z.string(),
      environment: z.string().optional(),
    })),
  })],
  'vault:migrate-to-infisical': [z.object({
    url: z.string().url(),
    clientId: z.string(),
    clientSecret: z.string(),
    projectId: z.string(),
    environment: z.string().optional(),
  })],

  'supabase:sign-in-oauth': [z.enum(['google', 'github', 'apple'])],
  'supabase:sign-in-local': [z.string()],
  'supabase:upload-board': [
    z.string(),
    z.string(),
    z.string(),
    z.number(),
    z.record(z.string(), z.number()),
    opt(z.string()),
  ],
  'supabase:download-board': [z.string()],
  'supabase:delete-board': [z.string()],
  'supabase:create-share': [z.string(), opt(z.object({
    password: z.string().optional(),
    expiresAt: z.string().optional(),
    maxViews: z.number().positive().optional(),
  }))],
  'supabase:list-shares': [z.string()],
  'supabase:revoke-share': [z.string()],
  'supabase:register-device': [z.object({
    name: z.string(),
    type: z.enum(['desktop', 'mobile', 'web']),
    platform: z.string(),
    version: z.string(),
    ip: z.string().optional(),
  })],
  'supabase:revoke-device': [z.string()],
  'supabase:get-audit-log': [opt(z.number().positive().max(1000))],
  'supabase:upload-asset': [z.string(), z.string(), z.object({
    mimeType: z.string(),
    size: z.number(),
    hash: z.string(),
  })],
  'supabase:download-asset': [z.string(), z.string()],

  'ai:image': [z.object({
    provider: z.enum(['openai', 'replicate']).optional(),
    prompt: z.string().min(1).max(4000),
    model: z.string().max(120).optional(),
    size: z.string().max(20).optional(),
    quality: z.string().max(20).optional(),
    style: z.string().max(20).optional(),
    aspectRatio: z.string().max(12).optional(),
  })],
  'ai:image-configure': [z.object({
    provider: z.enum(['openai', 'replicate']),
    apiKey: z.string().max(4096).optional(),
    model: z.string().max(120).optional(),
    baseUrl: z.string().max(500).optional(),
  })],
  'orbit:import-buffer': [z.array(z.object({
    data: z.string(),
    name: z.string().max(200).optional(),
    ext: z.string().max(16).optional(),
  })).max(20)],
  'remote:fetch': [z.object({
    url: z.string(),
    method: z.string().optional(),
    headers: z.record(z.string(), z.string()).optional(),
    body: z.string().optional(),
    timeoutMs: z.number().positive().max(60000).optional(),
  })],
  'terminal:start': [opt(z.object({ cwd: z.string().optional() }))],
  'terminal:write': [z.object({ id: z.string(), command: z.string() })],
  'terminal:stop': [z.object({ id: z.string() })],

  'agent-permissions:set-tool': [z.string(), z.boolean()],
  'agent-permissions:set-approval-mode': [z.enum(['ask', 'auto-safe', 'full-auto'])],
  'agent-permissions:request-approval': [z.string(), z.string(), opt(z.record(z.string(), z.unknown()))],
  'agent-permissions:respond-approval': [z.string(), z.boolean()],

  'plan:check': [z.string()],
  'sounds:play': [z.string(), opt(z.object({ signature: z.boolean().optional() }))],
  'sounds:set-volumes': [z.number().min(0).max(1), z.number().min(0).max(1)],
  'theme:set': [z.enum(['light', 'dark', 'system', 'glass'])],
  'theme:set-canvas-bg': [z.enum(['dots', 'lines', 'plain', 'gradient-1', 'gradient-2', 'gradient-3', 'glass'])],
};

function invoke(channel, ...args) {
  const schemas = validators[channel];
  if (schemas) {
    for (let i = 0; i < schemas.length; i += 1) {
      const result = schemas[i].safeParse(args[i]);
      if (!result.success) {
        console.error(`[Preload] Invalid argument ${i} for ${channel}:`, result.error.flatten());
        return Promise.reject(new Error(`Invalid arguments for ${channel}`));
      }
    }
  }

  return ipcRenderer.invoke(channel, ...args);
}

const validEventChannels = [
  'supabase:auth-changed',
  'sync:board-synced',
  'sync:board-error',
  'sync:conflict',
  'sync:accept-remote',
  'global-shortcut',
  'agent-permissions:approval-requested',
  'agent-permissions:approval-resolved',
  'vault:config-changed',
  'vault:migrated',
  'update:event',
  'widget-load-failed',
];

contextBridge.exposeInMainWorld('electronAPI', {
  // Vault
  vault: {
    get: (key, options) => invoke('vault:get', key, options),
    set: (key, value, options) => invoke('vault:set', key, value, options),
    delete: (key) => invoke('vault:delete', key),
    list: (prefix) => invoke('vault:list', prefix),
    unlock: () => invoke('vault:unlock'),
    lock: () => invoke('vault:lock'),
    rotateMcpToken: () => invoke('vault:rotate-mcp-token'),
    getConfig: () => invoke('vault:get-config'),
    setConfig: (config) => invoke('vault:set-config', config),
    migrateToInfisical: (config) => invoke('vault:migrate-to-infisical', config),
    migrateToLocal: () => invoke('vault:migrate-to-local'),
  },

  // Supabase
  supabase: {
    signInOAuth: (provider) => invoke('supabase:sign-in-oauth', provider),
    signInLocal: (identifier) => invoke('supabase:sign-in-local', identifier),
    signOut: () => invoke('supabase:sign-out'),
    uploadBoard: (boardId, ciphertext, nonce, version, vectorClock, changeSummary) =>
      invoke('supabase:upload-board', boardId, ciphertext, nonce, version, vectorClock, changeSummary),
    downloadBoard: (boardId) => invoke('supabase:download-board', boardId),
    listBoards: () => invoke('supabase:list-boards'),
    deleteBoard: (boardId) => invoke('supabase:delete-board', boardId),
    createShare: (boardId, options) => invoke('supabase:create-share', boardId, options),
    listShares: (boardId) => invoke('supabase:list-shares', boardId),
    revokeShare: (shareId) => invoke('supabase:revoke-share', shareId),
    getSubscription: () => invoke('supabase:get-subscription'),
    registerDevice: (deviceInfo) => invoke('supabase:register-device', deviceInfo),
    listDevices: () => invoke('supabase:list-devices'),
    revokeDevice: (deviceId) => invoke('supabase:revoke-device', deviceId),
    getAuditLog: (limit) => invoke('supabase:get-audit-log', limit),
    uploadAsset: (boardId, filePath, metadata) => invoke('supabase:upload-asset', boardId, filePath, metadata),
    downloadAsset: (assetId, destPath) => invoke('supabase:download-asset', assetId, destPath),
  },

  // Agent permissions
  agentPermissions: {
    get: () => invoke('agent-permissions:get'),
    setTool: (tool, enabled) => invoke('agent-permissions:set-tool', tool, enabled),
    setApprovalMode: (mode) => invoke('agent-permissions:set-approval-mode', mode),
    requestApproval: (action, tool, details) => invoke('agent-permissions:request-approval', action, tool, details),
    respondApproval: (requestId, approved) => invoke('agent-permissions:respond-approval', requestId, approved),
  },

  // Plan gating
  plan: {
    check: (feature) => invoke('plan:check', feature),
    getLimits: () => invoke('plan:get-limits'),
  },

  // Sounds
  sounds: {
    play: (name, options) => invoke('sounds:play', name, options),
    setVolumes: (interfaceVol, signatureVol) => invoke('sounds:set-volumes', interfaceVol, signatureVol),
  },

  // Theme
  theme: {
    set: (theme) => invoke('theme:set', theme),
    setCanvasBg: (bg) => invoke('theme:set-canvas-bg', bg),
  },

  // OpenWhispr embedded panel bridge (invoke-based; returns result directly).
  owIpcRequest: (payload) => invoke('ow-ipc:call', payload),

  // Native modal prompt for widgets running inside the board renderer
  // (Electron's window.prompt() throws "prompt() is not supported").
  dialog: {
    promptSync: (message, defaultValue) => {
      try {
        return ipcRenderer.sendSync('dialog:prompt-sync', {
          message: message == null ? '' : String(message),
          defaultValue: defaultValue == null ? '' : String(defaultValue),
        });
      } catch (_) {
        return null;
      }
    },
  },

  // Board RPC: the main-process MCP server sends tool calls to the board.
  onBoardRpc: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, message) => {
      try { callback(message); } catch (error) { console.error('[Preload] board RPC handler failed:', error); }
    };
    ipcRenderer.on('board:rpc', listener);
    return () => ipcRenderer.removeListener('board:rpc', listener);
  },
  respondBoardRpc: (message) => {
    ipcRenderer.send('board:rpc:result', message);
  },

  // Legacy compatibility - direct invoke for platform info (handled in shim)
  invoke: (channel, ...args) => invoke(channel, ...args),

  // Resolve an OS-dropped File to its absolute path (locale-safe, works with
  // contextIsolation). Widgets reach this through their parent board.
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file) || '';
    } catch (_) {
      return '';
    }
  },

  // Events
  on: (channel, callback) => {
    if (!validEventChannels.includes(channel)) return () => {};
    const listener = (_event, ...args) => callback(...args);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },

  // Platform info
  platform: process.platform,
  isMac: process.platform === 'darwin',
  appVersion: process.env.APP_VERSION || '1.0.0',
});

// Encrypt/decrypt small strings using macOS Keychain-backed safeStorage
contextBridge.exposeInMainWorld('safeStorage', {
  encryptString: (str) => ipcRenderer.invoke('safe-storage:encrypt', str),
  decryptString: (encrypted) => ipcRenderer.invoke('safe-storage:decrypt', encrypted),
});

// Used only by the native prompt modal window created in main.js.
contextBridge.exposeInMainWorld('promptDialog', {
  submit: (payload) => ipcRenderer.send('dialog:prompt-result', payload),
});
