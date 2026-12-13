// renderer/modules/boards.js
// Multiple boards/workspaces + templates

import { dispatch, actionStack, ActionType, dispatchBoardCreate, dispatchBoardSwitch } from './actions.js';

const BOARDS_KEY = 'wb:v1:boards';
const BOARD_ORDER_KEY = 'wb:v1:board-order';
const CURRENT_BOARD_KEY = 'wb:v1:current-board';

// Singleton boards - each board has its own widgets, notes, frames, camera, bookmarks, drawing
let boards = {};
let boardOrder = [];
let currentBoardId = null;

// Templates
const TEMPLATES = {
  'blank': { name: 'Blank', description: 'Empty canvas', layout: [] },
  'research': { 
    name: 'Research', 
    description: 'Literature review with notes and sources',
    layout: [
      { kind: 'frame', x: 100, y: 100, w: 800, h: 600, title: 'Literature', color: 'blue' },
      { kind: 'frame', x: 950, y: 100, w: 400, h: 600, title: 'Sources', color: 'green' },
      { kind: 'frame', x: 100, y: 750, w: 1250, h: 300, title: 'Synthesis', color: 'purple' },
    ]
  },
  'trading-desk': { 
    name: 'Trading Desk', 
    description: 'Market watch with charts and news',
    layout: [
      { kind: 'frame', x: 100, y: 100, w: 1000, h: 500, title: 'Charts', color: 'green' },
      { kind: 'frame', x: 1150, y: 100, w: 400, h: 500, title: 'Watchlist', color: 'blue' },
      { kind: 'frame', x: 100, y: 650, w: 1450, h: 300, title: 'News & Analysis', color: 'amber' },
    ]
  },
  'study': { 
    name: 'Study', 
    description: 'Spaced repetition and flashcards',
    layout: [
      { kind: 'frame', x: 100, y: 100, w: 600, h: 500, title: 'Flashcards', color: 'indigo' },
      { kind: 'frame', x: 750, y: 100, w: 500, h: 500, title: 'Notes', color: 'purple' },
      { kind: 'frame', x: 100, y: 650, w: 1150, h: 200, title: 'Schedule', color: 'cyan' },
    ]
  },
  'daily-dashboard': { 
    name: 'Daily Dashboard', 
    description: 'Tasks, calendar, and habits',
    layout: [
      { kind: 'frame', x: 100, y: 100, w: 500, h: 400, title: 'Today\'s Tasks', color: 'blue' },
      { kind: 'frame', x: 650, y: 100, w: 500, h: 400, title: 'Calendar', color: 'green' },
      { kind: 'frame', x: 100, y: 550, w: 500, h: 300, title: 'Habits', color: 'purple' },
      { kind: 'frame', x: 650, y: 550, w: 500, h: 300, title: 'Notes', color: 'amber' },
    ]
  },
  'creative-moodboard': { 
    name: 'Creative Moodboard', 
    description: 'Inspiration, colors, and references',
    layout: [
      { kind: 'frame', x: 100, y: 100, w: 800, h: 600, title: 'Visual References', color: 'rose' },
      { kind: 'frame', x: 950, y: 100, w: 400, h: 300, title: 'Color Palette', color: 'orange' },
      { kind: 'frame', x: 950, y: 450, w: 400, h: 300, title: 'Typography', color: 'purple' },
      { kind: 'frame', x: 100, y: 750, w: 1250, h: 200, title: 'Ideas & Sketches', color: 'cyan' },
    ]
  },
};

