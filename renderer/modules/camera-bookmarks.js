// renderer/modules/camera-bookmarks.js
// Camera bookmarks - save and jump to camera positions

import { dispatch, ActionType, dispatchCameraBookmark } from './actions.js';

const BOOKMARKS_KEY = 'wb:v1:bookmarks';

let bookmarks = []; // Array of { id, name, x, y, scale, order }
let bookmarkOrder = [];

export function initCameraBookmarks() {
  // Bookmarks are per-board, loaded when board switches
  try {
    const stored = localStorage.getItem(BOOKMARKS_KEY);
    if (stored) {
      const data = JSON.parse(stored);
      bookmarks = data.bookmarks || [];
      bookmarkOrder = data.order || [];
    }
  } catch (_) {}
}

export function saveBookmarks() {
  localStorage.setItem(BOOKMARKS_KEY, JSON.stringify({ bookmarks, order: bookmarkOrder }));
}

export function getBookmarks() {
  return bookmarkOrder.map(id => bookmarks.find(b => b.id === id)).filter(Boolean);
}

export function setBookmarks(newBookmarks) {
  bookmarks = newBookmarks || [];
  bookmarkOrder = bookmarks.map(b => b.id);
  saveBookmarks();
}

// Save current camera as bookmark
export function saveCameraBookmark(name = null, camera = null) {
  const ctx = window.boardContext;
  if (!ctx || !ctx.camera) return null;
  
  const cam = camera || ctx.camera.getState?.() || ctx.camera;
  if (!cam) return null;
  
  const id = 'bm-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  const view = ctx.view || {};
  // Store the world point at the centre of the screen. That survives window
  // resizes, unlike a raw camera offset.
  const center = cam.screenToWorld
    ? cam.screenToWorld(view.w / 2, view.h / 2)
    : { x: (view.w / 2 - cam.x) / cam.scale, y: (view.h / 2 - cam.y) / cam.scale };
  const cx = center.x;
  const cy = center.y;
  
  const bookmark = {
    id,
    name: name || `View ${bookmarks.length + 1}`,
    x: cx,
    y: cy,
    scale: cam.scale,
    version: 2,
    order: bookmarks.length,
    createdAt: Date.now(),
  };
  
  bookmarks.push(bookmark);
  bookmarkOrder.push(id);
  saveBookmarks();
  
  dispatchCameraBookmark('add', { ...bookmark });
  
  // Show toast
  showToast(`Saved ${bookmark.name} · press ${bookmarks.length} to jump back`);
  
  return bookmark;
}

// Jump to bookmark with spring animation
export function gotoBookmark(bookmarkId, animate = true) {
  const bookmark = bookmarks.find(b => b.id === bookmarkId);
  if (!bookmark) return false;
  
  const ctx = window.boardContext;
  if (!ctx || !ctx.camera) return false;
  
  if (bookmark.version === 2 && ctx.camera.flyTo) {
    if (animate) ctx.camera.flyTo(bookmark.x, bookmark.y, bookmark.scale);
    else ctx.camera.centerOn(bookmark.x, bookmark.y, bookmark.scale);
  } else if (animate && ctx.camera.flyTo && bookmark.center) {
    ctx.camera.flyTo(bookmark.center.x, bookmark.center.y, bookmark.scale);
  } else if (ctx.camera.setState) {
    // Legacy bookmarks stored camera offsets.
    ctx.camera.setState({ x: bookmark.x, y: bookmark.y, scale: bookmark.scale });
  } else if (ctx.camera.centerOn) {
    ctx.camera.centerOn(bookmark.x, bookmark.y, bookmark.scale);
  }
  
  dispatchCameraBookmark('goto', { ...bookmark });
  
  return true;
}

// Jump to bookmark by number (1-9)
export function gotoBookmarkByNumber(n) {
  const bookmark = getBookmarks()[n - 1];
  if (bookmark) {
    gotoBookmark(bookmark.id);
    showToast(`Jumped to ${bookmark.name}`);
    return true;
  }
  return false;
}

