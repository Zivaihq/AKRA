// tests/e2e/lod.spec.js
// E2E tests for LOD rendering

import { test, expect } from '@playwright/test';
import { createNote, focusBoard, skipTour, waitForBar } from './palette-helpers.js';

test.describe('LOD Rendering', () => {
  test.beforeEach(async ({ page }) => {
    await skipTour(page);
    await page.goto('/renderer/index.html?tbport=54321', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('domcontentloaded');
    // The bar mounts last and its prompt takes focus; wait for it, then hand
    // keyboard control back to the board so zoom shortcuts work.
    await waitForBar(page);
    // The drawer can auto-open for sign-in just after mount and focus the bar.
    await page.waitForTimeout(600);
    await focusBoard(page);
  });

  test('should suspend widgets when zoomed out', async ({ page }) => {
    // Create a few notes
    for (let i = 0; i < 3; i++) {
      await createNote(page);
    }

    await page.waitForTimeout(500);

    // Zoom out significantly
    await page.keyboard.press('Meta+-');
    await page.keyboard.press('Meta+-');
    await page.keyboard.press('Meta+-');

    await page.waitForTimeout(500);

    // Check LOD state
    const lodActive = await page.evaluate(() => {
      return document.querySelectorAll('[data-lod="true"]').length > 0;
    });

    expect(lodActive).toBe(true);
  });

  test('should restore widgets when zoomed in', async ({ page }) => {
    // First zoom out
    await page.keyboard.press('Meta+-');
    await page.keyboard.press('Meta+-');
    await page.keyboard.press('Meta+-');
    await page.waitForTimeout(300);

    // Then zoom back in (0 resets to 100% and clears the LOD state)
    await page.keyboard.press('0');
    await page.waitForTimeout(800);

    const lodActive = await page.evaluate(() => {
      return document.querySelectorAll('[data-lod="true"]').length > 0;
    });

    expect(lodActive).toBe(false);
  });
});
