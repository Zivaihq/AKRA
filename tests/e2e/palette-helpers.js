// tests/e2e/palette-helpers.js
// The command palette lives in the typing-bar drawer, which is a cross-origin
// iframe. These helpers drive the real UI once instead of duplicating the
// frame plumbing in every spec.

import { expect } from '@playwright/test';

export function barFrame(page) {
  return page.frameLocator('#typingBar');
}

export async function waitForBar(page) {
  // The drawer toggle is the quickest signal that the bar's React bundle has
  // mounted. It can be visually clipped at some viewport widths, so only
  // require that it exists.
  await barFrame(page)
    .locator('[title="Open drawer"], [aria-label="Open drawer"], [title="Close drawer"], [aria-label="Close drawer"]')
    .first()
    .waitFor({ state: 'attached', timeout: 30000 });
}

// The 4-step tour schedules itself after load and opens the drawer. Seed the
// completion flags before any page script runs so specs start on a clean board.
export async function skipTour(page) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('wb:v1:tourCompleted', '1');
      localStorage.setItem('argon:onboarded:v1', '1');
    } catch (_) {}
  });
}

export async function focusBoard(page) {
  await page.evaluate(() => {
    document.body.tabIndex = -1;
    document.body.focus();
  });
}

export async function openPalette(page) {
  await waitForBar(page);
  await focusBoard(page);
  await page.keyboard.press('Meta+KeyK');
  const input = barFrame(page).locator('.orbit-palette-input');
  await expect(input).toBeVisible({ timeout: 10000 });
  return input;
}

export function paletteItem(page, label) {
  return barFrame(page)
    .locator('.orbit-palette-item')
    .filter({ hasText: label })
    .first();
}

// Type a query and wait for a matching row to render, then press Enter.
export async function runPaletteQuery(page, query, label) {
  const input = await openPalette(page);
  await input.fill(query);
  const item = paletteItem(page, label);
  await expect(item).toBeVisible({ timeout: 8000 });
  await input.press('Enter');
}

export async function createNote(page) {
  const count = await page.locator('.obj-note').count();
  await runPaletteQuery(page, 'new note', 'New Note');
  await expect(page.locator('.obj-note')).toHaveCount(count + 1, { timeout: 8000 });
  // Let the camera settle after the initial fit so drag coordinates stay put.
  await page.waitForTimeout(400);
  await focusBoard(page);
}
