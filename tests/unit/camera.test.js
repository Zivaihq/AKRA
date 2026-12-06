// tests/unit/camera.test.js
// Unit tests for camera math

import { describe, it, expect } from 'vitest';

// Camera implementation (extracted from index.html)
const CONFIG = {
  minScale: 0.08,
  maxScale: 24,
};

function createCamera() {
  return {
    scale: 1,
    x: 0,
    y: 0,
    
    screenToWorld(sx, sy) {
      return { x: (sx - this.x) / this.scale, y: (sy - this.y) / this.scale };
    },
    
    worldToScreen(wx, wy) {
      return { x: wx * this.scale + this.x, y: wy * this.scale + this.y };
    },
    
    zoomAt(sx, sy, factor) {
      const target = Math.max(CONFIG.minScale, Math.min(CONFIG.maxScale, this.scale * factor));
      const applied = target / this.scale;
      if (applied === 1) return false;
      this.x = sx - (sx - this.x) * applied;
      this.y = sy - (sy - this.y) * applied;
      this.scale = target;
      return true;
    },
    
    pan(dx, dy) {
      this.x += dx;
      this.y += dy;
    },
    
    fitToBounds(minX, minY, maxX, maxY, viewWidth, viewHeight, padding = 50) {
      const contentWidth = maxX - minX;
      const contentHeight = maxY - minY;
      
      if (contentWidth <= 0 || contentHeight <= 0) return false;
      
      const scaleX = (viewWidth - padding * 2) / contentWidth;
      const scaleY = (viewHeight - padding * 2) / contentHeight;
      const targetScale = Math.min(scaleX, scaleY, CONFIG.maxScale);
      
      const centerX = minX + contentWidth / 2;
      const centerY = minY + contentHeight / 2;
      
      this.x = viewWidth / 2 - centerX * targetScale;
      this.y = viewHeight / 2 - centerY * targetScale;
      this.scale = Math.max(targetScale, CONFIG.minScale);
      
      return true;
    },
  };
}

describe('Camera Math', () => {
  let camera;
  
  beforeEach(() => {
    camera = createCamera();
  });

  describe('Coordinate Transformations', () => {
    it('should convert screen to world', () => {
      camera.scale = 2;
      camera.x = 100;
      camera.y = 50;
      
      const world = camera.screenToWorld(300, 250);
      expect(world.x).toBe(100);
      expect(world.y).toBe(100);
    });

    it('should convert world to screen', () => {
      camera.scale = 2;
      camera.x = 100;
      camera.y = 50;
      
      const screen = camera.worldToScreen(100, 100);
      expect(screen.x).toBe(300);
      expect(screen.y).toBe(250);
    });

    it('should handle identity transform', () => {
      camera.scale = 1;
      camera.x = 0;
      camera.y = 0;
      
      const world = camera.screenToWorld(100, 100);
      expect(world.x).toBe(100);
      expect(world.y).toBe(100);
      
      const screen = camera.worldToScreen(100, 100);
      expect(screen.x).toBe(100);
      expect(screen.y).toBe(100);
    });

    it('should be invertible', () => {
      camera.scale = 1.5;
      camera.x = -50;
      camera.y = 25;
      
      const original = { x: 123, y: 456 };
      const screen = camera.worldToScreen(original.x, original.y);
      const back = camera.screenToWorld(screen.x, screen.y);
      
      expect(back.x).toBeCloseTo(original.x, 5);
      expect(back.y).toBeCloseTo(original.y, 5);
    });
  });

  describe('Zoom', () => {
    it('should zoom in at point', () => {
      camera.x = 0;
      camera.y = 0;
      camera.scale = 1;
      
      // Zoom 2x at screen center (400, 300)
      camera.zoomAt(400, 300, 2);
      
      expect(camera.scale).toBe(2);
      // The world point under the cursor stays at the same screen position
      const anchor = camera.worldToScreen(400, 300);
      expect(anchor.x).toBe(400);
      expect(anchor.y).toBe(300);
    });

    it('should zoom out', () => {
      camera.scale = 2;
      camera.x = 0;
      camera.y = 0;
      
      camera.zoomAt(400, 300, 0.5);
      
      expect(camera.scale).toBe(1);
    });

    it('should clamp to min scale', () => {
      camera.scale = 0.1;
      camera.zoomAt(0, 0, 0.5);
      expect(camera.scale).toBe(CONFIG.minScale);
    });

    it('should clamp to max scale', () => {
      camera.scale = 20;
      camera.zoomAt(0, 0, 2);
      expect(camera.scale).toBe(CONFIG.maxScale);
    });

    it('should zoom toward mouse position', () => {
      camera.scale = 1;
      camera.x = 0;
      camera.y = 0;
      
      // Zoom at top-left
      camera.zoomAt(0, 0, 2);
      
      // World origin should stay at screen (0,0)
      const screen = camera.worldToScreen(0, 0);
      expect(screen.x).toBe(0);
      expect(screen.y).toBe(0);
    });
  });

  describe('Pan', () => {
    it('should pan correctly', () => {
      camera.pan(100, 50);
      expect(camera.x).toBe(100);
      expect(camera.y).toBe(50);
    });

    it('should accumulate pans', () => {
      camera.pan(10, 20);
      camera.pan(5, -10);
      expect(camera.x).toBe(15);
      expect(camera.y).toBe(10);
    });
  });

  describe('Fit to Bounds', () => {
    it('should fit content to view', () => {
      camera.fitToBounds(0, 0, 1000, 1000, 800, 600);
      
      // Should be scaled to fit with padding
      expect(camera.scale).toBeLessThan(1);
      expect(camera.scale).toBeGreaterThan(0);
      
      // Content should be centered
      const centerScreen = camera.worldToScreen(500, 500);
      expect(centerScreen.x).toBeCloseTo(400, 1);
      expect(centerScreen.y).toBeCloseTo(300, 1);
    });

    it('should handle wide content', () => {
      camera.fitToBounds(0, 0, 2000, 500, 800, 600);
      
      // Limited by width
      expect(camera.scale).toBeLessThan(0.4);
    });

    it('should handle tall content', () => {
      camera.fitToBounds(0, 0, 500, 2000, 800, 600);
      
      // Limited by height
      expect(camera.scale).toBeLessThan(0.3);
    });

    it('should respect min scale', () => {
      camera.fitToBounds(0, 0, 10000, 10000, 800, 600);
      expect(camera.scale).toBeGreaterThanOrEqual(CONFIG.minScale);
    });

    it('should handle empty bounds', () => {
      const result = camera.fitToBounds(0, 0, 0, 0, 800, 600);
      expect(result).toBe(false);
    });
  });
});