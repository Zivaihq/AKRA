// tests/e2e/board-operations.spec.js
// E2E tests for board operations

import { test, expect } from '@playwright/test';
import { createNote, focusBoard, skipTour } from './palette-helpers.js';

async function dragBy(page, locator, dx, dy) {
  const box = await locator.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 12 });
  await page.mouse.up();
}

test.describe('Board Operations', () => {
  test.beforeEach(async ({ page }) => {
    await skipTour(page);
    await page.goto('/renderer/index.html?tbport=54321', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('domcontentloaded');
    await focusBoard(page);
  });

  test('should create widget via palette', async ({ page }) => {
    await createNote(page);
    await expect(page.locator('.obj-note').first()).toBeVisible({ timeout: 2000 });
  });

  test('should move widget', async ({ page }) => {
    await createNote(page);

    const note = page.locator('.obj-note').first();
    const initialBox = await note.boundingBox();

    // Drag note by a fixed offset
    await dragBy(page, note, 160, 120);
    await page.waitForTimeout(300);

    const newBox = await note.boundingBox();
    expect(newBox.x).not.toBe(initialBox.x);
  });

  test('should undo with ⌘Z', async ({ page }) => {
    await createNote(page);

    const note = page.locator('.obj-note').first();
    const initialBox = await note.boundingBox();

    // Move it
    await dragBy(page, note, 160, 120);
    await page.waitForTimeout(300);

    // Undo
    await page.keyboard.press('Meta+KeyZ');
    await page.waitForTimeout(300);

    const afterUndo = await note.boundingBox();
    expect(Math.abs(afterUndo.x - initialBox.x)).toBeLessThan(10);
  });

  test('should redo with ⇧⌘Z', async ({ page }) => {
    await createNote(page);

    const note = page.locator('.obj-note').first();

    // Move it
    await dragBy(page, note, 160, 120);
    await page.waitForTimeout(300);
    const movedBox = await note.boundingBox();

    // Undo
    await page.keyboard.press('Meta+KeyZ');
    await page.waitForTimeout(300);

    // Redo
    await page.keyboard.press('Meta+Shift+KeyZ');
    await page.waitForTimeout(300);

    const afterRedo = await note.boundingBox();
    expect(Math.abs(afterRedo.x - movedBox.x)).toBeLessThan(10);
    expect(Math.abs(afterRedo.y - movedBox.y)).toBeLessThan(10);
  });

  test('should show toast on undo', async ({ page }) => {
    await createNote(page);

    const note = page.locator('.obj-note').first();
    await dragBy(page, note, 160, 120);
    await page.waitForTimeout(300);

    await page.keyboard.press('Meta+KeyZ');

    await expect(page.locator('.orb-toast')).toContainText('Undid:');
  });
});
