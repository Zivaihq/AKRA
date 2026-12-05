// renderer/modules/selection.js
// Multi-select, group, align, distribute, smart guides

import { dispatch, ActionType, dispatchMove, dispatchResize, dispatchGroup, dispatchUngroup, dispatchZOrder } from './actions.js';

let selection = new Set(); // Set of selected object IDs (widgets, notes, frames)
let selectionMode = false; // Marquee selection mode
let marqueeEl = null;
let marqueeStart = null;
let lastClickTime = 0;
let lastClickId = null;

// Group management
let groups = {}; // groupId -> { id, children: Set, bounds }
let objectToGroup = {}; // objectId -> groupId

// Smart guides
let smartGuides = [];
let snapThreshold = 8; // pixels in screen space

// Alignment & distribution
const ALIGN_ACTIONS = {
  'align-left': { axis: 'x', mode: 'min' },
  'align-center-h': { axis: 'x', mode: 'center' },
  'align-right': { axis: 'x', mode: 'max' },
  'align-top': { axis: 'y', mode: 'min' },
  'align-middle': { axis: 'y', mode: 'center' },
  'align-bottom': { axis: 'y', mode: 'max' },
  'distribute-h': { axis: 'x', mode: 'distribute' },
  'distribute-v': { axis: 'y', mode: 'distribute' },
};

// Initialize selection system
export function initSelection(context) {
  // Context provides: widgets, notes, frames, world, objectEls, camera, applyObject, etc.
  window.selectionContext = context;
}

// Get current selection as array
export function getSelection() {
  return Array.from(selection);
}

// Get selected objects with metadata
export function getSelectedObjects() {
  const ctx = window.selectionContext;
  if (!ctx) return [];
  
  const result = [];
  for (const id of selection) {
    if (ctx.widgets[id]) {
      result.push({ id, kind: 'widget', ...ctx.widgets[id], x: ctx.widgets[id].x, y: ctx.widgets[id].y, w: ctx.widgets[id].w, h: ctx.widgets[id].h });
    } else if (ctx.notes[id]) {
      result.push({ id, kind: 'note', ...ctx.notes[id], x: ctx.notes[id].x, y: ctx.notes[id].y, w: ctx.notes[id].w, h: ctx.notes[id].h });
    } else if (ctx.frames?.getFrame?.(id)) {
      const frame = ctx.frames.getFrame(id);
      result.push({ id, kind: 'frame', ...frame });
    }
  }
  return result;
}

// Select single object (replace selection)
export function selectObject(id, add = false) {
  if (!add) {
    clearSelection();
  }
  toggleSelection(id);
}

// Toggle object in selection
export function toggleSelection(id) {
  const ctx = window.selectionContext;
  if (!ctx) return;
  
  // Check if it's a group
  const groupId = objectToGroup[id];
  if (groupId && groups[groupId]) {
    // Select entire group
    if (selection.has(groupId)) {
      selection.delete(groupId);
      updateSelectionUI(groupId, false);
    } else {
      selection.add(groupId);
      updateSelectionUI(groupId, true);
    }
    return;
  }
  
  if (selection.has(id)) {
    selection.delete(id);
    updateSelectionUI(id, false);
  } else {
    selection.add(id);
    updateSelectionUI(id, true);
  }
  
  updateSelectionUI_();
}

// Clear all selection
export function clearSelection() {
  for (const id of selection) {
    updateSelectionUI(id, false);
  }
  selection.clear();
  updateSelectionUI_();
  hideFloatingToolbar();
}

// Select all objects
export function selectAll() {
  const ctx = window.selectionContext;
  if (!ctx) return;
  
  clearSelection();
  
  for (const id of Object.keys(ctx.widgets)) {
    selection.add(id);
    updateSelectionUI(id, true);
  }
  for (const id of Object.keys(ctx.notes)) {
    selection.add(id);
    updateSelectionUI(id, true);
  }
  if (ctx.frames?.getFrames) {
    for (const frame of ctx.frames.getFrames()) {
      selection.add(frame.id);
      updateSelectionUI(frame.id, true);
    }
  }
  updateSelectionUI_();
}

