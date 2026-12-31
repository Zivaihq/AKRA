// Standalone widget window.
//
// Every widget card on the board can be opened as its own top-level app
// window. This page reads that card's definition from the shared board
// registry (same origin + same local storage as the board), mounts only that
// one widget, and wires the same widget <-> host message bridge the board
// uses. Nothing else from the board is loaded here, so a popped-out widget is
// as light as a single card and never starts the canvas or ARGON stack.
import '../board-react/native-widget-host.js';
import { handleWidgetInvoke } from '../modules/widget-bridge.js';

const WIDGETS_KEY = 'wb:v1:widgets';
const ARGON_ID = 'rakazo';
const ARGON_DEFAULT_URL = 'http://127.0.0.1:5199/';

const params = new URLSearchParams(window.location.search);
const widgetId = String(params.get('id') || '');

const widgetSync = typeof BroadcastChannel === 'function' ? new BroadcastChannel('akra-widgets-v1') : null;

const root = document.getElementById('popout-root');
const statusEl = document.getElementById('popout-status');
const statusTitleEl = document.getElementById('popout-status-title');
const statusTextEl = document.getElementById('popout-status-text');
const retryEl = document.getElementById('popout-retry');

const WIDGET_BASE_CSS = [
  'html,body{height:100%;margin:0;}',
  'body{font-family:ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;',
  'color:#3f3f46;background:transparent!important;-webkit-font-smoothing:antialiased;overflow:auto;}',
  '*,*::before,*::after{box-sizing:border-box;}',
  'img,video,canvas,svg{max-width:100%;}',
  'a{color:#2563eb;}',
].join('');

const WIDGET_BRIDGE_JS = [
  '(function(){',
  'function send(m){try{parent.postMessage(m,"*")}catch(e){}}',
  'window.argon={state:null,setState:function(v){send({type:"argon-widget:set-state",state:v})},resize:function(w,h){send({type:"argon-widget:resize",w:w,h:h})},notify:function(m){send({type:"argon-widget:notify",message:m})},ask:function(p){send({type:"argon-widget:ask",prompt:p})},open:function(u){send({type:"argon-widget:open",url:u})}};',
  'window.addEventListener("message",function(e){var d=e.data||{};if(d.type!=="argon-widget:state")return;window.argon.state=d.state;try{window.dispatchEvent(new CustomEvent("argon:state",{detail:d.state}))}catch(_){}});',
  'send({type:"argon-widget:ready",title:document.title||""});',
  'document.addEventListener("click",function(e){',
  'var a=e.target&&e.target.closest?e.target.closest("a[href]"):null;if(!a)return;',
  'var h=a.getAttribute("href")||"";if(!/^(https?:|mailto:)/i.test(h))return;',
  'e.preventDefault();send({type:"argon-widget:open",url:a.href});',
  '},true);',
  'try{new MutationObserver(function(){send({type:"argon-widget:title",title:document.title||""})}).observe(document.documentElement,{childList:true,subtree:true})}catch(e){}',
  '})();',
].join('');

const WIDGET_GUARD_JS = [
  '(function(){',
  'function send(m){try{parent.postMessage(m,"*")}catch(e){}}',
  'window.addEventListener("error",function(e){',
  'var t=e.target;',
  'if(t&&t!==window&&t.tagName&&t.tagName!=="SCRIPT"){return}',
  'if(t&&t!==window){send({type:"argon-widget:error",message:"Script failed to load: "+String(t.src||"inline"),line:0,column:0});return}',
  'send({type:"argon-widget:error",message:String(e.message||"Script error"),line:e.lineno||0,column:e.colno||0});',
  '},true);',
  'window.addEventListener("unhandledrejection",function(e){',
  'var r=e.reason;send({type:"argon-widget:error",message:"Unhandled promise rejection: "+String((r&&r.message)||r||""),line:0,column:0});',
  '});',
  '})();',
].join('');

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[ch]);
}

