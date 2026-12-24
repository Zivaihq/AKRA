// renderer/widgets/akra-widget-bridge.js
// Shared client for the Hub widgets. A widget iframe has no electronAPI, so it
// asks the board (its parent) to run one allowlisted channel for it.

(function () {
  'use strict';

  const ACK_WAIT_MS = 1500;
  const MAX_ATTEMPTS = 20;
  const RESULT_WAIT_MS = 120000;

  // The board acks a request once the widget frame is known, then answers with
  // the raw IPC result. Before the frame is registered the board cannot reply
  // at all, so keep retrying until it acks.
  function invoke(channel, ...args) {
    // A standalone Cloud Pool-style window has the preload API directly; the
    // postMessage bridge only exists for widgets framed by the board.
    if (window.parent === window && window.electronAPI && typeof window.electronAPI.invoke === 'function') {
      return window.electronAPI.invoke(channel, ...args);
    }
    return new Promise((resolve, reject) => {
      const requestId = 'hub-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
      let attempt = 0;
      let settled = false;
      let ackTimer = null;
      let resultTimer = null;

      function finish(fn, value) {
        if (settled) return;
        settled = true;
        clearTimeout(ackTimer);
        clearTimeout(resultTimer);
        window.removeEventListener('message', onMessage);
        fn(value);
      }

      function onMessage(event) {
        const data = event.data || {};
        if (data.requestId !== requestId) return;
        if (data.type === 'argon-widget:invoke-ack') {
          clearTimeout(ackTimer);
          if (!resultTimer) {
            resultTimer = setTimeout(() => finish(reject, new Error('The board took too long to answer')), RESULT_WAIT_MS);
          }
          return;
        }
        if (data.type !== 'argon-widget:invoke-result') return;
        if (data.ok) finish(resolve, data.result);
        else finish(reject, new Error(data.error || 'Request failed'));
      }

      function send() {
        attempt += 1;
        parent.postMessage({ type: 'argon-widget:invoke', requestId, channel, args }, '*');
        clearTimeout(ackTimer);
        ackTimer = setTimeout(() => {
          if (attempt < MAX_ATTEMPTS) send();
          else finish(reject, new Error('The board is not ready for this widget yet'));
        }, ACK_WAIT_MS);
      }

      window.addEventListener('message', onMessage);
      send();
    });
  }

  function boot(options) {
    const opts = options || {};
    window.__bootArgs = { section: opts.section || '', title: opts.title || '' };
    const root = document.getElementById('hub-root');
    if (!window.AKRAHubUI) {
      if (root) root.textContent = 'ARGON failed to load.';
      return;
    }
    window.AKRAHubUI.mount(invoke, { section: opts.section || '' });
    try {
      parent.postMessage({ type: 'argon-widget:ready', title: opts.title || 'ARGON' }, '*');
    } catch (_) {}
  }

  // Let a widget report a running task to the board. The notch shows it and
  // removes it when the widget reports done or error.
  function task(payload) {
    try {
      parent.postMessage({ type: 'argon-widget:task', task: payload || {} }, '*');
    } catch (_) {}
  }

  // Shared app bus: widgets know each other, focus or open one another and
  // share events through the board.
  function appRequest(type, payload) {
    return new Promise((resolve, reject) => {
      const requestId = 'app-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
      let timer = null;
      function onMessage(event) {
        const data = event.data || {};
        if (data.requestId !== requestId || data.type !== 'akra-app:reply') return;
        clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        if (data.ok) resolve(data);
        else reject(new Error(data.error || 'The board refused the request'));
      }
      window.addEventListener('message', onMessage);
      timer = setTimeout(() => {
        window.removeEventListener('message', onMessage);
        reject(new Error('The board did not answer'));
      }, 5000);
      parent.postMessage({ type, requestId, ...(payload || {}) }, '*');
    });
  }

  function appEvent(topic, data) {
    try { parent.postMessage({ type: 'akra-app:event', topic: String(topic || ''), data: data === undefined ? null : data }, '*'); } catch (_) {}
  }

  function appOn(handler) {
    if (typeof handler !== 'function') return function () {};
    function onMessage(event) {
      const data = event.data || {};
      if (data.type === 'akra-app:widgets') {
        handler('widgets', data.widgets || [], 'board');
        return;
      }
      if (data.type !== 'akra-app:event') return;
      handler(data.topic, data.data, data.from || '');
    }
    window.addEventListener('message', onMessage);
    return function () { window.removeEventListener('message', onMessage); };
  }

  const app = {
    listWidgets: () => appRequest('akra-app:list').then((reply) => reply.widgets || []),
    focusWidget: (id) => appRequest('akra-app:focus', { id: String(id || '') }),
    openWidget: (widgetId, name, size) => appRequest('akra-app:open', { widgetId: String(widgetId || ''), name: name || '', size: size || null }),
    emit: appEvent,
    on: appOn,
  };

  window.AKRAWidgetBridge = { invoke, boot, task, app };
})();
