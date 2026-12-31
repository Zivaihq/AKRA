// renderer/widgets/cloud-pool/app.js
// Finder-like Cloud Pool UI: sidebar places, icon/list/timeline views, search,
// multi-select, context menu, drag-move, Quick Look, local personalization,
// and the one Set up button that runs the OpenMausBot setup bot.

import {
  filterItems, sortItems, buildTimeline, buildMemories, buildThings, buildPlaces,
  clusterDetections, formatBytes, formatDate,
} from '/renderer/modules/cloud-pool-model.js';

const $ = (id) => document.getElementById(id);
const api = (channel, ...args) => window.AKRAWidgetBridge.invoke(channel, ...args);

async function call(channel, ...args) {
  const result = await api(channel, ...args);
  if (result && result.ok === false) throw new Error(result.error || 'Something went wrong');
  return result;
}

const PREF_KEY = 'cloudpool.personalize.v1';
const CATEGORIES = ['Photos', 'Videos', 'Docs', 'Archives', 'Other'];
const REAL_PLACES = new Set(['all', 'shared', ...CATEGORIES]);
const VIRTUAL_PLACES = new Set(['storage', 'computers', 'people', 'things', 'places', 'memories', 'timeline']);
const NO_VIEW_PLACES = new Set(['storage', 'computers', 'people', 'things', 'places', 'memories']);
const PLACE_TITLES = {
  all: 'Cloud Pool', recents: 'Recent', favourites: 'Favourites', shared: 'Shared', trash: 'Trash',
  storage: 'Storage', computers: 'Cloud computers', people: 'People & pets', things: 'Things & scenes',
  places: 'Places', memories: 'Memories', timeline: 'Timeline', Photos: 'Photos', Videos: 'Videos',
  Docs: 'Docs', Archives: 'Archives', Other: 'Other',
};

const ICONS = {
  folder: '<svg viewBox="0 0 24 24"><path d="M3 6.5h6l2 2h10v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5V6.5z"/><path d="M3 10h18"/></svg>',
  image: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15"/><circle cx="9" cy="9.5" r="1.6"/><path d="M4 17l5-5 4 4 3-3 4.5 4.5"/></svg>',
  video: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5.5" width="17" height="13"/><path d="M10 9.5l5 2.5-5 2.5z"/></svg>',
  audio: '<svg viewBox="0 0 24 24"><path d="M9 18V6l10-2v12"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="16" r="2"/></svg>',
  pdf: '<svg viewBox="0 0 24 24"><path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4"/><path d="M9 13h6M9 16.5h4"/></svg>',
  doc: '<svg viewBox="0 0 24 24"><path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4"/><path d="M9 12h6M9 15.5h6M9 19h4"/></svg>',
  archive: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16"/><path d="M4 9h16M10 4v5M14 4v5M11 13h2v3h-2z"/></svg>',
  other: '<svg viewBox="0 0 24 24"><path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-9.4A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.6c0 5-7 9.4-7 9.4z"/></svg>',
  share: '<svg viewBox="0 0 24 24"><circle cx="17" cy="6" r="2.2"/><circle cx="7" cy="12" r="2.2"/><circle cx="17" cy="18" r="2.2"/><path d="M8.9 11l6-3.6M8.9 13l6 3.6"/></svg>',
  cloud: '<svg viewBox="0 0 24 24"><path d="M17.5 19H9a6.5 6.5 0 1 1 6.2-8.4h2.3a4.2 4.2 0 1 1 0 8.4z"/></svg>',
  computer: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="11"/><path d="M8 20h8M12 16v4"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4.5 7h15M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5M10 10.5v6M14 10.5v6"/></svg>',
  people: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><circle cx="17" cy="9.5" r="2.2"/><path d="M15.5 14.5a4.5 4.5 0 0 1 5 4.5"/></svg>',
  sparkles: '<svg viewBox="0 0 24 24"><path d="M11 4l1.6 4.4L17 10l-4.4 1.6L11 16l-1.6-4.4L5 10l4.4-1.6z"/><path d="M18 15l.8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8z"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M12 21s6-5.2 6-10.5A6 6 0 0 0 6 10.5C6 15.8 12 21 12 21z"/><circle cx="12" cy="10.5" r="2.2"/></svg>',
  memory: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="14"/><path d="M8 5v14M16 5v14M4 9h4M4 15h4M16 9h4M16 15h4"/></svg>',
  grid: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="7"/><rect x="13" y="4" width="7" height="7"/><rect x="4" y="13" width="7" height="7"/><rect x="13" y="13" width="7" height="7"/></svg>',
};

const SIDEBAR_SECTIONS = [
  {
    label: 'Favourites',
    items: [
      { id: 'recents', label: 'Recent', icon: 'clock' },
      { id: 'favourites', label: 'Favourites', icon: 'heart' },
      { id: 'shared', label: 'Shared', icon: 'share' },
    ],
  },
  {
    label: 'Places',
    items: [
      { id: 'all', label: 'Cloud Pool', icon: 'folder' },
      { id: 'Photos', label: 'Photos', icon: 'image' },
      { id: 'Videos', label: 'Videos', icon: 'video' },
      { id: 'Docs', label: 'Docs', icon: 'doc' },
      { id: 'Archives', label: 'Archives', icon: 'archive' },
      { id: 'Other', label: 'Other', icon: 'other' },
      { id: 'computers', label: 'Cloud computers', icon: 'computer' },
      { id: 'storage', label: 'Storage', icon: 'cloud' },
      { id: 'trash', label: 'Trash', icon: 'trash' },
    ],
  },
  {
    label: 'Library',
    items: [
      { id: 'timeline', label: 'Timeline', icon: 'grid' },
      { id: 'people', label: 'People & pets', icon: 'people' },
      { id: 'things', label: 'Things & scenes', icon: 'sparkles' },
      { id: 'places', label: 'Places', icon: 'pin' },
      { id: 'memories', label: 'Memories', icon: 'memory' },
    ],
  },
];

function loadPrefs() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    return {
      optIn: Boolean(parsed && parsed.optIn),
      names: parsed && parsed.names && typeof parsed.names === 'object' ? parsed.names : {},
    };
  } catch (_) {
    return { optIn: false, names: {} };
  }
}

const state = {
  place: 'all',
  dir: '',
  title: 'Cloud Pool',
  parent: '',
  items: [],
  selection: new Set(),
  anchor: null,
  sortKey: 'name',
  sortDir: 'asc',
  view: 'icon',
  iconLimit: 120,
  loading: true,
  query: '',
  searchResults: null,
  searchBusy: false,
  overview: null,
  env: null,
  envLoading: false,
  syncing: false,
  prefs: loadPrefs(),
  vision: { loaded: false, records: {}, available: true, message: '', scanned: 0, total: 0, capped: false },
  personalizing: false,
  visionError: '',
  setup: { status: 'idle', botId: '', message: '', busy: false },
  history: [],
  hIndex: -1,
  itemByPath: new Map(),
  previewPath: '',
  previewItem: null,
  previewData: null,
  modalOpen: false,
  onScroll: null,
  iconLimitFor: '',
};

let toastTimer = null;
let searchTimer = null;
let setupTimer = null;
let dragOverTarget = null;

const content = $('content');
const searchInput = $('searchInput');
const clearSearchBtn = $('clearSearch');
const menu = $('menu');
const setupBtn = $('setupBtn');
const setupStrip = $('setupStrip');

/* ---------------- small helpers ---------------- */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function toast(text) {
  const node = $('toast');
  node.textContent = text;
  node.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('on'), 2400);
}

function svgFor(kind) {
  return ICONS[kind] || ICONS.other;
}

function kindLabel(item) {
  if (item.isDir) return 'Folder';
  const names = { image: 'Image', video: 'Video', audio: 'Audio', pdf: 'PDF', doc: 'Document', archive: 'Archive', other: 'File' };
  return names[item.kind] || 'File';
}

function itemsForView() {
  if (state.query) {
    const merged = new Map();
    for (const item of filterItems(state.items, state.query)) merged.set(item.path, item);
    for (const item of state.searchResults || []) if (!merged.has(item.path)) merged.set(item.path, item);
    return sortItems(Array.from(merged.values()), state.sortKey, state.sortDir);
  }
  return sortItems(state.items, state.sortKey, state.sortDir);
}

function currentItems() {
  if (NO_VIEW_PLACES.has(state.place)) return state.items;
  return itemsForView();
}

function isTrashPlace() {
  return state.place === 'trash';
}

function displayKeyForPlace() {
  return state.place + '|' + state.dir;
}

/* ---------------- sidebar ---------------- */

function renderSidebar() {
  const side = $('sidebar');
  side.innerHTML = '';
  for (const section of SIDEBAR_SECTIONS) {
    const group = el('div', 'side-group');
    group.append(el('div', 'side-label', section.label));
    for (const item of section.items) {
      const btn = el('button', 'side-item');
      btn.dataset.place = item.id;
      const icon = el('span', 'si');
      icon.innerHTML = svgFor(item.icon);
      btn.append(icon, el('span', '', item.label));
      if (CATEGORIES.includes(item.id)) {
        const count = el('span', 'cnt');
        count.id = 'sideCount-' + item.id;
        btn.append(count);
      }
      btn.addEventListener('click', () => navigate({ place: item.id }));
      group.append(btn);
    }
    side.append(group);
  }
}

function updateSidebar() {
  document.querySelectorAll('.side-item').forEach((node) => {
    node.classList.toggle('on', node.dataset.place === state.place);
  });
}

function updateOverviewUI() {
  const data = state.overview;
  if (!data) return;
  const providers = data.providers || [];
  const linked = providers.filter((provider) => provider.linked).length;
  const stats = data.stats || { files: 0, bytes: 0, counts: {} };
  const foot = $('sideFootText');
  if (foot) foot.textContent = (linked ? linked + ' of ' + providers.length + ' clouds linked' : 'No clouds linked yet')
    + ' · ' + formatBytes(stats.bytes);
  for (const category of CATEGORIES) {
    const node = $('sideCount-' + category);
    if (node) node.textContent = String((stats.counts && stats.counts[category]) || 0);
  }
  if ($('pathbar') && state.overview) renderPathbar();
}

