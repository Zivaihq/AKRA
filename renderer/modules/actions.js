// renderer/modules/actions.js
// Action system with undo/redo - all board mutations go through board.dispatch(action)

// Maximum undo stack size per board
const MAX_UNDO_STACK = 200;

// Action types
export const ActionType = {
  // Object mutations
  MOVE: 'move',
  RESIZE: 'resize',
  CREATE: 'create',
  DELETE: 'delete',
  RENAME: 'rename',
  RESTORE: 'restore',
  Z_ORDER: 'z-order',
  LOCK: 'lock',
  GROUP: 'group',
  UNGROUP: 'ungroup',
  FRAME_CHANGE: 'frame-change',
  
  // Notes
  NOTE_EDIT: 'note-edit',
  NOTE_COLOR: 'note-color',
  
  // Drawing
  DRAW_STROKE: 'draw-stroke',
  DRAW_SHAPE: 'draw-shape',
  DRAW_TEXT: 'draw-text',
  DRAW_ERASE: 'draw-erase',
  DRAW_SELECT: 'draw-select',
  DRAW_MOVE: 'draw-move',
  
  // Frames
  FRAME_CREATE: 'frame-create',
  FRAME_UPDATE: 'frame-update',
  FRAME_DELETE: 'frame-delete',
  FRAME_COLLAPSE: 'frame-collapse',
  
  // Boards
  BOARD_CREATE: 'board-create',
  BOARD_DELETE: 'board-delete',
  BOARD_RENAME: 'board-rename',
  BOARD_DUPLICATE: 'board-duplicate',
  BOARD_REORDER: 'board-reorder',
  BOARD_SWITCH: 'board-switch',
  
  // Camera
  CAMERA_BOOKMARK: 'camera-bookmark',
  CAMERA_GOTO: 'camera-goto',
  
  // Widgets
  WIDGET_UPDATE: 'widget-update',
  WIDGET_REFRESH: 'widget-refresh',
  
  // Settings
  THEME_TOGGLE: 'theme-toggle',
  VIEW_LOCK: 'view-lock',
  
  // Agent
  AGENT_ACTION: 'agent-action',
};

// Coalescing window for rapid actions (drag, typing) in ms
const COALESCE_WINDOW = 150;

class ActionStack {
  constructor() {
    this.undoStack = [];
    this.redoStack = [];
    this.coalesceTimer = null;
    this.pendingCoalesce = null;
    this.pendingCoalesces = new Map();
    this.listeners = new Set();
  }

