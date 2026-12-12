// tests/e2e/first-run.spec.js
// E2E tests for first-run experience

import { test, expect } from '@playwright/test';

test.describe('First Run', () => {
  test.beforeEach(async ({ page }) => {
    // Force a genuine first run once per tab, but keep completion across the
    // in-test reload that checks persistence. A per-test nonce makes the reset
    // happen even if a worker reuses its session storage.
    const tourNonce = `${Date.now()}-${Math.random()}`;
    await page.addInitScript((nonce) => {
      try {
        if (sessionStorage.getItem('akra:e2e-tour-reset') !== nonce) {
          sessionStorage.setItem('akra:e2e-tour-reset', nonce);
          localStorage.removeItem('wb:v1:tourCompleted');
          localStorage.removeItem('argon:onboarded:v1');
        }
      } catch (_) {}
    }, tourNonce);
    await page.goto('/renderer/index.html?tbport=54321', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('domcontentloaded');
    await page.evaluate(() => { document.body.tabIndex = -1; document.body.focus(); });
  });

  test('should show onboarding tour on first run', async ({ page }) => {
    // Check for tour overlay (the active class is what makes it visible)
    await expect(page.locator('.tour-overlay.active')).toBeVisible({ timeout: 25000 });
    
    // Should have tour steps
    const steps = page.locator('.tour-step');
    expect(await steps.count()).toBeGreaterThan(0);
  });

  test('should complete tour when clicking next', async ({ page }) => {
    await expect(page.locator('.tour-overlay.active')).toBeVisible({ timeout: 25000 });
    
    // Click through tour steps. Dispatch on the element so the drawer that
    // opens on first run cannot intercept the pointer mid-tour.
    const nextBtn = page.locator('.tour-next');
    for (let i = 0; i < 6; i++) {
      if (!(await page.locator('.tour-overlay').evaluate(el => el.classList.contains('active')))) break;
      await nextBtn.evaluate(el => el.click());
      await page.waitForTimeout(150);
    }
    
    // Tour should complete
    await expect(page.locator('.tour-overlay')).toBeHidden();
    
    // Should persist completion
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('.tour-overlay')).toBeHidden();
  });

  test('should skip tour with escape', async ({ page }) => {
    await expect(page.locator('.tour-overlay.active')).toBeVisible({ timeout: 25000 });
    // The typing bar owns focus on load, so fire the key at the window instead
    // of depending on which frame currently has it.
    await page.evaluate(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await expect(page.locator('.tour-overlay')).toBeHidden();
  });

  test('should seed board with hero widget', async ({ page }) => {
    // Hero widget should be present
    await expect(page.locator('#hero')).toBeVisible();
    await expect(page.locator('#hero .title')).toContainText('AKRA');
  });
});