/* ---------------- overview + environment ---------------- */

async function loadOverview(silent) {
  try {
    const data = await call('cloudpool:overview');
    state.overview = data;
    updateOverviewUI();
  } catch (error) {
    if (!silent) toast(error.message || 'Could not read the pool');
  }
}

async function loadEnvironment(force) {
  if (state.env && !force) return state.env;
  state.envLoading = true;
  try {
    state.env = await call('cloudpool:environment');
  } catch (error) {
    state.env = { ombReady: false, fetchError: error.message || 'OpenMausBot is not running', computers: [], agents: [] };
  }
  state.envLoading = false;
  return state.env;
}

/* ---------------- navigation ---------------- */

function currentTarget() {
  if (state.place === 'dir') return { dir: state.dir };
  return { place: state.place };
}

function targetKey(target) {
  return (target.place || '') + '|' + (target.dir || '');
}

function pushHistory(target) {
  const last = state.history[state.hIndex];
  if (last && targetKey(last) === targetKey(target)) return;
  state.history = state.history.slice(0, state.hIndex + 1);
  state.history.push(target);
  state.hIndex = state.history.length - 1;
}

function updateNavArrows() {
  $('backBtn').disabled = state.hIndex <= 0;
  $('forwardBtn').disabled = state.hIndex >= state.history.length - 1;
}

function clearSearchState() {
  state.query = '';
  state.searchResults = null;
  state.searchBusy = false;
  searchInput.value = '';
  clearSearchBtn.classList.remove('on');
}

async function navigate(target, opts = {}) {
  hideMenu();
  closePreview();
  state.selection.clear();
  state.anchor = null;
  if (!opts.keepQuery) clearSearchState();
  state.iconLimit = 120;
  state.iconLimitFor = targetKey(target) + '|' + (opts.placeKey || '');
  const place = target.place || '';
  const dir = target.dir || '';
  state.loading = true;
  if (!opts.fromHistory) pushHistory({ place: place === 'dir' ? '' : place, dir: place === 'dir' ? dir : '' });
  try {
    if (place === 'storage' || place === 'computers') {
      state.place = place;
      state.dir = '';
      state.title = PLACE_TITLES[place];
      state.parent = '';
      state.items = [];
      state.loading = false;
      renderAll();
      if (place === 'computers') await loadEnvironment(true);
      else await loadOverview(true);
      renderAll();
      return;
    }
    if (['people', 'things', 'places', 'memories', 'timeline'].includes(place)) {
      const data = await call('cloudpool:list', { place: 'Photos' });
      state.place = place;
      state.dir = data.dir || '';
      state.title = PLACE_TITLES[place];
      state.parent = '';
      state.items = data.items || [];
      state.loading = false;
      if (place === 'timeline') state.view = 'timeline';
      renderAll();
      if (['people', 'things', 'places'].includes(place)) ensureScan(false);
      return;
    }
    const data = place && !dir
      ? await call('cloudpool:list', { place })
      : await call('cloudpool:list', { dir });
    state.place = place || 'dir';
    state.dir = data.dir || '';
    state.title = data.title || pathTitle(data.dir) || PLACE_TITLES[state.place] || 'Cloud Pool';
    state.parent = data.parent || '';
    state.items = data.items || [];
    state.loading = false;
    renderAll();
    content.scrollTop = 0;
  } catch (error) {
    state.loading = false;
    toast(error.message || 'Could not open that folder');
    renderAll();
  }
}

function pathTitle(dir) {
  if (!dir) return '';
  const parts = String(dir).split('/').filter(Boolean);
  return parts.length ? parts[parts.length - 1] : '';
}

async function refreshCurrent() {
  const target = currentTarget();
  await navigate(target, { fromHistory: true, keepView: true });
}

function navigateParent() {
  if (state.place === 'all' || VIRTUAL_PLACES.has(state.place) || ['recents', 'favourites', 'trash'].includes(state.place)) return;
  if (!state.dir) return;
  const inbox = state.overview && state.overview.inbox;
  if (inbox && state.parent === inbox) {
    navigate({ place: 'all' });
    return;
  }
  if (inbox && state.dir === inbox) return;
  if (state.parent && state.parent.startsWith((inbox || '').replace(/\/_Pool_Inbox$/, ''))) {
    if (state.parent === inbox) navigate({ place: 'all' });
    else navigate({ dir: state.parent });
  }
}

/* ---------------- view chrome ---------------- */

function renderMainHead() {
  $('viewTitle').textContent = state.title || 'Cloud Pool';
  const count = currentItems().length;
  let sub = '';
  if (state.loading) sub = 'Loading…';
  else if (state.query) sub = count + ' result' + (count === 1 ? '' : 's') + ' for “' + state.query + '”';
  else if (state.place === 'recents') sub = 'Recently added or changed files';
  else if (state.place === 'favourites') sub = 'Files you marked with a heart';
  else if (state.place === 'shared') sub = 'Shared folder in your pool';
  else if (state.place === 'trash') sub = 'Items you removed from Cloud Pool · restore anytime';
  else if (state.place === 'storage') sub = 'Linked clouds and free storage';
  else if (state.place === 'computers') sub = 'OpenMausBot cloud computers and coding agents';
  else if (state.place === 'people') sub = 'People and pets found locally on this Mac';
  else if (state.place === 'things') sub = 'Things and scenes found in your photos';
  else if (state.place === 'places') sub = 'Places from your photo metadata';
  else if (state.place === 'memories') sub = 'Moments built from your files’ dates';
  else {
    const bytes = state.items.reduce((sum, item) => sum + (item.isDir ? 0 : Number(item.size) || 0), 0);
    sub = state.items.length + ' item' + (state.items.length === 1 ? '' : 's') + (bytes ? ' · ' + formatBytes(bytes) : '');
  }
  $('viewSub').textContent = sub;

  const actions = $('headActions');
  actions.innerHTML = '';
  const add = (label, handler, cls = 'btn ghost', options = {}) => {
    const button = el('button', cls, label);
    button.disabled = Boolean(options.disabled);
    if (options.title) button.title = options.title;
    button.addEventListener('click', handler);
    actions.append(button);
    return button;
  };

  if (state.place === 'trash') {
    if (state.selection.size) add('Restore', restoreSelected, 'btn');
    add('Empty Trash', emptyTrash, 'btn ghost danger');
    return;
  }
  if (state.place === 'storage') {
    add('Refresh', async () => { await loadOverview(true); renderAll(); toast('Checked linked clouds'); });
    add('Sync All', syncAll, 'btn ghost', { disabled: state.syncing });
    add('rclone config', async () => {
      try { await call('cloudpool:rclone-config'); toast('Terminal opened with rclone config'); }
      catch (error) { toast(error.message || 'Could not open Terminal'); }
    });
    return;
  }
  if (state.place === 'computers') {
    add('Refresh', async () => { await loadEnvironment(true); renderAll(); });
    return;
  }
  if (['people', 'things', 'places'].includes(state.place)) {
    if (state.prefs.optIn) add('Scan again', () => ensureScan(true), 'btn ghost', { disabled: state.personalizing });
    return;
  }
  if (state.place === 'memories') return;

  add('Add Files', () => addFiles('files'), 'btn ghost');
  if (state.dir && !isTrashPlace()) add('New Folder', newFolder, 'btn ghost');
  if (!['recents', 'favourites'].includes(state.place)) {
    add('Sync All', syncAll, 'btn ghost', { disabled: state.syncing || !state.overview || !(state.overview.remotes || []).length, title: 'Copy the pool into every linked cloud. Nothing is deleted.' });
  }
}

function updateViewSwitch() {
  $('viewSwitch').style.display = NO_VIEW_PLACES.has(state.place) ? 'none' : 'flex';
  document.querySelectorAll('.view-btn').forEach((btn) => {
    btn.classList.toggle('on', btn.dataset.view === state.view);
  });
}

function updateStatusbar() {
  const items = currentItems();
  const status = $('statusText');
  if (state.selection.size) {
    status.textContent = state.selection.size + ' of ' + items.length + ' selected';
  } else if (state.query) {
    status.textContent = items.length + ' result' + (items.length === 1 ? '' : 's');
  } else if (['storage', 'computers'].includes(state.place)) {
    status.textContent = '';
  } else if (state.place === 'trash') {
    status.textContent = items.length + ' item' + (items.length === 1 ? '' : 's') + ' in Trash';
  } else {
    const bytes = items.reduce((sum, item) => sum + (item.isDir ? 0 : Number(item.size) || 0), 0);
    const selectedBytes = Array.from(state.selection).reduce((sum, path) => {
      const item = state.itemByPath.get(path);
      return sum + (item && !item.isDir ? Number(item.size) || 0 : 0);
    }, 0);
    status.textContent = items.length + ' item' + (items.length === 1 ? '' : 's')
      + (bytes ? ' · ' + formatBytes(bytes) + ' available' : '')
      + (selectedBytes ? ' · ' + formatBytes(selectedBytes) + ' selected' : '');
  }
  renderPathbar();
}