function widgetKindLabel(kind) {
  return kind === 'page' ? 'ARGON page'
    : kind === 'html' ? 'HTML'
    : kind === 'widget' ? 'Widget'
    : kind === 'computer' ? 'My Computer'
    : kind === 'os' ? 'Virtual devices simulators'
    : kind === 'zivaibot' ? 'ARGON widget'
    : 'Website';
}

function widgetHtmlDocument(source) {
  const html = String(source || '');
  const bridge = '<script>' + WIDGET_BRIDGE_JS + '<\/script>';
  const guard = '<script>' + WIDGET_GUARD_JS + '<\/script>';
  const withGuard = (doc) => {
    if (/<head[^>]*>/i.test(doc)) return doc.replace(/<head[^>]*>/i, (m) => m + guard);
    if (/<html[^>]*>/i.test(doc)) return doc.replace(/<html[^>]*>/i, (m) => '<head>' + guard + '</head>');
    return guard + doc;
  };
  if (/<html[\s>]/i.test(html)) {
    const withBridge = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, bridge + '</body>') : html + bridge;
    return withGuard(withBridge);
  }
  return '<!DOCTYPE html><html><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' + guard +
    '<style>' + WIDGET_BASE_CSS + '</style></head><body>' + html + bridge + '</body></html>';
}

