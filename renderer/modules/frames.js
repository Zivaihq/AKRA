// renderer/modules/frames.js
// Frames/sections - labeled rectangles that contain widgets

import { dispatch, ActionType, dispatchFrameCreate, dispatchFrameDelete, dispatchFrameUpdate, dispatchFrameCollapse } from './actions.js';

const FRAMES_KEY = 'wb:v1:frames';
const MIN_FRAME_SIZE = 200;
const FRAME_COLORS = [
  { name: 'blue', bg: 'rgba(59, 130, 246, 0.1)', border: 'rgba(59, 130, 246, 0.3)', text: '#3b82f6' },
  { name: 'purple', bg: 'rgba(168, 85, 247, 0.1)', border: 'rgba(168, 85, 247, 0.3)', text: '#a855f7' },
  { name: 'green', bg: 'rgba(16, 185, 129, 0.1)', border: 'rgba(16, 185, 129, 0.3)', text: '#10b981' },
  { name: 'amber', bg: 'rgba(245, 158, 11, 0.1)', border: 'rgba(245, 158, 11, 0.3)', text: '#f59e0b' },
  { name: 'rose', bg: 'rgba(244, 63, 94, 0.1)', border: 'rgba(244, 63, 94, 0.3)', text: '#f43f5e' },
  { name: 'cyan', bg: 'rgba(6, 182, 212, 0.1)', border: 'rgba(6, 182, 212, 0.3)', text: '#06b6d4' },
  { name: 'orange', bg: 'rgba(249, 115, 22, 0.1)', border: 'rgba(249, 115, 22, 0.3)', text: '#f97316' },
  { name: 'indigo', bg: 'rgba(99, 102, 241, 0.1)', border: 'rgba(99, 102, 241, 0.3)', text: '#6366f1' },
];

let frames = {};
let frameOrder = []; // For presentation mode
let nextColorIndex = 0;

export function initFrames() {
  try {
    const stored = JSON.parse(localStorage.getItem(FRAMES_KEY) || '{}');
    if (stored && typeof stored === 'object') {
      frames = stored.frames || {};
      frameOrder = stored.order || [];
      // Find next unused color
      const usedColors = new Set(Object.values(frames).map(f => f.colorIndex).filter(v => v !== undefined));
      nextColorIndex = 0;
      while (usedColors.has(nextColorIndex)) nextColorIndex = (nextColorIndex + 1) % FRAME_COLORS.length;
    }
  } catch (_) {}
}

export function saveFrames() {
  localStorage.setItem(FRAMES_KEY, JSON.stringify({ frames, order: frameOrder }));
}

export function getFrames() {
  return frames;
}

export function getFrame(id) {
  return frames[id] || null;
}

export function getFrameOrder() {
  return [...frameOrder];
}

export function setFrameOrder(order) {
  frameOrder = order;
  saveFrames();
}

function getNextColor() {
  const color = FRAME_COLORS[nextColorIndex];
  nextColorIndex = (nextColorIndex + 1) % FRAME_COLORS.length;
  return { ...color, index: nextColorIndex };
}

function getColorByIndex(index) {
  return FRAME_COLORS[index % FRAME_COLORS.length];
}

// Check if a point is inside a frame
export function pointInFrame(x, y, frame) {
  return x >= frame.x && x <= frame.x + frame.w && y >= frame.y && y <= frame.y + frame.h;
}

// Check if a widget is inside a frame (center point)
export function widgetInFrame(widgetId, frame) {
  const widget = widgets[widgetId];
  if (!widget) return false;
  const cx = widget.x + widget.w / 2;
  const cy = widget.y + widget.h / 2;
  return pointInFrame(cx, cy, frame);
}

// Get the frame containing a widget (topmost)
export function getContainingFrame(widgetId) {
  const containing = [];
  for (const frameId of frameOrder) {
    const frame = frames[frameId];
    if (frame && widgetInFrame(widgetId, frame)) {
      containing.push(frame);
    }
  }
  return containing[containing.length - 1] || null; // Topmost
}