function renderPathbar() {
  const bar = $('pathbar');
  bar.innerHTML = '';
  const root = (state.overview && state.overview.inbox)
    ? String(state.overview.inbox).replace(/\/_Pool_Inbox\/?$/, '')
    : '';
  const separator = () => bar.append(el('span', 'sep', '›'));
  const virtual = VIRTUAL_PLACES.has(state.place) || ['recents', 'favourites', 'trash'].includes(state.place);
  if (virtual || !root || !state.dir || !String(state.dir).startsWith(root)) {
    const home = el('button', '', 'Cloud Pool');
    home.addEventListener('click', () => navigate({ place: 'all' }));
    bar.append(home);
    separator();
    bar.append(el('span', 'here', state.title || 'Cloud Pool'));
    return;
  }
  const rel = String(state.dir).slice(root.length).split('/').filter(Boolean);
  if (rel.length === 1 && rel[0] === '_Pool_Inbox') {
    bar.append(el('span', 'here', 'Cloud Pool'));
    return;
  }
  const home = el('button', '', 'Cloud Pool');
  home.addEventListener('click', () => navigate({ place: 'all' }));
  bar.append(home);
  let cumulative = root;
  rel.forEach((part, index) => {
    cumulative += '/' + part;
    separator();
    if (index === rel.length - 1) {
      bar.append(el('span', 'here', part === '_Pool_Inbox' ? 'Cloud Pool' : part));
    } else {
      const button = el('button', '', part === '_Pool_Inbox' ? 'Cloud Pool' : part);
      const target = cumulative;
      button.addEventListener('click', () => {
        if (cumulative.endsWith('/_Pool_Inbox')) navigate({ place: 'all' });
        else navigate({ dir: target });
      });
      bar.append(button);
    }
  });
}

function renderAll() {
  updateSidebar();
  updateNavArrows();
  updateViewSwitch();
  updateSetupButton();
  renderMainHead();
  renderContent();
  updateStatusbar();
}

/* ---------------- content ---------------- */

function setItemMap(items) {
  state.itemByPath = new Map();
  for (const item of state.items) state.itemByPath.set(item.path, item);
  for (const item of items || []) state.itemByPath.set(item.path, item);
}

function renderContent() {
  state.onScroll = null;
  content.innerHTML = '';
  if (state.loading) {
    content.append(el('div', 'empty-card', 'Loading…'));
    return;
  }
  if (state.place === 'storage') {
    content.append(renderStorage());
    return;
  }
  if (state.place === 'computers') {
    content.append(renderComputers());
    return;
  }
  if (['people', 'things', 'places'].includes(state.place)) {
    setItemMap([]);
    content.append(renderSmart());
    return;
  }
  if (state.place === 'memories') {
    setItemMap([]);
    content.append(renderMemories());
    return;
  }
  const items = itemsForView();
  setItemMap(items);
  if (!items.length) {
    const messages = {
      recents: ['No recent files yet', 'Files you add to Cloud Pool appear here.'],
      favourites: ['No favourites yet', 'Right-click a file and choose Add to Favourites, or press the heart in Quick Look.'],
      trash: ['Trash is empty', 'Items you move to Trash stay here until you empty it.'],
      shared: ['Shared is empty', 'Drop files here to keep them in Cloud Pool/Shared.'],
      all: ['This folder is empty', 'Drop files here or use Add Files. Images go to Photos and documents to Docs.'],
    };
    const message = messages[state.place] || ['This folder is empty', 'Drop files here to add them to Cloud Pool.'];
    const card = el('div', 'empty-card');
    card.append(el('h2', '', state.query ? 'No matches for “' + state.query + '”' : message[0]));
    card.append(el('p', '', state.query ? 'Try a file name, tag, place or scene word.' : message[1]));
    content.append(card);
    return;
  }
  if (state.place === 'timeline' || state.view === 'timeline') {
    content.append(renderTimeline(items));
  } else if (state.view === 'list') {
    content.append(renderListView(items));
  } else {
    content.append(renderIconView(items));
  }
  applySelectionClasses();
}

function iconTile(item) {
  const tile = el('button', 'icon-tile');
  tile.dataset.path = item.path;
  tile.dataset.kind = item.isDir ? 'folder' : item.kind || 'other';
  tile.dataset.dir = item.isDir ? '1' : '';
  tile.draggable = !isTrashPlace();
  tile.title = item.name;
  const glyph = el('span', 'glyph');
  glyph.innerHTML = svgFor(item.isDir ? 'folder' : item.kind);
  tile.append(glyph);
  if (item.favorite) tile.append(el('span', 'fav', '♥'));
  tile.append(el('span', 'nm', item.name));
  return tile;
}

function renderIconView(items) {
  const limit = Math.min(items.length, state.iconLimit);
  const grid = el('div', 'icon-grid');
  for (let i = 0; i < limit; i += 1) grid.append(iconTile(items[i]));
  const wrap = document.createDocumentFragment();
  wrap.append(grid);
  if (items.length > limit) {
    const more = el('div', 'grid-more');
    const btn = el('button', 'btn', 'Show more (' + (items.length - limit) + ')');
    btn.addEventListener('click', () => {
      state.iconLimit = Math.min(items.length, state.iconLimit + 150);
      renderContent();
      updateStatusbar();
    });
    more.append(btn);
    wrap.append(more);
  }
  return wrap;
}

function listRow(item) {
  const row = el('div', 'list-row');
  row.dataset.path = item.path;
  row.dataset.kind = item.isDir ? 'folder' : item.kind || 'other';
  row.dataset.dir = item.isDir ? '1' : '';
  row.draggable = !isTrashPlace();
  const name = el('div', 'name');
  const ic = el('span', 'ic');
  ic.innerHTML = svgFor(item.isDir ? 'folder' : item.kind);
  name.append(ic, el('span', 'txt', item.name));
  if (item.favorite) name.append(el('span', 'fav', '♥'));
  row.append(name);
  row.append(el('div', 'cell', formatDate(item.modified)));
  row.append(el('div', 'cell', item.isDir ? '—' : formatBytes(item.size)));
  row.append(el('div', 'cell', kindLabel(item)));
  return row;
}

const ROW_HEIGHT = 28;

function renderListView(items) {
  const wrap = el('div', 'list-view');
  const head = el('div', 'list-head');
  const cols = [['name', 'Name'], ['modified', 'Date Modified'], ['size', 'Size'], ['kind', 'Kind']];
  for (const [key, label] of cols) {
    const col = el('div', 'col');
    col.dataset.sort = key;
    col.append(document.createTextNode(label));
    const arrow = el('span', 'arrow', state.sortKey === key ? (state.sortDir === 'asc' ? '▲' : '▼') : '');
    col.append(arrow);
    head.append(col);
  }
  wrap.append(head);
  const body = el('div', 'list-body');
  body.style.height = (items.length * ROW_HEIGHT) + 'px';
  const rows = el('div', 'list-rows');
  body.append(rows);
  wrap.append(body);

  if (items.length <= 80) {
    for (const item of items) rows.append(listRow(item));
    return wrap;
  }
  const renderWindow = () => {
    const bodyTop = body.offsetTop - content.offsetTop;
    const start = Math.max(0, Math.floor((content.scrollTop - bodyTop) / ROW_HEIGHT) - 8);
    const visible = Math.ceil(content.clientHeight / ROW_HEIGHT) + 16;
    const end = Math.min(items.length, start + visible);
    rows.style.transform = 'translateY(' + (start * ROW_HEIGHT) + 'px)';
    rows.replaceChildren(...items.slice(start, end).map(listRow));
    applySelectionClasses();
  };
  renderWindow();
  state.onScroll = renderWindow;
  return wrap;
}

function renderTimeline(items) {
  const wrap = el('div', 'timeline-wrap');
  const months = buildTimeline(items, (item) => Number(item.modified) || 0);
  if (!months.length) {
    const card = el('div', 'empty-card');
    card.append(el('h2', '', 'No dated items yet'), el('p', '', 'Files with dates appear on the timeline.'));
    wrap.append(card);
    return wrap;
  }
  for (const month of months) {
    const monthEl = el('section', 'timeline-month');
    monthEl.append(el('h2', '', month.label));
    for (const day of month.days) {
      const dayEl = el('div', 'timeline-day');
      dayEl.append(el('h3', '', day.label + ' · ' + day.items.length));
      const grid = el('div', 'timeline-grid');
      for (const item of day.items) grid.append(iconTile(item));
      dayEl.append(grid);
      monthEl.append(dayEl);
    }
    wrap.append(monthEl);
  }
  return wrap;
}

/* ---------------- selection + opening ---------------- */

function applySelectionClasses() {
  content.querySelectorAll('[data-path]').forEach((node) => {
    if (node.closest('.smart-wrap') || node.closest('.info-row')) return;
    node.classList.toggle('selected', state.selection.has(node.getAttribute('data-path')));
  });
}

function selectOnClick(path, event) {
  const items = currentItems();
  if (event.metaKey || event.ctrlKey) {
    if (state.selection.has(path)) state.selection.delete(path);
    else state.selection.add(path);
    state.anchor = path;
  } else if (event.shiftKey && state.anchor) {
    const indexA = items.findIndex((item) => item.path === state.anchor);
    const indexB = items.findIndex((item) => item.path === path);
    if (indexA >= 0 && indexB >= 0) {
      state.selection.clear();
      const from = Math.min(indexA, indexB);
      const to = Math.max(indexA, indexB);
      for (let i = from; i <= to; i += 1) state.selection.add(items[i].path);
    } else {
      state.selection = new Set([path]);
    }
  } else {
    state.selection = new Set([path]);
    state.anchor = path;
  }
  applySelectionClasses();
  updateStatusbar();
  renderMainHead();
}

function openItem(item) {
  if (!item) return;
  if (item.isDir) {
    if (isTrashPlace()) {
      toast('Folders in Trash cannot be opened here. Restore to open them.');
      return;
    }
    navigate({ dir: item.path });
  } else {
    openPreview(item);
  }
}

/* ---------------- preview / quick look ---------------- */

async function openPreview(item) {
  if (!item) return;
  hideMenu();
  state.previewPath = item.path;
  state.previewItem = item;
  state.previewData = null;
  $('previewBackdrop').hidden = false;
  $('pvName').textContent = item.name;
  $('pvHeart').classList.toggle('on', Boolean(item.favorite));
  $('pvBody').innerHTML = '<div class="pv-loading">Loading preview…</div>';
  $('pvMeta').innerHTML = '';
  try {
    const data = await call('cloudpool:preview', { path: item.path });
    if (state.previewPath !== item.path) return;
    state.previewData = data;
    state.previewItem = Object.assign({}, item, data.item || {}, { tags: data.tags || item.tags || [] });
    renderPreview();
  } catch (error) {
    if (state.previewPath !== item.path) return;
    $('pvBody').innerHTML = '';
    $('pvBody').append(el('div', 'pv-loading', error.message || 'Could not preview this item'));
  }
}

