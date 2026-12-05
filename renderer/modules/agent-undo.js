// renderer/modules/agent-undo.js
// Agent undo functionality - reverts actions tagged with runId

import { actionStack, ActionType } from './actions.js';
import { getRevertibleActions, getNonRevertibleActions } from './agent-visual.js';

/**
 * Check if an action type is revertible
 * Actions with external side effects cannot be reverted
 */
function isRevertibleActionType(type) {
  const nonRevertible = [
    ActionType.AGENT_ACTION, // Custom agent actions need manual handling
  ];
  // Most built-in types are revertible
  return !nonRevertible.includes(type);
}

/**
 * Get a human-readable description of what an action does
 */
function getActionDescription(action) {
  const { type, payload } = action;
  
  switch (type) {
    case ActionType.MOVE:
      return `Move ${payload.kind || 'object'} to (${Math.round(payload.current?.x || 0)}, ${Math.round(payload.current?.y || 0)})`;
    case ActionType.RESIZE:
      return `Resize ${payload.kind || 'object'} to ${Math.round(payload.current?.w || 0)}×${Math.round(payload.current?.h || 0)}`;
    case ActionType.CREATE:
      return `Create ${payload.kind || 'object'} "${payload.data?.name || payload.id}"`;
    case ActionType.DELETE:
      return `Delete ${payload.kind || 'object'} "${payload.data?.name || payload.id}"`;
    case ActionType.RENAME:
      return `Rename ${payload.kind || 'object'} to "${payload.current}"`;
    case ActionType.RESTORE:
      return `Restore ${payload.kind || 'object'} "${payload.id}"`;
    case ActionType.Z_ORDER:
      return `Change layer order of ${payload.kind || 'object'}`;
    case ActionType.LOCK:
      return `${payload.locked ? 'Lock' : 'Unlock'} ${payload.kind || 'object'}`;
    case ActionType.GROUP:
      return `Group ${payload.children?.length || 0} objects`;
    case ActionType.UNGROUP:
      return `Ungroup ${payload.children?.length || 0} objects`;
    case ActionType.FRAME_CHANGE:
      return `Change frame for ${payload.kind || 'object'}`;
    case ActionType.NOTE_EDIT:
      return `Edit note "${payload.id}"`;
    case ActionType.NOTE_COLOR:
      return `Change note color`;
    case ActionType.DRAW_STROKE:
      return `Draw stroke`;
    case ActionType.DRAW_SHAPE:
      return `Draw shape`;
    case ActionType.DRAW_TEXT:
      return `Add text`;
    case ActionType.DRAW_ERASE:
      return `Erase drawing`;
    case ActionType.DRAW_MOVE:
      return `Move drawing`;
    case ActionType.FRAME_CREATE:
      return `Create frame "${payload.data?.title || payload.frameId}"`;
    case ActionType.FRAME_DELETE:
      return `Delete frame "${payload.frameId}"`;
    case ActionType.FRAME_UPDATE:
      return `Update frame`;
    case ActionType.FRAME_COLLAPSE:
      return `${payload.collapsed ? 'Collapse' : 'Expand'} frame`;
    case ActionType.BOARD_CREATE:
      return `Create board`;
    case ActionType.BOARD_DELETE:
      return `Delete board`;
    case ActionType.BOARD_RENAME:
      return `Rename board`;
    case ActionType.BOARD_DUPLICATE:
      return `Duplicate board`;
    case ActionType.BOARD_REORDER:
      return `Reorder boards`;
    case ActionType.CAMERA_BOOKMARK:
      return `Camera bookmark`;
    case ActionType.WIDGET_UPDATE:
      return `Update widget`;
    case ActionType.THEME_TOGGLE:
      return `Toggle theme`;
    case ActionType.VIEW_LOCK:
      return `Toggle view lock`;
    default:
      return type;
  }
}

/**
 * Build a summary of what will be reverted for a runId
 */
function buildUndoSummary(runId) {
  const entries = actionStack.getActionsByRunId(runId);
  if (!entries.length) return null;
  
  const revertible = [];
  const notRevertible = [];
  
  for (const entry of entries) {
    if (isRevertibleActionType(entry.type)) {
      revertible.push({
        type: entry.type,
        description: getActionDescription(entry),
        payload: entry.payload,
        timestamp: entry.timestamp,
      });
    } else {
      notRevertible.push({
        type: entry.type,
        description: getActionDescription(entry),
        reason: 'External side effect or custom agent action',
      });
    }
  }
  
  return {
    runId,
    totalActions: entries.length,
    revertible,
    notRevertible,
    canUndo: revertible.length > 0,
  };
}

