// renderer/modules/command-palette.js
// Command palette (⌘K) - fuzzy search across all board items and commands

import { SHORTCUT_REGISTRY, getEffectiveKeys } from './shortcuts.js';
import { dispatch, ActionType } from './actions.js';

// Fuzzy search using simple algorithm (can be replaced with fuse.js if needed)
function fuzzyMatch(query, text) {
  if (!query) return { score: 0, matched: false };
  if (!text) return { score: -Infinity, matched: false };
  
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  
  if (t === q) {
    return { score: 1000, matched: true, exact: true };
  }

  if (t.includes(q)) {
    // Prefer shorter text and earlier matches
    const idx = t.indexOf(q);
    const density = q.length / t.length;
    return {
      score: 100 - q.length + Math.round(density * 50) + (idx === 0 ? 10 : 0),
      matched: true,
      exact: true,
    };
  }
  
  // Character sequence matching
  let qi = 0;
  let score = 0;
  let lastMatch = -2;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) {
      score += lastMatch === i - 1 ? 10 : 5; // Bonus for consecutive matches
      lastMatch = i;
      qi++;
    }
  }
  
  if (qi === q.length) {
    return { score: score - (t.length - q.length), matched: true };
  }
  return { score: -Infinity, matched: false };
}

function fuzzySearch(query, items, getText, getSecondaryText = null) {
  const results = [];
  for (const item of items) {
    const primary = getText(item);
    const match = fuzzyMatch(query, primary);
    if (!match.matched && getSecondaryText) {
      const secondary = getSecondaryText(item);
      const match2 = fuzzyMatch(query, secondary);
      if (match2.matched) {
        match2.score *= 0.5; // Secondary text matches are lower priority
        results.push({ item, ...match2 });
      }
    } else if (match.matched) {
      results.push({ item, ...match });
    }
  }
  return results.sort((a, b) => b.score - a.score);
}

class CommandPalette {
  constructor() {
    this.isOpen = false;
    this.mode = 'command'; // 'command', 'search', 'agent'
    this.query = '';
    this.selectedIndex = 0;
    this.results = [];
    this.groups = [];
    this.previewItem = null;
    this.container = null;
    this.inputEl = null;
    this.resultsEl = null;
    this.previewEl = null;
    this.onCloseCallbacks = [];
    this.onActionCallbacks = [];
    
    // Command definitions
    this.commands = this.buildCommands();
  }

  buildCommands() {
    return [
      // Widget commands
      { id: 'new-widget', label: 'New Widget', icon: 'plus-square', group: 'Widgets', keywords: 'create widget add', action: () => this.executeNewWidget() },
      { id: 'browse-widgets', label: 'Browse Widgets', icon: 'grid', group: 'Widgets', keywords: 'gallery marketplace install', action: () => this.executeBrowseWidgets() },
      { id: 'new-note', label: 'New Note', icon: 'file-text', group: 'Widgets', keywords: 'create note add', action: () => this.executeNewNote() },
      { id: 'new-frame', label: 'New Frame', icon: 'layout', group: 'Widgets', keywords: 'create frame section', action: () => this.executeNewFrame() },
      
      // Board commands
      { id: 'new-board', label: 'New Board', icon: 'plus-square', group: 'Boards', keywords: 'create board add', action: () => this.executeNewBoard() },
      { id: 'board-switcher', label: 'Switch Board', icon: 'layout', group: 'Boards', keywords: 'switch change board', action: () => this.executeBoardSwitcher() },
      { id: 'duplicate-board', label: 'Duplicate Board', icon: 'copy', group: 'Boards', keywords: 'copy board', action: () => this.executeDuplicateBoard() },
      { id: 'export-board', label: 'Export Board', icon: 'download', group: 'Boards', keywords: 'export save image json', action: () => this.executeExportBoard() },
      
      // View commands
      { id: 'toggle-theme', label: 'Toggle Theme', icon: 'sun-moon', group: 'View', keywords: 'dark light mode', action: () => this.executeToggleTheme() },
      { id: 'start-presentation', label: 'Start Presentation', icon: 'presentation', group: 'View', keywords: 'present slideshow', action: () => this.executePresentation() },
      { id: 'lock-view', label: 'Lock/Unlock View', icon: 'lock', group: 'View', keywords: 'lock pan zoom', action: () => this.executeLockView() },
      { id: 'open-onboarding', label: 'Set Up AKRA…', icon: 'sparkles', group: 'View', keywords: 'onboarding setup accounts passwords memory theme cloud orbit bookmarks', action: () => this.executeOpenOnboarding() },
      { id: 'replay-tour', label: 'Replay Tour', icon: 'rotate-ccw', group: 'View', keywords: 'onboarding tutorial', action: () => this.executeReplayTour() },
      
      // Edit commands
      { id: 'undo', label: 'Undo', icon: 'undo', group: 'Edit', keywords: 'undo back', action: () => this.executeUndo() },
      { id: 'redo', label: 'Redo', icon: 'redo', group: 'Edit', keywords: 'redo forward', action: () => this.executeRedo() },
      
      // Settings & Tools
      { id: 'open-settings', label: 'Open Settings', icon: 'settings', group: 'Tools', keywords: 'settings preferences', action: () => this.executeSettings() },
      { id: 'task-manager', label: 'Open Task Manager', icon: 'activity', group: 'Tools', keywords: 'tasks processes', action: () => this.executeTaskManager() },
      
      // Camera
      { id: 'save-bookmark', label: 'Save Camera Bookmark', icon: 'bookmark', group: 'Camera', keywords: 'bookmark camera save', action: () => this.executeSaveBookmark() },
    ];
  }

