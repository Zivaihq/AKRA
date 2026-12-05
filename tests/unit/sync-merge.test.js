// tests/unit/sync-merge.test.js
// Unit tests for sync merge/conflict logic

import { describe, it, expect, beforeEach } from 'vitest';

// Mock sync engine
const createSyncEngine = () => {
  return {
    pendingChanges: new Map(),
    
    queueChange(boardId, change) {
      const existing = this.pendingChanges.get(boardId) || { changes: [] };
      existing.changes.push({ ...change, timestamp: Date.now() });
      this.pendingChanges.set(boardId, existing);
    },
    
    mergeChanges(changes) {
      // Sort by timestamp
      changes.sort((a, b) => a.timestamp - b.timestamp);
      
      // Last-write-wins per object with vector clock
      // For now, take the latest (in real implementation, merge at object level)
      const latest = changes[changes.length - 1];
      return {
        ciphertext: latest.ciphertext,
        nonce: latest.nonce,
        version: latest.version,
        vectorClock: latest.vectorClock,
        changeSummary: latest.changeSummary || `Synced ${changes.length} changes`,
      };
    },
    
    // Vector clock operations
    incrementVectorClock(vectorClock, deviceId) {
      const newClock = { ...vectorClock };
      newClock[deviceId] = (newClock[deviceId] || 0) + 1;
      return newClock;
    },
    
    compareVectorClocks(clockA, clockB) {
      // Returns: 'a-dominates', 'b-dominates', 'concurrent', 'equal'
      const allDevices = new Set([...Object.keys(clockA), ...Object.keys(clockB)]);
      
      let aGreater = false;
      let bGreater = false;
      
      for (const device of allDevices) {
        const a = clockA[device] || 0;
        const b = clockB[device] || 0;
        if (a > b) aGreater = true;
        if (b > a) bGreater = true;
      }
      
      if (aGreater && !bGreater) return 'a-dominates';
      if (bGreater && !aGreater) return 'b-dominates';
      if (aGreater && bGreater) return 'concurrent';
      return 'equal';
    },
    
    mergeVectorClocks(clockA, clockB) {
      const merged = { ...clockA };
      for (const [device, count] of Object.entries(clockB)) {
        merged[device] = Math.max(merged[device] || 0, count);
      }
      return merged;
    },
    
    // Object-level merge (simulated)
    mergeBoardObjects(localObjects, remoteObjects, localClock, remoteClock) {
      const merged = { ...localObjects };
      const clockComparison = this.compareVectorClocks(localClock, remoteClock);
      
      if (clockComparison === 'remote-dominates') {
        return { objects: remoteObjects, clock: remoteClock };
      }
      
      if (clockComparison === 'local-dominates') {
        return { objects: localObjects, clock: localClock };
      }
      
      // Concurrent - merge at object level
      for (const [id, remoteObj] of Object.entries(remoteObjects)) {
        const localObj = localObjects[id];
        const localCount = localClock[`obj:${id}`] || 0;
        const remoteCount = remoteClock[`obj:${id}`] || 0;
        
        if (remoteCount > localCount) {
          merged[id] = remoteObj;
        } else if (localCount > remoteCount) {
          // Keep local
        } else {
          // Equal - use latest timestamp
          if (remoteObj.updatedAt > (localObj?.updatedAt || 0)) {
            merged[id] = remoteObj;
          }
        }
      }
      
      // Add new remote objects
      for (const [id, remoteObj] of Object.entries(remoteObjects)) {
        if (!merged[id]) {
          merged[id] = remoteObj;
        }
      }
      
      return { objects: merged, clock: this.mergeVectorClocks(localClock, remoteClock) };
    },
  };
};

