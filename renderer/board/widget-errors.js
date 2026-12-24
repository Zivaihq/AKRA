  // A widget whose page never loads leaves Chromium's own error page inside the
  // frame. The main process reports the failure, so cover it with a card and a
  // retry button instead of an unreadable error screen.
  (function () {
    if (!window.electronAPI || typeof window.electronAPI.on !== 'function') return;

    function show(info) {
      const url = info && info.url ? String(info.url) : '';
      if (!url) return;
      document.querySelectorAll('[data-w-frame]').forEach((frame) => {
        if (frame.tagName !== 'IFRAME') return;
        if ((frame.getAttribute('src') || '') !== url) return;
        const host = frame.closest('.obj');
        if (!host) return;
        let card = host.querySelector('.w-load-error');
        if (!card) {
          card = document.createElement('div');
          card.className = 'w-load-error';
          card.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;gap:8px;align-items:center;justify-content:center;background:rgba(24,24,27,0.94);color:#e4e4e7;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;text-align:center;padding:16px;z-index:5';
          const title = document.createElement('div');
          title.style.cssText = 'font-weight:600';
          title.textContent = 'This widget cannot load';
          const detail = document.createElement('div');
          detail.className = 'w-load-error-url';
          detail.style.cssText = 'opacity:0.7;word-break:break-all;max-width:90%';
          const retry = document.createElement('button');
          retry.type = 'button';
          retry.textContent = 'Try again';
          retry.style.cssText = 'margin-top:4px;padding:7px 14px;border-radius:999px;border:1px solid rgba(255,255,255,0.25);background:rgba(255,255,255,0.08);color:inherit;cursor:pointer;font:inherit';
          retry.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            card.remove();
            const src = frame.getAttribute('src') || '';
            frame.removeAttribute('src');
            setTimeout(() => { if (src) frame.setAttribute('src', src); }, 50);
          });
          card.append(title, detail, retry);
          host.appendChild(card);
        }
        card.querySelector('.w-load-error-url').textContent = url + ' did not respond.';
        card.hidden = false;
      });
    }

    window.electronAPI.on('widget-load-failed', show);
  })();