// Update selection UI for an object
function updateSelectionUI(id, selected) {
  const ctx = window.selectionContext;
  if (!ctx) return;
  
  const el = document.getElementById(id);
  if (!el) return;
  
  if (selected) {
    el.classList.add('selected');
  } else {
    el.classList.remove('selected');
  }
}

// Update floating toolbar visibility
function updateSelectionUI_() {
  const selected = getSelection();
  if (selected.length > 1) {
    showFloatingToolbar();
  } else {
    hideFloatingToolbar();
  }
}

// Marquee selection
export function startMarquee(clientX, clientY) {
  const ctx = window.selectionContext;
  if (!ctx) return;
  
  marqueeStart = { x: clientX, y: clientY };
  selectionMode = true;
  
  marqueeEl = document.createElement('div');
  marqueeEl.className = 'marquee-selection';
  document.body.appendChild(marqueeEl);
  
  document.addEventListener('pointermove', onMarqueeMove);
  document.addEventListener('pointerup', onMarqueeEnd);
}

function onMarqueeMove(e) {
  if (!marqueeStart || !marqueeEl) return;
  
  const x1 = Math.min(marqueeStart.x, e.clientX);
  const y1 = Math.min(marqueeStart.y, e.clientY);
  const x2 = Math.max(marqueeStart.x, e.clientX);
  const y2 = Math.max(marqueeStart.y, e.clientY);
  
  marqueeEl.style.left = x1 + 'px';
  marqueeEl.style.top = y1 + 'px';
  marqueeEl.style.width = (x2 - x1) + 'px';
  marqueeEl.style.height = (y2 - y1) + 'px';
  
  // Check which objects are inside marquee
  const ctx = window.selectionContext;
  if (!ctx) return;
  
  const marqueeRect = { x1, y1, x2, y2 };
  
  // Convert to world coordinates
  const camera = ctx.camera;
  const world1 = camera.screenToWorld(x1, y1);
  const world2 = camera.screenToWorld(x2, y2);
  const wx1 = Math.min(world1.x, world2.x);
  const wy1 = Math.min(world1.y, world2.y);
  const wx2 = Math.max(world1.x, world2.x);
  const wy2 = Math.max(world1.y, world2.y);
  
  // Check widgets
  for (const id of Object.keys(ctx.widgets)) {
    const w = ctx.widgets[id];
    const cx = w.x + w.w / 2;
    const cy = w.y + w.h / 2;
    if (cx >= wx1 && cx <= wx2 && cy >= wy1 && cy <= wy2) {
      if (!selection.has(id)) {
        selection.add(id);
        updateSelectionUI(id, true);
      }
    }
  }
  
  // Check notes
  for (const id of Object.keys(ctx.notes)) {
    const n = ctx.notes[id];
    const cx = n.x + n.w / 2;
    const cy = n.y + n.h / 2;
    if (cx >= wx1 && cx <= wx2 && cy >= wy1 && cy <= wy2) {
      if (!selection.has(id)) {
        selection.add(id);
        updateSelectionUI(id, true);
      }
    }
  }
  
  // Check frames
  if (ctx.frames?.getFrames) {
    for (const frame of ctx.frames.getFrames()) {
      const cx = frame.x + frame.w / 2;
      const cy = frame.y + frame.h / 2;
      if (cx >= wx1 && cx <= wx2 && cy >= wy1 && cy <= wy2) {
        if (!selection.has(frame.id)) {
          selection.add(frame.id);
          updateSelectionUI(frame.id, true);
        }
      }
    }
  }
  
  updateSelectionUI_();
}

function onMarqueeEnd() {
  document.removeEventListener('pointermove', onMarqueeMove);
  document.removeEventListener('pointerup', onMarqueeEnd);
  if (marqueeEl) {
    marqueeEl.remove();
    marqueeEl = null;
  }
  marqueeStart = null;
  selectionMode = false;
}

