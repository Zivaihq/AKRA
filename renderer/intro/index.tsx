// Intro screen entry: mounts the NeonHello WebGL title card over the board on launch.
// Bundled by `npm run build:intro` (Preact compat stands in for React).

import { h, render } from 'preact';
import { NeonHello } from './neon-hello';

const INTRO_ID = 'akra-intro';
const AUTO_DISMISS_MS = 9000;

function mountIntro() {
  // Only inside the packaged Electron shell. Browser previews and Playwright skip it.
  if (!window.electronAPI) return;
  if (new URLSearchParams(location.search).get('nointro') === '1') return;
  if (document.getElementById(INTRO_ID)) return;

  const host = document.createElement('div');
  host.id = INTRO_ID;
  host.setAttribute('role', 'presentation');
  host.style.cssText = [
    'position:fixed',
    'inset:0',
    'z-index:2147483647',
    'background:#000',
    'opacity:1',
    'transition:opacity 520ms ease',
    'cursor:pointer',
  ].join(';');

  let closed = false;
  let timer = 0;

  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    host.style.opacity = '0';
    setTimeout(() => {
      render(null, host);
      host.remove();
    }, 560);
  };

  const enterButton = h(
    'button',
    {
      type: 'button',
      style: {
        font: '600 13px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        letterSpacing: '0.16em',
        textTransform: 'uppercase',
        color: '#f4f4f5',
        background: 'rgba(255,255,255,0.06)',
        border: '1px solid rgba(255,255,255,0.24)',
        borderRadius: '999px',
        padding: '13px 26px',
        cursor: 'pointer',
        backdropFilter: 'blur(8px)',
      },
      onClick: (event: Event) => {
        event.stopPropagation();
        close();
      },
    },
    'Enter AKRA'
  );

  render(
    h(NeonHello, {
      word: 'AKRA',
      scale: 0.72,
      speed: 1,
      loop: false,
      interactive: true,
      label: 'AKRA',
      children: enterButton,
    }),
    host
  );

  document.body.appendChild(host);

  host.addEventListener('click', close);
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      close();
    }
  };
  window.addEventListener('keydown', onKey, { once: true });

  timer = window.setTimeout(close, AUTO_DISMISS_MS);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mountIntro, { once: true });
} else {
  mountIntro();
}