export function initBoards() {
  try {
    const stored = JSON.parse(localStorage.getItem(BOARDS_KEY) || '{}');
    const order = JSON.parse(localStorage.getItem(BOARD_ORDER_KEY) || '[]');
    const current = localStorage.getItem(CURRENT_BOARD_KEY);
    
    if (stored && typeof stored === 'object') {
      boards = stored;
    }
    
    if (Array.isArray(order) && order.length > 0) {
      boardOrder = order;
    } else if (Object.keys(boards).length > 0) {
      boardOrder = Object.keys(boards);
    }
    
    if (current && boards[current]) {
      currentBoardId = current;
    } else if (boardOrder.length > 0) {
      currentBoardId = boardOrder[0];
    }
    
    // Migration: if no boards exist, create "Board 1" from legacy data
    if (Object.keys(boards).length === 0) {
      migrateLegacyBoard();
    }
  } catch (_) {
    migrateLegacyBoard();
  }
}

function migrateLegacyBoard() {
  // Create Board 1 with existing data
  const boardId = 'board-' + Date.now().toString(36);
  
  boards[boardId] = {
    id: boardId,
    name: 'Board 1',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    // These will be populated by the individual systems on restore
    widgets: {},
    notes: {},
    frames: {},
    camera: { x: 0, y: 0, scale: 1 },
    bookmarks: [],
    drawing: { strokes: [], shapes: [] },
    hiddenObjects: {},
    lod: {},
  };
  
  boardOrder = [boardId];
  currentBoardId = boardId;
  saveBoards();
}

export function saveBoards() {
  localStorage.setItem(BOARDS_KEY, JSON.stringify(boards));
  localStorage.setItem(BOARD_ORDER_KEY, JSON.stringify(boardOrder));
  if (currentBoardId) {
    localStorage.setItem(CURRENT_BOARD_KEY, currentBoardId);
  }
}

export function getBoards() {
  return boardOrder.map(id => boards[id]).filter(Boolean);
}

export function getBoard(id) {
  return boards[id];
}

export function getCurrentBoard() {
  return boards[currentBoardId];
}

export function getCurrentBoardId() {
  return currentBoardId;
}

export function createBoard(name = 'New Board', templateId = null) {
  const boardId = 'board-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  
  const board = {
    id: boardId,
    name,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    widgets: {},
    notes: {},
    frames: {},
    camera: { x: 0, y: 0, scale: 1 },
    bookmarks: [],
    drawing: { strokes: [], shapes: [] },
    hiddenObjects: {},
    lod: {},
  };
  
  // Apply template if specified
  if (templateId && TEMPLATES[templateId]) {
    board.template = templateId;
    // Frames will be created when board is activated
  }
  
  boards[boardId] = board;
  boardOrder.push(boardId);
  saveBoards();
  
  dispatchBoardCreate(boardId, { ...board });
  
  return boardId;
}

export function deleteBoard(boardId) {
  if (boardOrder.length <= 1) return false; // Keep at least one board
  
  const idx = boardOrder.indexOf(boardId);
  if (idx < 0) return false;
  
  const wasCurrent = boardId === currentBoardId;
  delete boards[boardId];
  boardOrder.splice(idx, 1);
  
  if (wasCurrent) {
    // Switch to previous or next board
    const newIdx = Math.min(idx, boardOrder.length - 1);
    switchBoard(boardOrder[newIdx]);
  }
  
  saveBoards();
  
  dispatch({ type: ActionType.BOARD_DELETE, payload: { boardId }, source: 'user' });
  
  return true;
}

export function renameBoard(boardId, name) {
  const board = boards[boardId];
  if (!board) return false;
  
  const previous = board.name;
  board.name = name.trim().slice(0, 100);
  board.updatedAt = Date.now();
  saveBoards();
  
  dispatch({ type: ActionType.BOARD_RENAME, payload: { boardId, previous, current: board.name }, source: 'user' });
  
  return true;
}