// Group selected objects
export function groupSelection() {
  const selected = getSelection();
  if (selected.length < 2) return;
  
  const groupId = 'group-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  const children = new Set(selected);
  
  // Calculate group bounds
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const id of selected) {
    const obj = getObjectById(id);
    if (obj) {
      minX = Math.min(minX, obj.x);
      minY = Math.min(minY, obj.y);
      maxX = Math.max(maxX, obj.x + obj.w);
      maxY = Math.max(maxY, obj.y + obj.h);
    }
  }
  
  groups[groupId] = {
    id: groupId,
    children,
    bounds: { x: minX, y: minY, w: maxX - minX, h: maxY - minY },
    createdAt: Date.now(),
  };
  
  for (const id of selected) {
    objectToGroup[id] = groupId;
  }
  
  // Replace individual selections with group
  clearSelection();
  selection.add(groupId);
  updateSelectionUI(groupId, true);
  updateSelectionUI_();
  
  // Dispatch action for undo
  dispatchGroup(groupId, Array.from(children));
  
  saveGroups();
  return groupId;
}

// Ungroup selection
export function ungroupSelection() {
  const selected = getSelection();
  for (const id of selected) {
    if (groups[id]) {
      const group = groups[id];
      const children = Array.from(group.children);
      
      // Remove group mapping
      for (const childId of children) {
        delete objectToGroup[childId];
      }
      
      // Select children
      clearSelection();
      for (const childId of children) {
        selection.add(childId);
        updateSelectionUI(childId, true);
      }
      updateSelectionUI_();
      
      // Dispatch action
      dispatchUngroup(id, children);
      
      delete groups[id];
      saveGroups();
      break;
    }
  }
}

// Check if selection is a group
export function isGroupSelected() {
  const selected = getSelection();
  return selected.length === 1 && groups[selected[0]];
}

// Get group by ID
export function getGroup(id) {
  return groups[id];
}

// Get all groups
export function getGroups() {
  return groups;
}

// Alignment functions
function getSelectedBounds() {
  const objects = getSelectedObjects();
  if (!objects.length) return null;
  
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let centerX = 0, centerY = 0;
  
  for (const obj of objects) {
    minX = Math.min(minX, obj.x);
    minY = Math.min(minY, obj.y);
    maxX = Math.max(maxX, obj.x + obj.w);
    maxY = Math.max(maxY, obj.y + obj.h);
    centerX += obj.x + obj.w / 2;
    centerY += obj.y + obj.h / 2;
  }
  
  centerX /= objects.length;
  centerY /= objects.length;
  
  return { minX, minY, maxX, maxY, centerX, centerY, objects };
}

export function alignSelection(action) {
  const config = ALIGN_ACTIONS[action];
  if (!config) return;
  
  const bounds = getSelectedBounds();
  if (!bounds) return;
  
  const { objects, minX, minY, maxX, maxY, centerX, centerY } = bounds;
  const { axis, mode } = config;
  
  let targetCoord;
  if (mode === 'min') targetCoord = axis === 'x' ? minX : minY;
  else if (mode === 'max') targetCoord = axis === 'x' ? maxX : maxY;
  else if (mode === 'center') targetCoord = axis === 'x' ? centerX : centerY;
  else return;
  
  // Apply alignment
  const runId = crypto.randomUUID();
  for (const obj of objects) {
    const currentCoord = axis === 'x' ? obj.x + obj.w / 2 : obj.y + obj.h / 2;
    const delta = targetCoord - currentCoord;
    
    if (axis === 'x') {
      const previous = { x: obj.x, y: obj.y };
      obj.x += delta;
      dispatchMove(obj.id, obj.kind, previous, { x: obj.x, y: obj.y }, { runId, coalesce: false });
    } else {
      const previous = { x: obj.x, y: obj.y };
      obj.y += delta;
      dispatchMove(obj.id, obj.kind, previous, { x: obj.x, y: obj.y }, { runId, coalesce: false });
    }
    
    applyObject(obj.id);
  }
  
  updateSmartGuides();
}

