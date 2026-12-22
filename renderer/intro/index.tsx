// Intro screen entry: mounts the NeonHello WebGL title card over the board on launch.
// Bundled by `npm run build:intro` (Preact compat stands in for React).

import { h, render } from 'preact';
import { NeonHello } from './neon-hello';

const INTRO_ID = 'akra-intro';
const AUTO_DISMISS_MS = 9000;

// The intro runs in its own full-screen window (see screen.html), which sets this
// flag before the bundle loads.
const isOverlay = () => (window as unknown as { __AKRA_INTRO_OVERLAY?: boolean }).__AKRA_INTRO_OVERLAY === true;

function mountIntro() {
  const overlay = isOverlay();
  // In the board page it is only shown inside the Electron shell. Browser previews
  // and Playwright skip it. The full-screen overlay runs without the preload API.
  if (!overlay && !window.electronAPI) return;
  if (new URLSearchParams(location.search).get('nointro') === '1') return;
  if (document.getElementById(INTRO_ID)) return;

  const host = document.createElement('div');
  host.id = INTRO_ID;
  host.setAttribute('role', 'presentation');
  host.style.cssText = [
    'position:fixed',
    'inset:0',
    'z-index:2147483647',
    'background:transparent',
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
      // Close the full-screen intro window; the app window stays as it is.
      if (overlay) window.close();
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
        color: '#ffffff',
        background: 'rgba(192,192,192,0.18)',
        border: '1px solid rgba(255,255,255,0.45)',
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
    'Enter Zivai'
  );

  render(
    h(NeonHello, {
      word: 'zivai',
      colors: [
        '#ffffff', '#f4f4f5', '#e4e4e7', '#d4d4d8',
        '#c0c0c0', '#ffffff', '#a1a1aa', '#c0c0c0',
      ],
      frame: [
        '#ffffff', '#e4e4e7', '#c0c0c0', '#d4d4d8',
        '#f4f4f5', '#a1a1aa', '#ffffff', '#c0c0c0',
        '#e4e4e7', '#d4d4d8', '#ffffff', '#b8b8c0',
        '#c0c0c0', '#fafafa', '#d4d4d8', '#a1a1aa',
      ],
      scale: 0.72,
      speed: 1,
      loop: false,
      interactive: true,
      label: 'zivai',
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