  // Subscribe to stack changes
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    this.listeners.forEach(l => l(this.getState()));
  }

  getState() {
    return {
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      undoCount: this.undoStack.length,
      redoCount: this.redoStack.length,
      lastUndo: this.undoStack[this.undoStack.length - 1] || null,
      lastRedo: this.redoStack[this.redoStack.length - 1] || null,
    };
  }

  // Create an inverse action for undo
  createInverse(action) {
    const { type, payload, source, runId } = action;
    let inverseType = type;
    let inversePayload = { ...payload };

    switch (type) {
      case ActionType.MOVE:
        inversePayload = { ...payload, previous: payload.current, current: payload.previous };
        break;
      case ActionType.RESIZE:
        inversePayload = { ...payload, previous: payload.current, current: payload.previous };
        break;
      case ActionType.CREATE:
        inverseType = ActionType.DELETE;
        inversePayload = { id: payload.id, kind: payload.kind, data: payload.data };
        break;
      case ActionType.DELETE:
        inverseType = ActionType.CREATE;
        inversePayload = { id: payload.id, kind: payload.kind, data: payload.data, ...payload.previousState };
        break;
      case ActionType.RENAME:
        inversePayload = { ...payload, previous: payload.current, current: payload.previous };
        break;
      case ActionType.RESTORE:
        inverseType = ActionType.DELETE;
        inversePayload = { id: payload.id, kind: payload.kind };
        break;
      case ActionType.Z_ORDER:
        inversePayload = { ...payload, previous: payload.current, current: payload.previous };
        break;
      case ActionType.LOCK:
        inversePayload = { ...payload, locked: !payload.locked };
        break;
      case ActionType.GROUP:
        inverseType = ActionType.UNGROUP;
        inversePayload = { groupId: payload.groupId, children: payload.children };
        break;
      case ActionType.UNGROUP:
        inverseType = ActionType.GROUP;
        inversePayload = { groupId: payload.groupId, children: payload.children };
        break;
      case ActionType.FRAME_CHANGE:
        inversePayload = { ...payload, previous: payload.current, current: payload.previous };
        break;
      case ActionType.NOTE_EDIT:
        inversePayload = { ...payload, previous: payload.current, current: payload.previous };
        break;
      case ActionType.NOTE_COLOR:
        inversePayload = { ...payload, previous: payload.current, current: payload.previous };
        break;
      case ActionType.DRAW_STROKE:
        inverseType = ActionType.DELETE;
        inversePayload = { kind: 'drawing', ids: payload.strokeIds, objects: payload.strokes };
        break;
      case ActionType.DRAW_SHAPE:
      case ActionType.DRAW_TEXT:
        inverseType = ActionType.DELETE;
        inversePayload = { ids: payload.ids, kind: 'drawing', objects: payload.objects };
        break;
      case ActionType.DRAW_ERASE:
        inverseType = ActionType.CREATE;
        inversePayload = { kind: 'drawing', strokes: payload.strokes };
        break;
      case ActionType.DRAW_MOVE:
        inversePayload = { ...payload, previous: payload.current, current: payload.previous };
        break;
      case ActionType.FRAME_CREATE:
        inverseType = ActionType.FRAME_DELETE;
        inversePayload = { frameId: payload.frameId };
        break;
      case ActionType.FRAME_DELETE:
        inverseType = ActionType.FRAME_CREATE;
        inversePayload = { frameId: payload.frameId, data: payload.data };
        break;
      case ActionType.FRAME_UPDATE:
        inversePayload = { ...payload, previous: payload.current, current: payload.previous };
        break;
      case ActionType.FRAME_COLLAPSE:
        inversePayload = { ...payload, collapsed: !payload.collapsed };
        break;
      case ActionType.BOARD_CREATE:
        inverseType = ActionType.BOARD_DELETE;
        inversePayload = { boardId: payload.boardId };
        break;
      case ActionType.BOARD_DELETE:
        inverseType = ActionType.BOARD_CREATE;
        inversePayload = { boardId: payload.boardId, data: payload.data };
        break;
      case ActionType.BOARD_RENAME:
        inversePayload = { ...payload, previous: payload.current, current: payload.previous };
        break;
      case ActionType.BOARD_DUPLICATE:
        inverseType = ActionType.BOARD_DELETE;
        inversePayload = { boardId: payload.newBoardId };
        break;
      case ActionType.BOARD_REORDER:
        inversePayload = { ...payload, previous: payload.current, current: payload.previous };
        break;
      case ActionType.CAMERA_BOOKMARK:
        inverseType = ActionType.CAMERA_BOOKMARK;
        inversePayload = { ...payload, action: payload.action === 'add' ? 'remove' : 'add' };
        break;
      case ActionType.WIDGET_UPDATE:
        inversePayload = { ...payload, previous: payload.current, current: payload.previous };
        break;
      case ActionType.THEME_TOGGLE:
        inverseType = ActionType.THEME_TOGGLE;
        break;
      case ActionType.VIEW_LOCK:
        inversePayload = { ...payload, locked: !payload.locked };
        break;
      default:
        // For agent actions, we need custom inverse
        inverseType = ActionType.AGENT_ACTION;
        inversePayload = { ...payload, inverse: true, originalRunId: runId };
    }

    return {
      type: inverseType,
      payload: inversePayload,
      source: source === 'agent' ? 'user' : 'agent', // Flip source for undo
      runId: runId || crypto.randomUUID(),
      timestamp: Date.now(),
      description: `Undid: ${action.description || type}`,
      isInverse: true,
      originalAction: action,
    };
  }

  // Check if two actions can be coalesced
  canCoalesce(action1, action2) {
    if (action1.source !== action2.source) return false;
    if (action1.runId === action2.runId) return true; // Same drag session
    
    // Coalesce rapid moves of same object
    if (action1.type === ActionType.MOVE && action2.type === ActionType.MOVE) {
      return action1.payload.id === action2.payload.id;
    }
    // Coalesce rapid resizes of same object
    if (action1.type === ActionType.RESIZE && action2.type === ActionType.RESIZE) {
      return action1.payload.id === action2.payload.id;
    }
    // Coalesce note edits
    if (action1.type === ActionType.NOTE_EDIT && action2.type === ActionType.NOTE_EDIT) {
      return action1.payload.id === action2.payload.id;
    }
    // Coalesce drawing strokes
    if (action1.type === ActionType.DRAW_STROKE && action2.type === ActionType.DRAW_STROKE) {
      return true;
    }
    return false;
  }

  // Dispatch an action - main entry point
  dispatch(action) {
    const { type, payload, source = 'user', runId, description, coalesce = false } = action;
    
    const actionEntry = {
      type,
      payload,
      source,
      runId: runId || crypto.randomUUID(),
      timestamp: Date.now(),
      description: description || this.getDefaultDescription(type, payload),
      isInverse: false,
    };

    // Coalesce rapid drags/resizes of the same object into one undo entry
    if (coalesce) {
      const key = `${type}:${payload?.id ?? payload?.boardId ?? ''}`;
      const pending = this.pendingCoalesces.get(key);
      if (pending) {
        this.mergeActions(pending.action, actionEntry);
        clearTimeout(pending.timer);
        pending.timer = setTimeout(() => this.flushCoalesced(key, actionEntry), COALESCE_WINDOW);
        this.notify();
        return actionEntry.runId;
      }
      const entry = {
        action: actionEntry,
        timer: setTimeout(() => this.flushCoalesced(key, actionEntry), COALESCE_WINDOW),
      };
      this.pendingCoalesces.set(key, entry);
      return actionEntry.runId;
    }

    // Normal push
    this.pushAction(actionEntry);
    return actionEntry.runId;
  }

  flushCoalesced(key, action) {
    const pending = this.pendingCoalesces.get(key);
    if (!pending) return;
    this.pendingCoalesces.delete(key);
    this.pushAction(pending.action || action);
  }

  mergeActions(existing, incoming) {
    // Merge payload - keep the first "previous" and latest "current"
    if (incoming.payload.current !== undefined) {
      existing.payload.current = incoming.payload.current;
    }
    existing.timestamp = incoming.timestamp;
    existing.runId = incoming.runId; // Use latest runId for session tracking
  }

  pushAction(action) {
    // Clear redo stack on new action
    this.redoStack = [];
    
    // Push to undo stack
    this.undoStack.push(action);
    
    // Trim stack
    if (this.undoStack.length > MAX_UNDO_STACK) {
      this.undoStack.shift();
    }
    
    this.notify();
  }

  // Undo the last action
  undo() {
    if (this.undoStack.length === 0) return null;
    
    const action = this.undoStack.pop();
    const inverse = this.createInverse(action);
    
    this.redoStack.push(action);
    if (this.redoStack.length > MAX_UNDO_STACK) {
      this.redoStack.shift();
    }
    
    this.notify();
    return inverse;
  }

  // Redo the last undone action
  redo() {
    if (this.redoStack.length === 0) return null;
    
    const action = this.redoStack.pop();
    const inverse = this.createInverse(action); // Inverse of inverse = original
    
    this.undoStack.push(action);
    if (this.undoStack.length > MAX_UNDO_STACK) {
      this.undoStack.shift();
    }
    
    this.notify();
    return action; // Redo re-applies the original action
  }

  // Clear stacks (e.g., on board switch)
  clear() {
    this.undoStack = [];
    this.redoStack = [];
    for (const { timer } of this.pendingCoalesces.values()) clearTimeout(timer);
    this.pendingCoalesces.clear();
    this.notify();
  }

  // Get actions by source (for agent undo)
  getActionsBySource(source) {
    return this.undoStack.filter(a => a.source === source);
  }

  // Get actions by runId (for agent batch undo)
  getActionsByRunId(runId) {
    return this.undoStack.filter(a => a.runId === runId);
  }

  // Peek at last action description for toast
  peekUndoDescription() {
    if (this.undoStack.length === 0) return null;
    return this.undoStack[this.undoStack.length - 1].description;
  }

  peekRedoDescription() {
    if (this.redoStack.length === 0) return null;
    return this.redoStack[this.redoStack.length - 1].description;
  }

  getDefaultDescription(type, payload) {
    const descriptions = {
      [ActionType.MOVE]: `Move ${payload.kind || 'object'}`,
      [ActionType.RESIZE]: `Resize ${payload.kind || 'object'}`,
      [ActionType.CREATE]: `Create ${payload.kind || 'object'}`,
      [ActionType.DELETE]: `Delete ${payload.kind || 'object'}`,
      [ActionType.RENAME]: `Rename ${payload.kind || 'object'}`,
      [ActionType.RESTORE]: `Restore ${payload.kind || 'object'}`,
      [ActionType.Z_ORDER]: 'Change layer order',
      [ActionType.LOCK]: payload.locked ? 'Lock object' : 'Unlock object',
      [ActionType.GROUP]: 'Group objects',
      [ActionType.UNGROUP]: 'Ungroup objects',
      [ActionType.FRAME_CHANGE]: 'Change frame',
      [ActionType.NOTE_EDIT]: 'Edit note',
      [ActionType.NOTE_COLOR]: 'Change note color',
      [ActionType.DRAW_STROKE]: 'Draw stroke',
      [ActionType.DRAW_SHAPE]: 'Draw shape',
      [ActionType.DRAW_TEXT]: 'Add text',
      [ActionType.DRAW_ERASE]: 'Erase drawing',
      [ActionType.DRAW_MOVE]: 'Move drawing',
      [ActionType.FRAME_CREATE]: 'Create frame',
      [ActionType.FRAME_DELETE]: 'Delete frame',
      [ActionType.FRAME_UPDATE]: 'Update frame',
      [ActionType.FRAME_COLLAPSE]: 'Toggle frame collapse',
      [ActionType.BOARD_CREATE]: 'Create board',
      [ActionType.BOARD_DELETE]: 'Delete board',
      [ActionType.BOARD_RENAME]: 'Rename board',
      [ActionType.BOARD_DUPLICATE]: 'Duplicate board',
      [ActionType.BOARD_REORDER]: 'Reorder boards',
      [ActionType.BOARD_SWITCH]: 'Switch board',
      [ActionType.CAMERA_BOOKMARK]: 'Camera bookmark',
      [ActionType.CAMERA_GOTO]: 'Go to bookmark',
      [ActionType.WIDGET_UPDATE]: 'Update widget',
      [ActionType.THEME_TOGGLE]: 'Toggle theme',
      [ActionType.VIEW_LOCK]: 'Toggle view lock',
      [ActionType.AGENT_ACTION]: 'Agent action',
    };
    return descriptions[type] || type;
  }
}