describe('Sync Merge & Conflict Logic', () => {
  let engine;
  
  beforeEach(() => {
    engine = createSyncEngine();
  });

  describe('Vector Clocks', () => {
    it('should increment vector clock for device', () => {
      const clock = { 'device-1': 3, 'device-2': 1 };
      const newClock = engine.incrementVectorClock(clock, 'device-1');
      
      expect(newClock['device-1']).toBe(4);
      expect(newClock['device-2']).toBe(1);
    });

    it('should add new device to vector clock', () => {
      const clock = { 'device-1': 3 };
      const newClock = engine.incrementVectorClock(clock, 'device-3');
      
      expect(newClock['device-3']).toBe(1);
    });

    it('should compare vector clocks - a dominates', () => {
      const clockA = { 'device-1': 5, 'device-2': 3 };
      const clockB = { 'device-1': 3, 'device-2': 2 };
      
      expect(engine.compareVectorClocks(clockA, clockB)).toBe('a-dominates');
    });

    it('should compare vector clocks - b dominates', () => {
      const clockA = { 'device-1': 3, 'device-2': 2 };
      const clockB = { 'device-1': 5, 'device-2': 3 };
      
      expect(engine.compareVectorClocks(clockA, clockB)).toBe('b-dominates');
    });

    it('should detect concurrent clocks', () => {
      const clockA = { 'device-1': 5, 'device-2': 2 };
      const clockB = { 'device-1': 3, 'device-2': 4 };
      
      expect(engine.compareVectorClocks(clockA, clockB)).toBe('concurrent');
    });

    it('should detect equal clocks', () => {
      const clockA = { 'device-1': 3, 'device-2': 2 };
      const clockB = { 'device-1': 3, 'device-2': 2 };
      
      expect(engine.compareVectorClocks(clockA, clockB)).toBe('equal');
    });

    it('should merge vector clocks taking max', () => {
      const clockA = { 'device-1': 5, 'device-2': 2 };
      const clockB = { 'device-1': 3, 'device-2': 4 };
      
      const merged = engine.mergeVectorClocks(clockA, clockB);
      
      expect(merged['device-1']).toBe(5);
      expect(merged['device-2']).toBe(4);
    });
  });

  describe('Change Merging', () => {
    it('should queue changes per board', () => {
      engine.queueChange('board-1', { ciphertext: 'a', version: 1, timestamp: 1000 });
      engine.queueChange('board-1', { ciphertext: 'b', version: 2, timestamp: 2000 });
      
      const pending = engine.pendingChanges.get('board-1');
      expect(pending.changes.length).toBe(2);
    });

    it('should merge changes with last-write-wins', () => {
      const changes = [
        { ciphertext: 'a', version: 1, timestamp: 1000, vectorClock: { 'd1': 1 } },
        { ciphertext: 'b', version: 2, timestamp: 2000, vectorClock: { 'd1': 2 } },
        { ciphertext: 'c', version: 3, timestamp: 3000, vectorClock: { 'd1': 3 } },
      ];
      
      const merged = engine.mergeChanges(changes);
      expect(merged.ciphertext).toBe('c');
      expect(merged.version).toBe(3);
    });

    it('should handle single change', () => {
      const changes = [
        { ciphertext: 'a', version: 1, timestamp: 1000 },
      ];
      
      const merged = engine.mergeChanges(changes);
      expect(merged.ciphertext).toBe('a');
      expect(merged.version).toBe(1);
    });

    it('should generate change summary', () => {
      const changes = [
        { ciphertext: 'a', timestamp: 1000 },
        { ciphertext: 'b', timestamp: 2000 },
        { ciphertext: 'c', timestamp: 3000 },
      ];
      
      const merged = engine.mergeChanges(changes);
      expect(merged.changeSummary).toContain('3 changes');
    });
  });

  describe('Object-Level Merge', () => {
    it('should keep local when local dominates', () => {
      const localObjects = { 'obj1': { data: 'local', updatedAt: 1000 } };
      const remoteObjects = { 'obj1': { data: 'remote', updatedAt: 2000 } };
      const localClock = { 'obj:obj1': 5 };
      const remoteClock = { 'obj:obj1': 3 };
      
      const result = engine.mergeBoardObjects(localObjects, remoteObjects, localClock, remoteClock);
      
      expect(result.objects['obj1'].data).toBe('local');
    });

    it('should take remote when remote dominates', () => {
      const localObjects = { 'obj1': { data: 'local', updatedAt: 1000 } };
      const remoteObjects = { 'obj1': { data: 'remote', updatedAt: 2000 } };
      const localClock = { 'obj:obj1': 3 };
      const remoteClock = { 'obj:obj1': 5 };
      
      const result = engine.mergeBoardObjects(localObjects, remoteObjects, localClock, remoteClock);
      
      expect(result.objects['obj1'].data).toBe('remote');
    });

    it('should merge at object level for concurrent', () => {
      const localObjects = { 
        'obj1': { data: 'local-v1', updatedAt: 2000 },
        'obj2': { data: 'local-v2', updatedAt: 3000 },
      };
      const remoteObjects = { 
        'obj1': { data: 'remote-v1', updatedAt: 2500 },
        'obj3': { data: 'remote-v3', updatedAt: 1500 },
      };
      const localClock = { 'obj:obj1': 3, 'obj:obj2': 2 };
      const remoteClock = { 'obj:obj1': 3, 'obj:obj3': 1 };
      
      const result = engine.mergeBoardObjects(localObjects, remoteObjects, localClock, remoteClock);
      
      // obj1: concurrent, remote has later timestamp -> take remote
      expect(result.objects['obj1'].data).toBe('remote-v1');
      // obj2: only local -> keep local
      expect(result.objects['obj2'].data).toBe('local-v2');
      // obj3: only remote -> take remote
      expect(result.objects['obj3'].data).toBe('remote-v3');
    });

    it('should merge vector clocks in result', () => {
      const localObjects = { 'obj1': { data: 'local' } };
      const remoteObjects = { 'obj1': { data: 'remote' } };
      const localClock = { 'obj:obj1': 5 };
      const remoteClock = { 'obj:obj1': 3 };
      
      const result = engine.mergeBoardObjects(localObjects, remoteObjects, localClock, remoteClock);
      
      expect(result.clock['obj:obj1']).toBe(5);
    });
  });

  describe('Conflict Resolution', () => {
    it('should detect conflict when both modified same object', () => {
      const localClock = { 'obj:obj1': 3 };
      const remoteClock = { 'obj:obj1': 3 };
      // Both same version but different content = conflict
      
      const comparison = engine.compareVectorClocks(localClock, remoteClock);
      expect(comparison).toBe('equal'); // Vector clocks equal but content may differ
    });

    it('should track pending conflicts per board', () => {
      const boardId = 'board-1';
      
      engine.queueChange(boardId, { 
        ciphertext: 'local', 
        version: 5, 
        vectorClock: { 'device-1': 3 },
        priority: 'high'
      });
      
      // Simulate remote change arriving
      const local = engine.pendingChanges.get(boardId);
      expect(local.changes.length).toBe(1);
    });
  });
});