// Get all widgets inside a frame
export function getWidgetsInFrame(frameId) {
  const frame = frames[frameId];
  if (!frame) return [];
  const result = [];
  for (const widgetId of Object.keys(widgets)) {
    if (widgetInFrame(widgetId, frame)) {
      result.push(widgetId);
    }
  }
  return result;
}

// Create a new frame
export function createFrame(x, y, w, h, title = 'Frame', options = {}) {
  const id = 'frame-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  const color = options.colorIndex !== undefined ? getColorByIndex(options.colorIndex) : getNextColor();
  
  const frame = {
    id,
    title,
    x: Math.round(x),
    y: Math.round(y),
    w: Math.max(MIN_FRAME_SIZE, Math.round(w)),
    h: Math.max(MIN_FRAME_SIZE, Math.round(h)),
    color: color.name,
    colorIndex: FRAME_COLORS.findIndex(c => c.name === color.name),
    collapsed: false,
    order: frameOrder.length, // For presentation
    createdAt: Date.now(),
  };
  
  frames[id] = frame;
  frameOrder.push(id);
  saveFrames();
  
  // Dispatch action for undo
  dispatchFrameCreate(id, { ...frame });
  
  renderFrame(frame);
  updateFrameWidgets(frame);
  
  return id;
}

// Create frame from selection
export function frameSelection(widgetIds, title = 'Frame') {
  if (!widgetIds.length) return null;
  
  // Calculate bounds
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const liveState = (window.AKRA && window.AKRA.state) || {};
  for (const id of widgetIds) {
    const widget = liveState[id] || widgets[id];
    if (!widget) continue;
    minX = Math.min(minX, widget.x);
    minY = Math.min(minY, widget.y);
    maxX = Math.max(maxX, widget.x + widget.w);
    maxY = Math.max(maxY, widget.y + widget.h);
  }
  if (!Number.isFinite(minX)) return null;
  
  // Add padding
  const padding = 40;
  return createFrame(minX - padding, minY - padding, maxX - minX + padding * 2, maxY - minY + padding * 2, title);
}

// Update frame
export function updateFrame(id, updates) {
  const frame = frames[id];
  if (!frame) return false;
  
  const previous = { ...frame };
  Object.assign(frame, updates);
  
  // Constrain size
  frame.w = Math.max(MIN_FRAME_SIZE, frame.w);
  frame.h = Math.max(MIN_FRAME_SIZE, frame.h);
  
  saveFrames();
  dispatchFrameUpdate(id, previous, { ...frame });
  
  renderFrame(frame);
  updateFrameWidgets(frame);
  
  return true;
}

// Delete frame
export function deleteFrame(id) {
  const frame = frames[id];
  if (!frame) return false;
  
  // Remove from order
  const idx = frameOrder.indexOf(id);
  if (idx >= 0) frameOrder.splice(idx, 1);
  
  // Update order indices
  frameOrder.forEach((fid, i) => {
    if (frames[fid]) frames[fid].order = i;
  });
  
  const data = { ...frame };
  delete frames[id];
  saveFrames();
  
  dispatchFrameDelete(id, data);
  
  // Remove frame element
  const el = document.getElementById(id);
  if (el) el.remove();
  
  return true;
}

// Toggle frame collapse
export function toggleFrameCollapse(id) {
  const frame = frames[id];
  if (!frame) return false;
  
  frame.collapsed = !frame.collapsed;
  saveFrames();
  dispatchFrameCollapse(id, frame.collapsed);
  renderFrame(frame);
  return true;
}

