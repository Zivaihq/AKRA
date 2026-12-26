// renderer/widgets/registry.js
// Widget Registry - manages widget manifests, installation, and loading

import { validateManifest, generateCSP } from './sdk/index.js';

const REGISTRY_KEY = 'wb:v1:widget-registry';
const INSTALLED_KEY = 'wb:v1:installed-widgets';
const REGISTRY_URL = 'https://raw.githubusercontent.com/Zivaihq/AKRA/main/registry/index.json';
const LOCAL_REGISTRY_URL = '/registry/index.json';
const OWNER_EMAIL = 'aamas1577@gmail.com';
const OWNER_ONLY_WIDGETS = new Set(['access-control']);

function currentAccount() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('argon:account:v1') : '';
    const account = raw ? JSON.parse(raw) : null;
    return account && typeof account === 'object' ? account : null;
  } catch (_) {
    return null;
  }
}

// Access & Billing belongs to the owner account only. Every other account
// never sees it, installs it or opens it.
export function isWidgetAllowedForCurrentUser(id) {
  if (!OWNER_ONLY_WIDGETS.has(String(id || '').toLowerCase())) return true;
  const account = currentAccount();
  if (!account) return false;
  const emails = [account.email, account.identifier, account.key]
    .map((value) => String(value || '').trim().toLowerCase());
  return account.role === 'owner' && emails.includes(OWNER_EMAIL);
}

let widgetRegistry = {}; // All known widgets from registry
let installedWidgets = {}; // User-installed widgets
let widgetPartitions = new Map(); // Widget ID -> partition ID

export async function initWidgetRegistry() {
  await loadInstalledWidgets();
  await fetchRegistry();
  
  // Listen for install/uninstall from typing bar
  window.addEventListener('message', handleWidgetMessage);
}

async function loadInstalledWidgets() {
  try {
    const stored = localStorage.getItem(INSTALLED_KEY);
    if (stored) {
      installedWidgets = JSON.parse(stored);
    }
  } catch (_) {}
}

async function saveInstalledWidgets() {
  localStorage.setItem(INSTALLED_KEY, JSON.stringify(installedWidgets));
}

/* ----------------------------------------------------------------
   Publish: turn a widget's HTML and manifest into a portable
   .akrawidget package (one JSON file), keep it in the local library and
   hand it to the user as a download so it can be shared or re-installed.
   ---------------------------------------------------------------- */
const PUBLISHED_KEY = 'wb:v1:published-widgets';

