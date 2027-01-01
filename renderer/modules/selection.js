// renderer/modules/selection.js
// Multi-select, group, align/distribute, marquee and smart guides.
//
// The board's live geometry lives in the classic script (`window.AKRA.state`),
// so this module never keeps its own copy of object coordinates. It reads and
// writes through the context passed to initSelection(), which keeps undo,
// persistence and rendering in one place.

import { dispatch, ActionType } from './actions.js';

const GROUPS_KEY = 'wb:v1:groups';

let selection = new Set(); // ids of selected widgets / notes / frames
let groups = {}; // groupId -> { id, children: [ids] }
let objectToGroup = {}; // objectId -> groupId
let smartGuides = [];
let snapThreshold = 8; // screen pixels
let marqueeEl = null;
let marqueeStart = null;
let marqueeAdd = false;
let ctx = null;

export function initSelection(context) {
  ctx = context || {};
  window.selectionContext = ctx;
}

export function loadGroups() {
  try {
    const stored = JSON.parse(localStorage.getItem(GROUPS_KEY) || 'null');
    if (stored && stored.groups && stored.objectToGroup) {
      groups = stored.groups;
      objectToGroup = stored.objectToGroup;
    }
  } catch (_) {
    groups = {};
    objectToGroup = {};
  }
}

function saveGroups() {
  try {
    localStorage.setItem(GROUPS_KEY, JSON.stringify({ groups, objectToGroup }));
  } catch (_) {}
}

function objectEl(id) {
  return document.getElementById(id);
}

function geometry(id) {
  if (!ctx) return null;
  const s = ctx.state && ctx.state[id];
  if (s && Number.isFinite(s.x)) return { id, kind: ctx.notes && ctx.notes[id] ? 'note' : 'widget', x: s.x, y: s.y, w: s.w, h: s.h };
  const frame = ctx.frames && ctx.frames.getFrame ? ctx.frames.getFrame(id) : null;
  if (frame) return { id, kind: 'frame', x: frame.x, y: frame.y, w: frame.w, h: frame.h };
  return null;
}

export function getObjectById(id) {
  return geometry(id);
}

export function getSelection() {
  return Array.from(selection);
}

export function getSelectedObjects() {
  return getSelection().map(geometry).filter(Boolean);
}

function syncEls() {
  if (!ctx) return;
  const els = ctx.objectEls || Array.from(document.querySelectorAll('#world > .obj'));
  els.forEach((el) => {
    const id = el.dataset && el.dataset.id;
    if (!id) return;
    el.classList.toggle('selected', selection.has(id));
  });
  // Frames are not part of objectEls.
  document.querySelectorAll('#world > .frame').forEach((el) => {
    el.classList.toggle('selected', selection.has(el.dataset.id));
  });
}

function updateSelectionUI(id, on) {
  const el = objectEl(id);
  if (el) el.classList.toggle('selected', !!on);
}

function updateSelectionUI_() {
  syncEls();
  renderGroupOutlines();
  refreshFloatingToolbar();
}

export function selectObject(id, add = false) {
  if (!id) return;
  const groupId = objectToGroup[id];
  const ids = groupId && groups[groupId] ? groups[groupId].children : [id];
  if (!add) clearSelection(false);
  ids.forEach((child) => selection.add(child));
  updateSelectionUI_();
}

export function toggleSelection(id) {
  const groupId = objectToGroup[id];
  const ids = groupId && groups[groupId] ? groups[groupId].children : [id];
  const allSelected = ids.every((child) => selection.has(child));
  ids.forEach((child) => {
    if (allSelected) selection.delete(child);
    else selection.add(child);
  });
  updateSelectionUI_();
}

export function clearSelection(render = true) {
  selection.clear();
  if (render) updateSelectionUI_();
}

export function selectAll() {
  if (!ctx) return;
  selection.clear();
  Object.keys(ctx.state || {}).forEach((id) => selection.add(id));
  Object.values(ctx.frames && ctx.frames.getFrames ? ctx.frames.getFrames() : {}).forEach((frame) => {
    if (frame && frame.id) selection.add(frame.id);
  });
  updateSelectionUI_();
}

export function isGroupSelected() {
  return getSelection().some((id) => !!objectToGroup[id]);
}