export function duplicateBoard(boardId) {
  const board = boards[boardId];
  if (!board) return null;
  
  const newId = 'board-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  
  // Deep clone (but not singleton widgets)
  const newBoard = {
    ...board,
    id: newId,
    name: board.name + ' (copy)',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    widgets: { ...board.widgets }, // Shallow copy - singletons handled by reference
    notes: { ...board.notes },
    frames: { ...board.frames },
    camera: { ...board.camera },
    bookmarks: [...board.bookmarks],
    drawing: { ...board.drawing },
    hiddenObjects: { ...board.hiddenObjects },
    lod: { ...board.lod },
  };
  
  boards[newId] = newBoard;
  boardOrder.splice(boardOrder.indexOf(boardId) + 1, 0, newId);
  saveBoards();
  
  dispatch({ type: ActionType.BOARD_DUPLICATE, payload: { boardId, newBoardId: newId }, source: 'user' });
  
  return newId;
}

export function reorderBoards(fromIndex, toIndex) {
  if (fromIndex < 0 || fromIndex >= boardOrder.length) return;
  if (toIndex < 0 || toIndex >= boardOrder.length) return;
  
  const [removed] = boardOrder.splice(fromIndex, 1);
  boardOrder.splice(toIndex, 0, removed);
  saveBoards();
  
  dispatch({ type: ActionType.BOARD_REORDER, payload: { previous: [...boardOrder], current: [...boardOrder] }, source: 'user' });
}

export function switchBoard(boardId) {
  if (!boards[boardId]) return false;
  if (boardId === currentBoardId) return true;
  
  // Save current board state
  saveCurrentBoardState();
  
  const previousBoardId = currentBoardId;
  currentBoardId = boardId;
  
  // Load new board state
  loadBoardState(boardId);
  
  saveBoards();
  
  // History is per board; carrying entries across boards would apply moves to
  // objects that no longer exist.
  dispatchBoardSwitch(boardId, { previousBoardId });
  actionStack.clear();
  
  // Notify UI
  window.dispatchEvent(new CustomEvent('akra:board-switched', { 
    detail: { boardId, previousBoardId } 
  }));
  
  return true;
}

export function saveCurrentBoardState() {
  if (!currentBoardId) return;
  const ctx = window.boardContext;
  if (!ctx) return;
  
  const board = boards[currentBoardId];
  if (!board) return;
  
  // Save widgets
  board.widgets = { ...ctx.widgets };
  // Save notes
  board.notes = { ...ctx.notes };
  // Save frames
  if (ctx.frames?.getFrames) {
    board.frames = {};
    const liveFrames = ctx.frames.getFrames();
    const frameList = Array.isArray(liveFrames) ? liveFrames : Object.values(liveFrames || {});
    for (const frame of frameList) {
      if (frame && frame.id) board.frames[frame.id] = { ...frame };
    }
  }
  // Save camera
  if (ctx.camera) {
    board.camera = { ...ctx.camera.getState?.() || ctx.camera };
  }
  // Save bookmarks
  if (ctx.cameraBookmarks?.getBookmarks) {
    board.bookmarks = ctx.cameraBookmarks.getBookmarks();
  }
  // Save drawing
  if (ctx.drawing?.getState) {
    board.drawing = ctx.drawing.getState();
  }
  // Save hidden objects
  board.hiddenObjects = { ...ctx.hiddenObjects };
  // Save LOD
  board.lod = { ...ctx.lodSuspended };
  
  board.updatedAt = Date.now();
}

export function loadBoardState(boardId) {
  const board = boards[boardId];
  if (!board) return;
  
  const ctx = window.boardContext;
  if (!ctx) return;
  
  // Clear current state
  ctx.clearBoard?.();
  
  // Restore widgets
  ctx.widgets = { ...board.widgets };
  ctx.restoreWidgets?.();
  
  // Restore notes
  ctx.notes = { ...board.notes };
  ctx.restoreNotes?.();
  
  // Restore frames
  if (ctx.frames?.restoreFrames) {
    ctx.frames.restoreFrames(board.frames);
  }
  
  // Restore camera
  if (ctx.camera?.setState) {
    ctx.camera.setState(board.camera);
  }
  
  // Restore bookmarks
  if (ctx.cameraBookmarks?.setBookmarks) {
    ctx.cameraBookmarks.setBookmarks(board.bookmarks);
  }
  
  // Restore drawing
  if (ctx.drawing?.setState) {
    ctx.drawing.setState(board.drawing);
  }
  
  // Restore hidden objects
  ctx.hiddenObjects = { ...board.hiddenObjects };
  ctx.restoreHidden?.();
  
  // Restore LOD
  ctx.lodSuspended = new Set(Object.keys(board.lod || {}));
  
  // Apply template frames if needed
  if (board.template && TEMPLATES[board.template]) {
    applyTemplate(board.template);
    delete board.template;
  }
}