function readPublished() {
  try {
    const raw = localStorage.getItem(PUBLISHED_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    return {};
  }
}

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function buildWidgetPackage(widgetHtml, manifest) {
  const html = typeof widgetHtml === 'string' ? widgetHtml : '';
  if (!html.trim()) throw new Error('Widget HTML is required');
  const base = manifest && typeof manifest === 'object' ? manifest : {};
  const name = String(base.name || 'Custom widget');
  const id = slugify(base.id || name) || 'custom-widget';
  const entry = '/renderer/widgets/' + id + '/index.html';
  return {
    format: 'akrawidget',
    formatVersion: 1,
    manifest: {
      ...base,
      id,
      name,
      version: String(base.version || '1.0.0'),
      author: String(base.author || 'You'),
      description: String(base.description || ''),
      entry: String(base.entry || entry),
      permissions: Array.isArray(base.permissions) ? base.permissions : [],
    },
    files: { 'index.html': html },
    publishedAt: new Date().toISOString(),
  };
}

export async function publishWidget(params) {
  let pkg;
  try {
    pkg = buildWidgetPackage(params && params.widgetHtml, params && params.manifest);
  } catch (err) {
    return { success: false, error: err && err.message ? err.message : String(err) };
  }
  const id = pkg.manifest.id;
  const json = JSON.stringify(pkg, null, 2);
  const filename = id + '.akrawidget';
  try {
    const published = readPublished();
    published[id] = pkg;
    localStorage.setItem(PUBLISHED_KEY, JSON.stringify(published));
  } catch (err) {
    return { success: false, error: 'Could not save the package: ' + (err && err.message ? err.message : String(err)) };
  }
  try {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (_) {
    // Saving to the local library already succeeded; the download is optional.
  }
  return { success: true, id, name: pkg.manifest.name, filename, bytes: json.length };
}

async function fetchRegistry() {
  // Remote catalog first (so the marketplace can update without app updates),
  // then the copy shipped with the app, then the built-in fallback.
  for (const url of [REGISTRY_URL, LOCAL_REGISTRY_URL]) {
    try {
      const response = await fetch(url, { cache: 'no-cache' });
      if (!response.ok) continue;
      const data = await response.json();
      if (data && data.widgets && Object.keys(data.widgets).length) {
        // The remote catalog can lag behind the app. Keep every widget that
        // ships in this build, so a new first-party widget always shows up.
        const local = getLocalRegistryFallback().widgets;
        for (const [id, widget] of Object.entries(local)) {
          if (!data.widgets[id]) data.widgets[id] = widget;
        }
        widgetRegistry = data;
        return;
      }
    } catch (e) {
      console.warn('Failed to fetch widget registry from ' + url + ':', e);
    }
  }
  widgetRegistry = getLocalRegistryFallback();
}

function getLocalRegistryFallback() {
  return {
    version: 1,
    widgets: {
      'access-control': {
        id: 'access-control',
        name: 'Access & Billing',
        version: '1.0.0',
        author: 'AKRA',
        description: 'Owner controls for every account: 30-day trials, paid plans, blocks and the embedded Whop checkout',
        icon: 'key',
        entry: '/renderer/widgets/access-control/index.html',
        defaultSize: { w: 980, h: 700 },
        lodCard: { title: 'Access & Billing', description: 'Users, trials and payments', icon: 'key', color: 'emerald' },
        permissions: ['network:js.whop.com', 'network:whop.com'],
        stateSchema: { tab: 'string' },
        mcpTools: [],
        category: 'business',
      },
      'codenotch-settings': {
        id: 'codenotch-settings',
        name: 'Codenotch Settings',
        version: '1.0.0',
        author: 'AKRA',
        description: 'Codenotch controls as a board card: screen edge, size, at rest, accent, ARGON tasks, refresh and recentre',
        icon: 'settings',
        entry: '/renderer/widgets/codenotch-settings/index.html',
        defaultSize: { w: 580, h: 660 },
        lodCard: { title: 'Codenotch Settings', description: 'Notch edge, size and ARGON tasks', icon: 'settings', color: 'emerald' },
        permissions: [],
        stateSchema: { edge: 'string', size: 'string', visibility: 'string', accent: 'string' },
        mcpTools: [],
        category: 'system',
      },
      'calendar-tasks': {
        id: 'calendar-tasks',
        name: 'Calendar & Tasks',
        version: '1.0.0',
        author: 'AKRA',
        description: 'Month/week/agenda view with Google Calendar sync',
        icon: 'calendar',
        entry: '/renderer/widgets/calendar-tasks/index.html',
        defaultSize: { w: 600, h: 500 },
        lodCard: { title: 'Calendar & Tasks', description: 'Upcoming events and tasks', icon: 'calendar', color: 'blue' },
        permissions: ['network:calendar.google.com', 'storage', 'orbit:read', 'orbit:write', 'notifications'],
        stateSchema: { view: 'string', calendars: 'array', tasks: 'array', syncToken: 'string' },
        mcpTools: ['calendar_list', 'calendar_create_event', 'tasks_create', 'tasks_update'],
      },
      'argon': {
        id: 'argon',
        name: 'ARGON',
        version: '1.0.0',
        author: 'AKRA',
        description: 'Mac cleaner, vault, ARGON AI chat, unified feed and unified inbox',
        icon: 'layout',
        entry: '/renderer/widgets/argon/index.html',
        defaultSize: { w: 900, h: 620 },
        lodCard: { title: 'ARGON', description: 'Cleaner, vault, AI, feed and inbox', icon: 'layout', color: 'blue' },
        permissions: [],
        stateSchema: { tab: 'string', feedFilter: 'string' },
        mcpTools: [],
        category: 'productivity',
      },
      'mac-cleaner': {
        id: 'mac-cleaner',
        name: 'Mac Cleaner',
        version: '1.0.0',
        author: 'AKRA',
        description: 'Scan known cache and log folders, see what each one frees, and remove only what you pick',
        icon: 'scissors',
        entry: '/renderer/widgets/mac-cleaner/index.html',
        defaultSize: { w: 640, h: 520 },
        lodCard: { title: 'Mac Cleaner', description: 'Reclaim disk space safely', icon: 'scissors', color: 'blue' },
        permissions: [],
        stateSchema: {},
        mcpTools: [],
        category: 'productivity',
      },
      vault: {
        id: 'vault',
        name: 'Vault',
        version: '1.0.0',
        author: 'AKRA',
        description: 'Encrypted secrets with the macOS Keychain-backed safeStorage',
        icon: 'file-text',
        entry: '/renderer/widgets/vault/index.html',
        defaultSize: { w: 620, h: 460 },
        lodCard: { title: 'Vault', description: 'Encrypted keys and secrets', icon: 'file-text', color: 'purple' },
        permissions: [],
        stateSchema: {},
        mcpTools: [],
        category: 'productivity',
      },
      'argon-ai': {
        id: 'argon-ai',
        name: 'ARGON AI',
        version: '1.0.0',
        author: 'AKRA',
        description: 'One chat surface over local and hosted model providers, with keys from the vault',
        icon: 'message-square',
        entry: '/renderer/widgets/argon-ai/index.html',
        defaultSize: { w: 760, h: 640 },
        lodCard: { title: 'ARGON AI', description: 'Chat with any provider', icon: 'message-square', color: 'blue' },
        permissions: [],
        stateSchema: {},
        mcpTools: [],
        category: 'productivity',
      },
      'unified': {
        id: 'unified',
        name: 'Unified',
        version: '1.0.0',
        author: 'AKRA',
        description: 'Messages and feeds in one place, in the Relay style',
        icon: 'inbox',
        entry: '/renderer/widgets/unified/index.html',
        defaultSize: { w: 900, h: 640 },
        lodCard: { title: 'Unified', description: 'Messages and feeds together', icon: 'inbox', color: 'blue' },
        permissions: [],
        stateSchema: {},
        mcpTools: [],
        category: 'productivity',
      },
      'puremac': {
        id: 'puremac',
        name: 'PureMac',
        version: '1.0.0',
        author: 'AKRA',
        description: "PureMac's Overview and Scan results, with the disk and caches on this Mac",
        icon: 'sparkles',
        entry: '/renderer/widgets/puremac/index.html',
        defaultSize: { w: 980, h: 700 },
        lodCard: { title: 'PureMac', description: 'Disk space and caches', icon: 'sparkles', color: 'emerald' },
        permissions: ['storage'],
        stateSchema: {},
        mcpTools: [],
        category: 'developer',
      },
      'cloud-pool': {
        id: 'cloud-pool',
        name: 'Cloud Pool',
        version: '1.0.0',
        author: 'AKRA',
        description: 'Drop files once, keep them sorted, and sync them to every free cloud you link',
        icon: 'cloud',
        entry: '/renderer/widgets/cloud-pool/index.html',
        defaultSize: { w: 1040, h: 700 },
        lodCard: { title: 'Cloud Pool', description: '144 GB across your clouds', icon: 'cloud', color: 'blue' },
        permissions: ['storage'],
        stateSchema: {},
        mcpTools: [],
        category: 'productivity',
      },
      'web-clipper': {
        id: 'web-clipper',
        name: 'Web Clipper',
        version: '1.0.0',
        author: 'AKRA',
        description: 'Clip URLs into Orbit with reader mode',
        icon: 'scissors',
        entry: '/renderer/widgets/web-clipper/index.html',
        defaultSize: { w: 500, h: 400 },
        lodCard: { title: 'Web Clipper', description: 'Save and read articles', icon: 'scissors', color: 'purple' },
        permissions: ['network:*', 'storage', 'orbit:read', 'orbit:write', 'clipboard'],
        stateSchema: { clips: 'array', readerMode: 'boolean' },
        mcpTools: ['clipper_clip', 'clipper_get_reader'],
      },
      'live-data': {
        id: 'live-data',
        name: 'Live Data',
        version: '1.0.0',
        author: 'AKRA',
        description: 'Stocks, crypto, weather, news with sparklines',
        icon: 'trending-up',
        entry: '/renderer/widgets/live-data/index.html',
        defaultSize: { w: 500, h: 400 },
        lodCard: { title: 'Live Data', description: 'Real-time market & weather data', icon: 'trending-up', color: 'green' },
        permissions: ['network:finnhub.io', 'network:api.coingecko.com', 'network:api.open-meteo.com', 'storage'],
        stateSchema: { symbols: 'array', crypto: 'array', weatherLocation: 'string', newsFeeds: 'array', refreshInterval: 'number' },
        mcpTools: ['live_data_add_symbol', 'live_data_add_crypto', 'live_data_set_weather', 'live_data_add_feed'],
      },
      'terminal-editor': {
        id: 'terminal-editor',
        name: 'Terminal + Editor',
        version: '1.0.0',
        author: 'AKRA',
        description: 'Monaco editor with node-pty terminal',
        icon: 'terminal',
        entry: '/renderer/widgets/terminal-editor/index.html',
        defaultSize: { w: 800, h: 600 },
        lodCard: { title: 'Terminal + Editor', description: 'Code editor and terminal', icon: 'terminal', color: 'amber' },
        permissions: ['storage', 'board:read', 'network:localhost'],
        stateSchema: { files: 'object', activeFile: 'string', theme: 'string', terminalArmed: 'boolean' },
        mcpTools: ['terminal_exec', 'editor_open', 'editor_save'],
      },
      'whiteboard': {
        id: 'whiteboard',
        name: 'Whiteboard',
        version: '1.0.0',
        author: 'AKRA',
        description: 'Infinite mini-whiteboard',
        icon: 'pen-tool',
        entry: '/renderer/widgets/whiteboard/index.html',
        defaultSize: { w: 600, h: 500 },
        lodCard: { title: 'Whiteboard', description: 'Sketch and diagram', icon: 'pen-tool', color: 'rose' },
        permissions: ['storage', 'board:read'],
        stateSchema: { strokes: 'array', shapes: 'array', viewport: 'object' },
        mcpTools: [],
      },
      'charts': {
        id: 'charts',
        name: 'Charts & Dashboard',
        version: '1.0.0',
        author: 'AKRA',
        description: 'Multi-panel charts with live updates',
        icon: 'bar-chart',
        entry: '/renderer/widgets/charts/index.html',
        defaultSize: { w: 800, h: 600 },
        lodCard: { title: 'Charts', description: 'Data visualization panels', icon: 'bar-chart', color: 'cyan' },
        permissions: ['storage', 'board:read'],
        stateSchema: { panels: 'array', theme: 'string' },
        mcpTools: ['charts_set_data', 'charts_add_panel'],
      },
      'kanban': {
        id: 'kanban',
        name: 'Kanban Board',
        version: '1.0.0',
        author: 'AKRA',
        description: 'Columns, cards, drag-drop, labels, due dates',
        icon: 'layout',
        entry: '/renderer/widgets/kanban/index.html',
        defaultSize: { w: 800, h: 500 },
        lodCard: { title: 'Kanban', description: 'Project board with cards', icon: 'layout', color: 'indigo' },
        permissions: ['storage', 'orbit:read', 'orbit:write'],
        stateSchema: { columns: 'array', cards: 'array' },
        mcpTools: ['kanban_create_card', 'kanban_move_card', 'kanban_create_column'],
      },
      'media-player': {
        id: 'media-player',
        name: 'Media Player',
        version: '1.0.0',
        author: 'AKRA',
        description: 'Local files, waveform, Now Playing',
        icon: 'music',
        entry: '/renderer/widgets/media-player/index.html',
        defaultSize: { w: 400, h: 300 },
        lodCard: { title: 'Media Player', description: 'Audio playback with waveform', icon: 'music', color: 'purple' },
        permissions: ['storage', 'orbit:read', 'network:api.spotify.com'],
        stateSchema: { playlist: 'array', currentIndex: 'number', volume: 'number', source: 'string' },
        mcpTools: ['media_play', 'media_pause', 'media_add_to_queue'],
      },
      'email-preview': {
        id: 'email-preview',
        name: 'Email Preview',
        version: '1.0.0',
        author: 'AKRA',
        description: 'Gmail inbox preview (read-only)',
        icon: 'mail',
        entry: '/renderer/widgets/email-preview/index.html',
        defaultSize: { w: 500, h: 500 },
        lodCard: { title: 'Email', description: 'Inbox preview and unread count', icon: 'mail', color: 'red' },
        permissions: ['network:gmail.googleapis.com', 'storage', 'orbit:read'],
        stateSchema: { emails: 'array', unreadCount: 'number', syncToken: 'string' },
        mcpTools: ['email_list', 'email_get_thread'],
      },
      'chat-embed': {
        id: 'chat-embed',
        name: 'Chat Embed',
        version: '1.0.0',
        author: 'AKRA',
        description: 'Slack/Discord embed with persistent login',
        icon: 'message-square',
        entry: '/renderer/widgets/chat-embed/index.html',
        defaultSize: { w: 500, h: 600 },
        lodCard: { title: 'Chat', description: 'Team chat embed', icon: 'message-square', color: 'violet' },
        permissions: ['network:slack.com', 'network:discord.com', 'storage'],
        stateSchema: { workspace: 'string', channel: 'string' },
        mcpTools: [],
      },
      'pdf-reader': {
        id: 'pdf-reader',
        name: 'PDF Reader',
        version: '1.0.0',
        author: 'AKRA',
        description: 'PDF.js with highlights, notes, ink annotations',
        icon: 'file-text',
        entry: '/renderer/widgets/pdf-reader/index.html',
        defaultSize: { w: 700, h: 600 },
        lodCard: { title: 'PDF Reader', description: 'Annotate PDF documents', icon: 'file-text', color: 'orange' },
        permissions: ['storage', 'orbit:read', 'orbit:write'],
        stateSchema: { pdfUrl: 'string', annotations: 'array', viewport: 'object' },
        mcpTools: ['pdf_open', 'pdf_add_annotation'],
      },
      'ai-image': {
        id: 'ai-image',
        name: 'AI Image Generation',
        version: '1.0.0',
        author: 'AKRA',
        description: 'Prompt box, provider interface, history grid',
        icon: 'image',
        entry: '/renderer/widgets/ai-image/index.html',
        defaultSize: { w: 600, h: 500 },
        lodCard: { title: 'AI Image', description: 'Generate images from prompts', icon: 'image', color: 'emerald' },
        permissions: ['network:api.openai.com', 'network:api.replicate.com', 'storage', 'orbit:read', 'orbit:write'],
        stateSchema: { history: 'array', provider: 'string', model: 'string' },
        mcpTools: ['ai_image_generate', 'ai_image_save'],
      },
    },
  };
}

// Get all widgets (registry + installed)
export function getAllWidgets() {
  const all = { ...widgetRegistry.widgets };
  
  // Merge installed widgets (override registry)
  for (const [id, widget] of Object.entries(installedWidgets)) {
    all[id] = widget;
  }
  
  // Owner-only cards stay hidden for every other account.
  for (const id of Object.keys(all)) {
    if (!isWidgetAllowedForCurrentUser(id)) delete all[id];
  }
  
  return all;
}

// Get widget by ID
export function getWidget(id) {
  if (!isWidgetAllowedForCurrentUser(id)) return null;
  return installedWidgets[id] || widgetRegistry.widgets[id];
}

// Check if widget is installed
export function isWidgetInstalled(id) {
  return !!installedWidgets[id];
}

// Install widget
export async function installWidget(widget) {
  if (!widget || !isWidgetAllowedForCurrentUser(widget.id)) {
    throw new Error('This widget is only available to the owner account.');
  }
  // Validate manifest
  const validation = validateManifest(widget);
  if (!validation.valid) {
    throw new Error('Invalid widget manifest: ' + validation.errors.join(', '));
  }
  
  // Check integrity if provided
  if (widget.integrity) {
    const verified = await verifyIntegrity(widget.entry, widget.integrity);
    if (!verified) {
      throw new Error('Widget integrity check failed');
    }
  }
  
  // Create partition for widget
  const partitionId = `widget-${widget.id}-${Date.now()}`;
  widgetPartitions.set(widget.id, partitionId);
  
  // Install
  installedWidgets[widget.id] = {
    ...widget,
    installedAt: Date.now(),
    partitionId,
  };
  
  await saveInstalledWidgets();
  
  // Request permissions
  await requestWidgetPermissions(widget);
  
  return { success: true, widget: installedWidgets[widget.id] };
}

async function requestWidgetPermissions(widget) {
  // Permissions are requested at runtime when first used
  // But we can pre-prompt for critical ones
  for (const perm of widget.permissions) {
    if (perm.startsWith('network:') || perm === 'notifications' || perm === 'clipboard') {
      // These will be requested on first use
    }
  }
}

// Uninstall widget
export async function uninstallWidget(id) {
  if (!installedWidgets[id]) return { success: false, error: 'Widget not installed' };
  
  // Clean up partition
  if (widgetPartitions.has(id)) {
    // In Electron, we'd clear the partition
    widgetPartitions.delete(id);
  }
  
  delete installedWidgets[id];
  await saveInstalledWidgets();
  
  return { success: true };
}

// Update widget
export async function updateWidget(id, newWidget) {
  if (!isWidgetAllowedForCurrentUser(id)) {
    return { success: false, error: 'This widget is only available to the owner account.' };
  }
  if (!installedWidgets[id] && !widgetRegistry.widgets[id]) {
    return { success: false, error: 'Widget not found' };
  }
  
  // Verify integrity
  if (newWidget.integrity) {
    const verified = await verifyIntegrity(newWidget.entry, newWidget.integrity);
    if (!verified) {
      throw new Error('Widget integrity check failed');
    }
  }
  
  installedWidgets[id] = {
    ...installedWidgets[id],
    ...newWidget,
    updatedAt: Date.now(),
  };
  
  await saveInstalledWidgets();
  return { success: true, widget: installedWidgets[id] };
}

// Verify widget integrity (SHA-256)
async function verifyIntegrity(entryUrl, expectedHash) {
  try {
    const response = await fetch(entryUrl);
    const buffer = await response.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    return hashHex === expectedHash;
  } catch (_) {
    return false;
  }
}

// Get widget partition ID
export function getWidgetPartition(id) {
  return widgetPartitions.get(id) || `widget-${id}-default`;
}

// Generate CSP for widget
export function getWidgetCSP(widget) {
  return generateCSP(widget.permissions);
}

// Search widgets (for gallery)
export function searchWidgets(query, category = null) {
  const all = getAllWidgets();
  const results = [];
  
  for (const widget of Object.values(all)) {
    if (category && widget.category !== category) continue;
    
    const searchText = `${widget.name} ${widget.description} ${widget.author}`.toLowerCase();
    if (!query || searchText.includes(query.toLowerCase())) {
      results.push({
        ...widget,
        installed: !!installedWidgets[widget.id],
      });
    }
  }
  
  return results;
}

// Get categories
export function getWidgetCategories() {
  const all = getAllWidgets();
  const categories = new Set();
  for (const widget of Object.values(all)) {
    if (widget.category) categories.add(widget.category);
  }
  return Array.from(categories).sort();
}

// MCP Tools for widget gallery
export const galleryMcpTools = {
  gallery_search: async (params) => {
    const { query, category } = params;
    return { widgets: searchWidgets(query, category) };
  },
  
  gallery_install: async (params) => {
    const { widgetId } = params;
    const widget = getWidget(widgetId);
    if (!widget) return { success: false, error: 'Widget not found' };
    
    // This requires user confirmation - return info for UI prompt
    return { 
      success: false, 
      requiresConfirmation: true, 
      widget: {
        id: widget.id,
        name: widget.name,
        version: widget.version,
        author: widget.author,
        permissions: widget.permissions,
        description: widget.description,
      }
    };
  },
  
  gallery_install_confirm: async (params) => {
    const { widgetId } = params;
    const widget = getWidget(widgetId);
    if (!widget) return { success: false, error: 'Widget not found' };
    
    return await installWidget(widget);
  },
  
  gallery_uninstall: async (params) => {
    const { widgetId } = params;
    return await uninstallWidget(widgetId);
  },
  
  gallery_list_installed: async () => {
    return { widgets: Object.values(installedWidgets) };
  },
  
  gallery_update: async (params) => {
    const { widgetId } = params;
    // Check for updates from registry
    const registryWidget = widgetRegistry.widgets[widgetId];
    if (!registryWidget) return { success: false, error: 'No update available' };
    
    const installed = installedWidgets[widgetId];
    if (!installed) return { success: false, error: 'Widget not installed' };
    
    if (registryWidget.version === installed.version) {
      return { success: false, error: 'Already up to date' };
    }
    
    return await updateWidget(widgetId, registryWidget);
  },
  
  gallery_publish: async (params) => {
    return await publishWidget(params);
  },
};

// Handle messages from typing bar / main process
function handleWidgetMessage(e) {
  const d = e.data;
  if (!d || !d.type) return;
  
  if (d.type === 'widget:install') {
    installWidget(d.widget).then(result => {
      e.source?.postMessage({ type: 'widget:install:result', ...result }, '*');
    });
  } else if (d.type === 'widget:uninstall') {
    uninstallWidget(d.widgetId).then(result => {
      e.source?.postMessage({ type: 'widget:uninstall:result', ...result }, '*');
    });
  } else if (d.type === 'widget:permission-request') {
    handlePermissionRequest(d.widgetId, d.permission);
  }
}

async function handlePermissionRequest(widgetId, permission) {
  // Show permission prompt to user
  // This would integrate with the permission UI
  const granted = await showPermissionPrompt(widgetId, permission);
  
  // Respond to widget
  const widget = getWidget(widgetId);
  if (widget?.partitionId) {
    // In Electron, we'd use webRequest to enforce
  }
  
  // Post response back
  window.postMessage({ 
    type: 'argon-widget:permission-response', 
    permission, 
    granted 
  }, '*');
}

async function showPermissionPrompt(widgetId, permission) {
  const widget = getWidget(widgetId);
  if (!widget) return false;
  
  // For now, auto-grant if in manifest
  // Real implementation would show UI prompt
  return widget.permissions.includes(permission);
}

// Initialize on load
if (typeof window !== 'undefined') {
  window.widgetRegistry = {
    init: initWidgetRegistry,
    getAllWidgets,
    getWidget,
    isWidgetAllowedForCurrentUser,
    isWidgetInstalled,
    installWidget,
    uninstallWidget,
    updateWidget,
    searchWidgets,
    getWidgetCategories,
    galleryMcpTools,
  };
}

export { widgetRegistry, installedWidgets, widgetPartitions };