/* ------------------------------------------------------------------ */
/* Groups                                                              */
/* ------------------------------------------------------------------ */

function groupBounds(group) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  group.children.forEach((id) => {
    const g = geometry(id);
    if (!g) return;
    minX = Math.min(minX, g.x);
    minY = Math.min(minY, g.y);
    maxX = Math.max(maxX, g.x + g.w);
    maxY = Math.max(maxY, g.y + g.h);
  });
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

function renderGroupOutlines() {
  const world = (ctx && ctx.world) || document.getElementById('world');
  if (!world) return;
  world.querySelectorAll('.group-outline').forEach((el) => el.remove());
  Object.values(groups).forEach((group) => {
    const b = groupBounds(group);
    if (!b) return;
    const el = document.createElement('div');
    el.className = 'group-outline';
    el.dataset.group = group.id;
    el.style.left = (b.x - 10) + 'px';
    el.style.top = (b.y - 10) + 'px';
    el.style.width = (b.w + 20) + 'px';
    el.style.height = (b.h + 20) + 'px';
    world.appendChild(el);
  });
}

export function groupSelection() {
  const selected = getSelection().filter((id) => geometry(id));
  if (selected.length < 2) return null;
  const groupId = 'group-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  groups[groupId] = { id: groupId, children: selected.slice() };
  selected.forEach((id) => { objectToGroup[id] = groupId; });
  saveGroups();
  dispatch({
    type: ActionType.GROUP,
    payload: { groupId, children: selected.slice() },
    source: 'user',
    description: 'Group objects',
  });
  // Keep the children selected so the floating toolbar and drag multi-move work.
  updateSelectionUI_();
  return groupId;
}

export function ungroupSelection() {
  const ids = getSelection();
  const groupIds = new Set(ids.map((id) => objectToGroup[id]).filter(Boolean));
  if (!groupIds.size) return null;
  let last = null;
  groupIds.forEach((groupId) => {
    const group = groups[groupId];
    if (!group) return;
    group.children.forEach((child) => { delete objectToGroup[child]; });
    delete groups[groupId];
    last = groupId;
    dispatch({
      type: ActionType.UNGROUP,
      payload: { groupId, children: group.children.slice() },
      source: 'user',
      description: 'Ungroup objects',
    });
  });
  saveGroups();
  updateSelectionUI_();
  return last;
}

export function moveGroup(groupId, dx, dy, options = {}) {
  const group = groups[groupId];
  if (!group) return;
  group.children.forEach((id) => {
    const g = geometry(id);
    if (!g) return;
    const previous = { x: g.x, y: g.y };
    const current = { x: g.x + dx, y: g.y + dy };
    if (ctx.state && ctx.state[id]) {
      ctx.state[id].x = current.x;
      ctx.state[id].y = current.y;
      ctx.applyObject && ctx.applyObject(id);
    } else if (g.kind === 'frame' && ctx.frames && ctx.frames.moveFrame) {
      ctx.frames.moveFrame(id, dx, dy);
      return;
    }
    dispatch({
      type: ActionType.MOVE,
      payload: { id, kind: g.kind, previous, current },
      source: options.source || 'user',
      runId: options.runId,
      description: 'Move group',
    });
  });
}

export function resizeGroup(groupId, scaleX, scaleY) {
  const group = groups[groupId];
  if (!group) return;
  const b = groupBounds(group);
  if (!b) return;
  group.children.forEach((id) => {
    const g = geometry(id);
    if (!g || !ctx.state || !ctx.state[id]) return;
    const previous = { w: g.w, h: g.h };
    const current = { w: Math.max(40, g.w * scaleX), h: Math.max(40, g.h * scaleY) };
    ctx.state[id].w = current.w;
    ctx.state[id].h = current.h;
    ctx.applyObject && ctx.applyObject(id);
    dispatch({
      type: ActionType.RESIZE,
      payload: { id, kind: g.kind, previous, current },
      source: 'user',
      description: 'Resize group',
    });
  });
}

/* ------------------------------------------------------------------ */
/* Align & distribute                                                  */
/* ------------------------------------------------------------------ */