// Singleton instance
export const actionStack = new ActionStack();

// Main board dispatch function - all mutations go through here
export function dispatch(action) {
  return actionStack.dispatch(action);
}

// Convenience helpers for common actions
export function dispatchMove(id, kind, previous, current, options = {}) {
  return dispatch({
    type: ActionType.MOVE,
    payload: { id, kind, previous, current },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
    coalesce: options.coalesce !== false,
  });
}

export function dispatchResize(id, kind, previous, current, options = {}) {
  return dispatch({
    type: ActionType.RESIZE,
    payload: { id, kind, previous, current },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
    coalesce: options.coalesce !== false,
  });
}

export function dispatchCreate(kind, id, data, options = {}) {
  return dispatch({
    type: ActionType.CREATE,
    payload: { id, kind, data },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
  });
}

export function dispatchDelete(id, kind, data, options = {}) {
  return dispatch({
    type: ActionType.DELETE,
    payload: { id, kind, data },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
  });
}

export function dispatchRename(id, kind, previous, current, options = {}) {
  return dispatch({
    type: ActionType.RENAME,
    payload: { id, kind, previous, current },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
  });
}

export function dispatchNoteEdit(id, previous, current, options = {}) {
  return dispatch({
    type: ActionType.NOTE_EDIT,
    payload: { id, previous, current },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
    coalesce: options.coalesce !== false,
  });
}

