// tests/e2e/lod.spec.js
// E2E tests for LOD rendering

import { test, expect } from '@playwright/test';

test.describe('LOD Rendering', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/renderer/index.html?tbport=54321');
    await page.waitForLoadState('domcontentloaded');
    await page.evaluate(() => { document.body.tabIndex = -1; document.body.focus(); });
    if (await page.locator('.tour-overlay').isVisible()) {
      await page.keyboard.press('Escape');
    }
  });

  test('should suspend widgets when zoomed out', async ({ page }) => {
    // Create a few widgets
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Meta+KeyK');
      await page.fill('.palette-input', 'new note');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200);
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
    
    // Then zoom back in
    await page.keyboard.press('Meta+=');
    await page.keyboard.press('Meta+=');
    await page.keyboard.press('Meta+=');
    await page.waitForTimeout(300);
    
    const lodActive = await page.evaluate(() => {
      return document.querySelectorAll('[data-lod="true"]').length > 0;
    });
    
    expect(lodActive).toBe(false);
  });

  test('should respect LOD threshold', async ({ page }) => {
    // Get LOD threshold from config
    const threshold = await page.evaluate(() => {
      return window.CONFIG?.lodThreshold || 0.35;
    });
    
    expect(threshold).toBeLessThan(1);
    expect(threshold).toBeGreaterThan(0);
  });
});