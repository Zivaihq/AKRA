// preload.js
// Secure context bridge with validated IPC

const { contextBridge, ipcRenderer } = require('electron');
const { z } = require('zod');

// Validation schemas
const schemas = {
  vaultGet: z.object({ key: z.string(), options: z.object({ includeMetadata: z.boolean().optional(), required: z.boolean().optional(), defaultValue: z.unknown().optional() }).optional() }),
  vaultSet: z.object({ key: z.string(), value: z.unknown(), options: z.object({ metadata: z.record(z.unknown()).optional() }).optional() }),
  vaultDelete: z.object({ key: z.string() }),
  vaultList: z.object({ prefix: z.string().optional() }),
  vaultUnlock: z.object({}),
  vaultLock: z.object({}),
  vaultRotateMcp: z.object({}),
  vaultGetConfig: z.object({}),
  vaultSetConfig: z.object({ config: z.object({ backend: z.enum(['local', 'infisical']), infisical: z.object({ url: z.string().url(), clientId: z.string(), clientSecret: z.string(), projectId: z.string(), environment: z.string().optional() }).optional() }) }),
  vaultMigrateInfisical: z.object({ config: z.object({ url: z.string().url(), clientId: z.string(), clientSecret: z.string(), projectId: z.string(), environment: z.string().optional() }) }),
  vaultMigrateLocal: z.object({}),

  supabaseSignInOAuth: z.object({ provider: z.enum(['google', 'github', 'apple']) }),
  supabaseSignInLocal: z.object({ identifier: z.string() }),
  supabaseSignOut: z.object({}),
  supabaseUploadBoard: z.object({ boardId: z.string().uuid(), ciphertext: z.string(), nonce: z.string(), version: z.number(), vectorClock: z.record(z.number()), changeSummary: z.string().optional() }),
  supabaseDownloadBoard: z.object({ boardId: z.string().uuid() }),
  supabaseListBoards: z.object({}),
  supabaseDeleteBoard: z.object({ boardId: z.string().uuid() }),
  supabaseCreateShare: z.object({ boardId: z.string().uuid(), options: z.object({ password: z.string().optional(), expiresAt: z.string().datetime().optional(), maxViews: z.number().positive().optional() }).optional() }),
  supabaseListShares: z.object({ boardId: z.string().uuid() }),
  supabaseRevokeShare: z.object({ shareId: z.string().uuid() }),
  supabaseGetSubscription: z.object({}),
  supabaseRegisterDevice: z.object({ deviceInfo: z.object({ name: z.string(), type: z.enum(['desktop', 'mobile', 'web']), platform: z.string(), version: z.string(), ip: z.string().ip().optional() }) }),
  supabaseListDevices: z.object({}),
  supabaseRevokeDevice: z.object({ deviceId: z.string().uuid() }),
  supabaseGetAuditLog: z.object({ limit: z.number().positive().max(1000).optional() }),
  supabaseUploadAsset: z.object({ boardId: z.string().uuid(), filePath: z.string(), metadata: z.object({ mimeType: z.string(), size: z.number(), hash: z.string() }) }),
  supabaseDownloadAsset: z.object({ assetId: z.string().uuid(), destPath: z.string() }),

  agentPermissionsGet: z.object({}),
  agentPermissionsSetTool: z.object({ tool: z.string(), enabled: z.boolean() }),
  agentPermissionsSetApprovalMode: z.object({ mode: z.enum(['ask', 'auto-safe', 'full-auto']) }),
  agentPermissionsRequestApproval: z.object({ action: z.string(), tool: z.string(), details: z.record(z.unknown()).optional() }),
  agentPermissionsRespondApproval: z.object({ requestId: z.string(), approved: z.boolean() }),

  planCheck: z.object({ feature: z.string() }),
  planGetLimits: z.object({}),

  soundsPlay: z.object({ name: z.string(), options: z.object({ signature: z.boolean().optional() }).optional() }),
  soundsSetVolumes: z.object({ interfaceVol: z.number().min(0).max(1), signatureVol: z.number().min(0).max(1) }),

  themeSet: z.object({ theme: z.enum(['light', 'dark', 'system']) }),
  themeSetCanvasBg: z.object({ bg: z.enum(['dots', 'lines', 'plain', 'gradient-1', 'gradient-2', 'gradient-3']) }),
};

// Safe invoke with validation
async function safeInvoke(channel, args) {
  const schema = schemas[channel];
  if (schema) {
    const result = schema.safeParse(args);
    if (!result.success) {
      console.error(`[Preload] Invalid args for ${channel}:`, result.error.flatten());
      throw new Error(`Invalid arguments for ${channel}`);
    }
  }
  
  return ipcRenderer.invoke(channel, args);
}

