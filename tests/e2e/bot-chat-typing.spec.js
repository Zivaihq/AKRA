// tests/e2e/bot-chat-typing.spec.js
// The AKRA typing bar makes a fresh bot-chat card per Enter until a card is
// clicked; after that, Enter sends only into the clicked card's bot.

import { test, expect } from '@playwright/test';
import { skipTour } from './palette-helpers.js';

const API_ORIGIN = 'http://127.0.0.1:5199';

function createBotApi() {
  const bots = new Map();
  let messageSeq = 0;

  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'content-type',
  };

  function respond(route, status, body) {
    return route.fulfill({
      status,
      headers: { ...cors, 'Content-Type': 'application/json' },
      body: body === undefined ? '' : JSON.stringify(body),
    });
  }

  async function handle(route, request) {
    const url = new URL(request.url());
    const method = request.method();
    const path = url.pathname;
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (method === 'GET' && path === '/api/bots') {
      return respond(route, 200, { bots: Array.from(bots.values()).map((b) => ({ id: b.id, name: b.name })) });
    }
    if (method === 'POST' && path === '/api/bots') {
      const body = JSON.parse(request.postData() || '{}');
      const id = 'bot-' + (bots.size + 1);
      bots.set(id, { id, name: body.name || 'ARGON', messages: [] });
      return respond(route, 201, { bot: { id, name: body.name || 'ARGON' } });
    }
    const messageMatch = path.match(/^\/api\/bots\/([^/]+)\/messages$/);
    if (method === 'POST' && messageMatch) {
      const bot = bots.get(decodeURIComponent(messageMatch[1]));
      if (!bot) return respond(route, 404, { error: 'bot not found' });
      const body = JSON.parse(request.postData() || '{}');
      messageSeq += 1;
      const message = { id: 'm' + messageSeq, role: 'user', kind: 'text', text: String(body.text || '') };
      bot.messages.push(message);
      return respond(route, 200, { ok: true, message });
    }
    const botMatch = path.match(/^\/api\/bots\/([^/]+)$/);
    if (method === 'GET' && botMatch) {
      const bot = bots.get(decodeURIComponent(botMatch[1]));
      if (!bot) return respond(route, 404, { error: 'bot not found' });
      return respond(route, 200, { bot: { id: bot.id, name: bot.name, messages: bot.messages, busy: false, activity: 'idle' } });
    }
    return respond(route, 404, { error: 'unexpected request' });
  }

  return { bots, handle };
}

async function submitTyping(page, text) {
  const input = page.locator('#typing-bar-wrap textarea').last();
  await input.click();
  await input.fill(text);
  await page.keyboard.press('Enter');
}

async function selectedIds(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll('.obj.selected')).map((el) => el.dataset.id));
}

async function widgetCount(page) {
  return page.locator('.obj.widget-app').count();
}

async function waitForWidgetCount(page, count) {
  await expect.poll(() => widgetCount(page), { timeout: 8000 }).toBe(count);
}

test.describe('typing bar bot-chat routing', () => {
  let api;

  test.beforeEach(async ({ page }) => {
    api = createBotApi();
    await skipTour(page);
    await page.route(API_ORIGIN + '/**', api.handle);
    await page.goto('/renderer/index.html?tbport=54321', { waitUntil: 'domcontentloaded' });
    await page.locator('#typing-bar-wrap textarea').last().waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(500);
  });

  test('creates a new bot and card per Enter until a card is clicked, then sends only to that bot', async ({ page }) => {
    // First Enter: new bot + card, and the card is not left selected.
    await submitTyping(page, 'first message');
    await waitForWidgetCount(page, 1);
    await expect.poll(() => api.bots.get('bot-1')?.messages.length, { timeout: 8000 }).toBe(1);
    expect(api.bots.get('bot-1').messages[0].text).toBe('first message');
    expect(await selectedIds(page)).toEqual([]);

    // Second Enter without clicking: another fresh bot + card.
    await submitTyping(page, 'second message');
    await waitForWidgetCount(page, 2);
    await expect.poll(() => api.bots.get('bot-2')?.messages.length, { timeout: 8000 }).toBe(1);
    expect(api.bots.get('bot-2').messages[0].text).toBe('second message');
    expect(api.bots.get('bot-1').messages).toHaveLength(1);
    expect(await selectedIds(page)).toEqual([]);

    // Click the second card: it becomes the typing-bar target.
    const second = page.locator('.obj.widget-app').nth(1);
    const secondId = await second.getAttribute('data-id');
    await second.click({ position: { x: 60, y: 22 } });
    await expect.poll(() => selectedIds(page), { timeout: 5000 }).toEqual([secondId]);

    await submitTyping(page, 'third message');
    await expect.poll(() => api.bots.get('bot-2').messages.length, { timeout: 8000 }).toBe(2);
    expect(api.bots.get('bot-2').messages[1].text).toBe('third message');
    expect(api.bots.get('bot-1').messages).toHaveLength(1);
    expect(api.bots.size).toBe(2);
    expect(await widgetCount(page)).toBe(2);
    expect(await selectedIds(page)).toEqual([secondId]);

    // Clicking the empty canvas drops the target, so the next Enter makes a new bot again.
    const blank = await page.evaluate(() => {
      for (let y = 120; y < 560; y += 40) {
        for (let x = 40; x < 1400; x += 40) {
          const el = document.elementFromPoint(x, y);
          if (el && el.id === 'board') return { x, y };
        }
      }
      return null;
    });
    expect(blank).not.toBeNull();
    await page.mouse.click(blank.x, blank.y);
    await expect.poll(() => selectedIds(page), { timeout: 5000 }).toEqual([]);

    await submitTyping(page, 'fourth message');
    await waitForWidgetCount(page, 3);
    await expect.poll(() => api.bots.get('bot-3')?.messages.length, { timeout: 8000 }).toBe(1);
    expect(api.bots.get('bot-3').messages[0].text).toBe('fourth message');
    expect(api.bots.get('bot-2').messages).toHaveLength(2);
    expect(await selectedIds(page)).toEqual([]);
  });

  test('a clicked card still receives Enter while the layout is locked', async ({ page }) => {
    await submitTyping(page, 'first message');
    await waitForWidgetCount(page, 1);
    await expect.poll(() => api.bots.get('bot-1')?.messages.length, { timeout: 8000 }).toBe(1);

    await page.evaluate(() => localStorage.setItem('wb:v1:layoutLocked', '1'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#typing-bar-wrap textarea').last().waitFor({ state: 'visible', timeout: 15000 });
    await waitForWidgetCount(page, 1);
    await expect.poll(() => page.evaluate(() => document.body.classList.contains('layout-locked'))).toBe(true);

    const card = page.locator('.obj.widget-app').first();
    const cardId = await card.getAttribute('data-id');
    await card.click({ position: { x: 60, y: 22 } });
    await expect.poll(() => selectedIds(page), { timeout: 5000 }).toEqual([cardId]);

    await submitTyping(page, 'second message');
    await expect.poll(() => api.bots.get('bot-1').messages.length, { timeout: 8000 }).toBe(2);
    expect(api.bots.get('bot-1').messages[1].text).toBe('second message');
    expect(api.bots.size).toBe(1);
    expect(await widgetCount(page)).toBe(1);
  });
});
