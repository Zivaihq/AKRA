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
      if (root) root.textContent = 'AKRA Hub failed to load.';
      return;
    }
    window.AKRAHubUI.mount(invoke, { section: opts.section || '' });
    try {
      parent.postMessage({ type: 'argon-widget:ready', title: opts.title || 'AKRA Hub' }, '*');
    } catch (_) {}
  }

  // Let a widget report a running task to the board. The notch shows it and
  // removes it when the widget reports done or error.
  function task(payload) {
    try {
      parent.postMessage({ type: 'argon-widget:task', task: payload || {} }, '*');
    } catch (_) {}
  }

  window.AKRAWidgetBridge = { invoke, boot, task };
})();