// Context bridge
contextBridge.exposeInMainWorld('electronAPI', {
  // Vault
  vault: {
    get: (key, options) => safeInvoke('vault:get', { key, options }),
    set: (key, value, options) => safeInvoke('vault:set', { key, value, options }),
    delete: (key) => safeInvoke('vault:delete', { key }),
    list: (prefix) => safeInvoke('vault:list', { prefix }),
    unlock: () => safeInvoke('vault:unlock', {}),
    lock: () => safeInvoke('vault:lock', {}),
    rotateMcpToken: () => safeInvoke('vault:rotate-mcp-token', {}),
    getConfig: () => safeInvoke('vault:get-config', {}),
    setConfig: (config) => safeInvoke('vault:set-config', { config }),
    migrateToInfisical: (config) => safeInvoke('vault:migrate-to-infisical', { config }),
    migrateToLocal: () => safeInvoke('vault:migrate-to-local', {}),
  },

  // Supabase
  supabase: {
    signInOAuth: (provider) => safeInvoke('supabase:sign-in-oauth', { provider }),
    signInLocal: (identifier) => safeInvoke('supabase:sign-in-local', { identifier }),
    signOut: () => safeInvoke('supabase:sign-out', {}),
    uploadBoard: (boardId, ciphertext, nonce, version, vectorClock, changeSummary) => 
      safeInvoke('supabase:upload-board', { boardId, ciphertext, nonce, version, vectorClock, changeSummary }),
    downloadBoard: (boardId) => safeInvoke('supabase:download-board', { boardId }),
    listBoards: () => safeInvoke('supabase:list-boards', {}),
    deleteBoard: (boardId) => safeInvoke('supabase:delete-board', { boardId }),
    createShare: (boardId, options) => safeInvoke('supabase:create-share', { boardId, options }),
    listShares: (boardId) => safeInvoke('supabase:list-shares', { boardId }),
    revokeShare: (shareId) => safeInvoke('supabase:revoke-share', { shareId }),
    getSubscription: () => safeInvoke('supabase:get-subscription', {}),
    registerDevice: (deviceInfo) => safeInvoke('supabase:register-device', { deviceInfo }),
    listDevices: () => safeInvoke('supabase:list-devices', {}),
    revokeDevice: (deviceId) => safeInvoke('supabase:revoke-device', { deviceId }),
    getAuditLog: (limit) => safeInvoke('supabase:get-audit-log', { limit }),
    uploadAsset: (boardId, filePath, metadata) => safeInvoke('supabase:upload-asset', { boardId, filePath, metadata }),
    downloadAsset: (assetId, destPath) => safeInvoke('supabase:download-asset', { assetId, destPath }),
  },

  // Agent Permissions
  agentPermissions: {
    get: () => safeInvoke('agent-permissions:get', {}),
    setTool: (tool, enabled) => safeInvoke('agent-permissions:set-tool', { tool, enabled }),
    setApprovalMode: (mode) => safeInvoke('agent-permissions:set-approval-mode', { mode }),
    requestApproval: (action, tool, details) => safeInvoke('agent-permissions:request-approval', { action, tool, details }),
    respondApproval: (requestId, approved) => safeInvoke('agent-permissions:respond-approval', { requestId, approved }),
  },

  // Plan Gating
  plan: {
    check: (feature) => safeInvoke('plan:check', { feature }),
    getLimits: () => safeInvoke('plan:get-limits', {}),
  },

  // Sounds
  sounds: {
    play: (name, options) => safeInvoke('sounds:play', { name, options }),
    setVolumes: (interfaceVol, signatureVol) => safeInvoke('sounds:set-volumes', { interfaceVol, signatureVol }),
  },

  // Theme
  theme: {
    set: (theme) => safeInvoke('theme:set', { theme }),
    setCanvasBg: (bg) => safeInvoke('theme:set-canvas-bg', { bg }),
  },

  // Generic invoke for channels not explicitly exposed
  invoke: (channel, ...args) => safeInvoke(channel, args),

  // Event listeners
  on: (channel, callback) => {
    const validChannels = [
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
    ];
    if (!validChannels.includes(channel)) return () => {};
    
    ipcRenderer.on(channel, (event, ...args) => callback(...args));
    return () => ipcRenderer.removeListener(channel, callback);
  },

  // Platform info
  platform: process.platform,
  isMac: process.platform === 'darwin',
  appVersion: process.env.APP_VERSION || '1.0.0',
});

// Expose safeStorage for renderer (encrypt/decrypt strings)
contextBridge.exposeInMainWorld('safeStorage', {
  encryptString: (str) => ipcRenderer.invoke('safe-storage:encrypt', str),
  decryptString: (encrypted) => ipcRenderer.invoke('safe-storage:decrypt', encrypted),
});

// Zod for validation in renderer
contextBridge.exposeInMainWorld('zod', require('zod'));