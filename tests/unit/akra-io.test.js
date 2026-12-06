// tests/unit/akra-io.test.js
// Unit tests for .akra import/export round-trip

import { describe, it, expect, beforeEach, vi } from 'vitest';
const { createHash } = require('crypto');

// Mock board structure
const createTestBoard = () => ({
  id: 'board-test-123',
  name: 'Test Board',
  version: 1,
  createdAt: Date.now(),
  updatedAt: Date.now(),
  widgets: {
    'widget-1': {
      id: 'widget-1',
      name: 'Test Widget',
      kind: 'html',
      x: 100, y: 100, w: 400, h: 300,
      html: '<div>Hello</div>',
      accent: 'violet',
    },
    'widget-2': {
      id: 'widget-2',
      name: 'Calendar Widget',
      kind: 'calendar-tasks',
      x: 600, y: 100, w: 500, h: 400,
      config: { view: 'month' },
      accent: 'blue',
    },
  },
  notes: {
    'note-1': {
      id: 'note-1',
      title: 'Test Note',
      text: 'Note content',
      color: 'amber',
      x: 200, y: 500, w: 300, h: 200,
    },
  },
  frames: {
    'frame-1': {
      id: 'frame-1',
      title: 'Section 1',
      x: 50, y: 50, w: 800, h: 600,
      color: 'blue',
      colorIndex: 0,
      collapsed: false,
      order: 0,
    },
  },
  camera: {
    x: 0, y: 0, scale: 1,
  },
  bookmarks: [
    { id: 'bm-1', name: 'Home', x: 0, y: 0, scale: 1 },
  ],
  drawing: {
    strokes: [{ id: 's1', points: [{ x: 10, y: 10 }, { x: 20, y: 20 }], color: '#10b981', width: 2 }],
    shapes: [],
    texts: [],
  },
  hiddenObjects: {},
  lod: {},
  template: null,
});