export function distributeSelection(action) {
  const config = ALIGN_ACTIONS[action];
  if (!config) return;
  
  const bounds = getSelectedBounds();
  if (!bounds || bounds.objects.length < 3) return;
  
  const { objects, minX, minY, maxX, maxY } = bounds;
  const { axis } = config;
  
  // Sort by position
  const sorted = [...objects].sort((a, b) => {
    const aPos = axis === 'x' ? a.x : a.y;
    const bPos = axis === 'x' ? b.x : b.y;
    return aPos - bPos;
  });
  
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const firstPos = axis === 'x' ? first.x : first.y;
  const lastPos = axis === 'x' ? last.x + last.w : last.y + last.h;
  const totalSpace = lastPos - firstPos;
  const itemSpace = axis === 'x' 
    ? sorted.reduce((sum, o) => sum + o.w, 0)
    : sorted.reduce((sum, o) => sum + o.h, 0);
  const gap = (totalSpace - itemSpace) / (sorted.length - 1);
  
  let currentPos = firstPos;
  const runId = crypto.randomUUID();
  
  for (let i = 0; i < sorted.length; i++) {
    const obj = sorted[i];
    if (i === 0 || i === sorted.length - 1) {
      currentPos = axis === 'x' ? obj.x + obj.w : obj.y + obj.h;
      continue;
    }
    
    const targetPos = currentPos + gap;
    const previous = { x: obj.x, y: obj.y };
    
    if (axis === 'x') {
      obj.x = targetPos - obj.w;
      dispatchMove(obj.id, obj.kind, previous, { x: obj.x, y: obj.y }, { runId, coalesce: false });
    } else {
      obj.y = targetPos - obj.h;
      dispatchMove(obj.id, obj.kind, previous, { x: obj.x, y: obj.y }, { runId, coalesce: false });
    }
    
    currentPos = targetPos;
    applyObject(obj.id);
  }
  
  updateSmartGuides();
}

// Smart guides
export function updateSmartGuides(draggingId = null, dragRect = null) {
  const ctx = window.selectionContext;
  if (!ctx) return;
  
  smartGuides = [];
  
  if (!dragRect) return;
  
  // Get all other objects
  const others = [];
  for (const id of Object.keys(ctx.widgets)) {
    if (id === draggingId) continue;
    const w = ctx.widgets[id];
    others.push({ id, x: w.x, y: w.y, w: w.w, h: w.h, kind: 'widget' });
  }
  for (const id of Object.keys(ctx.notes)) {
    if (id === draggingId) continue;
    const n = ctx.notes[id];
    others.push({ id, x: n.x, y: n.y, w: n.w, h: n.h, kind: 'note' });
  }
  if (ctx.frames?.getFrames) {
    for (const frame of ctx.frames.getFrames()) {
      if (frame.id === draggingId) continue;
      others.push({ id: frame.id, x: frame.x, y: frame.y, w: frame.w, h: frame.h, kind: 'frame' });
    }
  }
  
  const dragging = {
    x: dragRect.x,
    y: dragRect.y,
    w: dragRect.w,
    h: dragRect.h,
    cx: dragRect.x + dragRect.w / 2,
    cy: dragRect.y + dragRect.h / 2,
  };
  
  // Check edges and centers
  for (const other of others) {
    const o = {
      x: other.x,
      y: other.y,
      w: other.w,
      h: other.h,
      cx: other.x + other.w / 2,
      cy: other.y + other.h / 2,
    };
    
    // Vertical guides
    checkGuide('left', dragging.x, o.x);
    checkGuide('left', dragging.x, o.cx);
    checkGuide('left', dragging.x, o.x + o.w);
    checkGuide('center-x', dragging.cx, o.x);
    checkGuide('center-x', dragging.cx, o.cx);
    checkGuide('center-x', dragging.cx, o.x + o.w);
    checkGuide('right', dragging.x + dragging.w, o.x);
    checkGuide('right', dragging.x + dragging.w, o.cx);
    checkGuide('right', dragging.x + dragging.w, o.x + o.w);
    
    // Horizontal guides
    checkGuide('top', dragging.y, o.y);
    checkGuide('top', dragging.y, o.cy);
    checkGuide('top', dragging.y, o.y + o.h);
    checkGuide('center-y', dragging.cy, o.y);
    checkGuide('center-y', dragging.cy, o.cy);
    checkGuide('center-y', dragging.cy, o.y + o.h);
    checkGuide('bottom', dragging.y + dragging.h, o.y);
    checkGuide('bottom', dragging.y + dragging.h, o.cy);
    checkGuide('bottom', dragging.y + dragging.h, o.y + o.h);
  }
  
  renderSmartGuides();
}