// Move frame (and contained widgets)
export function moveFrame(id, dx, dy, options = {}) {
  const frame = frames[id];
  if (!frame) return;
  
  const previous = { x: frame.x, y: frame.y };
  frame.x += dx;
  frame.y += dy;
  
  // Move contained widgets
  const containedWidgets = getWidgetsInFrame(id);
  for (const widgetId of containedWidgets) {
    const widget = widgets[widgetId];
    if (widget) {
      widget.x += dx;
      widget.y += dy;
      applyObject(widgetId);
    }
  }
  
  saveFrames();
  if (!options.silent) dispatchFrameUpdate(id, previous, { ...frame });
  renderFrame(frame);
}

// Resize frame
export function resizeFrame(id, dw, dh, options = {}) {
  const frame = frames[id];
  if (!frame) return;
  
  const previous = { w: frame.w, h: frame.h };
  frame.w = Math.max(MIN_FRAME_SIZE, frame.w + dw);
  frame.h = Math.max(MIN_FRAME_SIZE, frame.h + dh);
  
  saveFrames();
  if (!options.silent) dispatchFrameUpdate(id, previous, { ...frame });
  renderFrame(frame);
}

// Render a frame element
function renderFrame(frame) {
  let el = document.getElementById(frame.id);
  const isNew = !el;
  
  if (isNew) {
    el = document.createElement('div');
    el.id = frame.id;
    el.className = 'frame';
    el.dataset.id = frame.id;
    world.appendChild(el);
    bindFrame(el);
  }
  
  const color = getColorByIndex(frame.colorIndex);
  
  el.style.left = frame.x + 'px';
  el.style.top = frame.y + 'px';
  el.style.width = frame.w + 'px';
  el.style.height = frame.h + 'px';
  el.style.borderColor = color.border;
  el.style.background = frame.collapsed ? color.bg : 'transparent';
  el.classList.toggle('collapsed', frame.collapsed);
  
  // Title chip
  let titleEl = el.querySelector('.frame-title');
  if (!titleEl) {
    titleEl = document.createElement('div');
    titleEl.className = 'frame-title';
    el.appendChild(titleEl);
  }
  titleEl.textContent = frame.title;
  titleEl.style.background = color.border;
  titleEl.style.color = color.text;
  
  // Collapse button
  let collapseBtn = el.querySelector('.frame-collapse');
  if (!collapseBtn) {
    collapseBtn = document.createElement('button');
    collapseBtn.className = 'frame-collapse';
    collapseBtn.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"></polyline></svg>';
    collapseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleFrameCollapse(frame.id);
    });
    el.appendChild(collapseBtn);
  }
  collapseBtn.style.display = frame.collapsed ? 'none' : 'flex';
  
  // Expand button (when collapsed)
  let expandBtn = el.querySelector('.frame-expand');
  if (frame.collapsed) {
    if (!expandBtn) {
      expandBtn = document.createElement('button');
      expandBtn.className = 'frame-expand';
      expandBtn.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="18 15 12 9 6 15"></polyline></svg>';
      expandBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleFrameCollapse(frame.id);
      });
      el.appendChild(expandBtn);
    }
  } else if (expandBtn) {
    expandBtn.remove();
  }
  
  // Delete button (on hover)
  let deleteBtn = el.querySelector('.frame-delete');
  if (!deleteBtn) {
    deleteBtn = document.createElement('button');
    deleteBtn.className = 'frame-delete';
    deleteBtn.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
    deleteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteFrame(frame.id);
    });
    el.appendChild(deleteBtn);
  }
  
  // Resize handle
  let resizeHandle = el.querySelector('.frame-resize');
  if (!resizeHandle) {
    resizeHandle = document.createElement('div');
    resizeHandle.className = 'frame-resize';
    el.appendChild(resizeHandle);
  }
  
  if (isNew) {
    // Add to objectEls for selection
    objectEls.push(el);
  }
}

// Update widgets when frame changes
function updateFrameWidgets(frame) {
  const contained = getWidgetsInFrame(frame.id);
  for (const widgetId of contained) {
    const widget = widgets[widgetId];
    if (widget) {
      widget.frameId = frame.id;
    }
  }
  
  // Clear frameId for widgets no longer in frame
  for (const widgetId of Object.keys(widgets)) {
    const widget = widgets[widgetId];
    if (widget.frameId === frame.id && !contained.includes(widgetId)) {
      widget.frameId = null;
    }
  }
}