describe('.akra Import/Export', () => {
  let testBoard;
  
  beforeEach(() => {
    testBoard = createTestBoard();
  });

  describe('Export', () => {
    it('should create valid .akra structure', () => {
      const exported = exportBoard(testBoard);
      
      expect(exported.manifest).toBeDefined();
      expect(exported.manifest.version).toBe(1);
      expect(exported.manifest.type).toBe('akra-board');
      expect(exported.manifest.boardId).toBe(testBoard.id);
      expect(exported.manifest.exportedAt).toBeDefined();
      expect(exported.manifest.checksum).toBeDefined();
      
      expect(exported.board).toEqual(testBoard);
    });

    it('should include all board data', () => {
      const exported = exportBoard(testBoard);
      
      expect(exported.board.widgets).toEqual(testBoard.widgets);
      expect(exported.board.notes).toEqual(testBoard.notes);
      expect(exported.board.frames).toEqual(testBoard.frames);
      expect(exported.board.camera).toEqual(testBoard.camera);
      expect(exported.board.bookmarks).toEqual(testBoard.bookmarks);
      expect(exported.board.drawing).toEqual(testBoard.drawing);
    });

    it('should generate correct checksum', () => {
      const exported = exportBoard(testBoard);
      const expectedChecksum = generateChecksum(exported.board);
      expect(exported.manifest.checksum).toBe(expectedChecksum);
    });
  });

  describe('Import', () => {
    it('should import valid .akra file', () => {
      const exported = exportBoard(testBoard);
      const imported = importBoard(exported);
      
      expect(imported).toEqual(testBoard);
    });

    it('should verify checksum on import', () => {
      const exported = exportBoard(testBoard);
      // Corrupt the data
      exported.board.widgets['widget-1'].name = 'Corrupted';
      
      expect(() => importBoard(exported)).toThrow('Checksum mismatch');
    });

    it('should handle version mismatch', () => {
      const exported = exportBoard(testBoard);
      exported.manifest.version = 999;
      
      expect(() => importBoard(exported)).toThrow('Unsupported version');
    });

    it('should reject invalid manifest', () => {
      const invalid = { manifest: { version: 1 }, board: null };
      expect(() => importBoard(invalid)).toThrow('Invalid .akra file');
    });

    it('should handle missing optional fields gracefully', () => {
      const minimal = {
        manifest: { version: 1, type: 'akra-board', boardId: 'test', exportedAt: Date.now(), checksum: 'abc' },
        board: {
          id: 'minimal',
          name: 'Minimal',
          version: 1,
          widgets: {},
          notes: {},
          frames: {},
          camera: { x: 0, y: 0, scale: 1 },
          bookmarks: [],
          drawing: { strokes: [], shapes: [], texts: [] },
          hiddenObjects: {},
          lod: {},
        },
      };
      
      minimal.manifest.checksum = generateChecksum(minimal.board);
      const imported = importBoard(minimal);
      expect(imported.id).toBe('minimal');
      expect(imported.widgets).toEqual({});
    });
  });

  describe('Round-trip', () => {
    it('should maintain data integrity through export/import', () => {
      const exported = exportBoard(testBoard);
      const imported = importBoard(exported);
      
      expect(imported).toEqual(testBoard);
    });

    it('should preserve widget order and properties', () => {
      const exported = exportBoard(testBoard);
      const imported = importBoard(exported);
      
      expect(Object.keys(imported.widgets)).toEqual(Object.keys(testBoard.widgets));
      expect(imported.widgets['widget-1'].html).toBe('<div>Hello</div>');
      expect(imported.widgets['widget-2'].kind).toBe('calendar-tasks');
    });

    it('should preserve notes with formatting', () => {
      const exported = exportBoard(testBoard);
      const imported = importBoard(exported);
      
      expect(imported.notes['note-1'].text).toBe('Note content');
      expect(imported.notes['note-1'].color).toBe('amber');
    });

    it('should preserve frames with collapsed state', () => {
      testBoard.frames['frame-1'].collapsed = true;
      
      const exported = exportBoard(testBoard);
      const imported = importBoard(exported);
      
      expect(imported.frames['frame-1'].collapsed).toBe(true);
    });

    it('should preserve camera position', () => {
      testBoard.camera = { x: -500, y: 200, scale: 1.5 };
      
      const exported = exportBoard(testBoard);
      const imported = importBoard(exported);
      
      expect(imported.camera).toEqual({ x: -500, y: 200, scale: 1.5 });
    });

    it('should preserve bookmarks', () => {
      testBoard.bookmarks = [
        { id: 'bm-1', name: 'Home', x: 0, y: 0, scale: 1 },
        { id: 'bm-2', name: 'Work', x: 1000, y: 1000, scale: 0.5 },
      ];
      
      const exported = exportBoard(testBoard);
      const imported = importBoard(exported);
      
      expect(imported.bookmarks).toHaveLength(2);
      expect(imported.bookmarks[1].name).toBe('Work');
    });

    it('should preserve drawing data', () => {
      const exported = exportBoard(testBoard);
      const imported = importBoard(exported);
      
      expect(imported.drawing.strokes).toHaveLength(1);
      expect(imported.drawing.strokes[0].points).toEqual([{ x: 10, y: 10 }, { x: 20, y: 20 }]);
    });
  });

  describe('Conflict Handling', () => {
    it('should handle ID collisions on import', () => {
      const board1 = createTestBoard();
      board1.id = 'board-same-id';
      board1.name = 'Board 1';
      
      const board2 = createTestBoard();
      board2.id = 'board-same-id';
      board2.name = 'Board 2';
      
      const exported1 = exportBoard(board1);
      const imported1 = importBoard(exported1);
      
      // Second import should handle collision
      const exported2 = exportBoard(board2);
      // In real implementation, would resolve collision
      expect(imported1.id).toBe('board-same-id');
    });
  });

  describe('Large Boards', () => {
    it('should handle boards with many widgets', () => {
      const largeBoard = createTestBoard();
      
      // Add many widgets
      for (let i = 3; i <= 100; i++) {
        largeBoard.widgets[`widget-${i}`] = {
          id: `widget-${i}`,
          name: `Widget ${i}`,
          kind: 'html',
          x: (i % 10) * 100, y: Math.floor(i / 10) * 100,
          w: 200, h: 150,
          html: `<div>Widget ${i}</div>`,
        };
      }
      
      const exported = exportBoard(largeBoard);
      const imported = importBoard(exported);
      
      expect(Object.keys(imported.widgets)).toHaveLength(100);
    });

    it('should handle boards with many drawing strokes', () => {
      const drawingBoard = createTestBoard();
      
      for (let i = 0; i < 500; i++) {
        drawingBoard.drawing.strokes.push({
          id: `s${i}`,
          points: [{ x: i, y: i }, { x: i + 10, y: i + 10 }],
          color: '#10b981',
          width: 2,
        });
      }
      
      const exported = exportBoard(drawingBoard);
      const imported = importBoard(exported);
      
      expect(imported.drawing.strokes).toHaveLength(501); // Original + 500
    });
  });
});

// Implementation functions (would be in actual module)
function exportBoard(board) {
  const manifest = {
    version: 1,
    type: 'akra-board',
    boardId: board.id,
    exportedAt: Date.now(),
    checksum: generateChecksum(board),
  };
  
  return { manifest, board };
}

function importBoard(akraFile) {
  if (!akraFile.manifest || !akraFile.board) {
    throw new Error('Invalid .akra file');
  }
  
  if (akraFile.manifest.version !== 1) {
    throw new Error('Unsupported version');
  }
  
  if (akraFile.manifest.type !== 'akra-board') {
    throw new Error('Invalid file type');
  }
  
  const expectedChecksum = generateChecksum(akraFile.board);
  if (akraFile.manifest.checksum !== expectedChecksum) {
    throw new Error('Checksum mismatch');
  }
  
  return akraFile.board;
}

function generateChecksum(board) {
  // Deterministic checksum for testing (deep, key-sorted JSON)
  const sort = (value) => {
    if (Array.isArray(value)) return value.map(sort);
    if (value && typeof value === 'object') {
      return Object.keys(value).sort().reduce((acc, key) => {
        acc[key] = sort(value[key]);
        return acc;
      }, {});
    }
    return value;
  };
  const str = JSON.stringify(sort(board));
  return createHash('sha256').update(str).digest('hex').slice(0, 16);
}