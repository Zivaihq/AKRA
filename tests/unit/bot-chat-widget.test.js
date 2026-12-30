// Every Enter in the AKRA typing bar makes a new OpenMausBot bot and a
// dedicated chat-only board widget for it, unless the person clicked a
// bot-chat widget: then Enter sends into that widget's bot only.

import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const boardSource = readFileSync(resolve(root, 'renderer/board-react/engine.js'), 'utf8');
const hostSource = readFileSync(resolve(root, 'renderer/board-react/native-widget-host.js'), 'utf8');
const widgetPath = resolve(root, 'renderer/widgets/bot-chat/index.html');
const manifestPath = resolve(root, 'renderer/widgets/bot-chat/manifest.json');
const widgetSource = existsSync(widgetPath) ? readFileSync(widgetPath, 'utf8') : '';
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};

function between(startMarker, endMarker, text = boardSource) {
  const start = text.indexOf(startMarker);
  const end = text.indexOf(endMarker, start + startMarker.length);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return text.slice(start, end);
}

describe('typing bar either sends to a clicked bot widget or creates a new bot and chat widget', () => {
  it('routes typing-bar submits to the clicked bot-chat widget first, otherwise to bot creation', () => {
    const handler = between("if (d.type === 'tb-submit') {", "} else if (d.type === 'tb-attach-request') {");
    expect(handler).toContain('const target = value ? selectedBotChatWidget() : null;');
    expect(handler).toContain('if (target) sendToBotChat(target, value);');
    expect(handler).toContain('else createBotChatFromTyping(value);');
    expect(handler).not.toContain('rakazoSend');
    expect(handler).not.toContain('localPlan');
    expect(handler).not.toContain('submitPrompt');
  });

  it('only targets a bot-chat widget the person clicked, never an unclicked or removed one', () => {
    const lookup = between('function botChatWidgetFor(id) {', 'function isBotChatObject(el) {');
    expect(lookup).toContain('const widget = id ? widgets[id] : null;');
    expect(lookup).toContain("if (!widget || widget.kind !== 'widget') return null;");
    expect(lookup).toContain("String(widget.widgetId || '').toLowerCase() !== BOT_CHAT_WIDGET_ID");
    expect(lookup).toContain("if (!String(widget.botId || '').trim()) return null;");
    expect(lookup).toContain('return widget;');

    const selected = between('function selectedBotChatWidget() {', 'async function sendToBotChat');
    expect(selected).toContain('if (!selectedEl || !selectedEl.isConnected) return null;');
    expect(selected).toContain('document.getElementById(id) !== selectedEl');
    expect(selected).toContain('return botChatWidgetFor(id);');

    const sender = between('async function sendToBotChat(widget, text) {', 'function chooseBotName');
    expect(sender).toContain("const message = String(text || '').trim();");
    expect(sender).toContain("botChatApi('/api/bots/' + encodeURIComponent(widget.botId) + '/messages'");
    expect(sender).toContain("method: 'POST'");
    expect(sender).toContain('JSON.stringify({ text: message })');
    expect(sender).toContain("orbToast('Could not send to ' + (widget.name || 'this bot') + ': ' + why);");
  });

  it('does not leave a newly created card selected, so the next Enter without a click makes another bot', () => {
    const flow = between('async function createBotChatFromTyping', 'function rakazoSync()');
    expect(flow).toContain("if (selectedEl && selectedEl.dataset && selectedEl.dataset.id === widgetId) clearSelection();");
    expect(flow.indexOf('createWidget({')).toBeLessThan(flow.indexOf('clearSelection();'));
    expect(flow.indexOf('clearSelection();')).toBeLessThan(flow.indexOf("'/messages'"));
  });

  it('still lets a click on a bot-chat card choose it while the layout is locked', () => {
    const pointerdown = between("el.addEventListener('pointerdown', (e) => {", "if (e.target.closest('#callToggle')");
    expect(pointerdown).toContain('if (layoutLocked) {');
    expect(pointerdown).toContain('if (isBotChatObject(el)) selectObject(el, e.shiftKey);');
    expect(pointerdown).toContain('return;');
  });

  it('creates a fresh OpenMausBot bot, then a bot-chat widget that stores its botId, then sends the typed text', () => {
    const start = boardSource.indexOf('async function createBotChatFromTyping');
    const end = boardSource.indexOf('function rakazoSync()', start);
    const flow = boardSource.slice(start, end);
    expect(start).toBeGreaterThan(-1);
    expect(flow).toContain("botChatApi('/api/bots'");
    expect(flow).toContain("method: 'POST'");
    expect(flow).toContain('JSON.stringify({ name: reservedName })');
    expect(flow).toContain('widgetId: BOT_CHAT_WIDGET_ID');
    expect(flow).toContain('botId,');
    expect(flow).toContain("botChatApi('/api/bots/' + encodeURIComponent(botId) + '/messages'");
    expect(flow).toContain('JSON.stringify({ text: message })');
    expect(flow.indexOf("botChatApi('/api/bots'")).toBeLessThan(flow.indexOf('createWidget({'));
    expect(flow.indexOf('createWidget({')).toBeLessThan(flow.indexOf("'/messages'"));
  });

  it('keeps a unique ARGON name for each bot and releases the reservation in finally', () => {
    const start = boardSource.indexOf('function chooseBotName');
    const end = boardSource.indexOf('async function createBotChatFromTyping', start);
    const chooser = boardSource.slice(start, end);
    expect(chooser).toContain("let candidate = 'ARGON';");
    expect(chooser).toContain("'ARGON ' + n");
    expect(chooser).toContain('const taken = new Set(pendingBotNames);');
    const flowEnd = boardSource.indexOf('function rakazoSync()', end);
    expect(boardSource.slice(end, flowEnd)).toContain('pendingBotNames.delete(reservedName.toLowerCase());');
  });

  it('persists botId on the widget record and restores it on reload', () => {
    expect(boardSource).toContain("botId: kind === 'widget' ? String(source.botId || '') : '',");
    expect(boardSource).toContain('botId: String(w.botId || \'\'),');
  });

  it('passes botId and fill mode to the native widget host and remounts when the bot changes', () => {
    expect(boardSource).toContain('const isBotChat = String(widget.widgetId || \'\').toLowerCase() === \'bot-chat\';');
    expect(boardSource).toContain('botId: widget.botId || \'\',');
    expect(boardSource).toContain('params: { botId: String(widget.botId || \'\'), widgetKey: id },');
    expect(boardSource).toContain('fill: isBotChat,');
    expect(boardSource).toContain('String(existingHost.botId || \'\') === String(widget.botId || \'\')');
  });

  it('exposes per-widget launch params through the native host virtual window', () => {
    expect(hostSource).toContain('const params = Object.assign({}, opts.params && typeof opts.params === \'object\' ? opts.params : {});');
    expect(hostSource).toContain('if (opts.botId) params.botId = String(opts.botId);');
    expect(hostSource).toContain('botId: String(params.botId || \'\'),');
    expect(hostSource).toContain('state.overlay.__AKRA_WIDGET_PARAMS__ = Object.assign({}, params);');
  });
});

