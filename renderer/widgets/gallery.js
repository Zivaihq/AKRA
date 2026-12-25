// renderer/widgets/gallery.js
// Widget Gallery / Marketplace — vanilla DOM (no React dependency)

const ICONS = {
  calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>',
  scissors: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="6" cy="6" r="3"></circle><circle cx="6" cy="18" r="3"></circle><line x1="20" y1="4" x2="8.12" y2="15.88"></line><line x1="14.47" y1="14.47" x2="20" y2="20"></line><line x1="8.12" y1="8.12" x2="12" y2="12"></line></svg>',
  'trending-up': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"></polyline><polyline points="17 6 23 6 23 12"></polyline></svg>',
  terminal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 17 10 11 4 5"></polyline><line x1="12" y1="19" x2="20" y2="19"></line></svg>',
  'pen-tool': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 19l7-7 3 3-7 7-3-3z"></path><path d="M18 13l-1.5-7.5"></path></svg>',
  'bar-chart': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="20" x2="18" y2="10"></line><line x1="12" y1="20" x2="12" y2="4"></line><line x1="6" y1="20" x2="6" y2="14"></line></svg>',
  layout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="9" y1="21" x2="9" y2="9"></line></svg>',
  music: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>',
  mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path><polyline points="22,6 12,13 2,6"></polyline></svg>',
  'message-square': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>',
  'file-text': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>',
  zap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>',
  leaf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10z"></path><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"></path></svg>',
  sparkles: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l1.9 4.6L18.5 9.5 13.9 11.4 12 16l-1.9-4.6L5.5 9.5l4.6-1.9z"></path><path d="M18 15l.9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9z"></path></svg>',
  key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="8" cy="8" r="4"></circle><path d="M11 11l9 9"></path><path d="M17 17l2-2"></path></svg>',
  cloud: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.5 19H9a7 7 0 1 1 6.7-9h1.8a4.5 4.5 0 1 1 0 9z"></path></svg>',
};

const state = {
  isOpen: false,
  search: '',
  category: 'all',
  view: 'grid',
  loading: true,
  widgets: [],
  onClose: null,
};

let overlay = null;
let container = null;

