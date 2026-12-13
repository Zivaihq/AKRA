// renderer/modules/shortcuts.js
// Central shortcut registry - single source of truth for all keyboard shortcuts

export const SHORTCUT_REGISTRY = [
  // Navigation & Canvas
  { id: 'pan', keys: ['Space + Drag', 'Middle Mouse Drag'], category: 'Canvas', description: 'Pan the canvas' },
  { id: 'zoom-in', keys: ['=', '+', '⌘+Scroll Up'], category: 'Canvas', description: 'Zoom in' },
  { id: 'zoom-out', keys: ['-', '_', '⌘+Scroll Down'], category: 'Canvas', description: 'Zoom out' },
  { id: 'zoom-fit', keys: ['⌘0', '⌘9'], category: 'Canvas', description: 'Zoom to fit all objects' },
  { id: 'zoom-100', keys: ['⌘1'], category: 'Canvas', description: 'Reset zoom to 100%' },
  
  // Selection
  { id: 'select-all', keys: ['⌘A'], category: 'Selection', description: 'Select all objects' },
  { id: 'select-mode', keys: ['V'], category: 'Selection', description: 'Enter select mode (marquee)' },
  { id: 'multi-select', keys: ['⇧+Click'], category: 'Selection', description: 'Add/remove from selection' },
  { id: 'marquee-select', keys: ['⇧+Drag on empty'], category: 'Selection', description: 'Marquee selection' },
  { id: 'next-widget', keys: ['Tab'], category: 'Selection', description: 'Cycle to next widget' },
  { id: 'prev-widget', keys: ['⇧Tab'], category: 'Selection', description: 'Cycle to previous widget' },
  { id: 'focus-widget', keys: ['Enter'], category: 'Selection', description: 'Focus selected widget' },
  
  // Editing
  { id: 'undo', keys: ['⌘Z'], category: 'Edit', description: 'Undo' },
  { id: 'redo', keys: ['⇧⌘Z', '⌘Y'], category: 'Edit', description: 'Redo' },
  { id: 'delete', keys: ['Delete', 'Backspace'], category: 'Edit', description: 'Delete selected' },
  { id: 'duplicate', keys: ['⌘D', '⌥+Drag'], category: 'Edit', description: 'Duplicate selection' },
  { id: 'rename', keys: ['Enter (on name badge)'], category: 'Edit', description: 'Rename selected object' },
  { id: 'group', keys: ['⌘G'], category: 'Edit', description: 'Group selection' },
  { id: 'ungroup', keys: ['⇧⌘G'], category: 'Edit', description: 'Ungroup selection' },
  { id: 'frame-selection', keys: ['⌘⌥G'], category: 'Edit', description: 'Create frame around selection' },
  
  // Alignment & Distribution (via floating toolbar & palette)
  { id: 'align-left', keys: ['Palette: Align Left'], category: 'Align & Distribute', description: 'Align left edges' },
  { id: 'align-center-h', keys: ['Palette: Align Center Horizontal'], category: 'Align & Distribute', description: 'Align horizontal centers' },
  { id: 'align-right', keys: ['Palette: Align Right'], category: 'Align & Distribute', description: 'Align right edges' },
  { id: 'align-top', keys: ['Palette: Align Top'], category: 'Align & Distribute', description: 'Align top edges' },
  { id: 'align-middle', keys: ['Palette: Align Middle'], category: 'Align & Distribute', description: 'Align vertical centers' },
  { id: 'align-bottom', keys: ['Palette: Align Bottom'], category: 'Align & Distribute', description: 'Align bottom edges' },
  { id: 'distribute-h', keys: ['Palette: Distribute Horizontally'], category: 'Align & Distribute', description: 'Distribute horizontally' },
  { id: 'distribute-v', keys: ['Palette: Distribute Vertically'], category: 'Align & Distribute', description: 'Distribute vertically' },
  
  // Objects & Widgets
  { id: 'new-widget', keys: ['Palette: New Widget'], category: 'Objects', description: 'Create new widget' },
  { id: 'new-note', keys: ['N'], category: 'Objects', description: 'Create new note' },
  { id: 'new-frame', keys: ['Palette: New Frame'], category: 'Objects', description: 'Create new frame' },
  { id: 'lock-toggle', keys: ['⌘L'], category: 'Objects', description: 'Lock/unlock selection' },
  { id: 'hide-toggle', keys: ['⌘H'], category: 'Objects', description: 'Hide/show selection' },
  
  // Boards
  { id: 'new-board', keys: ['Palette: New Board'], category: 'Boards', description: 'Create new board' },
  { id: 'next-board', keys: ['⌘]'], category: 'Boards', description: 'Next board' },
  { id: 'prev-board', keys: ['⌘['], category: 'Boards', description: 'Previous board' },
  { id: 'board-switcher', keys: ['Palette: Board Switcher'], category: 'Boards', description: 'Open board switcher' },
  
  // Camera & Bookmarks
  { id: 'bookmark-save', keys: ['⌘⇧B'], category: 'Camera', description: 'Save camera bookmark' },
  { id: 'bookmark-1', keys: ['1'], category: 'Camera', description: 'Go to bookmark 1' },
  { id: 'bookmark-2', keys: ['2'], category: 'Camera', description: 'Go to bookmark 2' },
  { id: 'bookmark-3', keys: ['3'], category: 'Camera', description: 'Go to bookmark 3' },
  { id: 'bookmark-4', keys: ['4'], category: 'Camera', description: 'Go to bookmark 4' },
  { id: 'bookmark-5', keys: ['5'], category: 'Camera', description: 'Go to bookmark 5' },
  { id: 'bookmark-6', keys: ['6'], category: 'Camera', description: 'Go to bookmark 6' },
  { id: 'bookmark-7', keys: ['7'], category: 'Camera', description: 'Go to bookmark 7' },
  { id: 'bookmark-8', keys: ['8'], category: 'Camera', description: 'Go to bookmark 8' },
  { id: 'bookmark-9', keys: ['9'], category: 'Camera', description: 'Go to bookmark 9' },
  
  // Presentation
  { id: 'presentation-start', keys: ['⌘⇧P'], category: 'Presentation', description: 'Start presentation mode' },
  { id: 'presentation-next', keys: ['→', 'Space', 'Click'], category: 'Presentation', description: 'Next frame' },
  { id: 'presentation-prev', keys: ['←'], category: 'Presentation', description: 'Previous frame' },
  { id: 'presentation-exit', keys: ['Esc'], category: 'Presentation', description: 'Exit presentation' },
  
  // Drawing
  { id: 'drawing-toggle', keys: ['D'], category: 'Drawing', description: 'Toggle drawing toolbar' },
  { id: 'draw-pen', keys: ['P (in drawing mode)'], category: 'Drawing', description: 'Pen tool' },
  { id: 'draw-highlighter', keys: ['H (in drawing mode)'], category: 'Drawing', description: 'Highlighter tool' },
  { id: 'draw-shape', keys: ['R/E/L/A (in drawing mode)'], category: 'Drawing', description: 'Rectangle/Ellipse/Line/Arrow' },
  { id: 'draw-text', keys: ['T (in drawing mode)'], category: 'Drawing', description: 'Text tool' },
  { id: 'draw-eraser', keys: ['Backspace', '⌫ (in drawing mode)'], category: 'Drawing', description: 'Eraser' },
  { id: 'draw-select', keys: ['V (in drawing mode)'], category: 'Drawing', description: 'Select strokes' },
  { id: 'draw-connector', keys: ['C (in drawing mode)'], category: 'Drawing', description: 'Connector arrow' },
  { id: 'sticky-note', keys: ['N'], category: 'Drawing', description: 'Add a sticky note to the canvas' },
  
  // Command Palette & Search
  { id: 'command-palette', keys: ['⌘K'], category: 'Command Palette', description: 'Open command palette' },
  { id: 'search-mode', keys: ['/'], category: 'Command Palette', description: 'Search mode in palette' },
  { id: 'command-mode', keys: ['>'], category: 'Command Palette', description: 'Force command mode in palette' },
  
  // UI & Settings
  { id: 'settings', keys: ['⌘,'], category: 'UI', description: 'Open settings' },
  { id: 'toggle-theme', keys: ['Palette: Toggle Theme'], category: 'UI', description: 'Toggle dark/light theme' },
  { id: 'toggle-drawer', keys: ['⌘\\', '⌘B'], category: 'UI', description: 'Toggle sidebar drawer' },
  { id: 'shortcuts-sheet', keys: ['?'], category: 'UI', description: 'Show keyboard shortcuts sheet' },
  { id: 'replay-tour', keys: ['Palette: Replay Tour'], category: 'UI', description: 'Replay onboarding tour' },
  { id: 'export-board', keys: ['Palette: Export Board'], category: 'UI', description: 'Export board as image/JSON' },
  { id: 'lock-view', keys: ['Palette: Lock/Unlock View'], category: 'UI', description: 'Lock/unlock camera pan/zoom' },
  { id: 'task-manager', keys: ['Palette: Open Task Manager'], category: 'UI', description: 'Open task manager' },
  
  // Agent & AI
  { id: 'ask-agent', keys: ['Type in typing bar (no prefix)'], category: 'Agent', description: 'Send to AI agent' },
  { id: 'ask-agent-palette', keys: ['Palette: Ask AKRA'], category: 'Agent', description: 'Ask agent from palette' },
];

