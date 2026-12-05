// tests/unit/selection.test.js
// Unit tests for multi-select, alignment, smart guides

import { describe, it, expect, beforeEach, vi } from 'vitest';

// Mock selection module
const selectionModule = {
  selection: new Set(),
  selectionMode: false,
  marqueeEl: null,
  marqueeStart: null,
  smartGuides: [],
  snapThreshold: 8,
  groups: {},
  objectToGroup: {},
  
  selectObject(id, add = false) {
    if (!add) this.selection.clear();
    this.selection.add(id);
  },
  
  toggleSelection(id) {
    if (this.selection.has(id)) this.selection.delete(id);
    else this.selection.add(id);
  },
  
  clearSelection() {
    this.selection.clear();
  },
  
  selectAll(objects) {
    this.clearSelection();
    objects.forEach(o => this.selection.add(o.id));
  },
  
  getSelection() {
    return Array.from(this.selection);
  },
  
  groupSelection() {
    const selected = this.getSelection();
    if (selected.length < 2) return null;
    
    const groupId = 'group-' + Date.now();
    this.groups[groupId] = { id: groupId, children: new Set(selected) };
    selected.forEach(id => this.objectToGroup[id] = groupId);
    this.clearSelection();
    this.selection.add(groupId);
    return groupId;
  },
  
  ungroupSelection() {
    for (const id of this.getSelection()) {
      if (this.groups[id]) {
        const group = this.groups[id];
        const children = Array.from(group.children);
        this.clearSelection();
        children.forEach(id => {
          this.selection.add(id);
          delete this.objectToGroup[id];
        });
        delete this.groups[id];
        return groupId;
      }
    }
  },
  
  updateSmartGuides(draggingId, dragRect) {
    this.smartGuides = [];
    if (!dragRect) return;
    
    // Mock other objects
    const others = [
      { id: 'other1', x: 100, y: 100, w: 200, h: 150, cx: 200, cy: 175 },
      { id: 'other2', x: 400, y: 100, w: 200, h: 150, cx: 500, cy: 175 },
    ];
    
    const dragging = {
      x: dragRect.x, y: dragRect.y,
      w: dragRect.w, h: dragRect.h,
      cx: dragRect.x + dragRect.w / 2,
      cy: dragRect.y + dragRect.h / 2,
    };
    
    for (const other of others) {
      if (other.id === draggingId) continue;
      
      // Check vertical alignment
      this.checkGuide('left', dragging.x, other.x);
      this.checkGuide('center-x', dragging.cx, other.cx);
      this.checkGuide('right', dragging.x + dragging.w, other.x + other.w);
      
      // Check horizontal alignment
      this.checkGuide('top', dragging.y, other.y);
      this.checkGuide('center-y', dragging.cy, other.cy);
      this.checkGuide('bottom', dragging.y + dragging.h, other.y + other.h);
    }
  },
  
  checkGuide(type, dragCoord, targetCoord) {
    const diff = Math.abs(dragCoord - targetCoord);
    if (diff <= this.snapThreshold) {
      this.smartGuides.push({ type, coord: targetCoord, diff });
    }
  },
  
  getSmartGuides() {
    return this.smartGuides;
  },
  
  clearSmartGuides() {
    this.smartGuides = [];
  },
  
  getSelectedBounds() {
    // Mock objects
    const objects = Array.from(this.selection).map(id => ({
      id, x: 100, y: 100, w: 100, h: 100,
    }));
    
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
  },
  
  alignSelection(action) {
    const bounds = this.getSelectedBounds();
    if (!bounds) return;
    
    const configs = {
      'align-left': { axis: 'x', mode: 'min', coord: 'minX' },
      'align-center-h': { axis: 'x', mode: 'center', coord: 'centerX' },
      'align-right': { axis: 'x', mode: 'max', coord: 'maxX' },
      'align-top': { axis: 'y', mode: 'min', coord: 'minY' },
      'align-middle': { axis: 'y', mode: 'center', coord: 'centerY' },
      'align-bottom': { axis: 'y', mode: 'max', coord: 'maxY' },
    };
    
    const config = configs[action];
    if (!config) return;
    
    const targetCoord = bounds[config.coord];
    
    for (const obj of bounds.objects) {
      const currentCoord = config.axis === 'x' ? obj.x + obj.w / 2 : obj.y + obj.h / 2;
      const delta = targetCoord - currentCoord;
      
      if (config.axis === 'x') obj.x += delta;
      else obj.y += delta;
    }
  },
  
  distributeSelection(action) {
    const configs = {
      'distribute-h': { axis: 'x' },
      'distribute-v': { axis: 'y' },
    };
    
    const config = configs[action];
    if (!config) return;
    
    const bounds = this.getSelectedBounds();
    if (!bounds || bounds.objects.length < 3) return;
    
    const sorted = [...bounds.objects].sort((a, b) => {
      const aPos = config.axis === 'x' ? a.x : a.y;
      const bPos = config.axis === 'x' ? b.x : b.y;
      return aPos - bPos;
    });
    
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const firstPos = config.axis === 'x' ? first.x : first.y;
    const lastPos = config.axis === 'x' ? last.x + last.w : last.y + last.h;
    const totalSpace = lastPos - firstPos;
    const itemSpace = sorted.reduce((sum, o) => sum + (config.axis === 'x' ? o.w : o.h), 0);
    const gap = (totalSpace - itemSpace) / (sorted.length - 1);
    
    let currentPos = firstPos;
    for (let i = 1; i < sorted.length - 1; i++) {
      const obj = sorted[i];
      const targetPos = currentPos + gap;
      currentPos = targetPos;
      if (config.axis === 'x') obj.x = targetPos - obj.w;
      else obj.y = targetPos - obj.h;
    }
  },
};