function renderPreview() {
  const item = state.previewItem;
  const data = state.previewData || {};
  if (!item) return;
  $('pvName').textContent = item.name;
  $('pvHeart').classList.toggle('on', Boolean(item.favorite));
  const body = $('pvBody');
  body.innerHTML = '';
  if (data.dataUrl) {
    const img = el('img');
    img.src = data.dataUrl;
    img.alt = item.name;
    body.append(img);
  } else if (data.text !== undefined) {
    body.append(el('pre', '', data.text + (data.truncated ? '\n\n… preview truncated' : '')));
  } else {
    const glyph = el('div', 'big-glyph');
    glyph.innerHTML = svgFor(item.isDir ? 'folder' : item.kind);
    body.append(glyph);
  }
  const meta = $('pvMeta');
  meta.innerHTML = '';
  const where = data.item && data.item.placeLabel ? data.item.placeLabel : '';
  const pairs = [
    ['Kind', item.isDir ? 'Folder' : kindLabel(item)],
    ['Size', item.isDir ? (data.count !== undefined ? data.count + ' items' : 'Folder') : formatBytes(item.size)],
    ['Modified', formatDate(item.modified)],
    ['Where', where || (data.vision ? 'No location data' : 'No location metadata')],
  ];
  for (const [key, value] of pairs) {
    meta.append(el('span', 'k', key), el('span', 'v', value));
  }
  const labels = data.vision && Array.isArray(data.vision.labels) ? data.vision.labels.slice(0, 4).map((label) => label.name).join(', ') : '';
  if (labels) meta.append(el('span', 'k', 'Scenes'), el('span', 'v', labels));
  const tagsRow = el('div', 'preview-tags');
  const tagLabel = el('span', 'k', 'Tags');
  const input = el('input');
  input.id = 'pvTags';
  input.placeholder = 'Add tags, separated by commas';
  input.value = (item.tags || []).join(', ');
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); savePreviewTags(); }
    event.stopPropagation();
  });
  tagsRow.append(tagLabel, input);
  meta.append(tagsRow);
}

function closePreview() {
  if ($('previewBackdrop').hidden) return;
  $('previewBackdrop').hidden = true;
  $('pvBody').innerHTML = '';
  $('pvMeta').innerHTML = '';
  state.previewPath = '';
  state.previewItem = null;
  state.previewData = null;
}

function updateItemEverywhere(path, patch) {
  state.itemByPath.set(path, Object.assign({}, state.itemByPath.get(path) || {}, patch));
  for (const item of state.items) if (item.path === path) Object.assign(item, patch);
  if (state.previewItem && state.previewItem.path === path) Object.assign(state.previewItem, patch);
}

async function savePreviewTags() {
  const item = state.previewItem;
  const input = $('pvTags');
  if (!item || !input) return;
  try {
    const res = await call('cloudpool:tags', { path: item.path, tags: input.value });
    const tags = res.tags || [];
    updateItemEverywhere(item.path, { tags });
    input.value = tags.join(', ');
    toast(tags.length ? 'Tags saved' : 'Tags cleared');
  } catch (error) {
    toast(error.message || 'Could not save tags');
  }
}

async function togglePreviewHeart() {
  const item = state.previewItem;
  if (!item) return;
  await toggleFavorite(item.path, !item.favorite);
  $('pvHeart').classList.toggle('on', Boolean(state.previewItem && state.previewItem.favorite));
}

async function toggleFavorite(path, favorite) {
  try {
    await call('cloudpool:favorite', { path, favorite });
    updateItemEverywhere(path, { favorite });
    renderContent();
    updateStatusbar();
    if (state.place === 'favourites' && !favorite) {
      closePreview();
      await refreshCurrent();
    }
    toast(favorite ? 'Added to Favourites' : 'Removed from Favourites');
  } catch (error) {
    toast(error.message || 'Could not change favourite');
  }
}

function quickLookSelected() {
  const items = currentItems();
  const path = Array.from(state.selection)[0];
  if (!path) {
    if (items.length) openPreview(items[0]);
    return;
  }
  const item = state.itemByPath.get(path) || items.find((entry) => entry.path === path);
  if (item && !item.isDir && !isTrashPlace()) openPreview(item);
  else if (item) openPreview(item);
}

/* ---------------- actions ---------------- */

async function addFiles(mode) {
  try {
    const result = await call('cloudpool:add-files', mode || 'files');
    const count = (result.added && result.added.length) || 0;
    if (count) toast('Added ' + count + ' file' + (count === 1 ? '' : 's') + ' to Cloud Pool');
    await loadOverview(true);
    await refreshCurrent();
  } catch (error) {
    toast(error.message || 'Could not add files');
  }
}

async function addDropped(files) {
  const list = Array.from(files || []);
  if (!list.length) return;
  let served = false;
  try {
    const parentApi = window.parent && window.parent !== window ? window.parent.electronAPI : window.electronAPI;
    if (parentApi && typeof parentApi.getPathForFile === 'function') {
      const paths = list.map((file) => parentApi.getPathForFile(file)).filter(Boolean);
      if (paths.length === list.length && paths.length) {
        await call('cloudpool:add-paths', paths);
        toast('Added ' + paths.length + ' item' + (paths.length === 1 ? '' : 's') + ' to Cloud Pool');
        served = true;
      }
    }
  } catch (_) {
    served = false;
  }
  if (!served) {
    try {
      for (const file of list) {
        if (!file.size) continue;
        toast('Adding ' + file.name + '…');
        const begin = await call('cloudpool:drop-begin', { name: file.name, size: file.size });
        const chunkSize = 4 * 1024 * 1024;
        for (let offset = 0; offset < file.size; offset += chunkSize) {
          const slice = file.slice(offset, Math.min(file.size, offset + chunkSize));
          const buffer = await slice.arrayBuffer();
          await call('cloudpool:drop-chunk', begin.id, buffer);
        }
        await call('cloudpool:drop-finish', begin.id);
      }
      toast('Files added to Cloud Pool');
    } catch (error) {
      toast(error.message || 'Could not add those files');
    }
  }
  await loadOverview(true);
  await refreshCurrent();
}

async function syncAll() {
  if (state.syncing) return;
  const remotes = (state.overview && state.overview.remotes) || [];
  if (!remotes.length) {
    toast('No clouds are linked yet. Press Set up to link your clouds.');
    return;
  }
  state.syncing = true;
  renderMainHead();
  let ok = 0;
  for (const remote of remotes) {
    try {
      const res = await api('cloudpool:sync-one', remote);
      if (!res || res.error) continue;
      if (res.remote && res.ok !== false) ok += 1;
    } catch (_) {}
  }
  state.syncing = false;
  toast('Synced ' + ok + ' of ' + remotes.length + ' clouds');
  await loadOverview(true);
  renderAll();
}

async function trashSelected() {
  const paths = Array.from(state.selection);
  if (!paths.length) return;
  try {
    await call('cloudpool:trash', { paths });
    toast('Moved ' + paths.length + ' item' + (paths.length === 1 ? '' : 's') + ' to Trash');
    await loadOverview(true);
    await refreshCurrent();
  } catch (error) {
    toast(error.message || 'Could not move to Trash');
  }
}

async function restoreSelected() {
  const ids = currentItems()
    .filter((item) => state.selection.has(item.path) && item.trashId)
    .map((item) => item.trashId);
  if (!ids.length) return;
  try {
    const res = await call('cloudpool:restore', { ids });
    toast('Restored ' + (res.restored || 0) + ' item' + (res.restored === 1 ? '' : 's'));
    await refreshCurrent();
  } catch (error) {
    toast(error.message || 'Could not restore');
  }
}

async function deleteSelectedForever() {
  const paths = Array.from(state.selection);
  if (!paths.length) return;
  try {
    await call('cloudpool:delete', { paths, confirm: true });
    toast('Deleted ' + paths.length + ' item' + (paths.length === 1 ? '' : 's'));
    await refreshCurrent();
  } catch (error) {
    toast(error.message || 'Could not delete');
  }
}

async function emptyTrash() {
  const ok = await openConfirm('Empty Trash?', 'This permanently deletes everything in Trash. This cannot be undone.', 'Empty Trash');
  if (!ok) return;
  try {
    await call('cloudpool:empty-trash', { confirm: true });
    toast('Trash emptied');
    await refreshCurrent();
  } catch (error) {
    toast(error.message || 'Could not empty Trash');
  }
}

async function newFolder() {
  let dir = state.dir;
  if (!dir || isTrashPlace()) {
    toast('Open a folder first');
    return;
  }
  const name = await openPrompt('New Folder', 'untitled folder', 'Create');
  if (name === null) return;
  const clean = name.trim();
  if (!clean) return;
  try {
    await call('cloudpool:mkdir', { dir, name: clean });
    await refreshCurrent();
    toast('Created ' + clean);
  } catch (error) {
    toast(error.message || 'Could not create the folder');
  }
}

async function renameItem(item) {
  if (!item) return;
  if (isTrashPlace()) {
    toast('Restore the item before renaming it');
    return;
  }
  const name = await openPrompt('Rename', item.name, 'Rename');
  if (name === null || name.trim() === item.name) return;
  try {
    await call('cloudpool:rename', { path: item.path, name: name.trim() });
    await refreshCurrent();
    toast('Renamed');
  } catch (error) {
    toast(error.message || 'Could not rename');
  }
}

async function duplicateItem(item) {
  if (!item) return;
  try {
    await call('cloudpool:duplicate', { path: item.path });
    await refreshCurrent();
    toast('Duplicated');
  } catch (error) {
    toast(error.message || 'Could not duplicate');
  }
}