// Rename bookmark
export function renameBookmark(bookmarkId, name) {
  const bookmark = bookmarks.find(b => b.id === bookmarkId);
  if (!bookmark) return false;
  
  const previous = bookmark.name;
  bookmark.name = name.trim().slice(0, 50);
  saveBookmarks();
  
  dispatchCameraBookmark('update', { ...bookmark, previous });
  
  return true;
}

// Delete bookmark
export function deleteBookmark(bookmarkId) {
  const idx = bookmarks.findIndex(b => b.id === bookmarkId);
  if (idx < 0) return false;
  
  const bookmark = bookmarks[idx];
  bookmarks.splice(idx, 1);
  bookmarkOrder = bookmarkOrder.filter(id => id !== bookmarkId);
  saveBookmarks();
  
  dispatchCameraBookmark('remove', { ...bookmark });
  
  return true;
}

// Reorder bookmarks
export function reorderBookmarks(fromIndex, toIndex) {
  if (fromIndex < 0 || fromIndex >= bookmarkOrder.length) return;
  if (toIndex < 0 || toIndex >= bookmarkOrder.length) return;
  
  const [removed] = bookmarkOrder.splice(fromIndex, 1);
  bookmarkOrder.splice(toIndex, 0, removed);
  
  // Update order property
  bookmarkOrder.forEach((id, i) => {
    const bm = bookmarks.find(b => b.id === id);
    if (bm) bm.order = i;
  });
  
  saveBookmarks();
}

// Update bookmark to current camera
export function updateBookmark(bookmarkId) {
  const bookmark = bookmarks.find(b => b.id === bookmarkId);
  if (!bookmark) return false;
  
  const ctx = window.boardContext;
  if (!ctx || !ctx.camera) return false;
  
  const cam = ctx.camera.getState?.() || ctx.camera;
  if (!cam) return false;
  
  const view = ctx.view || {};
  const center = cam.screenToWorld
    ? cam.screenToWorld(view.w / 2, view.h / 2)
    : { x: (view.w / 2 - cam.x) / cam.scale, y: (view.h / 2 - cam.y) / cam.scale };
  const previous = { x: bookmark.x, y: bookmark.y, scale: bookmark.scale };
  bookmark.x = center.x;
  bookmark.y = center.y;
  bookmark.scale = cam.scale;
  bookmark.version = 2;
  saveBookmarks();
  
  dispatchCameraBookmark('update', { ...bookmark, previous });
  
  showToast(`Updated bookmark: ${bookmark.name}`);
  
  return true;
}

// MCP tool handlers
export const bookmarkMcpTools = {
  camera_bookmarks_list: async () => {
    return { bookmarks: getBookmarks() };
  },
  
  camera_goto: async (params) => {
    const { bookmarkId, index } = params;
    if (bookmarkId) {
      return { success: gotoBookmark(bookmarkId) };
    } else if (typeof index === 'number') {
      return { success: gotoBookmarkByNumber(index + 1) };
    }
    return { success: false };
  },
  
  camera_bookmark_save: async (params) => {
    const { name } = params;
    const bookmark = saveCameraBookmark(name);
    return { success: !!bookmark, bookmark };
  },
  
  camera_bookmark_delete: async (params) => {
    const { bookmarkId } = params;
    return { success: deleteBookmark(bookmarkId) };
  },
  
  camera_bookmark_rename: async (params) => {
    const { bookmarkId, name } = params;
    return { success: renameBookmark(bookmarkId, name) };
  },
};

// Toast helper
function showToast(message) {
  if (window.orbToast) {
    window.orbToast(message);
  } else {
    console.log('[Bookmark]', message);
  }
}

// Keyboard handler for number keys 1-9
export function handleBookmarkKeydown(e) {
  // Only trigger when not typing in an input
  if (e.target.matches('input, textarea, [contenteditable]')) return;
  
  if (e.key >= '1' && e.key <= '9' && !e.metaKey && !e.ctrlKey && !e.altKey) {
    const n = parseInt(e.key, 10);
    if (gotoBookmarkByNumber(n)) {
      e.preventDefault();
      showToast(`Jumped to bookmark ${n}`);
    }
  }
  
  // ⌘⇧B to save bookmark
  if (e.metaKey && e.shiftKey && e.key === 'B') {
    e.preventDefault();
    const name = prompt('Bookmark name:');
    saveCameraBookmark(name);
  }
}