export function dispatchNoteColor(id, previous, current, options = {}) {
  return dispatch({
    type: ActionType.NOTE_COLOR,
    payload: { id, previous, current },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
  });
}

export function dispatchZOrder(id, previous, current, options = {}) {
  return dispatch({
    type: ActionType.Z_ORDER,
    payload: { id, previous, current },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
  });
}

export function dispatchLock(id, locked, options = {}) {
  return dispatch({
    type: ActionType.LOCK,
    payload: { id, locked },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
  });
}

export function dispatchGroup(groupId, children, options = {}) {
  return dispatch({
    type: ActionType.GROUP,
    payload: { groupId, children },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
  });
}

export function dispatchUngroup(groupId, children, options = {}) {
  return dispatch({
    type: ActionType.UNGROUP,
    payload: { groupId, children },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
  });
}

export function dispatchDrawStroke(strokeIds, options = {}) {
  return dispatch({
    type: ActionType.DRAW_STROKE,
    payload: { strokeIds, strokes: options.strokes || [] },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
    coalesce: options.coalesce !== false,
  });
}

export function dispatchDrawErase(strokes, options = {}) {
  return dispatch({
    type: ActionType.DRAW_ERASE,
    payload: { strokes },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
  });
}

export function dispatchDrawMove(ids, previous, current, options = {}) {
  return dispatch({
    type: ActionType.DRAW_MOVE,
    payload: { ids, previous, current },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
    coalesce: options.coalesce !== false,
  });
}