async function trashItem(item) {
  if (!item) return;
  try {
    await call('cloudpool:trash', { paths: [item.path] });
    toast('Moved to Trash');
    await loadOverview(true);
    await refreshCurrent();
  } catch (error) {
    toast(error.message || 'Could not move to Trash');
  }
}

function moveSelectionTo(destOptions) {
  const paths = Array.from(state.selection);
  if (!paths.length) return;
  call('cloudpool:move', Object.assign({ paths }, destOptions))
    .then(async () => {
      toast('Moved ' + paths.length + ' item' + (paths.length === 1 ? '' : 's'));
      await refreshCurrent();
    })
    .catch((error) => toast(error.message || 'Could not move'));
}

/* ---------------- context menu ---------------- */

function hideMenu() {
  menu.classList.remove('on');
  menu.innerHTML = '';
}

function showMenu(x, y, entries) {
  menu.innerHTML = '';
  for (const entry of entries) {
    if (entry === '-') {
      menu.append(el('div', 'sep'));
      continue;
    }
    const button = el('button');
    button.disabled = Boolean(entry.disabled);
    if (entry.danger) button.classList.add('danger');
    const mark = el('span', 'mi', entry.mark || '');
    button.append(mark, el('span', '', entry.label));
    button.addEventListener('click', () => {
      hideMenu();
      if (!entry.disabled) entry.action();
    });
    menu.append(button);
  }
  menu.classList.add('on');
  const rect = menu.getBoundingClientRect();
  const maxX = window.innerWidth - rect.width - 6;
  const maxY = window.innerHeight - rect.height - 6;
  menu.style.left = Math.max(6, Math.min(x, maxX)) + 'px';
  menu.style.top = Math.max(6, Math.min(y, maxY)) + 'px';
}

function openItemMenu(item, x, y) {
  const inTrash = isTrashPlace();
  if (inTrash) {
    showMenu(x, y, [
      { label: 'Quick Look', mark: '◻', action: () => openPreview(item) },
      { label: 'Restore', mark: '↩', action: () => restoreSelectedOr(item) },
      '-',
      { label: 'Delete Immediately…', mark: '⌫', danger: true, action: async () => {
        const ok = await openConfirm('Delete permanently?', '“' + item.name + '” will be deleted. This cannot be undone.', 'Delete');
        if (!ok) return;
        try {
          await call('cloudpool:delete', { paths: [item.path], confirm: true });
          toast('Deleted');
          await refreshCurrent();
        } catch (error) { toast(error.message || 'Could not delete'); }
      } },
    ]);
    return;
  }
  const destPlaces = [['Photos', 'Photos'], ['Docs', 'Docs'], ['Videos', 'Videos'], ['Archives', 'Archives'], ['Other', 'Other'], ['shared', 'Shared']];
  showMenu(x, y, [
    { label: 'Open', mark: '↗', action: () => openItem(item) },
    { label: 'Quick Look', mark: '◻', action: () => openPreview(item) },
    '-',
    { label: 'Rename…', mark: '✎', action: () => renameItem(item) },
    { label: 'Duplicate', mark: '⧉', action: () => duplicateItem(item) },
    { label: 'Move to Trash', mark: '⌫', action: () => trashItem(item) },
    '-',
    { label: item.favorite ? 'Remove from Favourites' : 'Add to Favourites', mark: '♥', action: () => toggleFavorite(item.path, !item.favorite) },
    { label: 'Tags…', mark: '⌗', action: () => openPreview(item) },
    '-',
    { label: 'Move to', disabled: true },
    ...destPlaces.map(([place, label]) => ({
      label: '  ' + label,
      action: () => moveItemsTo([item.path], { place }),
    })),
  ]);
}

function moveItemsTo(paths, destOptions) {
  call('cloudpool:move', Object.assign({ paths }, destOptions))
    .then(async () => {
      toast('Moved ' + paths.length + ' item' + (paths.length === 1 ? '' : 's'));
      await refreshCurrent();
    })
    .catch((error) => toast(error.message || 'Could not move'));
}

function restoreSelectedOr(item) {
  if (item && item.trashId) {
    call('cloudpool:restore', { ids: [item.trashId] })
      .then(async (res) => { toast('Restored ' + (res.restored || 0) + ' item'); await refreshCurrent(); })
      .catch((error) => toast(error.message || 'Could not restore'));
    return;
  }
  restoreSelected();
}

function openBackgroundMenu(x, y) {
  const entries = [];
  if (state.dir && !isTrashPlace()) entries.push({ label: 'New Folder', mark: '+', action: newFolder });
  entries.push({ label: 'Add Files…', mark: '↑', action: () => addFiles('files') });
  entries.push({ label: 'Refresh', mark: '↻', action: () => refreshCurrent() });
  showMenu(x, y, entries);
}

/* ---------------- modals ---------------- */

function openPrompt(title, initial, confirmLabel) {
  return new Promise((resolve) => {
    state.modalOpen = true;
    const backdrop = el('div', 'modal-backdrop');
    const modal = el('div', 'modal');
    modal.append(el('h2', '', title));
    const input = el('input');
    input.type = 'text';
    input.value = initial || '';
    modal.append(input);
    const actions = el('div', 'modal-actions');
    const cancel = el('button', 'btn ghost', 'Cancel');
    const ok = el('button', 'btn', confirmLabel || 'OK');
    actions.append(cancel, ok);
    modal.append(actions);
    backdrop.append(modal);
    $('app').append(backdrop);
    input.focus();
    input.select();
    const close = (value) => {
      state.modalOpen = false;
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      resolve(value);
    };
    const onKey = (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') { event.preventDefault(); close(null); }
      else if (event.key === 'Enter') { event.preventDefault(); close(input.value); }
    };
    document.addEventListener('keydown', onKey, true);
    cancel.addEventListener('click', () => close(null));
    ok.addEventListener('click', () => close(input.value));
    backdrop.addEventListener('mousedown', (event) => { if (event.target === backdrop) close(null); });
  });
}

function openConfirm(title, message, confirmLabel) {
  return new Promise((resolve) => {
    state.modalOpen = true;
    const backdrop = el('div', 'modal-backdrop');
    const modal = el('div', 'modal');
    modal.append(el('h2', '', title), el('p', '', message));
    const actions = el('div', 'modal-actions');
    const cancel = el('button', 'btn ghost', 'Cancel');
    const ok = el('button', 'btn danger', confirmLabel || 'Delete');
    actions.append(cancel, ok);
    modal.append(actions);
    backdrop.append(modal);
    $('app').append(backdrop);
    ok.focus();
    const close = (value) => {
      state.modalOpen = false;
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      resolve(value);
    };
    const onKey = (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') { event.preventDefault(); close(false); }
      else if (event.key === 'Enter') { event.preventDefault(); close(true); }
    };
    document.addEventListener('keydown', onKey, true);
    cancel.addEventListener('click', () => close(false));
    ok.addEventListener('click', () => close(true));
    backdrop.addEventListener('mousedown', (event) => { if (event.target === backdrop) close(false); });
  });
}

/* ---------------- storage + computers ---------------- */

function renderStorage() {
  const wrap = el('div');
  if (!state.overview) {
    wrap.append(el('div', 'empty-card', 'Loading storage…'));
    return wrap;
  }
  const providers = state.overview.providers || [];
  const head = el('div', 'info-head');
  for (const label of ['Cloud', 'Plan', 'Status', '']) head.append(el('div', '', label));
  wrap.append(head);
  const usageTargets = [];
  for (const provider of providers) {
    const row = el('div', 'info-row');
    const who = el('div', 'who');
    const ic = el('span', 'ic');
    ic.innerHTML = svgFor('cloud');
    const text = el('div');
    text.append(el('b', '', provider.name));
    text.append(el('span', '', provider.linked ? 'linked as ' + provider.remote : (provider.backend ? 'rclone sign-in available' : 'web only')));
    who.append(ic, text);
    row.append(who);
    row.append(el('div', 'cell', String(provider.gb || 0) + ' GB'));
    const statusCell = el('div', 'cell');
    const badge = el('span', 'badge ' + (provider.linked ? 'ok' : provider.backend ? '' : 'warn'),
      provider.linked ? '✓ linked' : provider.backend ? 'not linked' : 'web only');
    statusCell.append(badge);
    if (provider.linked && provider.remote) {
      const usage = el('span', 'cell');
      usage.style.marginLeft = '6px';
      usage.dataset.usage = provider.remote;
      statusCell.append(usage);
      usageTargets.push(provider.remote);
    }
    row.append(statusCell);
    const acts = el('div', 'acts');
    const open = el('button', 'btn ghost', 'Open ↗');
    open.addEventListener('click', () => call('cloudpool:open-site', provider.url).catch(() => toast('Could not open that site')));
    acts.append(open);
    if (provider.backend) {
      const link = el('button', 'btn', provider.linked ? 'Re-link' : 'Link');
      link.addEventListener('click', async () => {
        try {
          const res = await call('cloudpool:link', provider.key, provider.name, provider.backend);
          toast(res.message || 'Terminal opened for ' + provider.name + ' sign-in');
        } catch (error) {
          toast(error.message || 'Could not open the sign-in');
        }
      });
      acts.append(link);
    }
    row.append(acts);
    wrap.append(row);
  }
  const note = el('div', 'note-card');
  note.style.marginTop = '16px';
  note.append(el('h2', '', 'Storage is linked with rclone'));
  note.append(el('p', '', 'Set up creates an OpenMausBot bot that checks your remotes, links what it can, writes the pool config and asks in chat for any key or sign-in it needs.'));
  note.append(el('p', 'fine', 'TeraBox and Icedrive have no official rclone backend yet; they open on the web. Your files stay in ~/CloudPool until you sync.'));
  wrap.append(note);

  for (const remote of usageTargets) {
    api('cloudpool:usage', remote).then((res) => {
      if (!res || res.ok === false || !res.used) return;
      const node = wrap.querySelector('[data-usage="' + (window.CSS && CSS.escape ? CSS.escape(remote) : remote) + '"]');
      if (node) node.textContent = res.total ? res.used + ' / ' + res.total : res.used;
    }).catch(() => {});
  }
  return wrap;
}