const esc = (value) => String(value == null ? '' : value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

function registry() {
  return window.widgetRegistryModule || window.widgetRegistry || null;
}

function getIcon(name) {
  return ICONS[name] || ICONS.layout;
}

function formatPermission(perm) {
  if (perm.startsWith('network:')) return 'Network: ' + perm.replace('network:', '');
  return perm.charAt(0).toUpperCase() + perm.slice(1);
}

function loadWidgets() {
  try {
    const reg = registry();
    const all = reg ? reg.getAllWidgets() : {};
    state.widgets = Object.values(all || {}).map((w) => ({
      ...w,
      installed: reg && reg.isWidgetInstalled ? reg.isWidgetInstalled(w.id) : false,
    }));
  } catch (error) {
    console.error('Failed to load widgets:', error);
  }
  state.loading = false;
}

function categories() {
  return ['all', ...new Set(state.widgets.map((w) => w.category).filter(Boolean))];
}

function filtered() {
  const q = state.search.toLowerCase();
  return state.widgets.filter((w) => {
    const matchesSearch = !q
      || (w.name || '').toLowerCase().includes(q)
      || (w.description || '').toLowerCase().includes(q)
      || (w.author || '').toLowerCase().includes(q);
    const matchesCategory = state.category === 'all' || w.category === state.category;
    return matchesSearch && matchesCategory;
  });
}

async function handleInstall(widget) {
  if (widget.installed) return;
  const reg = registry();
  const confirmed = window.confirm(
    'Install "' + widget.name + '" v' + widget.version + ' by ' + widget.author + '?\n\n'
    + 'Permissions: ' + (widget.permissions || []).join(', ') + '\n\n'
    + (widget.description || '')
  );
  if (!confirmed) return;
  try {
    if (reg && reg.installWidget) {
      await reg.installWidget(widget);
      loadWidgets();
      render();
      window.WidgetSDK && window.WidgetSDK.notify && window.WidgetSDK.notify('Installed ' + widget.name);
    }
  } catch (error) {
    window.alert('Could not install ' + widget.name + ': ' + error.message);
  }
}

function handleAdd(widget) {
  if (typeof window.akraAddWidget !== 'function') {
    window.alert('Open the Widget Gallery from inside the AKRA app to add it to the board.');
    return;
  }
  const id = window.akraAddWidget(widget.id, widget.name, widget.defaultSize);
  if (id) {
    close();
  } else {
    window.alert('Could not add ' + widget.name + ' to the board.');
  }
}

async function handleUninstall(widget) {
  if (!widget.installed) return;
  if (!window.confirm('Uninstall "' + widget.name + '"?')) return;
  const reg = registry();
  try {
    if (reg && reg.uninstallWidget) {
      await reg.uninstallWidget(widget.id);
      loadWidgets();
      render();
    }
  } catch (error) {
    window.alert('Could not uninstall ' + widget.name + ': ' + error.message);
  }
}

function cardHtml(widget) {
  const perms = (widget.permissions || []).slice(0, 3)
    .map((p) => '<span class="permission-tag">' + esc(formatPermission(p)) + '</span>')
    .join('');
  const more = (widget.permissions || []).length > 3
    ? '<span class="permission-tag more">+' + (widget.permissions.length - 3) + ' more</span>'
    : '';
  return '<div class="widget-card ' + (widget.installed ? 'installed' : '') + '" data-widget-id="' + esc(widget.id) + '">'
    + '<div class="card-header">'
      + '<div class="card-icon">' + getIcon(widget.icon) + '</div>'
      + '<div class="card-info"><h4>' + esc(widget.name) + '</h4><span class="card-version">v' + esc(widget.version) + '</span></div>'
      + (widget.installed ? '<span class="installed-badge">Installed</span>' : '')
    + '</div>'
    + '<p class="card-description">' + esc(widget.description) + '</p>'
    + '<div class="card-meta"><span class="card-author">by ' + esc(widget.author) + '</span>'
      + '<span class="card-category">' + esc(widget.category || 'general') + '</span></div>'
    + '<div class="card-permissions">' + perms + more + '</div>'
    + '<div class="card-actions">'
      + (widget.installed
        ? '<button class="action-btn add" data-action="add">Add to board</button>'
          + '<button class="action-btn uninstall" data-action="uninstall">Remove</button>'
        : '<button class="action-btn install" data-action="install">Install</button>')
    + '</div>'
    + '</div>';
}

function render() {
  if (!state.isOpen) {
    close();
    return;
  }
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'widget-gallery-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Widget Gallery');
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) close();
    });
    document.body.appendChild(overlay);
  }

  const list = filtered();
  const cats = categories();
  overlay.innerHTML = '<div class="widget-gallery">'
    + '<div class="gallery-header">'
      + '<div class="header-left"><h2>Widget Gallery</h2><span class="widget-count">' + list.length + ' widgets</span></div>'
      + '<div class="search-wrapper">'
        + '<svg class="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><path d="M21 21l-4.35-4.35"></path></svg>'
        + '<input type="text" class="search-input" placeholder="Search widgets..." value="' + esc(state.search) + '">'
      + '</div>'
      + '<div class="header-actions">'
        + '<div class="view-toggle">'
          + '<button data-view="grid" class="' + (state.view === 'grid' ? 'active' : '') + '" aria-label="Grid view"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="3" width="7" height="7" rx="1"></rect><rect x="3" y="14" width="7" height="7" rx="1"></rect><rect x="14" y="14" width="7" height="7" rx="1"></rect></svg></button>'
          + '<button data-view="list" class="' + (state.view === 'list' ? 'active' : '') + '" aria-label="List view"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg></button>'
        + '</div>'
        + '<button class="close-btn" data-close aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg></button>'
      + '</div>'
    + '</div>'
    + '<div class="gallery-toolbar"><div class="category-tabs">'
      + cats.map((cat) => '<button class="category-tab ' + (state.category === cat ? 'active' : '') + '" data-category="' + esc(cat) + '">'
        + esc(cat.charAt(0).toUpperCase() + cat.slice(1)) + '</button>').join('')
      + '</div>'
      + '<div class="sort-select"><label>Sort: <select><option>Name</option><option>Author</option><option>Recently Updated</option></select></label></div>'
    + '</div>'
    + '<div class="gallery-body ' + state.view + '">'
      + (state.loading
        ? '<div class="gallery-loading"><div class="spinner"></div><span>Loading gallery...</span></div>'
        : list.length === 0
          ? '<div class="gallery-empty"><h4>No widgets found</h4><p>Try adjusting your search or category filter</p></div>'
          : '<div class="' + (state.view === 'grid' ? 'widget-grid' : 'widget-list') + '">' + list.map(cardHtml).join('') + '</div>')
    + '</div>'
    + '<div class="gallery-footer"><p>Widgets run natively inside AKRA with a strict content policy. <a href="#" data-learn>Learn more</a> about widget development.</p></div>'
    + '</div>';

  const input = overlay.querySelector('.search-input');
  input.addEventListener('input', (event) => {
    state.search = event.target.value;
    render();
    const next = overlay.querySelector('.search-input');
    next.focus();
    next.setSelectionRange(next.value.length, next.value.length);
  });
  overlay.querySelector('[data-close]').addEventListener('click', close);
  overlay.querySelectorAll('[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => { state.view = btn.dataset.view; render(); });
  });
  overlay.querySelectorAll('[data-category]').forEach((btn) => {
    btn.addEventListener('click', () => { state.category = btn.dataset.category; render(); });
  });
  overlay.querySelectorAll('.widget-card').forEach((card) => {
    const widget = state.widgets.find((w) => w.id === card.dataset.widgetId);
    if (widget) {
      card.querySelectorAll('.action-btn').forEach((button) => {
        button.addEventListener('click', () => {
          const action = button.dataset.action;
          if (action === 'add') handleAdd(widget);
          else if (action === 'uninstall') handleUninstall(widget);
          else handleInstall(widget);
        });
      });
    }
  });
  const learn = overlay.querySelector('[data-learn]');
  if (learn) learn.addEventListener('click', (e) => e.preventDefault());
}