describe('bot-chat widget is a native chat-only app', () => {
  it('ships a manifest and full native document with no iframe or CDN dependencies', () => {
    expect(existsSync(widgetPath)).toBe(true);
    expect(manifest.id).toBe('bot-chat');
    expect(manifest.entry).toBe('index.html');
    expect(manifest.defaultSize).toEqual({ w: 440, h: 580 });
    expect(widgetSource).not.toMatch(/<iframe\b/i);
    expect(widgetSource).not.toMatch(/<script[^>]+\bsrc=/i);
    expect(widgetSource).not.toMatch(/<link[^>]+href=/i);
    expect(widgetSource).not.toMatch(/https?:\/\/(?!127\.0\.0\.1:5199)/);
  });

  it('reads the per-card botId and talks to the local OpenMausBot API directly', () => {
    expect(widgetSource).toContain('window.__AKRA_WIDGET_PARAMS__');
    expect(widgetSource).toContain("var botId = String(params.botId || '').trim();");
    expect(widgetSource).toContain("var API = 'http://127.0.0.1:5199';");
    expect(widgetSource).toContain("apiJson('/api/bots/' + encodeURIComponent(botId) + '?messages=120')");
    expect(widgetSource).toContain("apiJson('/api/bots/' + encodeURIComponent(botId) + '/messages', {");
    expect(widgetSource).toContain('JSON.stringify({ text: text })');
  });

  it('has only a bot header, its conversation, and its composer as its interface', () => {
    const bodyStart = widgetSource.indexOf('<body>');
    const bodyEnd = widgetSource.indexOf('<script>', bodyStart);
    const body = widgetSource.slice(bodyStart, bodyEnd);
    const ids = [...body.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toEqual(expect.arrayContaining(['chat', 'avatar', 'botName', 'statusDot', 'statusText', 'messages', 'list', 'composer', 'input', 'send']));
    expect(body).not.toMatch(/sidebar|settings|nav-|toolbar|drawer|tablist|role="tab"/i);
    expect(widgetSource).toContain("inputEl.addEventListener('keydown', function (event) {");
    expect(widgetSource).toContain("if (event.key === 'Enter' && !event.shiftKey && !event.isComposing)");
  });
});