function renderComputers() {
  const wrap = el('div');
  if (state.envLoading && !state.env) {
    wrap.append(el('div', 'empty-card', 'Checking OpenMausBot…'));
    return wrap;
  }
  const env = state.env || { ombReady: false, fetchError: 'OpenMausBot is not running', computers: [], agents: [], thisMac: null };
  if (env.thisMac) {
    const section = el('div', 'smart-section');
    section.append(el('h2', '', 'This Mac'));
    const head = el('div', 'info-head cols-3');
    head.append(el('div', '', 'Computer'), el('div', '', 'System'), el('div', '', 'Resources'));
    section.append(head);
    const row = el('div', 'info-row cols-3');
    const who = el('div', 'who');
    const ic = el('span', 'ic');
    ic.innerHTML = svgFor('computer');
    const text = el('div');
    text.append(el('b', '', env.thisMac.hostname || 'This Mac'));
    text.append(el('span', '', env.thisMac.user || ''));
    who.append(ic, text);
    row.append(who);
    row.append(el('div', 'cell', env.thisMac.platform || 'macOS'));
    row.append(el('div', 'cell', (env.thisMac.cpus || 0) + ' cores · ' + formatBytes(env.thisMac.memory || 0) + ' memory'));
    section.append(row);
    wrap.append(section);
  }
  const computers = el('div', 'smart-section');
  computers.append(el('h2', '', 'Cloud computers in OpenMausBot'));
  if (!env.ombReady) {
    const card = el('div', 'empty-card');
    card.append(el('h2', '', 'OpenMausBot is not answering'), el('p', '', env.fetchError || 'Open ARGON, then press Refresh. The Set up bot starts it for you.'));
    computers.append(card);
  } else if (!(env.computers || []).length) {
    const card = el('div', 'empty-card');
    card.append(el('h2', '', 'No cloud computers yet'), el('p', '', 'Press Set up. The Cloud Pool bot checks what exists and connects the cloud computers, storage and agents it can.'));
    computers.append(card);
  } else {
    const head = el('div', 'info-head cols-3');
    head.append(el('div', '', 'Bot'), el('div', '', 'Computer'), el('div', '', 'State'));
    computers.append(head);
    for (const row of env.computers) {
      const line = el('div', 'info-row cols-3');
      const who = el('div', 'who');
      const ic = el('span', 'ic');
      ic.innerHTML = svgFor('computer');
      const text = el('div');
      text.append(el('b', '', row.botName || row.botId));
      text.append(el('span', '', row.botId));
      who.append(ic, text);
      line.append(who);
      line.append(el('div', 'cell', row.computerId ? row.computerId : (row.autoKind || row.kind || 'auto')));
      line.append(el('div', 'cell', row.state || 'unknown'));
      computers.append(line);
    }
  }
  wrap.append(computers);

  const agents = el('div', 'smart-section');
  agents.append(el('h2', '', 'Coding agents'));
  const instances = env.agents || [];
  if (!instances.length) {
    const card = el('div', 'empty-card');
    card.append(el('h2', '', 'No agents reported'), el('p', '', 'OpenMausBot lists coding agents here when its API answers.'));
    agents.append(card);
  } else {
    const head = el('div', 'info-head cols-3');
    head.append(el('div', '', 'Agent'), el('div', '', 'Availability'), el('div', '', 'Sign-in'));
    agents.append(head);
    for (const agent of instances) {
      const line = el('div', 'info-row cols-3');
      const who = el('div', 'who');
      const ic = el('span', 'ic');
      ic.innerHTML = svgFor('sparkles');
      who.append(ic, el('b', '', agent.displayName || agent.instanceId));
      line.append(who);
      line.append(el('div', 'cell', agent.availability || 'unknown'));
      line.append(el('div', 'cell', agent.authState || 'unknown'));
      agents.append(line);
    }
  }
  wrap.append(agents);
  return wrap;
}

/* ---------------- personalization ---------------- */

function savePrefs() {
  try { localStorage.setItem(PREF_KEY, JSON.stringify(state.prefs)); } catch (_) {}
}

function attachVision(items) {
  for (const item of items) {
    const record = state.vision.records[item.path];
    if (record) item.vision = record;
  }
}

async function ensureScan(force) {
  if (!state.prefs.optIn || state.personalizing) return;
  if (state.vision.loaded && !force) return;
  state.personalizing = true;
  state.visionError = '';
  if (['people', 'things', 'places'].includes(state.place)) {
    renderMainHead();
    renderContent();
  }
  try {
    const res = await call('cloudpool:vision-scan', { place: 'photos', limit: 120 });
    state.vision.records = Object.assign({}, state.vision.records, res.records || {});
    state.vision.loaded = true;
    state.vision.available = res.available !== false;
    state.vision.message = res.message || '';
    state.vision.scanned = res.scanned || 0;
    state.vision.total = res.total || 0;
    state.vision.capped = Boolean(res.capped);
    attachVision(state.items);
  } catch (error) {
    state.visionError = error.message || 'Local scan failed';
  }
  state.personalizing = false;
  if (['people', 'things', 'places'].includes(state.place)) {
    renderMainHead();
    renderContent();
  }
}

function renderSmart() {
  const wrap = el('div', 'smart-wrap');
  if (!state.prefs.optIn) {
    const card = el('div', 'note-card');
    card.append(el('h2', '', 'Group your photos locally'));
    card.append(el('p', '', 'Turn on local grouping to find people and pets, things and scenes, and places in your Cloud Pool photos. Apple Vision runs on this Mac only when you ask. Nothing is uploaded.'));
    const button = el('button', 'btn', 'Turn on local grouping');
    button.addEventListener('click', () => {
      state.prefs.optIn = true;
      savePrefs();
      ensureScan(true);
      renderMainHead();
      renderContent();
    });
    card.append(button);
    card.append(el('p', 'fine', 'This is opt-in. You can turn it off anytime by clearing the widget data.'));
    wrap.append(card);
    return wrap;
  }
  if (state.personalizing || (!state.vision.loaded && !state.visionError)) {
    const scan = el('div', 'smart-scan');
    scan.append(el('span', 'spin'), el('span', '', 'Scanning photos on this Mac. This runs only now, on demand…'));
    wrap.append(scan);
    return wrap;
  }
  if (state.visionError) {
    const card = el('div', 'note-card');
    card.append(el('h2', '', 'Local scan did not finish'), el('p', '', state.visionError));
    const button = el('button', 'btn', 'Try again');
    button.addEventListener('click', () => { state.visionError = ''; ensureScan(true); });
    card.append(button);
    wrap.append(card);
    return wrap;
  }
  if (!state.vision.available) {
    const card = el('div', 'note-card');
    card.append(el('h2', '', 'Local photo helper is missing'), el('p', '', state.vision.message || 'This build does not include the local Vision helper.'));
    wrap.append(card);
    return wrap;
  }
  attachVision(state.items);
  const meta = el('div', 'smart-scan');
  const scanned = state.vision.total ? Math.min(state.vision.total, 120) : state.items.length;
  meta.append(el('span', '', 'Grouped locally on this Mac · ' + scanned + ' of ' + state.vision.total + ' photos checked'
    + (state.vision.capped ? ' (first 120)' : '') + '. Nothing was uploaded.'));
  wrap.append(meta);

  if (state.place === 'people') {
    const groups = clusterDetections(state.items, state.vision.records, []).map((group) => ({
      ...group,
      name: state.prefs.names[group.id] || '',
      displayName: state.prefs.names[group.id] || group.displayName,
    }));
    const people = groups.filter((group) => group.kind === 'person');
    const pets = groups.filter((group) => group.kind === 'pet');
    if (!people.length && !pets.length) {
      wrap.append(emptySmart('No people or pets found yet', 'Photos with visible faces or cats and dogs will be grouped here. Scan again after adding photos.'));
      return wrap;
    }
    if (people.length) wrap.append(smartSection('People', people.map(renderPersonGroup)));
    if (pets.length) wrap.append(smartSection('Pets', pets.map(renderPersonGroup)));
    return wrap;
  }
  if (state.place === 'things') {
    const groups = buildThings(state.items, state.vision.records);
    if (!groups.length) {
      wrap.append(emptySmart('No things or scenes found yet', 'Photos with recognizable scenes, food, animals or objects will be grouped here.'));
      return wrap;
    }
    wrap.append(smartSection('Things & scenes', groups.map(renderNamedGroup)));
    return wrap;
  }
  const groups = buildPlaces(state.items, state.vision.records);
  if (!groups.length) {
    wrap.append(emptySmart('No places yet', 'Photos with GPS or location metadata will be grouped here. Nothing is looked up online.'));
    return wrap;
  }
  wrap.append(smartSection('Places', groups.map(renderNamedGroup)));
  return wrap;
}

function emptySmart(title, text) {
  const card = el('div', 'empty-card');
  card.append(el('h2', '', title), el('p', '', text));
  return card;
}

function smartSection(title, cards) {
  const section = el('section', 'smart-section');
  section.append(el('h2', '', title));
  const grid = el('div', 'smart-groups');
  for (const card of cards) grid.append(card);
  section.append(grid);
  return section;
}

function groupThumbs(group) {
  const thumbs = el('div', 'group-thumbs');
  for (const item of group.items.slice(0, 8)) {
    const thumb = el('button', 'group-thumb');
    thumb.dataset.path = item.path;
    thumb.title = item.name;
    thumb.innerHTML = svgFor(item.isDir ? 'folder' : item.kind);
    thumb.addEventListener('click', () => openPreview(item));
    thumbs.append(thumb);
  }
  if (group.items.length > 8) thumbs.append(el('div', 'group-thumb more', '+' + (group.items.length - 8)));
  return thumbs;
}

