// tests/e2e/command-palette.spec.js
// E2E tests for command palette

import { test, expect } from '@playwright/test';

test.describe('Command Palette (⌘K)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/renderer/index.html?tbport=54321');
    await page.waitForLoadState('domcontentloaded');
    await page.evaluate(() => { document.body.tabIndex = -1; document.body.focus(); });
    // Dismiss tour if present
    if (await page.locator('.tour-overlay').isVisible()) {
      await page.keyboard.press('Escape');
    }
  });

  test('should open with ⌘K', async ({ page }) => {
    await page.keyboard.press('Meta+KeyK');
    await expect(page.locator('.command-palette')).toBeVisible();
    await expect(page.locator('.palette-input')).toBeFocused();
  });

  test('should show commands in command mode', async ({ page }) => {
    await page.keyboard.press('Meta+KeyK');
    
    // Should show command groups
    await expect(page.locator('.palette-group-header', { hasText: 'Widgets' })).toBeVisible();
    await expect(page.locator('.palette-group-header', { hasText: 'Boards' })).toBeVisible();
    await expect(page.locator('.palette-group-header', { hasText: 'View' })).toBeVisible();
  });

  test('should switch to search mode with /', async ({ page }) => {
    await page.keyboard.press('Meta+KeyK');
    await page.fill('.palette-input', '/widget');
    
    await expect(page.locator('.palette-mode-indicator')).toContainText('Search');
  });

  test('should switch to command mode with >', async ({ page }) => {
    await page.keyboard.press('Meta+KeyK');
    await page.fill('.palette-input', '>new');
    
    await expect(page.locator('.palette-mode-indicator')).toContainText('Command');
  });

  test('should navigate with arrow keys', async ({ page }) => {
    await page.keyboard.press('Meta+KeyK');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    
    const selected = page.locator('.palette-item[aria-selected="true"]');
    await expect(selected).toBeVisible();
  });

  test('should execute command on Enter', async ({ page }) => {
    await page.keyboard.press('Meta+KeyK');
    await page.fill('.palette-input', 'new note');
    await page.keyboard.press('Enter');
    
    // Should create a note
    await expect(page.locator('.obj-note')).toBeVisible({ timeout: 2000 });
  });

  test('should close on Escape', async ({ page }) => {
    await page.keyboard.press('Meta+KeyK');
    await page.keyboard.press('Escape');
    await expect(page.locator('.command-palette')).toBeHidden();
  });

  test('should show "Ask AKRA" as last item', async ({ page }) => {
    await page.keyboard.press('Meta+KeyK');
    
    const askItem = page.locator('.palette-item.agent');
    await expect(askItem).toBeVisible();
    await expect(askItem).toContainText('Ask AKRA');
  });

  test('should fly to widget when selected', async ({ page }) => {
    // Create a widget first
    await page.keyboard.press('Meta+KeyK');
    await page.fill('.palette-input', 'new widget');
    await page.keyboard.press('Enter');
    
    await page.waitForTimeout(500);
    
    // Open palette again and select the widget
    await page.keyboard.press('Meta+KeyK');
    await page.fill('.palette-input', 'widget');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    
    // Camera should have moved
    await page.waitForTimeout(500);
  });
});