function checkGuide(type, dragCoord, targetCoord) {
  const diff = Math.abs(dragCoord - targetCoord);
  if (diff <= snapThreshold) {
    smartGuides.push({ type, coord: targetCoord, diff });
  }
}

function renderSmartGuides() {
  // Remove old guides
  document.querySelectorAll('.smart-guide').forEach(el => el.remove());
  
  const ctx = window.selectionContext;
  if (!ctx) return;
  
  const camera = ctx.camera;
  const worldEl = document.getElementById('world');
  if (!worldEl) return;
  
  for (const guide of smartGuides) {
    const guideEl = document.createElement('div');
    guideEl.className = 'smart-guide';
    
    if (['left', 'center-x', 'right'].includes(guide.type)) {
      // Vertical line
      const screen = camera.worldToScreen(guide.coord, 0);
      guideEl.style.left = screen.x + 'px';
      guideEl.style.top = '0';
      guideEl.style.width = '1px';
      guideEl.style.height = '100vh';
      guideEl.style.transform = 'translateX(-50%)';
    } else {
      // Horizontal line
      const screen = camera.worldToScreen(0, guide.coord);
      guideEl.style.left = '0';
      guideEl.style.top = screen.y + 'px';
      guideEl.style.width = '100vw';
      guideEl.style.height = '1px';
      guideEl.style.transform = 'translateY(-50%)';
    }
    
    worldEl.appendChild(guideEl);
  }
}

export function clearSmartGuides() {
  smartGuides = [];
  document.querySelectorAll('.smart-guide').forEach(el => el.remove());
}

// Get object by ID (widget, note, or frame)
function getObjectById(id) {
  const ctx = window.selectionContext;
  if (!ctx) return null;
  
  if (ctx.widgets[id]) return { ...ctx.widgets[id], kind: 'widget' };
  if (ctx.notes[id]) return { ...ctx.notes[id], kind: 'note' };
  if (ctx.frames?.getFrame) return ctx.frames.getFrame(id);
  return null;
}

// Apply object position (call context's applyObject)
function applyObject(id) {
  const ctx = window.selectionContext;
  if (ctx && ctx.applyObject) {
    ctx.applyObject(id);
  }
}