export function dispatchFrameCreate(frameId, data, options = {}) {
  return dispatch({
    type: ActionType.FRAME_CREATE,
    payload: { frameId, data },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
  });
}

export function dispatchFrameDelete(frameId, data, options = {}) {
  return dispatch({
    type: ActionType.FRAME_DELETE,
    payload: { frameId, data },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
  });
}

export function dispatchFrameUpdate(frameId, previous, current, options = {}) {
  return dispatch({
    type: ActionType.FRAME_UPDATE,
    payload: { frameId, previous, current },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
  });
}

export function dispatchFrameCollapse(frameId, collapsed, options = {}) {
  return dispatch({
    type: ActionType.FRAME_COLLAPSE,
    payload: { frameId, collapsed },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
  });
}

export function dispatchBoardCreate(boardId, data, options = {}) {
  return dispatch({
    type: ActionType.BOARD_CREATE,
    payload: { boardId, data },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
  });
}

export function dispatchBoardSwitch(boardId, options = {}) {
  return dispatch({
    type: ActionType.BOARD_SWITCH,
    payload: { boardId },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
  });
}

export function dispatchCameraBookmark(action, bookmark, options = {}) {
  return dispatch({
    type: ActionType.CAMERA_BOOKMARK,
    payload: { action, bookmark },
    source: options.source || 'user',
    runId: options.runId,
    description: options.description,
  });
}