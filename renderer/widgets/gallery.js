// renderer/widgets/gallery.jsx
// Widget Gallery/Marketplace - React island

import React, { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';

function WidgetGallery({ isOpen, onClose, onInstall }) {
  const [widgets, setWidgets] = useState([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [view, setView] = useState('grid'); // 'grid' or 'list'
  const [loading, setLoading] = useState(true);
  const [selectedWidget, setSelectedWidget] = useState(null);
  const inputRef = useRef(null);
  
  useEffect(() => {
    if (isOpen) {
      loadWidgets();
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [isOpen]);
  
  if (!isOpen) return null;
  
  async function loadWidgets() {
    try {
      if (window.widgetRegistry) {
        const all = window.widgetRegistry.getAllWidgets();
        const installed = Object.keys(window.widgetRegistry.installedWidgets || {});
        const widgetsList = Object.values(all).map(w => ({
          ...w,
          installed: installed.includes(w.id),
        }));
        setWidgets(widgetsList);
      }
    } catch (e) {
      console.error('Failed to load widgets:', e);
    } finally {
      setLoading(false);
    }
  }
  
  const categories = ['all', ...new Set(widgets.map(w => w.category).filter(Boolean))];
  
  const filteredWidgets = widgets.filter(w => {
    const matchesSearch = !search || 
      w.name.toLowerCase().includes(search.toLowerCase()) ||
      w.description.toLowerCase().includes(search.toLowerCase()) ||
      w.author.toLowerCase().includes(search.toLowerCase());
    const matchesCategory = category === 'all' || w.category === category;
    return matchesSearch && matchesCategory;
  });
  
  const handleInstall = async (widget) => {
    if (widget.installed) return;
    
    if (window.widgetRegistry?.galleryMcpTools) {
      const result = await window.widgetRegistry.galleryMcpTools.gallery_install({ widgetId: widget.id });
      if (result.requiresConfirmation) {
        const confirmed = window.confirm(
          `Install "${widget.name}" v${widget.version} by ${widget.author}?\n\n` +
          `Permissions: ${widget.permissions.join(', ')}\n\n` +
          `${widget.description}`
        );
        if (confirmed) {
          const installResult = await window.widgetRegistry.galleryMcpTools.gallery_install_confirm({ widgetId: widget.id });
          if (installResult.success) {
            loadWidgets();
            WidgetSDK.notify?.(`Installed ${widget.name}`);
          }
        }
      }
    }
  };
  
  const handleUninstall = async (widget) => {
    if (!widget.installed) return;
    if (window.confirm(`Uninstall "${widget.name}"?`)) {
      if (window.widgetRegistry?.galleryMcpTools) {
        await window.widgetRegistry.galleryMcpTools.gallery_uninstall({ widgetId: widget.id });
        loadWidgets();
        WidgetSDK.notify?.(`Uninstalled ${widget.name}`);
      }
    }
  };
  
  const handleAction = (widget) => {
    if (widget.installed) {
      handleUninstall(widget);
    } else {
      handleInstall(widget);
    }
  };
  
  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      onClose();
    }
  };
  
  const getIcon = (name) => {
    const icons = {
      calendar: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>,
      scissors: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="6" cy="6" r="3"></circle><circle cx="6" cy="18" r="3"></circle><line x1="20" y1="4" x2="8.12" y2="15.88"></line><line x1="14.47" y1="14.47" x2="20" y2="20"></line><line x1="8.12" y1="8.12" x2="12" y2="12"></line></svg>,
      'trending-up': <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"></polyline><polyline points="17 6 23 6 23 12"></polyline></svg>,
      terminal: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="4 17 10 11 4 5"></polyline><line x1="12" y1="19" x2="20" y2="19"></line></svg>,
      'pen-tool': <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 19l7-7 3 3-7 7-3-3z"></path><path d="M18 13l-1.5-7.5"></path></svg>,
      'bar-chart': <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="20" x2="18" y2="10"></line><line x1="12" y1="20" x2="12" y2="4"></line><line x1="6" y1="20" x2="6" y2="14"></line></svg>,
      layout: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="9" y1="21" x2="9" y2="9"></line></svg>,
      music: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>,
      mail: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path><polyline points="22,6 12,13 2,6"></polyline></svg>,
      'message-square': <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>,
      'file-text': <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>,
      image: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>,
    };
    return icons[name] || icons.layout;
  };
  
  const formatPermission = (perm) => {
    if (perm.startsWith('network:')) return `Network: ${perm.replace('network:', '')}`;
    return perm.charAt(0).toUpperCase() + perm.slice(1);
  };
  
  return React.createElement('div', { 
    className: 'widget-gallery-overlay', 
    onClick: (e) => { if (e.target === e.currentTarget) onClose(); },
    onKeyDown: handleKeyDown,
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': 'Widget Gallery'
  },
    React.createElement('div', { className: 'widget-gallery' },
      React.createElement('div', { className: 'gallery-header' },
        React.createElement('div', { className: 'header-left' },
          React.createElement('h2', null, 'Widget Gallery'),
          React.createElement('span', { className: 'widget-count' }, `${filteredWidgets.length} widgets`)
        ),
        React.createElement('div', { className: 'search-wrapper' },
          React.createElement('svg', { className: 'search-icon', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: '2' },
            React.createElement('circle', { cx: '11', cy: '11', r: '8' }),
            React.createElement('path', { d: 'M21 21l-4.35-4.35' })
          ),
          React.createElement('input', {
            ref: inputRef,
            type: 'text',
            placeholder: 'Search widgets...',
            value: search,
            onChange: (e) => setSearch(e.target.value),
            className: 'search-input',
            autoFocus: true,
          })
        ),
        React.createElement('div', { className: 'header-actions' },
          React.createElement('div', { className: 'view-toggle' },
            React.createElement('button', { className: view === 'grid' ? 'active' : '', onClick: () => setView('grid'), 'aria-label': 'Grid view' },
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="3" width="7" height="7" rx="1"></rect><rect x="3" y="14" width="7" height="7" rx="1"></rect><rect x="14" y="14" width="7" height="7" rx="1"></rect></svg>
            ),
            React.createElement('button', { className: view === 'list' ? 'active' : '', onClick: () => setView('list'), 'aria-label': 'List view' },
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg>
            )
          ),
          React.createElement('button', { className: 'close-btn', onClick: onClose, 'aria-label': 'Close' },
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
          )
        )
      ),
      
      React.createElement('div', { className: 'gallery-toolbar' },
        React.createElement('div', { className: 'category-tabs' },
          categories.map(cat => React.createElement('button', {
            key: cat,
            className: `category-tab ${category === cat ? 'active' : ''}`,
            onClick: () => setCategory(cat),
          }, cat.charAt(0).toUpperCase() + cat.slice(1)))
        ),
        React.createElement('div', { className: 'sort-select' },
          React.createElement('label', null, 'Sort: ',
            React.createElement('select', { 
              value: 'name', 
              onChange: (e) => {}, 
              style: { background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.2)', color: '#fff', padding: '4px 8px', borderRadius: '4px' }
            },
              React.createElement('option', { value: 'name' }, 'Name'),
              React.createElement('option', { value: 'author' }, 'Author'),
              React.createElement('option', { value: 'updated' }, 'Recently Updated'),
            )
          )
        )
      ),
      
      React.createElement('div', { className: `gallery-body ${view}` },
        loading ? React.createElement('div', { className: 'gallery-loading' },
          React.createElement('div', { className: 'spinner' }),
          React.createElement('span', null, 'Loading gallery...')
        ) : filteredWidgets.length === 0 ? React.createElement('div', { className: 'gallery-empty' },
          React.createElement('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: '1.5', style: { width: '64px', height: '64px', opacity: '0.3', marginBottom: '16px' } },
            React.createElement('path', { d: 'M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z' })
          ),
          React.createElement('h4', null, 'No widgets found'),
          React.createElement('p', null, 'Try adjusting your search or category filter')
        ) : React.createElement('div', { className: view === 'grid' ? 'widget-grid' : 'widget-list' },
          filteredWidgets.map(widget => React.createElement(WidgetCard, {
            key: widget.id,
            widget,
            onAction: handleAction,
            getIcon,
            formatPermission,
          }))
        )
      ),
      
      React.createElement('div', { className: 'gallery-footer' },
        React.createElement('p', null, 
          'Widgets run in sandboxed iframes with strict CSP. ',
          React.createElement('a', { href: '#', onClick: (e) => { e.preventDefault(); WidgetSDK.notify?.('Documentation coming soon'); } }, 'Learn more'),
          ' about widget development.'
        )
      )
    )
  );
}

function WidgetCard({ widget, onAction, getIcon, formatPermission }) {
  const Icon = getIcon(widget.icon);
  
  return React.createElement('div', { className: `widget-card ${widget.installed ? 'installed' : ''}` },
    React.createElement('div', { className: 'card-header' },
      React.createElement('div', { className: 'card-icon' }, Icon),
      React.createElement('div', { className: 'card-info' },
        React.createElement('h4', null, widget.name),
        React.createElement('span', { className: 'card-version' }, `v${widget.version}`)
      ),
      widget.installed && React.createElement('span', { className: 'installed-badge' }, 'Installed')
    ),
    React.createElement('p', { className: 'card-description' }, widget.description),
    React.createElement('div', { className: 'card-meta' },
      React.createElement('span', { className: 'card-author' }, `by ${widget.author}`),
      React.createElement('span', { className: 'card-category' }, widget.category)
    ),
    React.createElement('div', { className: 'card-permissions' },
      widget.permissions.slice(0, 3).map((p, i) => 
        React.createElement('span', { key: i, className: 'permission-tag' }, formatPermission(p))
      ),
      widget.permissions.length > 3 && React.createElement('span', { className: 'permission-tag more' }, `+${widget.permissions.length - 3} more`)
    ),
    React.createElement('div', { className: 'card-actions' },
      React.createElement('button', {
        className: `action-btn ${widget.installed ? 'uninstall' : 'install'}`,
        onClick: () => onAction(widget),
      }, widget.installed ? 'Uninstall' : 'Install')
    )
  );
}

// Styles
const styles = `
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

// Inject styles
if (typeof document !== 'undefined' && !document.getElementById('widget-gallery-styles')) {
  const styleEl = document.createElement('style');
  styleEl.id = 'widget-gallery-styles';
  styleEl.textContent = styles;
  document.head.appendChild(styleEl);
}

// Portal mount
let galleryRoot = null;
let galleryContainer = null;

export function mountWidgetGallery() {
  if (galleryContainer) return;
  
  galleryContainer = document.createElement('div');
  galleryContainer.id = 'widget-gallery-root';
  document.body.appendChild(galleryContainer);
  
  galleryRoot = createRoot(galleryContainer);
}

export function renderWidgetGallery(isOpen, onClose) {
  if (!galleryRoot) mountWidgetGallery();
  
  galleryRoot.render(
    React.createElement(WidgetGallery, { isOpen, onClose })
  );
}

export function unmountWidgetGallery() {
  if (galleryRoot) {
    galleryRoot.unmount();
    galleryRoot = null;
  }
  if (galleryContainer) {
    galleryContainer.remove();
    galleryContainer = null;
  }
}

// Make globally available
if (typeof window !== 'undefined') {
  window.widgetGallery = { mountWidgetGallery, renderWidgetGallery, unmountWidgetGallery };
}