  // Initialize the palette UI
  init() {
    this.createUI();
    this.bindEvents();
  }

  createUI() {
    // Create palette container (attached to typing bar area)
    this.container = document.createElement('div');
    this.container.id = 'command-palette';
    this.container.className = 'command-palette';
    this.container.innerHTML = `
      <div class="palette-backdrop"></div>
      <div class="palette-window">
        <div class="palette-header">
          <div class="palette-input-wrapper">
            <svg class="palette-icon search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="8"></circle>
              <path d="M21 21l-4.35-4.35"></path>
            </svg>
            <input type="text" class="palette-input" placeholder="Type a command or search..." spellcheck="false" autocomplete="off" />
            <span class="palette-hint">⌘K</span>
          </div>
          <div class="palette-mode-indicator"></div>
        </div>
        <div class="palette-body">
          <div class="palette-results" role="listbox" aria-label="Commands and results"></div>
          <div class="palette-preview" aria-live="polite"></div>
        </div>
        <div class="palette-footer">
          <div class="palette-shortcuts">
            <kbd>↑↓</kbd> Navigate <kbd>⏎</kbd> Select <kbd>Esc</kbd> Close <kbd>Tab</kbd> Preview
          </div>
        </div>
      </div>
    `;
    
    document.body.appendChild(this.container);
    
    this.inputEl = this.container.querySelector('.palette-input');
    this.resultsEl = this.container.querySelector('.palette-results');
    this.previewEl = this.container.querySelector('.palette-preview');
    this.modeIndicator = this.container.querySelector('.palette-mode-indicator');
  }

  bindEvents() {
    // Input events
    this.inputEl.addEventListener('input', (e) => {
      this.query = e.target.value;
      this.updateMode();
      this.search();
    });
    
    this.inputEl.addEventListener('keydown', (e) => this.handleKeydown(e));
    
    // Backdrop click to close
    this.container.querySelector('.palette-backdrop').addEventListener('click', () => this.close());
    
    // Result clicks
    this.resultsEl.addEventListener('click', (e) => {
      const item = e.target.closest('[data-palette-item]');
      if (item) {
        const index = parseInt(item.dataset.index, 10);
        this.selectIndex(index);
        this.executeSelected();
      }
    });
    
    // Result hover for preview
    this.resultsEl.addEventListener('mouseover', (e) => {
      const item = e.target.closest('[data-palette-item]');
      if (item) {
        const index = parseInt(item.dataset.index, 10);
        this.selectIndex(index);
      }
    });
  }

