// tests/e2e/first-run.spec.js
// E2E tests for first-run experience

import { test, expect } from '@playwright/test';

test.describe('First Run', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/renderer/index.html?tbport=54321');
    await page.waitForLoadState('domcontentloaded');
    await page.evaluate(() => { document.body.tabIndex = -1; document.body.focus(); });
  });

  test('should show onboarding tour on first run', async ({ page }) => {
    // Check for tour overlay
    await expect(page.locator('.tour-overlay')).toBeVisible({ timeout: 5000 });
    
    // Should have tour steps
    const steps = page.locator('.tour-step');
    expect(await steps.count()).toBeGreaterThan(0);
  });

  test('should complete tour when clicking next', async ({ page }) => {
    await expect(page.locator('.tour-overlay')).toBeVisible();
    
    // Click through tour steps
    const nextBtn = page.locator('.tour-next');
    while (await nextBtn.isVisible()) {
      await nextBtn.click();
      await page.waitForTimeout(100);
    }
    
    // Tour should complete
    await expect(page.locator('.tour-overlay')).toBeHidden();
    
    // Should persist completion
    await page.reload();
    await expect(page.locator('.tour-overlay')).toBeHidden();
  });

  test('should skip tour with escape', async ({ page }) => {
    await expect(page.locator('.tour-overlay')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.tour-overlay')).toBeHidden();
  });

  test('should seed board with hero widget', async ({ page }) => {
    // Hero widget should be present
    await expect(page.locator('#hero')).toBeVisible();
    await expect(page.locator('#hero .title')).toContainText('AKRA');
  });
});