// Helper functions
export function getShortcutsByCategory() {
  const categories = {};
  for (const shortcut of SHORTCUT_REGISTRY) {
    if (!categories[shortcut.category]) {
      categories[shortcut.category] = [];
    }
    categories[shortcut.category].push(shortcut);
  }
  return categories;
}

export function getShortcut(id) {
  return SHORTCUT_REGISTRY.find(s => s.id === id);
}

export function getShortcutKeys(id) {
  const shortcut = getShortcut(id);
  return shortcut ? shortcut.keys : [];
}

export function formatKeys(keys) {
  if (Array.isArray(keys)) return keys.join(' / ');
  return keys;
}

// User customizable shortcuts (loaded from settings)
export let userShortcuts = {};

export function loadUserShortcuts() {
  try {
    const stored = localStorage.getItem('akra:shortcuts');
    if (stored) {
      userShortcuts = JSON.parse(stored);
    }
  } catch (_) {}
}

export function saveUserShortcuts() {
  localStorage.setItem('akra:shortcuts', JSON.stringify(userShortcuts));
}

export function getEffectiveKeys(id) {
  if (userShortcuts[id]) return userShortcuts[id];
  const shortcut = getShortcut(id);
  return shortcut ? shortcut.keys : [];
}

export function setUserShortcut(id, keys) {
  userShortcuts[id] = Array.isArray(keys) ? keys : [keys];
  saveUserShortcuts();
}

export function resetUserShortcut(id) {
  delete userShortcuts[id];
  saveUserShortcuts();
}

// Initialize on load
loadUserShortcuts();