  updateMode() {
    if (this.query.startsWith('>')) {
      this.mode = 'command';
      this.query = this.query.slice(1);
      this.inputEl.value = this.query;
    } else if (this.query.startsWith('/')) {
      this.mode = 'search';
      this.query = this.query.slice(1);
      this.inputEl.value = this.query;
    } else {
      this.mode = this.query ? 'search' : 'command';
    }
    
    this.modeIndicator.textContent = this.mode === 'command' ? '⌘ Command' : this.mode === 'search' ? '🔍 Search' : '🤖 Ask AKRA';
    this.modeIndicator.className = `palette-mode-indicator ${this.mode}`;
  }

  search() {
    if (this.mode === 'command') {
      this.searchCommands();
    } else if (this.mode === 'search') {
      this.searchAll();
    }
    this.renderResults();
  }

  searchCommands() {
    const query = this.query.toLowerCase();
    this.groups = [];
    
    const groupMap = {};
    for (const cmd of this.commands) {
      const match = fuzzyMatch(query, cmd.label + ' ' + cmd.keywords);
      if (match.matched || !query) {
        if (!groupMap[cmd.group]) {
          groupMap[cmd.group] = { group: cmd.group, items: [] };
          this.groups.push(groupMap[cmd.group]);
        }
        groupMap[cmd.group].items.push({ ...cmd, type: 'command', match });
      }
    }
    
    // Sort items within groups by match score
    for (const group of this.groups) {
      group.items.sort((a, b) => (b.match?.score || 0) - (a.match?.score || 0));
    }
    
    this.pushAgentGroup();
    this.flattenResults();
  }

  searchAll() {
    // This will be populated by the board with widgets, notes, orbit items, etc.
    // The board passes searchable items via a callback
    if (this.onSearch) {
      this.onSearch(this.query, (results) => {
        this.processSearchResults(results);
      });
    } else {
      this.processSearchResults({ commands: [], widgets: [], notes: [], orbit: [], boards: [], bookmarks: [] });
    }
  }

  processSearchResults(results) {
    this.groups = [];
    
    // Commands. Providers may return their own command set; otherwise fall
    // back to the palette's built-in commands so plain-text searches like
    // "new note" still surface runnable actions.
    let commandItems = results.commands || [];
    if (!commandItems.length && this.query) {
      commandItems = this.commands
        .map((cmd) => ({ ...cmd, match: fuzzyMatch(this.query.toLowerCase(), cmd.label + ' ' + cmd.keywords) }))
        .filter((cmd) => cmd.match.matched)
        .sort((a, b) => (b.match?.score || 0) - (a.match?.score || 0));
    }
    if (commandItems.length) {
      this.groups.push({ group: 'Commands', items: commandItems.map(c => ({ ...c, type: 'command' })) });
    }
    
    // Widgets
    if (results.widgets?.length) {
      this.groups.push({ group: 'Widgets', items: results.widgets.map(w => ({ ...w, type: 'widget' })) });
    }
    
    // Notes
    if (results.notes?.length) {
      this.groups.push({ group: 'Notes', items: results.notes.map(n => ({ ...n, type: 'note' })) });
    }
    
    // Orbit items
    if (results.orbit?.length) {
      this.groups.push({ group: 'Orbit', items: results.orbit.map(o => ({ ...o, type: 'orbit' })) });
    }
    
    // Boards
    if (results.boards?.length) {
      this.groups.push({ group: 'Boards', items: results.boards.map(b => ({ ...b, type: 'board' })) });
    }
    
    // Bookmarks
    if (results.bookmarks?.length) {
      this.groups.push({ group: 'Bookmarks', items: results.bookmarks.map(b => ({ ...b, type: 'bookmark' })) });
    }
    
    this.pushAgentGroup();
    this.flattenResults();
  }

