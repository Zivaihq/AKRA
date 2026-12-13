// tests/unit/actions.test.js
// Unit tests for action system and undo/redo

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { actionStack, dispatch, ActionType, dispatchMove, dispatchCreate } from '@/renderer/modules/actions.js';

describe('Action Stack', () => {
  beforeEach(() => {
    actionStack.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should push actions to undo stack', () => {
    const action = { type: ActionType.CREATE, payload: { id: '1', kind: 'widget' }, source: 'user' };
    dispatch(action);
    
    const state = actionStack.getState();
    expect(state.canUndo).toBe(true);
    expect(state.undoCount).toBe(1);
  });

  it('should clear redo stack on new action', () => {
    dispatch({ type: ActionType.CREATE, payload: { id: '1' } });
    actionStack.undo();
    dispatch({ type: ActionType.CREATE, payload: { id: '2' } });
    
    const state = actionStack.getState();
    expect(state.canRedo).toBe(false);
  });

  it('should undo and redo correctly', () => {
    dispatch({ type: ActionType.MOVE, payload: { id: '1', previous: { x: 0 }, current: { x: 100 } } });
    
    const inverse = actionStack.undo();
    expect(inverse.type).toBe(ActionType.MOVE);
    expect(inverse.payload.previous).toEqual({ x: 100 });
    expect(inverse.payload.current).toEqual({ x: 0 });
    
    const redone = actionStack.redo();
    expect(redone.payload.current).toEqual({ x: 100 });
  });

  it('should coalesce rapid moves', () => {
    dispatchMove('widget-1', 'widget', { x: 0 }, { x: 10 }, { coalesce: true });
    vi.advanceTimersByTime(50);
    dispatchMove('widget-1', 'widget', { x: 10 }, { x: 20 }, { coalesce: true });
    vi.advanceTimersByTime(50);
    dispatchMove('widget-1', 'widget', { x: 20 }, { x: 30 }, { coalesce: true });
    vi.advanceTimersByTime(200); // Past coalesce window
    
    const state = actionStack.getState();
    expect(state.undoCount).toBe(1); // Coalesced into single action
    
    const lastAction = actionStack.getState().lastUndo;
    expect(lastAction.payload.current.x).toBe(30);
  });

  it('should not coalesce moves of different widgets', () => {
    dispatchMove('widget-1', 'widget', { x: 0 }, { x: 10 }, { coalesce: true });
    dispatchMove('widget-2', 'widget', { x: 0 }, { x: 10 }, { coalesce: true });
    vi.advanceTimersByTime(200);
    
    expect(actionStack.getState().undoCount).toBe(2);
  });

  it('should respect max stack size', () => {
    for (let i = 0; i < 250; i++) {
      dispatch({ type: ActionType.CREATE, payload: { id: `widget-${i}` } });
    }
    
    expect(actionStack.getState().undoCount).toBe(200);
  });

  it('should track source for agent undo', () => {
    dispatch({ type: ActionType.CREATE, payload: { id: '1' }, source: 'user' });
    dispatch({ type: ActionType.CREATE, payload: { id: '2' }, source: 'agent', runId: 'run-1' });
    dispatch({ type: ActionType.CREATE, payload: { id: '3' }, source: 'agent', runId: 'run-1' });
    
    const agentActions = actionStack.getActionsBySource('agent');
    expect(agentActions.length).toBe(2);
    
    const runActions = actionStack.getActionsByRunId('run-1');
    expect(runActions.length).toBe(2);
  });

  it('should provide toast description on undo', () => {
    dispatch({ type: ActionType.MOVE, payload: { id: '1' }, description: 'Move widget' });
    const inverse = actionStack.undo();
    
    expect(inverse.description).toContain('Undid: Move widget');
  });

  it('should create compound agent actions', () => {
    const actions = [
      { type: ActionType.CREATE, payload: { id: '1' } },
      { type: ActionType.MOVE, payload: { id: '1', previous: { x: 0 }, current: { x: 100 } } },
      { type: ActionType.CREATE, payload: { id: '2' } },
    ];
    
    const compound = { type: ActionType.AGENT_ACTION, payload: { actions }, runId: 'run-1' };
    dispatch(compound);
    
    const state = actionStack.getState();
    expect(state.undoCount).toBe(1);
  });
});

describe('Action Inverses', () => {
  it('should create correct inverse for DELETE', () => {
    const action = { 
      type: ActionType.DELETE, 
      payload: { id: '1', kind: 'widget', data: { name: 'Test' } } 
    };
    const inverse = actionStack.createInverse(action);
    
    expect(inverse.type).toBe(ActionType.CREATE);
    expect(inverse.payload.id).toBe('1');
    expect(inverse.payload.data.name).toBe('Test');
  });

  it('should create correct inverse for GROUP/UNGROUP', () => {
    const groupAction = { 
      type: ActionType.GROUP, 
      payload: { groupId: 'g1', children: ['a', 'b'] } 
    };
    const inverse = actionStack.createInverse(groupAction);
    
    expect(inverse.type).toBe(ActionType.UNGROUP);
    expect(inverse.payload.groupId).toBe('g1');
  });

  it('should create correct inverse for LOCK', () => {
    const lockAction = { 
      type: ActionType.LOCK, 
      payload: { id: '1', locked: true } 
    };
    const inverse = actionStack.createInverse(lockAction);
    
    expect(inverse.payload.locked).toBe(false);
  });

  it('should turn a drawn stroke into a drawing delete when undone', () => {
    const stroke = { id: 's1', points: [{ x: 0, y: 0 }] };
    const action = {
      type: ActionType.DRAW_STROKE,
      payload: { strokeIds: ['s1'], strokes: [stroke] },
    };
    const inverse = actionStack.createInverse(action);

    expect(inverse.type).toBe(ActionType.DELETE);
    expect(inverse.payload.kind).toBe('drawing');
    expect(inverse.payload.ids).toEqual(['s1']);
    expect(inverse.payload.objects).toEqual([stroke]);
  });

  it('should restore erased strokes when undone', () => {
    const removed = [{ id: 's2', points: [{ x: 5, y: 5 }] }];
    const action = { type: ActionType.DRAW_ERASE, payload: { strokes: removed } };
    const inverse = actionStack.createInverse(action);

    expect(inverse.type).toBe(ActionType.CREATE);
    expect(inverse.payload.kind).toBe('drawing');
    expect(inverse.payload.strokes).toEqual(removed);
  });

  it('should swap frame geometry on undo', () => {
    const action = {
      type: ActionType.FRAME_UPDATE,
      payload: { frameId: 'f1', previous: { x: 0, y: 0 }, current: { x: 40, y: 20 } },
    };
    const inverse = actionStack.createInverse(action);

    expect(inverse.type).toBe(ActionType.FRAME_UPDATE);
    expect(inverse.payload.previous).toEqual({ x: 40, y: 20 });
    expect(inverse.payload.current).toEqual({ x: 0, y: 0 });
  });

  it('should restore a deleted frame from its snapshot', () => {
    const frame = { id: 'f2', x: 10, y: 10, w: 300, h: 200 };
    const action = {
      type: ActionType.FRAME_DELETE,
      payload: { frameId: 'f2', data: frame },
    };
    const inverse = actionStack.createInverse(action);

    expect(inverse.type).toBe(ActionType.FRAME_CREATE);
    expect(inverse.payload.frameId).toBe('f2');
    expect(inverse.payload.data).toEqual(frame);
  });
});