// tests/e2e/board-operations.spec.js
// E2E tests for board operations

import { test, expect } from '@playwright/test';

test.describe('Board Operations', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');
    if (await page.locator('.tour-overlay').isVisible()) {
      await page.keyboard.press('Escape');
    }
  });

  test('should create widget via palette', async ({ page }) => {
    await page.keyboard.press('Meta+KeyK');
    await page.fill('.palette-input', 'new note');
    await page.keyboard.press('Enter');
    
    await expect(page.locator('.obj-note')).toBeVisible({ timeout: 2000 });
  });

  test('should move widget', async ({ page }) => {
    // Create a note
    await page.keyboard.press('Meta+KeyK');
    await page.fill('.palette-input', 'new note');
    await page.keyboard.press('Enter');
    
    await page.waitForTimeout(500);
    
    // Get note position
    const note = page.locator('.obj-note').first();
    const initialBox = await note.boundingBox();
    
    // Drag note
    await note.dragTo(page.locator('#board'), {
      sourcePosition: { x: initialBox.width / 2, y: initialBox.height / 2 },
      targetPosition: { x: initialBox.x + 200, y: initialBox.y + 150 },
    });
    
    await page.waitForTimeout(300);
    
    const newBox = await note.boundingBox();
    expect(newBox.x).not.toBe(initialBox.x);
  });

  test('should undo with ⌘Z', async ({ page }) => {
    // Create and move a note
    await page.keyboard.press('Meta+KeyK');
    await page.fill('.palette-input', 'new note');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(500);
    
    const note = page.locator('.obj-note').first();
    const initialBox = await note.boundingBox();
    
    // Move it
    await note.dragTo(page.locator('#board'), {
      targetPosition: { x: 500, y: 500 },
    });
    await page.waitForTimeout(300);
    
    // Undo
    await page.keyboard.press('Meta+KeyZ');
    await page.waitForTimeout(300);
    
    const afterUndo = await note.boundingBox();
    expect(Math.abs(afterUndo.x - initialBox.x)).toBeLessThan(10);
  });

  test('should redo with ⇧⌘Z', async ({ page }) => {
    await page.keyboard.press('Meta+KeyK');
    await page.fill('.palette-input', 'new note');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(500);
    
    const note = page.locator('.obj-note').first();
    const initialBox = await note.boundingBox();
    
    // Move it
    await note.dragTo(page.locator('#board'), {
      targetPosition: { x: 500, y: 500 },
    });
    await page.waitForTimeout(300);
    
    // Undo
    await page.keyboard.press('Meta+KeyZ');
    await page.waitForTimeout(300);
    
    // Redo
    await page.keyboard.press('Meta+Shift+KeyZ');
    await page.waitForTimeout(300);
    
    const afterRedo = await note.boundingBox();
    expect(Math.abs(afterRedo.x - 500)).toBeLessThan(10);
  });

  test('should show toast on undo', async ({ page }) => {
    await page.keyboard.press('Meta+KeyK');
    await page.fill('.palette-input', 'new note');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(500);
    
    const note = page.locator('.obj-note').first();
    await note.dragTo(page.locator('#board'), { targetPosition: { x: 500, y: 500 } });
    await page.waitForTimeout(300);
    
    await page.keyboard.press('Meta+KeyZ');
    
    await expect(page.locator('.orb-toast')).toContainText('Undid:');
  });
});