// Bind frame interactions
let frameDragState = null;

function bindFrame(el) {
  const frameId = el.dataset.id;
  
  // Title drag to move frame
  const titleEl = el.querySelector('.frame-title');
  if (titleEl) {
    titleEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      startFrameDrag(frameId, e.clientX, e.clientY);
    });
  }
  
  // Resize handle
  const resizeHandle = el.querySelector('.frame-resize');
  if (resizeHandle) {
    resizeHandle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      startFrameResize(frameId, e.clientX, e.clientY);
    });
  }
  
  // Click to select
  el.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    selectFrame(frameId);
  });
}

function startFrameDrag(frameId, clientX, clientY) {
  const frame = frames[frameId];
  if (!frame) return;
  
  frameDragState = {
    frameId,
    startX: frame.x,
    startY: frame.y,
    x: frame.x,
    y: frame.y,
    clientX,
    clientY,
  };
  
  document.addEventListener('pointermove', onFrameDragMove);
  document.addEventListener('pointerup', onFrameDragEnd);
  document.body.style.cursor = 'grabbing';
}

function onFrameDragMove(e) {
  if (!frameDragState) return;
  const scale = (window.boardContext && window.boardContext.camera && window.boardContext.camera.scale) || 1;
  const dx = (e.clientX - frameDragState.clientX) / scale;
  const dy = (e.clientY - frameDragState.clientY) / scale;
  moveFrame(frameDragState.frameId, dx, dy, { silent: true });
  frameDragState.clientX = e.clientX;
  frameDragState.clientY = e.clientY;
  const frame = frames[frameDragState.frameId];
  if (frame) {
    frameDragState.x = frame.x;
    frameDragState.y = frame.y;
  }
}

function onFrameDragEnd() {
  document.removeEventListener('pointermove', onFrameDragMove);
  document.removeEventListener('pointerup', onFrameDragEnd);
  document.body.style.cursor = '';
  if (frameDragState && !frameDragState.resizing) {
    const { frameId, startX, startY, x, y } = frameDragState;
    const frame = frames[frameId];
    if (frame && (startX !== x || startY !== y)) {
      dispatchFrameUpdate(frameId, { x: startX, y: startY }, { ...frame });
    }
  } else if (frameDragState && frameDragState.resizing) {
    const { frameId, startW, startH } = frameDragState;
    const frame = frames[frameId];
    if (frame && (startW !== frame.w || startH !== frame.h)) {
      dispatchFrameUpdate(frameId, { w: startW, h: startH }, { ...frame });
    }
  }
  frameDragState = null;
}

function startFrameResize(frameId, clientX, clientY) {
  const frame = frames[frameId];
  if (!frame) return;
  
  frameDragState = {
    frameId,
    startW: frame.w,
    startH: frame.h,
    clientX,
    clientY,
    resizing: true,
  };
  
  document.addEventListener('pointermove', onFrameResizeMove);
  document.addEventListener('pointerup', onFrameDragEnd);
  document.body.style.cursor = 'nwse-resize';
}

function onFrameResizeMove(e) {
  if (!frameDragState || !frameDragState.resizing) return;
  const scale = (window.boardContext && window.boardContext.camera && window.boardContext.camera.scale) || 1;
  const dx = (e.clientX - frameDragState.clientX) / scale;
  const dy = (e.clientY - frameDragState.clientY) / scale;
  resizeFrame(frameDragState.frameId, dx, dy, { silent: true });
  frameDragState.clientX = e.clientX;
  frameDragState.clientY = e.clientY;
}