function applyTemplate(templateId) {
  const template = TEMPLATES[templateId];
  if (!template || !template.layout) return;
  
  const ctx = window.boardContext;
  if (!ctx || !ctx.frames?.createFrame) return;
  
  for (const item of template.layout) {
    if (item.kind === 'frame') {
      ctx.frames.createFrame(item.x, item.y, item.w, item.h, item.title, { 
        colorIndex: FRAME_COLORS.findIndex(c => c.name === item.color) 
      });
    }
  }
}

// Need FRAME_COLORS from frames module
const FRAME_COLORS = [
  { name: 'blue', bg: 'rgba(59, 130, 246, 0.1)', border: 'rgba(59, 130, 246, 0.3)' },
  { name: 'purple', bg: 'rgba(168, 85, 247, 0.1)', border: 'rgba(168, 85, 247, 0.3)' },
  { name: 'green', bg: 'rgba(16, 185, 129, 0.1)', border: 'rgba(16, 185, 129, 0.3)' },
  { name: 'amber', bg: 'rgba(245, 158, 11, 0.1)', border: 'rgba(245, 158, 11, 0.3)' },
  { name: 'rose', bg: 'rgba(244, 63, 94, 0.1)', border: 'rgba(244, 63, 94, 0.3)' },
  { name: 'cyan', bg: 'rgba(6, 182, 212, 0.1)', border: 'rgba(6, 182, 212, 0.3)' },
  { name: 'orange', bg: 'rgba(249, 115, 22, 0.1)', border: 'rgba(249, 115, 22, 0.3)' },
  { name: 'indigo', bg: 'rgba(99, 102, 241, 0.1)', border: 'rgba(99, 102, 241, 0.3)' },
];

// Get templates for UI
export function getTemplates() {
  return Object.entries(TEMPLATES).map(([id, t]) => ({ id, ...t }));
}

// MCP tool handlers
export const boardMcpTools = {
  boards_create: async (params) => {
    const { name, template } = params;
    const id = createBoard(name, template);
    return { id, ...boards[id] };
  },
  
  boards_list: async () => {
    return { boards: getBoards(), current: currentBoardId };
  },
  
  boards_switch: async (params) => {
    const { boardId } = params;
    const success = switchBoard(boardId);
    return { success, currentBoard: getCurrentBoard() };
  },
  
  boards_delete: async (params) => {
    const { boardId } = params;
    const success = deleteBoard(boardId);
    return { success };
  },
  
  boards_rename: async (params) => {
    const { boardId, name } = params;
    const success = renameBoard(boardId, name);
    return { success, board: boards[boardId] };
  },
  
  boards_duplicate: async (params) => {
    const { boardId } = params;
    const newId = duplicateBoard(boardId);
    return { success: !!newId, newBoardId: newId };
  },
  
  boards_reorder: async (params) => {
    const { fromIndex, toIndex } = params;
    reorderBoards(fromIndex, toIndex);
    return { success: true, order: boardOrder };
  },
};

// Set context for board state save/load
export function setBoardContext(ctx) {
  window.boardContext = ctx;
}

// Singleton widgets that should not be duplicated
export const SINGLETON_WIDGETS = ['wallet', 'computer'];

export function isSingletonWidget(kind) {
  return SINGLETON_WIDGETS.includes(kind);
}