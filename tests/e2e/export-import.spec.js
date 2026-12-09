// tests/e2e/export-import.spec.js
// E2E tests for export/import

import { test, expect } from '@playwright/test';

test.describe('Export/Import', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/renderer/index.html?tbport=54321');
    await page.waitForLoadState('domcontentloaded');
    await page.evaluate(() => { document.body.tabIndex = -1; document.body.focus(); });
    if (await page.locator('.tour-overlay').isVisible()) {
      await page.keyboard.press('Escape');
    }
  });

  test('should export board via palette', async ({ page }) => {
    // Create some content
    await page.keyboard.press('Meta+KeyK');
    await page.fill('.palette-input', 'new note');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(500);
    
    // Export via palette
    await page.keyboard.press('Meta+KeyK');
    await page.fill('.palette-input', 'export board');
    await page.keyboard.press('Enter');
    
    // Should trigger download
    await page.waitForTimeout(1000);
  });

  test('should handle import', async ({ page }) => {
    // This would need a file to import
    // Test the import flow
    await page.keyboard.press('Meta+KeyK');
    await page.fill('.palette-input', 'import board');
    await page.keyboard.press('Enter');
    
    // Should show file picker or import UI
    await page.waitForTimeout(500);
  });
});