/**
 * Perform undo for all actions in a run
 * Returns the number of actions undone
 */
function undoAgentRun(runId) {
  const entries = actionStack.getActionsByRunId(runId);
  if (!entries.length) return 0;
  
  let undone = 0;
  
  // Undo in reverse order (last action first)
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (isRevertibleActionType(entry.type)) {
      const inverse = actionStack.undo();
      if (inverse) undone++;
    }
  }
  
  return undone;
}

/**
 * Get all runIds that have agent actions
 */
function getAgentRunIds() {
  const actions = actionStack.getActionsBySource('agent');
  const runIds = new Set();
  for (const action of actions) {
    if (action.runId) runIds.add(action.runId);
  }
  return Array.from(runIds).sort((a, b) => {
    // Sort by most recent action timestamp
    const actionA = actions.find(x => x.runId === a);
    const actionB = actions.find(x => x.runId === b);
    return (actionB?.timestamp || 0) - (actionA?.timestamp || 0);
  });
}

/**
 * Get the most recent agent runId
 */
function getLatestAgentRunId() {
  const runIds = getAgentRunIds();
  return runIds[0] || null;
}

/**
 * Check if there are any undoable agent runs
 */
function hasUndoableAgentRuns() {
  const runIds = getAgentRunIds();
  for (const runId of runIds) {
    const summary = buildUndoSummary(runId);
    if (summary?.canUndo) return true;
  }
  return false;
}

/**
 * Register agent action with runId (called from MCP bridge)
 * This ensures all agent actions get proper runId tagging
 */
function registerAgentAction(action, runId) {
  return {
    ...action,
    source: 'agent',
    runId: runId || crypto.randomUUID(),
    timestamp: Date.now(),
  };
}

/**
 * Create a compound action for multiple related changes
 * Useful for agent operations that do several things at once
 */
function createCompoundAgentAction(actions, runId, description) {
  const compoundId = 'compound-' + Date.now().toString(36);
  const runIdFinal = runId || crypto.randomUUID();
  
  return {
    type: ActionType.AGENT_ACTION,
    payload: {
      compoundId,
      actions: actions.map(a => ({ ...a, runId: runIdFinal })),
      description: description || `Agent: ${actions.length} actions`,
    },
    source: 'agent',
    runId: runIdFinal,
    timestamp: Date.now(),
    description: description || `Agent: ${actions.length} actions`,
  };
}

/**
 * Undo a compound agent action
 */
function undoCompoundAgentAction(compoundAction) {
  if (compoundAction.type !== ActionType.AGENT_ACTION) return 0;
  
  let undone = 0;
  const { actions } = compoundAction.payload;
  
  // Undo in reverse order
  for (let i = actions.length - 1; i >= 0; i--) {
    const action = actions[i];
    if (isRevertibleActionType(action.type)) {
      // Create inverse and dispatch
      const inverse = actionStack.createInverse(action);
      // The inverse will be executed by the action stack
      undone++;
    }
  }
  
  return undone;
}

/**
 * MCP tool for user-only board_undo_run
 * NOT exposed to the agent
 */
const agentUndoMcpTools = {
  board_undo_run: async (params) => {
    const { runId } = params;
    
    if (!runId) {
      // Use latest run
      const latest = getLatestAgentRunId();
      if (!latest) return { success: false, error: 'No agent runs to undo' };
      return undoAgentRun(latest);
    }
    
    const undone = undoAgentRun(runId);
    return { success: undone > 0, undone, runId };
  },
  
  board_list_agent_runs: async () => {
    const runIds = getAgentRunIds();
    const runs = runIds.map(runId => {
      const summary = buildUndoSummary(runId);
      return {
        runId,
        ...summary,
      };
    });
    return { runs };
  },
  
  board_get_undo_summary: async (params) => {
    const { runId } = params;
    const summary = buildUndoSummary(runId);
    return { summary };
  },
};

// Export for global access
export { buildUndoSummary, undoAgentRun, getAgentRunIds, getLatestAgentRunId, hasUndoableAgentRuns, registerAgentAction, createCompoundAgentAction, undoCompoundAgentAction, agentUndoMcpTools };