// Select frame
export function selectFrame(frameId) {
  // Clear other selections
  document.querySelectorAll('.frame.selected').forEach(el => el.classList.remove('selected'));
  document.querySelectorAll('.obj.selected').forEach(el => el.classList.remove('selected'));
  
  const el = document.getElementById(frameId);
  if (el) el.classList.add('selected');
  
  // Show floating toolbar for frame
  showFrameToolbar(frameId);
}

// Frame toolbar
function showFrameToolbar(frameId) {
  // Remove existing
  const existing = document.querySelector('.frame-toolbar');
  if (existing) existing.remove();
  
  const frame = frames[frameId];
  if (!frame) return;
  
  const el = document.getElementById(frameId);
  if (!el) return;
  
  const toolbar = document.createElement('div');
  toolbar.className = 'frame-toolbar';
  toolbar.innerHTML = `
    <button class="toolbar-btn" data-action="collapse" title="Collapse/Expand">
      <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polyline points="6 9 12 15 18 9"></polyline>
      </svg>
    </button>
    <button class="toolbar-btn" data-action="rename" title="Rename">
      <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
      </svg>
    </button>
    <button class="toolbar-btn" data-action="color" title="Change color">
      <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <circle cx="12" cy="12" r="10"></circle>
      </svg>
    </button>
    <button class="toolbar-btn" data-action="present" title="Present from here">
      <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon>
      </svg>
    </button>
    <button class="toolbar-btn" data-action="delete" title="Delete frame">
      <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polyline points="3 6 5 6 21 6"></polyline>
        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
      </svg>
    </button>
  `;
  
  // Position above frame
  const rect = el.getBoundingClientRect();
  toolbar.style.left = (rect.left + rect.width / 2) + 'px';
  toolbar.style.top = (rect.top - 50) + 'px';
  
  document.body.appendChild(toolbar);
  
  toolbar.querySelectorAll('.toolbar-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const action = btn.dataset.action;
      handleFrameToolbarAction(frameId, action);
      toolbar.remove();
    });
  });
  
  // Close on outside click
  setTimeout(() => {
    document.addEventListener('click', function closeToolbar() {
      toolbar.remove();
      document.removeEventListener('click', closeToolbar);
    });
  }, 0);
}

function handleFrameToolbarAction(frameId, action) {
  switch (action) {
    case 'collapse':
      toggleFrameCollapse(frameId);
      break;
    case 'rename':
      renameFrame(frameId);
      break;
    case 'color':
      changeFrameColor(frameId);
      break;
    case 'present':
      startPresentationFromFrame(frameId);
      break;
    case 'delete':
      deleteFrame(frameId);
      break;
  }
}

function renameFrame(frameId) {
  const frame = frames[frameId];
  if (!frame) return;
  
  const newTitle = prompt('Frame title:', frame.title);
  if (newTitle && newTitle.trim()) {
    updateFrame(frameId, { title: newTitle.trim() });
  }
}

function changeFrameColor(frameId) {
  const frame = frames[frameId];
  if (!frame) return;
  
  // Create color picker
  const picker = document.createElement('div');
  picker.className = 'frame-color-picker';
  picker.innerHTML = FRAME_COLORS.map((c, i) => `
    <button class="color-option ${i === frame.colorIndex ? 'selected' : ''}" data-index="${i}" style="background: ${c.border};" title="${c.name}"></button>
  `).join('');
  
  const el = document.getElementById(frameId);
  const rect = el.getBoundingClientRect();
  picker.style.left = (rect.left + rect.width / 2) + 'px';
  picker.style.top = (rect.bottom + 10) + 'px';
  
  document.body.appendChild(picker);
  
  picker.querySelectorAll('.color-option').forEach(btn => {
    btn.addEventListener('click', () => {
      const index = parseInt(btn.dataset.index, 10);
      updateFrame(frameId, { colorIndex: index });
      picker.remove();
    });
  });
  
  setTimeout(() => {
    document.addEventListener('click', function closePicker() {
      picker.remove();
      document.removeEventListener('click', closePicker);
    });
  }, 0);
}