function readRegistry() {
  try {
    const raw = localStorage.getItem(WIDGETS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (_) {
    return {};
  }
}

function readWidget() {
  const all = readRegistry();
  const widget = all[widgetId];
  return widget && typeof widget === 'object' ? widget : null;
}

function saveWidget(widget) {
  const all = readRegistry();
  const id = widget.id || widgetId;
  all[id] = widget;
  try { localStorage.setItem(WIDGETS_KEY, JSON.stringify(all)); } catch (_) {}
  try {
    if (widgetSync) widgetSync.postMessage({ type: 'state', id, state: widget.sdkState || {} });
  } catch (_) {}
}

if (widgetSync) {
  widgetSync.onmessage = (event) => {
    const msg = event && event.data;
    if (!msg || msg.type !== 'widgets' || typeof msg.widgets !== 'string') return;
    if (widgetId === ARGON_ID || !widget) return;
    let incoming = null;
    try { incoming = JSON.parse(msg.widgets); } catch (_) { return; }
    const remote = incoming && incoming[widgetId];
    if (!remote || typeof remote !== 'object') return;
    const fields = ['name', 'kind', 'url', 'html', 'pageId', 'widgetId', 'botId'];
    const structural = fields.some((key) => String(remote[key] == null ? '' : remote[key]) !== String(widget[key] == null ? '' : widget[key]));
    if (structural) { widget = remote; mountWidget(); return; }
    const next = remote.sdkState && typeof remote.sdkState === 'object' ? remote.sdkState : {};
    const prevJson = JSON.stringify(widget.sdkState || {});
    widget.sdkState = next;
    if (JSON.stringify(next) === prevJson || !frame) return;
    try {
      const host = window.NF && window.NF.NativeWidgetHost && window.NF.NativeWidgetHost.get(frame);
      if (host && typeof host.deliverBoardMessage === 'function') {
        host.deliverBoardMessage({ type: 'argon-widget:state', state: next });
      }
    } catch (_) {}
  };
}

let widget = readWidget();
let frame = null;
let mountToken = 0;
let retryAction = null;

function setStatus(title, text, canRetry) {
  if (!statusEl) return;
  statusTitleEl.textContent = title || '';
  statusTextEl.textContent = text || '';
  statusEl.hidden = !title && !text;
  retryEl.hidden = !canRetry;
}

function clearStatus() {
  if (!statusEl) return;
  statusEl.hidden = true;
  retryEl.hidden = true;
}

function paintBackground() {
  const kind = widget && widget.kind;
  const widgetKey = widget && String(widget.widgetId || '').toLowerCase();
  const bg = kind === 'html' ? 'transparent' : (kind === 'widget' && widgetKey === 'bot-chat' ? '#0c0e0c' : '#ffffff');
  document.documentElement.style.background = bg === 'transparent' ? '#ffffff' : bg;
  document.body.style.background = bg;
}

function ensureFrame() {
  if (frame) return frame;
  frame = document.createElement('div');
  frame.className = 'popout-frame';
  frame.setAttribute('data-w-frame', '');
  root.appendChild(frame);
  return frame;
}

function unmountFrame() {
  if (!frame) return;
  try { window.NF?.NativeWidgetHost?.unmount(frame); } catch (_) {}
  try { frame.remove(); } catch (_) {}
  frame = null;
}

function showError(title, message, canRetry) {
  unmountFrame();
  setStatus(title, message, !!canRetry);
  try { console.error('[AKRA popout] ' + title + (message ? ': ' + message : '')); } catch (_) {}
}

function openExternal(url) {
  if (!url) return;
  try {
    if (/^https?:\/\//i.test(url) && window.electronAPI && typeof window.electronAPI.invoke === 'function') {
      window.electronAPI.invoke('orbit:open-external', url).catch(() => {});
      return;
    }
  } catch (_) {}
  try { window.open(url, '_blank', 'noopener'); } catch (_) {}
}

const widgetInvokeSeen = new Set();

function replyToWidget(source, payload) {
  if (!source) return;
  try { source.postMessage(payload, '*'); } catch (_) {}
}

function handleWidgetMessage(data) {
  const d = data;
  if (!d || typeof d !== 'object' || !widget) return;
  if (d.type === 'argon-widget:ready') {
    // Handled in the detail listener below, which has the widget source.
    return;
  }
  if (d.type === 'argon-widget:open' && typeof d.url === 'string') {
    openExternal(d.url);
    return;
  }
  if (d.type === 'rakazo-page:open-link' && typeof d.url === 'string') {
    openExternal(d.url);
    return;
  }
  if (d.type === 'rakazo-page:copy' && typeof d.text === 'string') {
    let ok = false;
    try { navigator.clipboard.writeText(d.text); ok = true; } catch (_) {}
    replyToWidget(d.__source, { type: 'rakazo-page:copied', id: d.id, ok });
    return;
  }
  if (d.type === 'argon-widget:set-state') {
    widget.sdkState = d.state && typeof d.state === 'object' ? d.state : {};
    saveWidget(widget);
    return;
  }
  if (d.type === 'argon-widget:invoke' && d.requestId !== undefined) {
    const source = d.__source;
    const requestId = typeof d.requestId === 'string' ? d.requestId : '';
    const invoke = window.electronAPI && typeof window.electronAPI.invoke === 'function'
      ? (channel, ...args) => window.electronAPI.invoke(channel, ...args)
      : null;
    const reply = (payload) => replyToWidget(source, { type: 'argon-widget:invoke-result', requestId, ...payload });
    if (requestId) {
      if (widgetInvokeSeen.has(requestId)) return;
      widgetInvokeSeen.add(requestId);
      if (widgetInvokeSeen.size > 500) widgetInvokeSeen.clear();
    }
    replyToWidget(source, { type: 'argon-widget:invoke-ack', requestId });
    handleWidgetInvoke({ channel: d.channel, args: d.args, invoke })
      .then((result) => reply({ ok: true, result }))
      .catch((error) => reply({ ok: false, error: error && error.message ? error.message : String(error) }));
    return;
  }
  if (d.type === 'argon-widget:error') {
    console.error('[AKRA widget]', d.message || 'Widget error');
    return;
  }
  if (d.type === 'argon-widget:notify') {
    console.info('[AKRA widget]', d.message || '');
    return;
  }
  if (d.type === 'argon-widget:resize' || d.type === 'argon-widget:ask' || d.type === 'argon-widget:title') {
    // The window is the widget's size; there is no board card to resize, and
    // no typing bar to forward a prompt to.
    return;
  }
  if (d.type === 'akra-app:list' && d.requestId) {
    replyToWidget(d.__source, {
      type: 'akra-app:reply',
      requestId: d.requestId,
      ok: true,
      widgets: Object.values(readRegistry()).map((w) => ({
        id: w.id, name: w.name || '', kind: w.kind || '', widgetId: w.widgetId || '',
      })),
    });
    return;
  }
  if (typeof d.type === 'string' && d.type.startsWith('akra-app:') && d.requestId) {
    replyToWidget(d.__source, {
      type: 'akra-app:reply',
      requestId: d.requestId,
      ok: false,
      error: 'Open the board to use this action.',
    });
  }
}

window.addEventListener('akra:native-widget-message', (event) => {
  const detail = event && event.detail;
  if (!detail || !detail.data || typeof detail.data !== 'object') return;
  const d = detail.data;
  const source = detail.source;
  if (d.type === 'argon-widget:ready') {
    try {
      const state = widget && widget.sdkState && typeof widget.sdkState === 'object' ? widget.sdkState : {};
      replyToWidget(source, { type: 'argon-widget:state', state });
      replyToWidget(source, {
        type: 'akra-app:widgets',
        requestId: '',
        widgets: Object.values(readRegistry()).map((w) => ({
          id: w.id, name: w.name || '', kind: w.kind || '', widgetId: w.widgetId || '',
        })),
      });
    } catch (_) {}
    return;
  }
  // Carry the message source without mutating the widget's cloned payload.
  handleWidgetMessage(Object.assign({}, d, { __source: source }));
});

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

async function argonBaseUrl(api, onWait) {
  if (!api || typeof api.invoke !== 'function') return ARGON_DEFAULT_URL;
  let status = null;
  try { status = await api.invoke('get-rakazo-status'); } catch (_) {}
  if (status && status.state === 'ready' && status.url) return status.url;
  try { status = await api.invoke('start-rakazo'); } catch (_) {}
  if (status && status.state === 'ready' && status.url) return status.url;
  for (let i = 0; i < 120; i += 1) {
    if (onWait) onWait(i);
    await sleep(1000);
    try { status = await api.invoke('get-rakazo-status'); } catch (_) {}
    if (status && status.state === 'ready' && status.url) return status.url;
    if (status && status.state === 'failed') break;
  }
  throw new Error((status && status.error) || 'ARGON did not start.');
}

// ARGON, the main app, opens in its own window with the same OpenMausBot
// interface as the board panel and the same local backend (ports 5199/8799
// and the FreeLLMAPI router). No board is loaded here.
async function mountArgon() {
  document.title = 'ARGON';
  paintBackground();
  clearStatus();
  unmountFrame();
  const token = ++mountToken;
  const mountFrame = ensureFrame();
  const frameEl = mountFrame;
  retryAction = () => { mountArgon(); };
  setStatus('Starting ARGON…', 'Booting the agent app and its web interface', false);
  try {
    const base = String(await argonBaseUrl(window.electronAPI, (i) => {
      if (i === 3) setStatus('Starting ARGON…', 'This can take a few seconds on the first run.', false);
    })).replace(/\/+$/, '/');
    if (token !== mountToken) return;
    setStatus('Opening ARGON…', '', false);
    const res = await fetch(base, { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const html = await res.text();
    if (token !== mountToken) return;
    if (!window.NF || !window.NF.NativeWidgetHost) throw new Error('The widget runtime could not be loaded.');
    await window.NF.NativeWidgetHost.mountHtml(frameEl, html, {
      baseUrl: base,
      widgetId: 'argon',
      widgetName: 'ARGON',
      fill: true,
      onReady: () => { if (token === mountToken) clearStatus(); },
    });
    if (token === mountToken) clearStatus();
  } catch (err) {
    if (token !== mountToken) return;
    showError('ARGON did not open', err && err.message ? err.message : String(err || 'ARGON failed to load'), true);
  }
}

async function mountWidget() {
  if (widgetId === ARGON_ID) { await mountArgon(); return; }
  widget = readWidget();
  if (!widget) {
    document.title = 'AKRA';
    paintBackground();
    showError('Widget not found', 'This widget is no longer on the AKRA board. Open the board to see your current widgets.', false);
    return;
  }
  document.title = widget.name || widgetKindLabel(widget.kind);
  paintBackground();
  clearStatus();
  unmountFrame();
  const token = ++mountToken;
  const mountFrame = ensureFrame();
  const frameEl = mountFrame;
  retryAction = () => { if (token) mountWidget(); };

  if (widget.kind === 'widget') {
    if (!widget.widgetId) {
      showError('Widget missing', 'This card has no widget attached. Add it again from the Widget Gallery.', false);
      return;
    }
    if (!window.NF || !window.NF.NativeWidgetHost) {
      showError('Widget unavailable', 'The widget runtime could not be loaded.', true);
      return;
    }
    try {
      await window.NF.NativeWidgetHost.mount(frameEl, {
        widgetId: widget.widgetId,
        widgetName: widget.name || '',
        botId: widget.botId || '',
        params: { botId: String(widget.botId || ''), widgetKey: widget.id || widgetId },
        fill: true,
        onReload: () => { mountWidget(); },
      });
    } catch (err) {
      if (token !== mountToken) return;
      showError('Widget could not load', err && err.message ? err.message : String(err || 'Widget failed to load'), true);
    }
    return;
  }

  if (widget.kind === 'html') {
    if (!String(widget.html || '').trim()) {
      showError('Nothing to show', 'Add some HTML to this widget in Widget Studio.', false);
      return;
    }
    if (!window.NF || !window.NF.NativeWidgetHost) {
      showError('Widget unavailable', 'The widget runtime could not be loaded.', true);
      return;
    }
    try {
      await window.NF.NativeWidgetHost.mountHtml(frameEl, widgetHtmlDocument(widget.html), { fill: true });
    } catch (err) {
      if (token !== mountToken) return;
      showError('Widget could not load', err && err.message ? err.message : String(err || 'Widget failed to load'), true);
    }
    return;
  }

  if (widget.kind === 'page') {
    if (!widget.pageId) {
      showError('No page linked', 'Pick an AKRA page for this widget in Widget Studio.', false);
      return;
    }
    if (!window.electronAPI || typeof window.electronAPI.invoke !== 'function') {
      showError('AKRA is only available in the desktop app.', '', false);
      return;
    }
    try {
      const res = await window.electronAPI.invoke('rakazo-page-document', { pageId: widget.pageId });
      if (token !== mountToken) return;
      if (!res || !res.ok || !res.document) {
        showError('Page unavailable', (res && res.error) || 'This AKRA page could not be loaded.', true);
        return;
      }
      await window.NF.NativeWidgetHost.mountHtml(frameEl, res.document, { fill: true });
    } catch (err) {
      if (token !== mountToken) return;
      showError('Page unavailable', err && err.message ? err.message : 'This AKRA page could not be loaded.', true);
    }
    return;
  }

  if (widget.kind === 'url') {
    // A website widget is opened directly by the board (in its own app
    // window). If this page is loaded for one anyway, send it there.
    if (widget.url) {
      try { window.location.replace(widget.url); return; } catch (_) {}
    }
    showError('No website set', 'Add a URL for this widget in Widget Studio.', false);
    return;
  }

  showError('Widget unavailable', 'This kind of widget opens from the AKRA board.', false);
}

if (retryEl) retryEl.addEventListener('click', () => { if (retryAction) retryAction(); });
mountWidget();
