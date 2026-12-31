// renderer/modules/widget-bridge.js
// Widgets are sandboxed iframes and never get `window.electronAPI`. They ask the
// board to run one of a fixed set of channels on their behalf; anything not on
// this list is refused so a third-party widget cannot read the vault or spawn
// processes by posting a message.

export const WIDGET_CHANNELS = Object.freeze([
  // Mac cleaner
  'cleaner:targets',
  'cleaner:scan',
  'cleaner:clean',
  // AI providers
  'ai:providers',
  'ai:configure',
  'ai:chat',
  'ai:test',
  'ai:image',
  'ai:image-providers',
  'ai:image-configure',
  // Embedded FreeLLMAPI engine status / retry
  'freellmapi:status',
  'freellmapi:restart',
  // Unified feed
  'feed:list',
  'feed:add',
  'feed:remove',
  'feed:refresh',
  'feed:items',
  // Unified inbox
  'inbox:accounts',
  'inbox:add-account',
  'inbox:remove-account',
  'inbox:sync',
  'inbox:messages',
  'inbox:mark-read',
  'inbox:send',
  // Unified inbox database (email + social)
  'unified:list',
  'unified:stats',
  'unified:get',
  'unified:mark-read',
  'unified:mark-all-read',
  // Social DMs, comments and mentions
  'social:platforms',
  'social:accounts',
  'social:add-account',
  'social:remove-account',
  'social:sync',
  'social:sync-all',
  'social:reply',
  // PureMac card
  'puremac:overview',
  'puremac:scan',
  'puremac:open',
  // Cloud Pool card
  'cloudpool:overview',
  'cloudpool:add-files',
  'cloudpool:add-paths',
  'cloudpool:drop-begin',
  'cloudpool:drop-chunk',
  'cloudpool:drop-finish',
  'cloudpool:drop-cancel',
  'cloudpool:sync-one',
  'cloudpool:usage',
  'cloudpool:link',
  'cloudpool:rclone-config',
  'cloudpool:install',
  'cloudpool:one-click',
  'cloudpool:open',
  'cloudpool:open-docs',
  'cloudpool:open-site',
  'cloudpool:open-window',
  'cloudpool:list',
  'cloudpool:search',
  'cloudpool:mkdir',
  'cloudpool:rename',
  'cloudpool:duplicate',
  'cloudpool:trash',
  'cloudpool:restore',
  'cloudpool:empty-trash',
  'cloudpool:move',
  'cloudpool:favorite',
  'cloudpool:tags',
  'cloudpool:preview',
  'cloudpool:vision-scan',
  'cloudpool:environment',
  'cloudpool:setup-bot',
  'cloudpool:setup-status',
  'cloudpool:open-setup-chat',
  'cloudpool:delete',
  'cloudpool:open-path',
  // Access & Billing card (owner controls)
  'access:list',
  'access:me',
  'access:add',
  'access:update',
  'access:remove',
  'access:policy',
  'access:status',
  // Codenotch notch readings and settings
  'notch:providers',
  'notch:tasks',
  'notch:settings',
  'notch:settings-set',
  'notch:refresh',
  'notch:recenter',
  'notch:hide',
  // Vault + Orbit clipboard and links
  'vault:list',
  'vault:get',
  'vault:set',
  'vault:delete',
  'orbit:clipboard:list',
  'orbit:clipboard:copy',
  'orbit:clipboard:remove',
  'orbit:clipboard:pin',
  'orbit:clipboard:clear',
  'orbit:open-external',
  'orbit:import-buffer',
  // Native widget runtime: CORS-free reads and the real shell session
  'remote:fetch',
  'terminal:start',
  'terminal:write',
  'terminal:stop',
]);

const ALLOWED = new Set(WIDGET_CHANNELS);

export function isAllowedWidgetChannel(channel) {
  return typeof channel === 'string' && ALLOWED.has(channel);
}

export async function handleWidgetInvoke({ channel, args, invoke } = {}) {
  if (!isAllowedWidgetChannel(channel)) {
    throw new Error('Channel "' + String(channel) + '" is not available to widgets');
  }
  if (typeof invoke !== 'function') throw new Error('No IPC bridge is available');
  const list = Array.isArray(args) ? args : [];
  return invoke(channel, ...list);
}