// Floating toolbar for multi-select
function showFloatingToolbar() {
  hideFloatingToolbar();
  
  const bounds = getSelectedBounds();
  if (!bounds) return;
  
  const ctx = window.selectionContext;
  if (!ctx) return;
  
  const camera = ctx.camera;
  const screen = camera.worldToScreen(bounds.minX, bounds.minY);
  
  const toolbar = document.createElement('div');
  toolbar.className = 'floating-toolbar';
  toolbar.id = 'floating-toolbar';
  toolbar.innerHTML = `
    <div class="toolbar-group align-group">
      <button class="toolbar-btn" data-action="align-left" title="Align Left (⌥L)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="15" y2="12"/><line x1="3" y1="18" x2="18" y2="18"/></svg>
      </button>
      <button class="toolbar-btn" data-action="align-center-h" title="Align Center Horizontal">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="6" y1="12" x2="18" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
      </button>
      <button class="toolbar-btn" data-action="align-right" title="Align Right (⌥R)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="9" y1="12" x2="21" y2="12"/><line x1="6" y1="18" x2="21" y2="18"/></svg>
      </button>
      <button class="toolbar-btn" data-action="align-top" title="Align Top (⌥T)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="6" y1="3" x2="6" y2="21"/><line x1="12" y1="8" x2="12" y2="21"/><line x1="18" y1="3" x2="18" y2="21"/></svg>
      </button>
      <button class="toolbar-btn" data-action="align-middle" title="Align Middle">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="6" y1="3" x2="6" y2="21"/><line x1="12" y1="6" x2="12" y2="18"/><line x1="18" y1="3" x2="18" y2="21"/></svg>
      </button>
      <button class="toolbar-btn" data-action="align-bottom" title="Align Bottom (⌥B)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="6" y1="3" x2="6" y2="21"/><line x1="12" y1="3" x2="12" y2="16"/><line x1="18" y1="3" x2="18" y2="21"/></svg>
      </button>
    </div>
    <div class="toolbar-divider"></div>
    <div class="toolbar-group distribute-group">
      <button class="toolbar-btn" data-action="distribute-h" title="Distribute Horizontally">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="6" width="5" height="12" rx="1"/><rect x="10" y="6" width="5" height="12" rx="1"/><rect x="17" y="6" width="5" height="12" rx="1"/></svg>
      </button>
      <button class="toolbar-btn" data-action="distribute-v" title="Distribute Vertically">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="3" width="12" height="5" rx="1"/><rect x="6" y="10" width="12" height="5" rx="1"/><rect x="6" y="17" width="12" height="5" rx="1"/></svg>
      </button>
    </div>
    <div class="toolbar-divider"></div>
    <div class="toolbar-group group-group">
      <button class="toolbar-btn" data-action="group" title="Group (⌘G)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
      </button>
      <button class="toolbar-btn" data-action="ungroup" title="Ungroup (⇧⌘G)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
      </button>
    </div>
  `;
  
  toolbar.style.left = screen.x + 'px';
  toolbar.style.top = (screen.y - 50) + 'px';
  
  document.body.appendChild(toolbar);
  
  toolbar.querySelectorAll('.toolbar-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const action = btn.dataset.action;
      handleToolbarAction(action);
    });
  });
}

function hideFloatingToolbar() {
  const toolbar = document.getElementById('floating-toolbar');
  if (toolbar) toolbar.remove();
}

function handleToolbarAction(action) {
  if (ALIGN_ACTIONS[action]) {
    if (action.includes('distribute')) {
      distributeSelection(action);
    } else {
      alignSelection(action);
    }
  } else if (action === 'group') {
    groupSelection();
  } else if (action === 'ungroup') {
    ungroupSelection();
  }
  hideFloatingToolbar();
}

// Save/load groups
function saveGroups() {
  const data = {};
  for (const [id, group] of Object.entries(groups)) {
    data[id] = {
      id: group.id,
      children: Array.from(group.children),
      bounds: group.bounds,
      createdAt: group.createdAt,
    };
  }
  localStorage.setItem('wb:v1:groups', JSON.stringify(data));
}

export function loadGroups() {
  try {
    const stored = JSON.parse(localStorage.getItem('wb:v1:groups') || '{}');
    groups = {};
    objectToGroup = {};
    for (const [id, group] of Object.entries(stored)) {
      groups[id] = {
        ...group,
        children: new Set(group.children),
      };
      for (const childId of group.children) {
        objectToGroup[childId] = id;
      }
    }
  } catch (_) {}
}

