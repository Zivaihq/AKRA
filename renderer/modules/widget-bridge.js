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
  // Clove card
  'clove:overview',
  'clove:activate',
  'clove:open',
  // PureMac card
  'puremac:overview',
  'puremac:scan',
  'puremac:open',
  // Rowel card
  'rowel:status',
  'rowel:open',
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
  // Access & Billing card (owner controls)
  'access:list',
  'access:me',
  'access:add',
  'access:update',
  'access:remove',
  'access:policy',
  'access:status',
  // Codenotch notch readings (read-only)
  'notch:providers',
  'notch:settings',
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