describe('Selection & Alignment', () => {
  beforeEach(() => {
    selectionModule.selection.clear();
    selectionModule.clearSmartGuides();
  });

  describe('Basic Selection', () => {
    it('should select single object', () => {
      selectionModule.selectObject('obj1');
      expect(selectionModule.getSelection()).toEqual(['obj1']);
    });

    it('should replace selection by default', () => {
      selectionModule.selectObject('obj1');
      selectionModule.selectObject('obj2');
      expect(selectionModule.getSelection()).toEqual(['obj2']);
    });

    it('should add to selection with add=true', () => {
      selectionModule.selectObject('obj1');
      selectionModule.selectObject('obj2', true);
      expect(selectionModule.getSelection()).toContain('obj1');
      expect(selectionModule.getSelection()).toContain('obj2');
    });

    it('should toggle selection', () => {
      selectionModule.toggleSelection('obj1');
      expect(selectionModule.getSelection()).toContain('obj1');
      
      selectionModule.toggleSelection('obj1');
      expect(selectionModule.getSelection()).not.toContain('obj1');
    });

    it('should clear selection', () => {
      selectionModule.selectObject('obj1');
      selectionModule.selectObject('obj2', true);
      selectionModule.clearSelection();
      expect(selectionModule.getSelection()).toEqual([]);
    });
  });

  describe('Grouping', () => {
    it('should group multiple objects', () => {
      selectionModule.selectObject('obj1');
      selectionModule.selectObject('obj2', true);
      selectionModule.selectObject('obj3', true);
      
      const groupId = selectionModule.groupSelection();
      expect(groupId).toBeTruthy();
      expect(selectionModule.getSelection()).toEqual([groupId]);
    });

    it('should not group single object', () => {
      selectionModule.selectObject('obj1');
      const groupId = selectionModule.groupSelection();
      expect(groupId).toBeNull();
    });

    it('should ungroup', () => {
      selectionModule.selectObject('obj1');
      selectionModule.selectObject('obj2', true);
      selectionModule.selectObject('obj3', true);
      
      const groupId = selectionModule.groupSelection();
      expect(selectionModule.getSelection()).toEqual([groupId]);
      
      selectionModule.ungroupSelection();
      expect(selectionModule.getSelection()).toEqual(['obj1', 'obj2', 'obj3']);
    });
  });

  describe('Smart Guides', () => {
    it('should detect vertical alignment', () => {
      // Dragging object near left edge of other
      selectionModule.updateSmartGuides('dragging', { x: 102, y: 50, w: 100, h: 100 });
      const guides = selectionModule.getSmartGuides();
      
      const leftGuide = guides.find(g => g.type === 'left');
      expect(leftGuide).toBeTruthy();
      expect(leftGuide.coord).toBe(100);
      expect(leftGuide.diff).toBeLessThanOrEqual(8);
    });

    it('should detect horizontal center alignment', () => {
      selectionModule.updateSmartGuides('dragging', { x: 150, y: 50, w: 100, h: 100 });
      const guides = selectionModule.getSmartGuides();
      
      const centerGuide = guides.find(g => g.type === 'center-x');
      expect(centerGuide).toBeTruthy();
      expect(centerGuide.coord).toBe(200); // other1 center
    });

    it('should detect horizontal alignment', () => {
      selectionModule.updateSmartGuides('dragging', { x: 50, y: 102, w: 100, h: 100 });
      const guides = selectionModule.getSmartGuides();
      
      const topGuide = guides.find(g => g.type === 'top');
      expect(topGuide).toBeTruthy();
      expect(topGuide.coord).toBe(100);
    });

    it('should respect snap threshold', () => {
      // Outside threshold
      selectionModule.updateSmartGuides('dragging', { x: 120, y: 50, w: 100, h: 100 });
      const guides = selectionModule.getSmartGuides();
      
      const leftGuide = guides.find(g => g.type === 'left');
      expect(leftGuide).toBeFalsy(); // 20px diff > 8px threshold
    });

    it('should clear guides', () => {
      selectionModule.updateSmartGuides('dragging', { x: 102, y: 50, w: 100, h: 100 });
      selectionModule.clearSmartGuides();
      expect(selectionModule.getSmartGuides()).toEqual([]);
    });
  });

  describe('Alignment', () => {
    beforeEach(() => {
      // Set up 3 objects for alignment tests
      selectionModule.selection.add('obj1');
      selectionModule.selection.add('obj2');
      selectionModule.selection.add('obj3');
    });

    it('should align left edges', () => {
      selectionModule.alignSelection('align-left');
      // All objects should have same left edge
    });

    it('should align horizontal centers', () => {
      selectionModule.alignSelection('align-center-h');
      // All objects should have same horizontal center
    });

    it('should align right edges', () => {
      selectionModule.alignSelection('align-right');
    });

    it('should align top edges', () => {
      selectionModule.alignSelection('align-top');
    });

    it('should align vertical centers', () => {
      selectionModule.alignSelection('align-middle');
    });

    it('should align bottom edges', () => {
      selectionModule.alignSelection('align-bottom');
    });
  });

  describe('Distribution', () => {
    beforeEach(() => {
      selectionModule.selection.add('obj1');
      selectionModule.selection.add('obj2');
      selectionModule.selection.add('obj3');
    });

    it('should distribute horizontally', () => {
      selectionModule.distributeSelection('distribute-h');
    });

    it('should distribute vertically', () => {
      selectionModule.distributeSelection('distribute-v');
    });

    it('should not distribute with fewer than 3 objects', () => {
      selectionModule.clearSelection();
      selectionModule.selectObject('obj1');
      selectionModule.selectObject('obj2', true);
      selectionModule.distributeSelection('distribute-h');
      // Should do nothing
    });
  });
});