// Handle object deletion - clean up groups
export function onObjectDeleted(id) {
  const groupId = objectToGroup[id];
  if (groupId && groups[groupId]) {
    groups[groupId].children.delete(id);
    delete objectToGroup[id];
    
    // If group has 0 or 1 children, dissolve it
    if (groups[groupId].children.size <= 1) {
      for (const childId of groups[groupId].children) {
        delete objectToGroup[childId];
      }
      delete groups[groupId];
    }
    saveGroups();
  }
}

// Move group
export function moveGroup(groupId, dx, dy) {
  const group = groups[groupId];
  if (!group) return;
  
  const runId = crypto.randomUUID();
  for (const childId of group.children) {
    const obj = getObjectById(childId);
    if (obj) {
      const previous = { x: obj.x, y: obj.y };
      obj.x += dx;
      obj.y += dy;
      dispatchMove(childId, obj.kind, previous, { x: obj.x, y: obj.y }, { runId, coalesce: false });
      applyObject(childId);
    }
  }
  
  group.bounds.x += dx;
  group.bounds.y += dy;
  saveGroups();
}

// Resize group
export function resizeGroup(groupId, dw, dh, anchor = 'center') {
  const group = groups[groupId];
  if (!group) return;
  
  const runId = crypto.randomUUID();
  for (const childId of group.children) {
    const obj = getObjectById(childId);
    if (obj) {
      const previous = { x: obj.x, y: obj.y, w: obj.w, h: obj.h };
      
      // Calculate relative position within group
      const relX = (obj.x - group.bounds.x) / group.bounds.w;
      const relY = (obj.y - group.bounds.y) / group.bounds.h;
      const relW = obj.w / group.bounds.w;
      const relH = obj.h / group.bounds.h;
      
      const newBoundsW = group.bounds.w + dw;
      const newBoundsH = group.bounds.h + dh;
      
      obj.x = group.bounds.x + relX * newBoundsW;
      obj.y = group.bounds.y + relY * newBoundsH;
      obj.w = relW * newBoundsW;
      obj.h = relH * newBoundsH;
      
      dispatchMove(childId, obj.kind, { x: previous.x, y: previous.y }, { x: obj.x, y: obj.y }, { runId, coalesce: false });
      dispatchResize(childId, obj.kind, { w: previous.w, h: previous.h }, { w: obj.w, h: obj.h }, { runId, coalesce: false });
      applyObject(childId);
    }
  }
  
  group.bounds.w = Math.max(10, group.bounds.w + dw);
  group.bounds.h = Math.max(10, group.bounds.h + dh);
  saveGroups();
}

// Keyboard handlers
export function handleSelectionKeydown(e) {
  const selected = getSelection();
  
  // Delete
  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (selected.length > 0) {
      e.preventDefault();
      deleteSelection();
    }
  }
  
  // Group/ungroup
  if (e.metaKey && e.key === 'g') {
    e.preventDefault();
    if (e.shiftKey) {
      ungroupSelection();
    } else {
      groupSelection();
    }
  }
  
  // Select all
  if (e.metaKey && e.key === 'a' && !e.target.matches('input, textarea')) {
    e.preventDefault();
    selectAll();
  }
  
  // Alignment shortcuts (with Option)
  if (e.altKey) {
    const alignMap = {
      'l': 'align-left',
      'r': 'align-right',
      't': 'align-top',
      'b': 'align-bottom',
    };
    if (alignMap[e.key]) {
      e.preventDefault();
      alignSelection(alignMap[e.key]);
    }
  }
}

function deleteSelection() {
  const selected = getSelection();
  const ctx = window.selectionContext;
  if (!ctx) return;
  
  const runId = crypto.randomUUID();
  
  for (const id of selected) {
    if (ctx.widgets[id]) {
      // Use existing deleteWidget
      if (ctx.deleteWidget) ctx.deleteWidget(id);
    } else if (ctx.notes[id]) {
      if (ctx.deleteNote) ctx.deleteNote(id);
    } else if (ctx.frames?.deleteFrame) {
      ctx.frames.deleteFrame(id);
    }
  }
  
  clearSelection();
}

// Export for global access
export { selection, groups, objectToGroup };