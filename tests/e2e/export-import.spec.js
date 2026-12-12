// tests/e2e/export-import.spec.js
// E2E tests for exporting the current board from the command palette.

import { test, expect } from '@playwright/test';
import { createNote, openPalette, paletteItem, focusBoard, skipTour } from './palette-helpers.js';

test.describe('Board export', () => {
  test.beforeEach(async ({ page }) => {
    await skipTour(page);
    await page.goto('/renderer/index.html?tbport=54321', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('domcontentloaded');
    await focusBoard(page);
  });

  test('should export the board as a .akra download', async ({ page }) => {
    await createNote(page);

    const input = await openPalette(page);
    await input.fill('export board');
    await expect(paletteItem(page, 'Export Board')).toBeVisible({ timeout: 8000 });

    const downloadPromise = page.waitForEvent('download', { timeout: 10000 });
    await input.press('Enter');
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/\.akra$/);
    const stream = await download.createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));

    expect(payload.format).toBe('akra');
    expect(payload.version).toBe(1);
    expect(payload.board).toBeTruthy();
  });

  test('should include board notes in the export payload', async ({ page }) => {
    await createNote(page);

    const input = await openPalette(page);
    await input.fill('export board');
    const downloadPromise = page.waitForEvent('download', { timeout: 10000 });
    await input.press('Enter');
    const download = await downloadPromise;

    const stream = await download.createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));

    const notes = Object.values(payload.board.notes || {});
    expect(notes.length).toBeGreaterThan(0);
  });
});