  pushAgentGroup() {
    // Always add "Ask AKRA" as last item
    this.groups.push({
      group: 'AI',
      items: [{
        id: 'ask-akra',
        label: 'Ask AKRA',
        icon: 'bot',
        description: this.query ? `"${this.query}"` : 'Ask the agent anything',
        type: 'agent',
        action: () => this.executeAskAgent(this.query),
      }]
    });
  }

  flattenResults() {
    this.results = [];
    for (const group of this.groups) {
      for (const item of group.items) {
        item.group = group.group;
        this.results.push(item);
      }
    }
    this.selectedIndex = Math.min(this.selectedIndex, this.results.length - 1);
    if (this.selectedIndex < 0) this.selectedIndex = 0;
  }

  renderResults() {
    if (!this.resultsEl) return;
    
    this.resultsEl.innerHTML = '';
    
    let currentGroup = '';
    let flatIndex = 0;
    
    for (const group of this.groups) {
      if (group.group !== currentGroup) {
        currentGroup = group.group;
        const groupHeader = document.createElement('div');
        groupHeader.className = 'palette-group-header';
        groupHeader.textContent = currentGroup;
        this.resultsEl.appendChild(groupHeader);
      }
      
      for (const item of group.items) {
        const el = document.createElement('div');
        el.className = `palette-item ${item.type}`;
        el.dataset.index = flatIndex;
        el.dataset.paletteItem = 'true';
        el.setAttribute('role', 'option');
        el.setAttribute('aria-selected', flatIndex === this.selectedIndex);
        
        const iconHtml = this.getIcon(item.icon);
        
        el.innerHTML = `
          <span class="palette-item-icon">${iconHtml}</span>
          <div class="palette-item-content">
            <span class="palette-item-label">${this.escapeHtml(item.label)}</span>
            ${item.description ? `<span class="palette-item-desc">${this.escapeHtml(item.description)}</span>` : ''}
          </div>
          ${item.shortcut ? `<span class="palette-item-shortcut">${this.escapeHtml(item.shortcut)}</span>` : ''}
        `;
        
        this.resultsEl.appendChild(el);
        flatIndex++;
      }
    }
    
    // Scroll selected into view
    this.scrollSelectedIntoView();
    this.updatePreview();
  }

