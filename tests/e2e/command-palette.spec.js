// tests/e2e/command-palette.spec.js
// E2E tests for the command palette that lives in the typing-bar drawer.

import { test, expect } from '@playwright/test';
import {
  barFrame,
  createNote,
  openPalette,
  paletteItem,
  waitForBar,
  focusBoard,
  skipTour,
} from './palette-helpers.js';

test.describe('Command Palette (⌘K)', () => {
  test.beforeEach(async ({ page }) => {
    await skipTour(page);
    await page.goto('/renderer/index.html?tbport=54321', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('domcontentloaded');
    await focusBoard(page);
  });

  test('should open with ⌘K', async ({ page }) => {
    const input = await openPalette(page);
    await expect(input).toBeFocused();
    await expect(barFrame(page).locator('.orbit-palette')).toBeVisible();
  });

  test('should show commands for an empty query', async ({ page }) => {
    await openPalette(page);
    const bar = barFrame(page);

    await expect(bar.locator('.orbit-palette-group').first()).toHaveText('Commands');
    await expect(paletteItem(page, 'New Note')).toBeVisible();
    await expect(paletteItem(page, 'New Widget')).toBeVisible();
    await expect(paletteItem(page, 'Auto Arrange Widgets')).toBeVisible();
  });

  test('should match command keywords', async ({ page }) => {
    const input = await openPalette(page);
    await input.fill('sticky');

    await expect(paletteItem(page, 'New Note')).toBeVisible();
    await expect(paletteItem(page, 'New Frame')).toHaveCount(0);
  });

  test('should include notes in search results', async ({ page }) => {
    await createNote(page);

    const input = await openPalette(page);
    await input.fill('new note');

    const bar = barFrame(page);
    await expect(bar.locator('.orbit-palette-group').filter({ hasText: 'Notes' })).toBeVisible();
    const noteRows = bar.locator('.orbit-palette-item').filter({
      has: bar.locator('.sub', { hasText: 'Note' }),
    });
    await expect(noteRows).toHaveCount(1);
  });

  test('should navigate with arrow keys', async ({ page }) => {
    await openPalette(page);
    const items = barFrame(page).locator('.orbit-palette-item');

    await expect(items.first()).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(1)).toHaveAttribute('aria-selected', 'true');
  });

  test('should execute command on Enter', async ({ page }) => {
    await createNote(page);
    await expect(page.locator('.obj-note')).toBeVisible({ timeout: 2000 });
  });

  test('should close on Escape', async ({ page }) => {
    await openPalette(page);
    await page.keyboard.press('Escape');
    await expect(barFrame(page).locator('.orbit-palette-input')).toBeHidden();
  });

  test('should open from the drawer launcher', async ({ page }) => {
    await waitForBar(page);
    await barFrame(page).locator('.orbit-palette-launch').evaluate(el => el.click());
    await expect(barFrame(page).locator('.orbit-palette-input')).toBeVisible({ timeout: 8000 });
  });
});
