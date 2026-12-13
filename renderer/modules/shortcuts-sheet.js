// renderer/modules/shortcuts-sheet.js
// Vanilla JS keyboard shortcuts sheet

let sheetContainer = null;
let isSheetOpen = false;
let previouslyFocused = null;

function createShortcutsSheet() {
  if (sheetContainer) return sheetContainer;
  
  sheetContainer = document.createElement('div');
  sheetContainer.id = 'shortcuts-sheet-overlay';
  sheetContainer.className = 'shortcuts-sheet-overlay';
  sheetContainer.style.display = 'none';
  sheetContainer.innerHTML = `
    <div class="shortcuts-sheet" role="dialog" aria-modal="true" aria-label="Keyboard Shortcuts">
      <div class="sheet-header">
        <h2>Keyboard Shortcuts</h2>
        <div class="search-wrapper">
          <svg class="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="11" cy="11" r="8"></circle>
            <path d="M21 21l-4.35-4.35"></path>
          </svg>
          <input type="text" class="search-input" placeholder="Search shortcuts..." spellcheck="false" />
          <kbd class="close-hint">Esc</kbd>
        </div>
        <button class="close-btn" aria-label="Close">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      </div>
      <div class="sheet-body"></div>
      <div class="sheet-footer">
        <p>Shortcuts can be customized in <strong>Settings → Shortcuts</strong>. Press <kbd>?</kbd> anytime to open this sheet.</p>
      </div>
    </div>
  `;
  
  document.body.appendChild(sheetContainer);
  
  // Bind events
  const searchInput = sheetContainer.querySelector('.search-input');
  const closeBtn = sheetContainer.querySelector('.close-btn');
  const backdrop = sheetContainer;
  
  searchInput.addEventListener('input', (e) => filterShortcuts(e.target.value));
  closeBtn.addEventListener('click', closeShortcutsSheet);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeShortcutsSheet(); });
  
  document.addEventListener('keydown', onSheetKeydown);
  
  return sheetContainer;
}

function onSheetKeydown(e) {
  if (!isSheetOpen) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    closeShortcutsSheet();
  }
}

function filterShortcuts(query) {
  const items = sheetContainer.querySelectorAll('.shortcut-item');
  const q = query.toLowerCase();
  let visibleCount = 0;
  
  items.forEach(item => {
    const label = item.querySelector('.shortcut-label').textContent.toLowerCase();
    const desc = item.querySelector('.shortcut-desc')?.textContent.toLowerCase() || '';
    const keys = Array.from(item.querySelectorAll('.shortcut-keys kbd')).map(k => k.textContent).join(' ').toLowerCase();
    
    const match = label.includes(q) || desc.includes(q) || keys.includes(q);
    item.style.display = match ? 'flex' : 'none';
    if (match) visibleCount++;
  });
  
  // Update category counts
  sheetContainer.querySelectorAll('.shortcut-category').forEach(cat => {
    const visible = cat.querySelectorAll('.shortcut-item:not([style*="display: none"])').length;
    const countEl = cat.querySelector('.category-count');
    if (countEl) countEl.textContent = visible;
    
    const header = cat.querySelector('.category-header');
    if (visible === 0) {
      cat.style.display = 'none';
    } else {
      cat.style.display = '';
      if (header.getAttribute('aria-expanded') === 'true') {
        cat.querySelector('.category-items').style.display = '';
      }
    }
  });
}

function openShortcutsSheet() {
  if (isSheetOpen) return;
  isSheetOpen = true;
  previouslyFocused = document.activeElement;
  
  if (!sheetContainer) createShortcutsSheet();
  
  // Populate with current shortcuts
  populateShortcutsSheet();
  
  sheetContainer.style.display = 'flex';
  sheetContainer.querySelector('.search-input').focus();
  
  // Trap focus
  trapFocus(sheetContainer);
}

function closeShortcutsSheet() {
  if (!isSheetOpen) return;
  isSheetOpen = false;
  if (sheetContainer) {
    untrapFocus(sheetContainer);
    sheetContainer.style.display = 'none';
  }
  if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
    try { previouslyFocused.focus(); } catch (_) {}
  }
  previouslyFocused = null;
}

function populateShortcutsSheet() {
  if (!window.shortcutsModule) return;
  
  const { SHORTCUT_REGISTRY, userShortcuts } = window.shortcutsModule;
  const body = sheetContainer.querySelector('.sheet-body');
  if (!body) return;
  
  // Group by category
  const categories = {};
  for (const shortcut of SHORTCUT_REGISTRY) {
    if (!categories[shortcut.category]) {
      categories[shortcut.category] = [];
    }
    categories[shortcut.category].push(shortcut);
  }
  
  let html = '';
  for (const [category, items] of Object.entries(categories)) {
    html += `
      <div class="shortcut-category" data-category="${category}">
        <button class="category-header" aria-expanded="true" type="button">
          <span class="category-name">${escapeHtml(category)}</span>
          <span class="category-count">${items.length}</span>
          <svg class="category-chevron expanded" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="6 9 12 15 18 9"></polyline>
          </svg>
        </button>
        <div class="category-items">
    `;
    
    for (const item of items) {
      const keys = userShortcuts[item.id] || item.keys;
      const isCustom = !!userShortcuts[item.id];
      const keysHtml = keys.map(k => `<kbd>${escapeHtml(k)}</kbd>`).join('');
      
      html += `
        <div class="shortcut-item ${isCustom ? 'custom' : ''}">
          <div class="shortcut-info">
            <span class="shortcut-label">${escapeHtml(item.label)}</span>
            ${item.description ? `<span class="shortcut-desc">${escapeHtml(item.description)}</span>` : ''}
          </div>
          <div class="shortcut-keys">${keysHtml}</div>
          ${isCustom ? '<span class="custom-badge" title="Customized">★</span>' : ''}
        </div>
      `;
    }
    
    html += `
        </div>
      </div>
    `;
  }
  
  body.innerHTML = html;
  
  // Bind category toggle
  body.querySelectorAll('.category-header').forEach(btn => {
    btn.addEventListener('click', () => {
      const cat = btn.closest('.shortcut-category');
      const items = cat.querySelector('.category-items');
      const chevron = btn.querySelector('.category-chevron');
      const expanded = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', !expanded);
      chevron.classList.toggle('expanded', !expanded);
      items.style.display = expanded ? 'none' : '';
    });
  });
}

function trapFocus(container) {
  const focusable = container.querySelectorAll('input, button, [href], [tabindex]:not([tabindex="-1"])');
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  
  container._focusHandler = (e) => {
    if (e.key !== 'Tab') return;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  
  document.addEventListener('keydown', container._focusHandler);
}

function untrapFocus(container) {
  if (container._focusHandler) {
    document.removeEventListener('keydown', container._focusHandler);
    delete container._focusHandler;
  }
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Export
export function mountShortcutsSheet() {
  createShortcutsSheet();
}

export function renderShortcutsSheet(isOpen, onClose) {
  if (isOpen) {
    openShortcutsSheet();
  } else {
    closeShortcutsSheet();
    if (onClose) onClose();
  }
}

export function unmountShortcutsSheet() {
  if (sheetContainer) {
    untrapFocus(sheetContainer);
    sheetContainer.remove();
    sheetContainer = null;
  }
  isSheetOpen = false;
}