  getIcon(name) {
    const icons = {
      'plus-square': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 8v8M8 12h8"/></svg>',
      'file-text': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="10" y1="9" x2="8" y2="9"/></svg>',
      'layout': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></svg>',
      'copy': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
      'download': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
      'sun-moon': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>',
      'presentation': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
      'lock': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
      'rotate-ccw': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 4v6h6"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>',
      'undo': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>',
      'redo': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7"/></svg>',
      'settings': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
      'activity': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>',
      'bookmark': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>',
      'bot': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="18" rx="2"/><path d="M9 9h.01M15 9h.01M9 15h6"/></svg>',
    };
    return icons[name] || icons['layout'];
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  selectIndex(index) {
    if (index < 0 || index >= this.results.length) return;
    this.selectedIndex = index;
    
    // Update ARIA
    this.resultsEl.querySelectorAll('[data-palette-item]').forEach((el, i) => {
      el.setAttribute('aria-selected', i === index);
    });
    
    this.scrollSelectedIntoView();
    this.updatePreview();
  }

  scrollSelectedIntoView() {
    const selected = this.resultsEl.querySelector(`[data-index="${this.selectedIndex}"]`);
    if (selected) {
      selected.scrollIntoView({ block: 'nearest' });
    }
  }

  updatePreview() {
    if (!this.previewEl) return;
    
    const item = this.results[this.selectedIndex];
    if (!item || item.type !== 'orbit') {
      this.previewEl.innerHTML = '';
      this.previewEl.classList.remove('visible');
      return;
    }
    
    this.previewEl.classList.add('visible');
    this.previewEl.innerHTML = `
      <div class="preview-card">
        <h4>${this.escapeHtml(item.label)}</h4>
        ${item.notes ? `<p>${this.escapeHtml(item.notes)}</p>` : ''}
        ${item.tags?.length ? `<div class="preview-tags">${item.tags.map(t => `<span class="tag">${this.escapeHtml(t)}</span>`).join('')}</div>` : ''}
        ${item.source ? `<span class="preview-source">Source: ${this.escapeHtml(item.source)}</span>` : ''}
      </div>
    `;
  }

  handleKeydown(e) {
    switch (e.key) {
      case 'Escape':
        e.preventDefault();
        this.close();
        break;
      case 'ArrowDown':
        e.preventDefault();
        this.selectIndex(this.selectedIndex + 1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        this.selectIndex(this.selectedIndex - 1);
        break;
      case 'Enter':
        e.preventDefault();
        this.executeSelected();
        break;
      case 'Tab':
        e.preventDefault();
        // Toggle preview
        this.previewEl.classList.toggle('visible');
        break;
    }
  }

  executeSelected() {
    const item = this.results[this.selectedIndex];
    if (!item) return;
    
    if (item.action) {
      item.action();
    }
    
    // Don't close for agent queries - let user continue
    if (item.type !== 'agent') {
      this.close();
    }
  }

  // Command implementations
  executeNewWidget() {
    this.emitAction({ type: 'new-widget' });
  }
  
  executeBrowseWidgets() {
    this.emitAction({ type: 'browse-widgets' });
  }
  
  executeNewNote() {
    this.emitAction({ type: 'new-note' });
  }
  
  executeNewFrame() {
    this.emitAction({ type: 'new-frame' });
  }
  
  executeNewBoard() {
    this.emitAction({ type: 'new-board' });
  }
  
  executeBoardSwitcher() {
    this.emitAction({ type: 'board-switcher' });
  }
  
  executeDuplicateBoard() {
    this.emitAction({ type: 'duplicate-board' });
  }
  
  executeExportBoard() {
    this.emitAction({ type: 'export-board' });
  }
  
  executeToggleTheme() {
    this.emitAction({ type: 'toggle-theme' });
  }
  
  executePresentation() {
    this.emitAction({ type: 'presentation' });
  }
  
  executeLockView() {
    this.emitAction({ type: 'lock-view' });
  }
  
  executeOpenOnboarding() {
    this.emitAction({ type: 'open-onboarding' });
  }
  
  executeReplayTour() {
    this.emitAction({ type: 'replay-tour' });
  }
  
  executeUndo() {
    this.emitAction({ type: 'undo' });
  }
  
  executeRedo() {
    this.emitAction({ type: 'redo' });
  }
  
  executeSettings() {
    this.emitAction({ type: 'settings' });
  }
  
  executeTaskManager() {
    this.emitAction({ type: 'task-manager' });
  }
  
  executeSaveBookmark() {
    this.emitAction({ type: 'save-bookmark' });
  }
  
  executeAskAgent(query) {
    this.emitAction({ type: 'ask-agent', query });
  }

  emitAction(action) {
    this.onActionCallbacks.forEach(cb => cb(action));
  }

  onAction(callback) {
    this.onActionCallbacks.push(callback);
    return () => {
      const idx = this.onActionCallbacks.indexOf(callback);
      if (idx >= 0) this.onActionCallbacks.splice(idx, 1);
    };
  }

  onSearchRequest(callback) {
    this.onSearch = callback;
  }

  open() {
    if (this.isOpen) return;
    this.isOpen = true;
    this.query = '';
    this.inputEl.value = '';
    this.mode = 'command';
    this.selectedIndex = 0;
    this.container.classList.add('open');
    this.inputEl.focus();
    this.search();
    
    // Trap focus
    this.trapFocus();
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.container.classList.remove('open');
    this.inputEl.blur();
    this.onCloseCallbacks.forEach(cb => cb());
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  trapFocus() {
    const focusable = this.container.querySelectorAll('input, button, [href], [tabindex]:not([tabindex="-1"])');
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    
    this.container.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });
  }

  onClose(callback) {
    this.onCloseCallbacks.push(callback);
    return () => {
      const idx = this.onCloseCallbacks.indexOf(callback);
      if (idx >= 0) this.onCloseCallbacks.splice(idx, 1);
    };
  }
}

// Singleton
export const commandPalette = new CommandPalette();