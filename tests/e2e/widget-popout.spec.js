// Every user widget can open as its own window. The board button opens a
// standalone page that mounts only that widget, sharing the board's registry.

import { test, expect } from '@playwright/test';
import { skipTour } from './palette-helpers.js';

async function seedWidgets(page, widgets) {
  await page.addInitScript((registry) => {
    try {
      localStorage.setItem('wb:v1:widgets', JSON.stringify(registry));
      localStorage.setItem('wb:v1:onDemandNativeWidgets', '1');
    } catch (_) {}
  }, widgets);
}

async function waitForBoard(page) {
  await page.locator('#typing-bar-wrap textarea').last().waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(400);
}

test.describe('widget pop-out window', () => {
  test('each widget has an open-as-separate-app button that opens only that widget', async ({ page, context }) => {
    await skipTour(page);
    await seedWidgets(page, {
      'html-1': {
        id: 'html-1',
        name: 'Test HTML',
        kind: 'html',
        html: '<div id="hello">Hello from HTML popout</div>',
        createdAt: Date.now(),
        lastSeen: Date.now(),
      },
    });
    await page.goto('/renderer/index.html?tbport=54321', { waitUntil: 'domcontentloaded' });
    await waitForBoard(page);
    await expect(page.locator('.obj.widget-app')).toHaveCount(1, { timeout: 8000 });

    const button = page.locator('.obj-name[data-for="html-1"] [data-w-popout]');
    await expect(button).toHaveAttribute('title', 'Open as separate app');
    await expect(button).toHaveAttribute('aria-label', 'Open Test HTML as a separate app');

    const popupPromise = context.waitForEvent('page');
    await button.dispatchEvent('click');
    const popup = await popupPromise;
    await popup.waitForLoadState('domcontentloaded');
    expect(popup.url()).toContain('/renderer/popout.html?id=html-1');
    await expect(popup).toHaveTitle('Test HTML');
    await expect(popup.locator('#hello')).toHaveText('Hello from HTML popout');
    // The board itself is not loaded inside the standalone window.
    await expect(popup.locator('#board')).toHaveCount(0);
  });

  test('bot chat pops out with its own bot and renders in the standalone window', async ({ page }) => {
    await skipTour(page);
    await seedWidgets(page, {
      'bot-1': {
        id: 'bot-1',
        name: 'ARGON 2',
        kind: 'widget',
        widgetId: 'bot-chat',
        botId: 'bot-1',
        createdAt: Date.now(),
        lastSeen: Date.now(),
      },
    });
    await page.context().route('http://127.0.0.1:5199/**', async (route) => {
      const url = new URL(route.request().url());
      const cors = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
        'Access-Control-Allow-Headers': 'content-type',
      };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (url.pathname === '/api/bots/bot-1') {
        return route.fulfill({
          status: 200,
          headers: { ...cors, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            bot: {
              id: 'bot-1',
              name: 'ARGON 2',
              busy: false,
              activity: 'idle',
              messages: [{ id: 'm1', role: 'bot', kind: 'text', text: 'Hello from the bot' }],
            },
          }),
        });
      }
      return route.fulfill({ status: 404, headers: { ...cors, 'Content-Type': 'application/json' }, body: '{}' });
    });

    await page.goto('/renderer/popout.html?id=bot-1', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveTitle('ARGON 2');
    await expect(page.locator('.chat')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.bubble', { hasText: 'Hello from the bot' })).toBeVisible({ timeout: 10000 });
  });

  test('website widgets still open their site directly', async ({ page }) => {
    await skipTour(page);
    await seedWidgets(page, {
      'url-1': {
        id: 'url-1',
        name: 'UXDuck',
        kind: 'url',
        url: 'https://example.com/duck',
        createdAt: Date.now(),
        lastSeen: Date.now(),
      },
    });
    await page.addInitScript(() => {
      window.__openedUrls = [];
      window.open = (url) => { window.__openedUrls.push(String(url)); return null; };
    });
    await page.goto('/renderer/index.html?tbport=54321', { waitUntil: 'domcontentloaded' });
    await waitForBoard(page);
    await expect(page.locator('.obj.widget-app')).toHaveCount(1, { timeout: 8000 });

    await page.locator('.obj-name[data-for="url-1"] [data-w-popout]').dispatchEvent('click');
    await expect.poll(() => page.evaluate(() => window.__openedUrls)).toEqual(['https://example.com/duck']);
  });
});