function close() {
  state.isOpen = false;
  if (overlay) {
    overlay.remove();
    overlay = null;
  }
  if (state.onClose) {
    const cb = state.onClose;
    state.onClose = null;
    cb();
  }
}

function onKeyDown(event) {
  if (!state.isOpen) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    close();
  }
}

export function mountWidgetGallery() {
  if (!document.getElementById('widget-gallery-styles')) {
    const styleEl = document.createElement('style');
    styleEl.id = 'widget-gallery-styles';
    styleEl.textContent = `
  .widget-gallery-overlay {
    position: fixed;
    inset: 0;
    z-index: 10000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: rgba(12, 12, 16, 0.8);
    backdrop-filter: blur(12px);
    animation: fadeIn 150ms ease;
  }
  .widget-gallery {
    width: min(1000px, 95vw);
    max-height: 90vh;
    background: var(--glass, rgba(16, 18, 24, 0.95));
    border: 1px solid var(--glass-border, rgba(255,255,255,0.12));
    border-radius: 16px;
    box-shadow: 0 30px 80px -20px rgba(9, 12, 20, 0.6), 0 8px 24px -8px rgba(9, 12, 20, 0.4);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    backdrop-filter: blur(20px) saturate(1.2);
    animation: slideDown 200ms ease;
  }
  @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
  @keyframes slideDown { from { opacity: 0; transform: translateY(-20px); } to { opacity: 1; transform: translateY(0); } }
  
  .gallery-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 20px 24px;
    border-bottom: 1px solid rgba(255,255,255,0.08);
    flex-wrap: wrap;
    gap: 16px;
  }
  .header-left { display: flex; align-items: center; gap: 12px; }
  .header-left h2 { margin: 0; font-size: 20px; font-weight: 700; }
  .widget-count { font-size: 12px; color: rgba(255,255,255,0.4); background: rgba(255,255,255,0.06); padding: 2px 8px; border-radius: 999px; }
  .search-wrapper { position: relative; flex: 1; max-width: 400px; }
  .search-wrapper .search-icon { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); width: 18px; height: 18px; color: rgba(255,255,255,0.4); }
  .search-input { width: 100%; padding: 10px 12px 10px 40px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.1); border-radius: 10px; color: #fff; font-size: 14px; font-family: inherit; outline: none; }
  .search-input:focus { border-color: #3b82f6; box-shadow: 0 0 0 3px rgba(59,130,246,0.2); }
  .header-actions { display: flex; align-items: center; gap: 8px; }
  .view-toggle { display: flex; background: rgba(255,255,255,0.06); border-radius: 8px; padding: 2px; }
  .view-toggle button { width: 32px; height: 32px; border-radius: 6px; border: none; background: transparent; color: rgba(255,255,255,0.5); display: flex; align-items: center; justify-content: center; cursor: pointer; }
  .view-toggle button:hover { background: rgba(255,255,255,0.1); color: #fff; }
  .view-toggle button.active { background: rgba(59,130,246,0.2); color: #3b82f6; }
  .close-btn { width: 36px; height: 36px; border-radius: 10px; border: none; background: transparent; color: rgba(255,255,255,0.5); display: flex; align-items: center; justify-content: center; cursor: pointer; }
  .close-btn:hover { background: rgba(255,255,255,0.1); color: #fff; }
  
  .gallery-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 24px 16px;
    border-bottom: 1px solid rgba(255,255,255,0.04);
    flex-wrap: wrap;
    gap: 12px;
  }
  .category-tabs { display: flex; gap: 4px; overflow-x: auto; padding-bottom: 4px; }
  .category-tab { padding: 8px 16px; border-radius: 999px; border: none; background: rgba(255,255,255,0.06); color: rgba(255,255,255,0.7); font-size: 12px; font-weight: 500; cursor: pointer; white-space: nowrap; transition: all 150ms ease; }
  .category-tab:hover { background: rgba(255,255,255,0.1); color: #fff; }
  .category-tab.active { background: #3b82f6; color: white; box-shadow: 0 2px 8px rgba(59,130,246,0.3); }
  .sort-select { font-size: 12px; color: rgba(255,255,255,0.5); }
  
  .gallery-body { flex: 1; overflow-y: auto; padding: 20px 24px; }
  .gallery-loading, .gallery-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; height: 300px; color: rgba(255,255,255,0.4); text-align: center; gap: 16px; }
  .spinner { width: 32px; height: 32px; border: 3px solid rgba(255,255,255,0.1); border-top-color: #3b82f6; border-radius: 50%; animation: spin 0.8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  
  .widget-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 16px; }
  .widget-list { display: flex; flex-direction: column; gap: 12px; }
  
  .widget-card {
    background: rgba(255,255,255,0.03);
    border: 1px solid rgba(255,255,255,0.06);
    border-radius: 12px;
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    transition: all 200ms ease;
  }
  .widget-card:hover { border-color: rgba(255,255,255,0.12); background: rgba(255,255,255,0.05); }
  .widget-card.installed { border-color: rgba(16, 185, 129, 0.3); background: rgba(16, 185, 129, 0.05); }
  .widget-list .widget-card { flex-direction: row; align-items: center; }
  
  .card-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
  .card-icon { width: 44px; height: 44px; border-radius: 10px; background: rgba(59,130,246,0.15); color: #3b82f6; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .card-icon svg { width: 22px; height: 22px; }
  .card-info { flex: 1; min-width: 0; }
  .card-info h4 { margin: 0 0 4px; font-size: 15px; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .card-version { font-size: 11px; color: rgba(255,255,255,0.4); font-family: ui-monospace, monospace; }
  .installed-badge { font-size: 10px; font-weight: 600; color: #10b981; background: rgba(16, 185, 129, 0.15); padding: 2px 8px; border-radius: 999px; white-space: nowrap; flex-shrink: 0; }
  
  .card-description { margin: 0; font-size: 13px; color: rgba(255,255,255,0.6); line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .widget-list .card-description { -webkit-line-clamp: 3; }
  
  .card-meta { display: flex; gap: 12px; font-size: 11px; color: rgba(255,255,255,0.4); flex-wrap: wrap; }
  .card-author { font-family: ui-monospace, monospace; }
  .card-category { background: rgba(255,255,255,0.06); padding: 2px 8px; border-radius: 999px; text-transform: capitalize; }
  
  .card-permissions { display: flex; flex-wrap: wrap; gap: 6px; }
  .permission-tag { font-size: 10px; color: rgba(255,255,255,0.5); background: rgba(255,255,255,0.05); padding: 2px 8px; border-radius: 4px; font-family: ui-monospace, monospace; }
  .permission-tag.more { color: rgba(255,255,255,0.3); }
  
  .card-actions { display: flex; justify-content: flex-end; padding-top: 4px; }
  .action-btn { padding: 8px 16px; border-radius: 8px; border: none; font-size: 12px; font-weight: 600; cursor: pointer; transition: all 150ms ease; }
  .action-btn.install { background: #3b82f6; color: white; }
  .action-btn.install:hover { background: #2563eb; }
  .action-btn.add { background: rgba(59, 130, 246, 0.15); color: #93c5fd; border: 1px solid rgba(59, 130, 246, 0.3); }
  .action-btn.add:hover { background: rgba(59, 130, 246, 0.25); color: #bfdbfe; }
  .action-btn.uninstall { background: rgba(239, 68, 68, 0.15); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.3); }
  .action-btn.uninstall:hover { background: rgba(239, 68, 68, 0.25); color: #ef4444; }
  
  .gallery-footer { padding: 16px 24px; border-top: 1px solid rgba(255,255,255,0.08); color: rgba(255,255,255,0.4); font-size: 12px; text-align: center; }
  .gallery-footer a { color: #3b82f6; text-decoration: none; }
  .gallery-footer a:hover { text-decoration: underline; }
  
  @media (max-width: 700px) {
    .gallery-toolbar { flex-direction: column; align-items: stretch; }
    .category-tabs { justify-content: center; }
    .widget-grid { grid-template-columns: 1fr; }
  }
`;
    document.head.appendChild(styleEl);
  }
  if (!container) {
    container = document.createElement('div');
    container.id = 'widget-gallery-root';
    document.body.appendChild(container);
  }
  document.addEventListener('keydown', onKeyDown);
}

export function renderWidgetGallery(isOpen, onClose) {
  if (!container) mountWidgetGallery();
  state.isOpen = !!isOpen;
  state.onClose = onClose || null;
  if (state.isOpen) {
    state.loading = true;
    render();
    loadWidgets();
    render();
    const input = overlay && overlay.querySelector('.search-input');
    if (input) input.focus();
  } else {
    close();
  }
}

export function unmountWidgetGallery() {
  close();
  document.removeEventListener('keydown', onKeyDown);
  if (container) {
    container.remove();
    container = null;
  }
}

if (typeof window !== 'undefined') {
  window.widgetGallery = { mountWidgetGallery, renderWidgetGallery, unmountWidgetGallery };
}