function selectedBounds() {
  const objects = getSelectedObjects();
  if (!objects.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  objects.forEach((o) => {
    minX = Math.min(minX, o.x);
    minY = Math.min(minY, o.y);
    maxX = Math.max(maxX, o.x + o.w);
    maxY = Math.max(maxY, o.y + o.h);
  });
  return { minX, minY, maxX, maxY, objects };
}

function setObjectPosition(id, x, y) {
  if (ctx.state && ctx.state[id]) {
    const previous = { x: ctx.state[id].x, y: ctx.state[id].y };
    ctx.state[id].x = x;
    ctx.state[id].y = y;
    ctx.applyObject && ctx.applyObject(id);
    return previous;
  }
  const frame = ctx.frames && ctx.frames.getFrame ? ctx.frames.getFrame(id) : null;
  if (frame) {
    const previous = { x: frame.x, y: frame.y };
    if (ctx.frames.updateFrame) ctx.frames.updateFrame(id, { x, y });
    return previous;
  }
  return null;
}

export function alignSelection(action) {
  const bounds = selectedBounds();
  if (!bounds) return;
  const runId = 'align-' + Date.now().toString(36);
  bounds.objects.forEach((obj) => {
    let x = obj.x;
    let y = obj.y;
    switch (action) {
      case 'align-left': x = bounds.minX; break;
      case 'align-center-h': x = (bounds.minX + bounds.maxX) / 2 - obj.w / 2; break;
      case 'align-right': x = bounds.maxX - obj.w; break;
      case 'align-top': y = bounds.minY; break;
      case 'align-middle': y = (bounds.minY + bounds.maxY) / 2 - obj.h / 2; break;
      case 'align-bottom': y = bounds.maxY - obj.h; break;
      default: return;
    }
    if (x === obj.x && y === obj.y) return;
    const previous = setObjectPosition(obj.id, x, y);
    if (!previous) return;
    dispatch({
      type: ActionType.MOVE,
      payload: { id: obj.id, kind: obj.kind, previous, current: { x, y } },
      source: 'user',
      runId,
      description: 'Align objects',
    });
  });
  clearSmartGuides();
  updateSelectionUI_();
}

export function distributeSelection(action) {
  const bounds = selectedBounds();
  if (!bounds || bounds.objects.length < 3) return;
  const axis = action === 'distribute-v' ? 'y' : 'x';
  const sizeKey = axis === 'x' ? 'w' : 'h';
  const sorted = [...bounds.objects].sort((a, b) => a[axis] - b[axis]);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const start = first[axis];
  const end = last[axis] + last[sizeKey];
  const totalSize = sorted.reduce((sum, o) => sum + o[sizeKey], 0);
  const gap = (end - start - totalSize) / (sorted.length - 1);
  const runId = 'distribute-' + Date.now().toString(36);
  let cursor = start;
  sorted.forEach((obj, index) => {
    if (index === 0) { cursor += obj[sizeKey] + gap; return; }
    if (index === sorted.length - 1) return;
    const x = axis === 'x' ? cursor : obj.x;
    const y = axis === 'y' ? cursor : obj.y;
    if (x !== obj.x || y !== obj.y) {
      const previous = setObjectPosition(obj.id, x, y);
      if (previous) {
        dispatch({
          type: ActionType.MOVE,
          payload: { id: obj.id, kind: obj.kind, previous, current: { x, y } },
          source: 'user',
          runId,
          description: 'Distribute objects',
        });
      }
    }
    cursor += obj[sizeKey] + gap;
  });
  clearSmartGuides();
  updateSelectionUI_();
}

/* ------------------------------------------------------------------ */
/* Smart guides                                                        */
/* ------------------------------------------------------------------ */

export function updateSmartGuides(draggingId, dragRect) {
  clearSmartGuides();
  if (!ctx || !dragRect) return { dx: 0, dy: 0 };
  const scale = (ctx.camera && ctx.camera.scale) || 1;
  const threshold = snapThreshold / scale;
  const others = Object.keys(ctx.state || {})
    .filter((id) => id !== draggingId && !selection.has(id))
    .map(geometry)
    .filter(Boolean);
  if (!others.length) return { dx: 0, dy: 0 };

  const drag = {
    left: dragRect.x,
    right: dragRect.x + dragRect.w,
    top: dragRect.y,
    bottom: dragRect.y + dragRect.h,
    cx: dragRect.x + dragRect.w / 2,
    cy: dragRect.y + dragRect.h / 2,
  };
  let bestX = null;
  let bestY = null;
  const candidatesX = [
    ['left', drag.left],
    ['center-x', drag.cx],
    ['right', drag.right],
  ];
  const candidatesY = [
    ['top', drag.top],
    ['center-y', drag.cy],
    ['bottom', drag.bottom],
  ];

  others.forEach((other) => {
    const targetsX = [other.x, other.x + other.w / 2, other.x + other.w];
    const targetsY = [other.y, other.y + other.h / 2, other.y + other.h];
    candidatesX.forEach(([type, value]) => {
      targetsX.forEach((target) => {
        const diff = Math.abs(value - target);
        if (diff <= threshold && (!bestX || diff < bestX.diff)) bestX = { type, coord: target, diff };
      });
    });
    candidatesY.forEach(([type, value]) => {
      targetsY.forEach((target) => {
        const diff = Math.abs(value - target);
        if (diff <= threshold && (!bestY || diff < bestY.diff)) bestY = { type, coord: target, diff };
      });
    });
  });

  const world = (ctx.world) || document.getElementById('world');
  if (world) {
    if (bestX) world.appendChild(makeGuide(bestX.type, bestX.coord, 'vertical', scale));
    if (bestY) world.appendChild(makeGuide(bestY.type, bestY.coord, 'horizontal', scale));
  }
  smartGuides = [bestX, bestY].filter(Boolean);

  let dx = 0;
  let dy = 0;
  if (bestX) {
    if (bestX.type === 'left') dx = bestX.coord - drag.left;
    else if (bestX.type === 'center-x') dx = bestX.coord - drag.cx;
    else dx = bestX.coord - drag.right;
  }
  if (bestY) {
    if (bestY.type === 'top') dy = bestY.coord - drag.top;
    else if (bestY.type === 'center-y') dy = bestY.coord - drag.cy;
    else dy = bestY.coord - drag.bottom;
  }
  return { dx, dy };
}

function makeGuide(type, coord, orientation, scale) {
  const el = document.createElement('div');
  el.className = 'smart-guide ' + orientation;
  const thickness = Math.max(1 / scale, 0.5);
  if (orientation === 'vertical') {
    el.style.left = coord + 'px';
    el.style.top = '-100000px';
    el.style.width = thickness + 'px';
    el.style.height = '200000px';
    el.style.background = '#ec4899';
  } else {
    el.style.top = coord + 'px';
    el.style.left = '-100000px';
    el.style.height = thickness + 'px';
    el.style.width = '200000px';
    el.style.background = '#ec4899';
  }
  el.dataset.guide = type;
  return el;
}

export function clearSmartGuides() {
  smartGuides = [];
  document.querySelectorAll('.smart-guide').forEach((el) => el.remove());
}

/* ------------------------------------------------------------------ */
/* Marquee                                                             */
/* ------------------------------------------------------------------ */

export function startMarquee(clientX, clientY, additive = false) {
  if (marqueeEl) return;
  marqueeAdd = additive;
  marqueeStart = { x: clientX, y: clientY };
  marqueeEl = document.createElement('div');
  marqueeEl.className = 'marquee-selection';
  marqueeEl.style.left = clientX + 'px';
  marqueeEl.style.top = clientY + 'px';
  marqueeEl.style.width = '0px';
  marqueeEl.style.height = '0px';
  document.body.appendChild(marqueeEl);
  window.addEventListener('pointermove', onMarqueeMove);
  window.addEventListener('pointerup', onMarqueeEnd);
}

function onMarqueeMove(e) {
  if (!marqueeEl || !marqueeStart) return;
  const x = Math.min(e.clientX, marqueeStart.x);
  const y = Math.min(e.clientY, marqueeStart.y);
  const w = Math.abs(e.clientX - marqueeStart.x);
  const h = Math.abs(e.clientY - marqueeStart.y);
  marqueeEl.style.left = x + 'px';
  marqueeEl.style.top = y + 'px';
  marqueeEl.style.width = w + 'px';
  marqueeEl.style.height = h + 'px';
}

function onMarqueeEnd() {
  window.removeEventListener('pointermove', onMarqueeMove);
  window.removeEventListener('pointerup', onMarqueeEnd);
  if (!marqueeEl) return;
  const rect = marqueeEl.getBoundingClientRect();
  marqueeEl.remove();
  marqueeEl = null;
  if (!marqueeAdd) clearSelection(false);
  const els = Array.from(document.querySelectorAll('#world > .obj, #world > .frame'));
  els.forEach((el) => {
    const id = el.dataset.id;
    if (!id) return;
    const r = el.getBoundingClientRect();
    const intersects = r.left < rect.right && r.right > rect.left && r.top < rect.bottom && r.bottom > rect.top;
    if (intersects) selection.add(objectToGroup[id] && groups[objectToGroup[id]] ? id : id);
  });
  updateSelectionUI_();
  marqueeStart = null;
}

/* ------------------------------------------------------------------ */
/* Floating toolbar                                                    */
/* ------------------------------------------------------------------ */

const TOOLBAR_ACTIONS = [
  ['align-left', 'Align left', '<path d="M4 3v18"/><rect x="7" y="6" width="12" height="4"/><rect x="7" y="14" width="8" height="4"/>'],
  ['align-center-h', 'Align horizontal centers', '<path d="M12 3v18"/><rect x="4" y="6" width="16" height="4"/><rect x="7" y="14" width="10" height="4"/>'],
  ['align-right', 'Align right', '<path d="M20 3v18"/><rect x="5" y="6" width="12" height="4"/><rect x="9" y="14" width="8" height="4"/>'],
  ['align-top', 'Align top', '<path d="M3 4h18"/><rect x="6" y="7" width="4" height="12"/><rect x="14" y="7" width="4" height="8"/>'],
  ['align-middle', 'Align vertical middles', '<path d="M3 12h18"/><rect x="6" y="4" width="4" height="16"/><rect x="14" y="7" width="4" height="10"/>'],
  ['align-bottom', 'Align bottom', '<path d="M3 20h18"/><rect x="6" y="5" width="4" height="12"/><rect x="14" y="9" width="4" height="8"/>'],
  ['distribute-h', 'Distribute horizontally', '<path d="M4 3v18"/><path d="M20 3v18"/><rect x="10" y="5" width="4" height="14"/>'],
  ['distribute-v', 'Distribute vertically', '<path d="M3 4h18"/><path d="M3 20h18"/><rect x="5" y="10" width="14" height="4"/>'],
];

let toolbarEl = null;

function refreshFloatingToolbar() {
  if (selection.size < 2) {
    if (toolbarEl) toolbarEl.remove();
    toolbarEl = null;
    return;
  }
  if (!toolbarEl) {
    toolbarEl = document.createElement('div');
    toolbarEl.className = 'floating-toolbar';
    toolbarEl.setAttribute('role', 'toolbar');
    toolbarEl.setAttribute('aria-label', 'Selection actions');
    TOOLBAR_ACTIONS.forEach(([action, label, svg]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toolbar-btn';
      btn.dataset.action = action;
      btn.title = label;
      btn.setAttribute('aria-label', label);
      btn.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' + svg + '</svg>';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (action.startsWith('align')) alignSelection(action);
        else distributeSelection(action);
      });
      toolbarEl.appendChild(btn);
    });
    const split = document.createElement('div');
    split.className = 'toolbar-divider';
    toolbarEl.appendChild(split);
    const group = document.createElement('button');
    group.type = 'button';
    group.className = 'toolbar-btn';
    group.title = 'Group (⌘G)';
    group.setAttribute('aria-label', 'Group selection');
    group.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="8" height="8"/><rect x="13" y="13" width="8" height="8"/></svg>';
    group.addEventListener('click', (e) => { e.stopPropagation(); groupSelection(); });
    toolbarEl.appendChild(group);
    const ungroup = document.createElement('button');
    ungroup.type = 'button';
    ungroup.className = 'toolbar-btn';
    ungroup.title = 'Ungroup (⇧⌘G)';
    ungroup.setAttribute('aria-label', 'Ungroup selection');
    ungroup.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="8" height="8"/><rect x="13" y="13" width="8" height="8"/><path d="M13 7h8M7 13v8"/></svg>';
    ungroup.addEventListener('click', (e) => { e.stopPropagation(); ungroupSelection(); });
    toolbarEl.appendChild(ungroup);
    document.body.appendChild(toolbarEl);
    // Force reflow then show
    requestAnimationFrame(() => toolbarEl.classList.add('is-visible'));
  }
  // Position above the selection bounds in screen space.
  const bounds = selectedBounds();
  if (!bounds) return;
  const scale = (ctx && ctx.camera && ctx.camera.scale) || 1;
  const offsetX = (ctx && ctx.camera && ctx.camera.x) || 0;
  const offsetY = (ctx && ctx.camera && ctx.camera.y) || 0;
  const left = bounds.minX * scale + offsetX;
  const top = bounds.minY * scale + offsetY;
  toolbarEl.style.left = Math.max(90, left + (bounds.maxX - bounds.minX) * scale / 2) + 'px';
  toolbarEl.style.top = Math.max(8, top - 48) + 'px';
}