function renderNamedGroup(group) {
  const card = el('div', 'group-card');
  const head = el('div', 'gc-head');
  const avatar = el('div', 'avatar');
  avatar.textContent = group.name.slice(0, 1).toUpperCase();
  const meta = el('div', 'gc-meta');
  meta.append(el('div', 'name-static', group.name));
  meta.append(el('div', 'cnt', group.items.length + ' photo' + (group.items.length === 1 ? '' : 's')));
  head.append(avatar, meta);
  card.append(head, groupThumbs(group));
  return card;
}

function renderPersonGroup(group) {
  const card = el('div', 'group-card');
  const head = el('div', 'gc-head');
  const avatar = el('div', 'avatar');
  const initial = () => ((state.prefs.names[group.id] || '').trim().slice(0, 1).toUpperCase() || (group.kind === 'pet' ? '🐾' : '?'));
  avatar.textContent = initial();
  const meta = el('div', 'gc-meta');
  const input = el('input');
  input.type = 'text';
  input.placeholder = group.kind === 'pet' ? 'Add pet name' : 'Add name';
  input.value = state.prefs.names[group.id] || '';
  input.setAttribute('aria-label', group.kind === 'pet' ? 'Pet name' : 'Person name');
  input.addEventListener('input', () => {
    const value = input.value.trim();
    if (value) state.prefs.names[group.id] = value;
    else delete state.prefs.names[group.id];
    savePrefs();
    avatar.textContent = initial();
  });
  input.addEventListener('click', (event) => event.stopPropagation());
  input.addEventListener('keydown', (event) => event.stopPropagation());
  meta.append(input);
  meta.append(el('div', 'cnt', group.label + ' · ' + group.items.length + ' photo' + (group.items.length === 1 ? '' : 's')));
  head.append(avatar, meta);
  card.append(head, groupThumbs(group));
  return card;
}

function renderMemories() {
  const wrap = el('div', 'smart-wrap');
  const memories = buildMemories(state.items, Date.now(), (item) => Number(item.modified) || 0);
  if (!memories.length) {
    const card = el('div', 'empty-card');
    card.append(el('h2', '', 'No memories yet'), el('p', '', 'Add photos with dates to Cloud Pool. This week, last year and past years appear here.'));
    wrap.append(card);
    return wrap;
  }
  for (const memory of memories) {
    const card = el('div', 'group-card');
    card.style.marginBottom = '12px';
    const head = el('div', 'gc-head');
    const avatar = el('div', 'avatar');
    avatar.innerHTML = svgFor('memory');
    const meta = el('div', 'gc-meta');
    meta.append(el('div', 'name-static', memory.title));
    meta.append(el('div', 'cnt', memory.subtitle + ' · ' + memory.items.length + ' item' + (memory.items.length === 1 ? '' : 's')));
    head.append(avatar, meta);
    card.append(head, groupThumbs(memory));
    wrap.append(card);
  }
  return wrap;
}

/* ---------------- setup bot ---------------- */

function updateSetupButton() {
  const setup = state.setup;
  const busy = setup.status === 'starting' || (setup.status === 'running' && setup.busy);
  setupBtn.disabled = busy;
  setupBtn.classList.toggle('busy', busy);
  if (setup.status === 'starting') setupBtn.textContent = 'Starting…';
  else if (setup.status === 'running' && setup.busy) setupBtn.textContent = 'Setting up…';
  else setupBtn.textContent = 'Set up';

  if (setup.status === 'idle') {
    setupStrip.hidden = true;
    return;
  }
  setupStrip.hidden = false;
  setupStrip.className = 'setup-strip ' + (setup.status === 'running' ? 'running' : setup.status);
  $('setupStripText').textContent = setup.message || 'Setting up Cloud Pool in OpenMausBot…';
}

function setSetup(patch) {
  state.setup = Object.assign({}, state.setup, patch);
  updateSetupButton();
}

function startSetupPolling() {
  clearTimeout(setupTimer);
  const tick = async () => {
    const botId = state.setup.botId;
    try {
      const status = await call('cloudpool:setup-status', botId ? { botId } : {});
      if (!status || !status.botId) return;
      if (botId && status.botId !== botId) return;
      const messages = Array.isArray(status.messages) ? status.messages : [];
      const last = messages.length ? String(messages[messages.length - 1].text || '') : '';
      const trimmed = last.replace(/\s+/g, ' ').trim();
      const busy = Boolean(status.busy);
      setSetup({
        botId: status.botId,
        busy,
        status: busy ? 'running' : status.error ? 'error' : 'done',
        message: busy
          ? (trimmed || 'Working on Cloud Pool setup in OpenMausBot…')
          : status.error
            ? status.error.replace(/^error:\s*/i, '')
            : (trimmed || 'Cloud Pool setup finished. Check OpenMausBot for the steps.'),
      });
      if (busy) {
        setupTimer = setTimeout(tick, 2500);
        return;
      }
      loadOverview(true).then(() => {
        if (!['storage', 'computers'].includes(state.place)) renderMainHead();
      });
    } catch (_) {
      if (botId) setupTimer = setTimeout(tick, 4000);
    }
  };
  tick();
}

async function refreshSetupStatusOnLoad() {
  try {
    const status = await call('cloudpool:setup-status', {});
    if (!status || !status.botId || status.unreachable) return;
    const messages = Array.isArray(status.messages) ? status.messages : [];
    const last = messages.length ? String(messages[messages.length - 1].text || '').replace(/\s+/g, ' ').trim() : '';
    const busy = Boolean(status.busy);
    setSetup({
      botId: status.botId,
      busy,
      status: busy ? 'running' : status.error ? 'error' : 'done',
      message: busy
        ? (last || 'Working on Cloud Pool setup in OpenMausBot…')
        : status.error ? status.error.replace(/^error:\s*/i, '') : (last || 'Cloud Pool bot is in OpenMausBot.'),
    });
    if (busy) startSetupPolling();
  } catch (_) {}
}

async function runSetup() {
  if (state.setup.status === 'starting' || (state.setup.status === 'running' && state.setup.busy)) return;
  setSetup({ status: 'starting', busy: true, message: 'Starting OpenMausBot and the Cloud Pool bot…' });
  try {
    const res = await call('cloudpool:setup-bot');
    setSetup({
      status: 'running',
      botId: res.botId || '',
      busy: true,
      message: res.created ? 'Cloud Pool bot created. It is checking this Mac and reporting each step…' : 'Cloud Pool bot is checking what changed and reporting each step…',
    });
    toast(res.created ? 'Cloud Pool bot created in OpenMausBot' : 'Cloud Pool bot is on it');
    startSetupPolling();
  } catch (error) {
    setSetup({ status: 'error', busy: false, message: error.message || 'Could not start Cloud Pool setup' });
    toast(state.setup.message);
  }
}

/* ---------------- events ---------------- */

function onKeyDown(event) {
  if (state.modalOpen) return;
  const target = event.target;
  const tag = target && target.tagName ? target.tagName.toLowerCase() : '';
  const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || (target && target.isContentEditable);
  if (event.key === 'Escape') {
    if (!$('previewBackdrop').hidden) { event.preventDefault(); closePreview(); return; }
    if (menu.classList.contains('on')) { event.preventDefault(); hideMenu(); return; }
    if (typing) { target.blur(); return; }
    if (state.query) { clearSearchState(); renderAll(); return; }
    if (state.selection.size) {
      state.selection.clear();
      applySelectionClasses();
      updateStatusbar();
      renderMainHead();
    }
    return;
  }
  if (typing) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
    event.preventDefault();
    searchInput.focus();
    searchInput.select();
    return;
  }
  if (NO_VIEW_PLACES.has(state.place)) return;
  const items = currentItems();
  const primary = Array.from(state.selection)[0] || '';
  const index = items.findIndex((item) => item.path === primary);

  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') {
    event.preventDefault();
    state.selection = new Set(items.map((item) => item.path));
    state.anchor = items.length ? items[0].path : null;
    applySelectionClasses();
    updateStatusbar();
    renderMainHead();
    return;
  }
  if (event.key === ' ' || event.code === 'Space') {
    event.preventDefault();
    if (!$('previewBackdrop').hidden) closePreview();
    else if (primary || items.length) quickLookSelected();
    return;
  }
  if (event.key === 'Enter') {
    event.preventDefault();
    if (index >= 0) openItem(items[index]);
    else if (items.length) openItem(items[0]);
    return;
  }
  if (event.key === 'Backspace' || (event.metaKey && event.key === 'Backspace')) {
    event.preventDefault();
    if (!state.selection.size) {
      navigateParent();
      return;
    }
    if (isTrashPlace()) {
      openConfirm('Delete permanently?', 'Delete ' + state.selection.size + ' selected item' + (state.selection.size === 1 ? '' : 's') + '? This cannot be undone.', 'Delete')
        .then((ok) => { if (ok) deleteSelectedForever(); });
      return;
    }
    trashSelected();
    return;
  }
  if (['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
    if (!items.length) return;
    event.preventDefault();
    let next = index;
    if (next < 0) next = 0;
    else if (event.key === 'ArrowRight') next = Math.min(items.length - 1, next + 1);
    else if (event.key === 'ArrowLeft') next = Math.max(0, next - 1);
    else if (event.key === 'ArrowDown') {
      const step = state.view === 'icon' && state.place !== 'timeline'
        ? Math.max(1, Math.floor((content.clientWidth - 48) / 104))
        : 1;
      next = Math.min(items.length - 1, next + step);
    } else if (event.key === 'ArrowUp') {
      const step = state.view === 'icon' && state.place !== 'timeline'
        ? Math.max(1, Math.floor((content.clientWidth - 48) / 104))
        : 1;
      next = Math.max(0, next - step);
    }
    const path = items[next].path;
    state.selection = new Set([path]);
    state.anchor = path;
    applySelectionClasses();
    updateStatusbar();
    renderMainHead();
    const node = content.querySelector('[data-path="' + cssEscape(path) + '"]');
    if (node && node.scrollIntoView) node.scrollIntoView({ block: 'nearest' });
  }
}