function startPresentationFromFrame(frameId) {
  // Find frame index in order
  const index = frameOrder.indexOf(frameId);
  if (index >= 0) {
    // Reorder to start from this frame
    const newOrder = [...frameOrder.slice(index), ...frameOrder.slice(0, index)];
    setFrameOrder(newOrder);
  }
  // Trigger presentation mode
  window.dispatchEvent(new CustomEvent('akra:presentation-start', { detail: { startFrame: frameId } }));
}

// Restore frames on board load
export function restoreFrames() {
  for (const frameId of frameOrder) {
    const frame = frames[frameId];
    if (frame) {
      renderFrame(frame);
      updateFrameWidgets(frame);
    }
  }
}

// Recreate a frame from a history snapshot without emitting a new action.
export function restoreFrame(data) {
  if (!data || !data.id) return false;
  if (frames[data.id]) return true;
  const frame = { ...data };
  frames[frame.id] = frame;
  if (!frameOrder.includes(frame.id)) frameOrder.push(frame.id);
  saveFrames();
  renderFrame(frame);
  updateFrameWidgets(frame);
  return true;
}

// Remove a frame from history without emitting a new action.
export function removeFrameSilent(id) {
  const frame = frames[id];
  if (!frame) return false;
  const idx = frameOrder.indexOf(id);
  if (idx >= 0) frameOrder.splice(idx, 1);
  frameOrder.forEach((fid, i) => { if (frames[fid]) frames[fid].order = i; });
  delete frames[id];
  saveFrames();
  const el = document.getElementById(id);
  if (el) el.remove();
  return true;
}

// Move/resize a frame silently from a history entry.
export function applyFrameGeometry(id, next) {
  const frame = frames[id];
  if (!frame || !next) return false;
  if (Number.isFinite(next.x)) frame.x = next.x;
  if (Number.isFinite(next.y)) frame.y = next.y;
  if (Number.isFinite(next.w)) frame.w = Math.max(MIN_FRAME_SIZE, next.w);
  if (Number.isFinite(next.h)) frame.h = Math.max(MIN_FRAME_SIZE, next.h);
  saveFrames();
  renderFrame(frame);
  return true;
}

export function applyHistory(action) {
  if (!action || !action.payload) return;
  const p = action.payload;
  switch (action.type) {
    case 'frame-create':
      restoreFrame(p.data && p.data.frame ? p.data.frame : p.data);
      break;
    case 'frame-delete':
      removeFrameSilent(p.frameId);
      break;
    case 'frame-update':
      applyFrameGeometry(p.frameId, p.current || p.previous);
      break;
    case 'frame-collapse': {
      const frame = frames[p.frameId];
      if (frame) {
        frame.collapsed = !!p.collapsed;
        saveFrames();
        renderFrame(frame);
      }
      break;
    }
  }
}

// MCP tool handlers
export const frameMcpTools = {
  frames_create: async (params) => {
    const { x, y, w, h, title, color } = params;
    const colorIndex = color ? FRAME_COLORS.findIndex(c => c.name === color) : undefined;
    const id = createFrame(x, y, w, h, title, { colorIndex });
    return { id, ...frames[id] };
  },
  
  frames_update: async (params) => {
    const { id, ...updates } = params;
    if (updates.color) {
      updates.colorIndex = FRAME_COLORS.findIndex(c => c.name === updates.color);
      delete updates.color;
    }
    const success = updateFrame(id, updates);
    return { success, frame: frames[id] };
  },
  
  frames_delete: async (params) => {
    const { id } = params;
    const success = deleteFrame(id);
    return { success };
  },
  
  frames_list: async () => {
    return { frames: Object.values(frames), order: frameOrder };
  },
};

// Need to import widgets and world from index.html context
let widgets = {};
let world = null;
let objectEls = [];

export function setContext(ctx) {
  widgets = ctx.widgets;
  world = ctx.world;
  objectEls = ctx.objectEls;
}

// Re-export for index.html
export { FRAME_COLORS };