function hideFloatingToolbar() {
  if (toolbarEl) {
    toolbarEl.classList.remove('is-visible');
    toolbarEl.classList.add('is-closing');
    const closeMs = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue('--p2-close-dur')
    ) || 150;
    setTimeout(() => {
      toolbarEl.remove();
      toolbarEl = null;
    }, closeMs);
  } else {
    toolbarEl = null;
  }
}

// Keep the toolbar anchored while the camera moves.
window.addEventListener('akra:camera-changed', () => refreshFloatingToolbar());

/* ------------------------------------------------------------------ */
/* Keyboard deletion / nudging                                         */
/* ------------------------------------------------------------------ */

export function handleSelectionKeydown(e) {
  const ids = getSelection();
  if (!ids.length) return false;
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return false;

  if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    ids.forEach((id) => {
      if (ctx.frames && ctx.frames.getFrame && ctx.frames.getFrame(id)) ctx.frames.deleteFrame(id);
      else if (ctx.notes && ctx.notes[id]) ctx.deleteNote && ctx.deleteNote(id);
      else if (ctx.deleteWidget) ctx.deleteWidget(id);
    });
    clearSelection();
    return true;
  }

  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault();
    const step = e.shiftKey ? 1 : (e.altKey ? 40 : 8);
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    const runId = 'nudge-' + Date.now().toString(36);
    ids.forEach((id) => {
      const g = geometry(id);
      if (!g || !ctx.state || !ctx.state[id]) return;
      const previous = { x: g.x, y: g.y };
      const current = { x: g.x + dx, y: g.y + dy };
      ctx.state[id].x = current.x;
      ctx.state[id].y = current.y;
      ctx.applyObject && ctx.applyObject(id);
      dispatch({
        type: ActionType.MOVE,
        payload: { id, kind: g.kind, previous, current },
        source: 'user',
        runId,
        description: 'Nudge objects',
      });
    });
    refreshFloatingToolbar();
    return true;
  }
  return false;
}

export function onObjectDeleted(id) {
  selection.delete(id);
  const groupId = objectToGroup[id];
  if (groupId && groups[groupId]) {
    groups[groupId].children = groups[groupId].children.filter((child) => child !== id);
    if (groups[groupId].children.length < 2) {
      groups[groupId].children.forEach((child) => { delete objectToGroup[child]; });
      delete groups[groupId];
    }
    saveGroups();
  }
  delete objectToGroup[id];
  updateSelectionUI_();
}

// Apply a group/ungroup history entry (or its inverse) without re-dispatching.
export function applyHistory(action) {
  if (!action || !action.payload) return;
  const { type, payload } = action;
  const children = payload.children || [];
  if (type === 'group') {
    groups[payload.groupId] = { id: payload.groupId, children: children.slice() };
    children.forEach((id) => { objectToGroup[id] = payload.groupId; });
  } else if (type === 'ungroup') {
    delete groups[payload.groupId];
    children.forEach((id) => { delete objectToGroup[id]; });
  }
  saveGroups();
  updateSelectionUI_();
}

export { selection, groups, objectToGroup };