function cssEscape(value) {
  if (window.CSS && CSS.escape) return CSS.escape(value);
  return String(value).replace(/["\\]/g, '\\$&');
}

function bindContentEvents() {
  content.addEventListener('click', (event) => {
    const col = event.target.closest && event.target.closest('.list-head .col');
    if (col) {
      const key = col.dataset.sort;
      if (state.sortKey === key) state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
      else { state.sortKey = key; state.sortDir = 'asc'; }
      renderContent();
      updateStatusbar();
      return;
    }
    if (event.target.closest && event.target.closest('.btn')) return;
    const smart = content.querySelector('.smart-wrap');
    const node = event.target.closest && event.target.closest('[data-path]');
    if (!node) {
      if (smart) return;
      state.selection.clear();
      state.anchor = null;
      applySelectionClasses();
      updateStatusbar();
      renderMainHead();
      return;
    }
    const path = node.getAttribute('data-path');
    const item = state.itemByPath.get(path);
    if (smart) {
      if (item && !item.isDir) openPreview(item);
      return;
    }
    if (node.closest('.list-head')) return;
    selectOnClick(path, event);
  });

  content.addEventListener('dblclick', (event) => {
    if (event.target.closest && event.target.closest('.list-head')) return;
    const node = event.target.closest && event.target.closest('[data-path]');
    if (!node) return;
    if (content.querySelector('.smart-wrap')) return;
    const item = state.itemByPath.get(node.getAttribute('data-path'));
    if (item && !item.isDir) openItem(item);
  });

  content.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    const node = event.target.closest && event.target.closest('[data-path]');
    const smart = content.querySelector('.smart-wrap');
    const item = node ? state.itemByPath.get(node.getAttribute('data-path')) : null;
    if (item && smart) {
      openItemMenu(item, event.clientX, event.clientY);
      return;
    }
    if (item) {
      if (!state.selection.has(item.path)) {
        state.selection = new Set([item.path]);
        state.anchor = item.path;
        applySelectionClasses();
        updateStatusbar();
        renderMainHead();
      }
      openItemMenu(item, event.clientX, event.clientY);
      return;
    }
    if (NO_VIEW_PLACES.has(state.place)) return;
    openBackgroundMenu(event.clientX, event.clientY);
  });

  content.addEventListener('dragstart', (event) => {
    const node = event.target.closest && event.target.closest('[data-path]');
    if (!node || isTrashPlace() || node.closest('.smart-wrap')) return;
    const path = node.getAttribute('data-path');
    const paths = state.selection.has(path) ? Array.from(state.selection) : [path];
    try {
      event.dataTransfer.setData('application/x-cloudpool-paths', JSON.stringify(paths));
      event.dataTransfer.effectAllowed = 'move';
    } catch (_) {}
    hideMenu();
  });

  const clearDragTarget = () => {
    if (dragOverTarget) dragOverTarget.classList.remove('drop-target');
    dragOverTarget = null;
  };

  content.addEventListener('dragover', (event) => {
    const types = event.dataTransfer && event.dataTransfer.types ? Array.from(event.dataTransfer.types) : [];
    if (types.includes('Files')) {
      event.preventDefault();
      content.classList.add('dragging-files');
      return;
    }
    if (!types.includes('application/x-cloudpool-paths')) return;
    const node = event.target.closest && event.target.closest('[data-dir="1"]');
    if (node) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      if (dragOverTarget !== node) {
        clearDragTarget();
        dragOverTarget = node;
        node.classList.add('drop-target');
      }
    }
  });

  content.addEventListener('dragleave', (event) => {
    if (event.target === content) content.classList.remove('dragging-files');
    if (dragOverTarget && !dragOverTarget.contains(event.relatedTarget)) clearDragTarget();
  });

  content.addEventListener('drop', async (event) => {
    content.classList.remove('dragging-files');
    clearDragTarget();
    const dt = event.dataTransfer;
    if (!dt) return;
    const internal = dt.getData('application/x-cloudpool-paths');
    if (internal) {
      event.preventDefault();
      let paths = [];
      try { paths = JSON.parse(internal); } catch (_) {}
      if (!paths.length) return;
      const node = event.target.closest && event.target.closest('[data-dir="1"]');
      if (node) {
        const dest = node.getAttribute('data-path');
        if (!paths.includes(dest)) moveItemsTo(paths, { dest });
      }
      return;
    }
    if (dt.files && dt.files.length) {
      event.preventDefault();
      addDropped(dt.files);
    }
  });

  content.addEventListener('scroll', () => {
    hideMenu();
    if (state.onScroll) state.onScroll();
  });
}

function bindSidebarDrop() {
  const side = $('sidebar');
  side.addEventListener('dragover', (event) => {
    const types = event.dataTransfer && event.dataTransfer.types ? Array.from(event.dataTransfer.types) : [];
    if (!types.includes('application/x-cloudpool-paths')) return;
    const button = event.target.closest && event.target.closest('[data-place]');
    if (!button || !REAL_PLACES.has(button.dataset.place)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dragOverTarget !== button) {
      if (dragOverTarget) dragOverTarget.classList.remove('drop-target');
      dragOverTarget = button;
      button.classList.add('drop-target');
    }
  });
  side.addEventListener('dragleave', (event) => {
    if (dragOverTarget && !dragOverTarget.contains(event.relatedTarget)) {
      dragOverTarget.classList.remove('drop-target');
      dragOverTarget = null;
    }
  });
  side.addEventListener('drop', (event) => {
    if (dragOverTarget) dragOverTarget.classList.remove('drop-target');
    const button = event.target.closest && event.target.closest('[data-place]');
    const raw = event.dataTransfer ? event.dataTransfer.getData('application/x-cloudpool-paths') : '';
    if (!button || !raw) return;
    const place = button.dataset.place;
    if (!REAL_PLACES.has(place)) return;
    event.preventDefault();
    let paths = [];
    try { paths = JSON.parse(raw); } catch (_) {}
    if (paths.length) moveItemsTo(paths, { place });
    dragOverTarget = null;
  });
}

function bindStatic() {
  $('backBtn').addEventListener('click', () => {
    if (state.hIndex <= 0) return;
    state.hIndex -= 1;
    navigate(state.history[state.hIndex], { fromHistory: true, keepView: true });
  });
  $('forwardBtn').addEventListener('click', () => {
    if (state.hIndex >= state.history.length - 1) return;
    state.hIndex += 1;
    navigate(state.history[state.hIndex], { fromHistory: true, keepView: true });
  });
  document.querySelectorAll('.view-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.view = btn.dataset.view;
      if (state.place === 'timeline' && state.view !== 'timeline') state.place = 'Photos';
      renderAll();
    });
  });
  searchInput.addEventListener('input', () => {
    state.query = searchInput.value;
    clearSearchBtn.classList.toggle('on', Boolean(state.query));
    state.searchResults = null;
    state.searchBusy = false;
    renderMainHead();
    renderContent();
    updateStatusbar();
    clearTimeout(searchTimer);
    const query = state.query.trim();
    if (query.length < 2) return;
    searchTimer = setTimeout(async () => {
      if (state.query.trim() !== query) return;
      state.searchBusy = true;
      try {
        const res = await call('cloudpool:search', { query });
        if (state.query.trim() === query) {
          state.searchResults = Array.isArray(res.items) ? res.items : [];
          state.searchResultsQuery = query;
        }
      } catch (_) {
        if (state.query.trim() === query) state.searchResults = [];
      }
      state.searchBusy = false;
      if (state.query.trim() === query) renderAll();
    }, 220);
  });
  searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (state.query) { clearSearchState(); renderAll(); }
      searchInput.blur();
    }
  });
  clearSearchBtn.addEventListener('click', () => {
    clearSearchState();
    renderAll();
    searchInput.focus();
  });
  setupBtn.addEventListener('click', runSetup);
  setupStrip.addEventListener('click', () => {
    call('cloudpool:open-setup-chat').then((res) => {
      if (res && res.opened === false) toast('Open OpenMausBot from the AKRA board to see the setup chat');
    }).catch(() => toast('Open OpenMausBot from the AKRA board to see the setup chat'));
  });
  $('pvClose').addEventListener('click', closePreview);
  $('pvHeart').addEventListener('click', togglePreviewHeart);
  $('pvTagsSave').addEventListener('click', savePreviewTags);
  $('pvOpen').addEventListener('click', () => {
    const item = state.previewItem;
    if (!item) return;
    call('cloudpool:open-path', { path: item.path }).catch((error) => toast(error.message || 'Could not open the file'));
  });
  $('previewBackdrop').addEventListener('mousedown', (event) => {
    if (event.target === $('previewBackdrop')) closePreview();
  });
  document.addEventListener('mousedown', (event) => {
    if (!menu.contains(event.target)) hideMenu();
  });
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('dragover', (event) => {
    if (event.dataTransfer && Array.from(event.dataTransfer.types || []).includes('Files')) event.preventDefault();
  });
  document.addEventListener('drop', (event) => {
    if (event.target === content || content.contains(event.target)) return;
    if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length && !event.dataTransfer.getData('application/x-cloudpool-paths')) {
      const inModal = event.target.closest && event.target.closest('.modal-backdrop');
      if (inModal) return;
    }
  });
  content.addEventListener('wheel', (event) => event.stopPropagation(), { passive: true });
  $('app').addEventListener('wheel', (event) => event.stopPropagation(), { passive: true });
  bindContentEvents();
  bindSidebarDrop();
}

/* ---------------- boot ---------------- */

async function init() {
  if (/standalone=1/.test(location.search)) document.body.classList.add('standalone');
  bindStatic();
  renderSidebar();
  updateSetupButton();
  renderAll();
  await Promise.all([
    loadOverview(true),
    navigate({ place: 'all' }, { fromHistory: false }),
  ]);
  refreshSetupStatusOnLoad();
  try { parent.postMessage({ type: 'argon-widget:ready', title: 'Cloud Pool' }, '*'); } catch (_) {}
}

init().catch((error) => {
  toast(error.message || 'Cloud Pool failed to start');
});
