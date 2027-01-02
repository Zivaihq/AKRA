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
    'cursor:pointer',
  ].join(';');

  let closed = false;
  let timer = 0;

  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    render(null, host);
    host.remove();
    // Close the intro overlay page; the app window stays as it is.
    if (overlay) window.close();
  };

  // Static side glows from the old intro frame palette. They sit inside the
  // hero area, inset from the window edges, and paint one cheap gradient each.
  const sideGlow = (side: 'left' | 'right') => ({
    position: 'absolute' as const,
    top: '20%',
    bottom: '20%',
    [side]: '10%',
    width: '16%',
    backgroundImage: side === 'left'
      ? 'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.16) 38%, rgba(228,228,231,0.10) 68%, rgba(192,192,192,0) 100%)'
      : 'linear-gradient(270deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.16) 38%, rgba(228,228,231,0.10) 68%, rgba(192,192,192,0) 100%)',
    WebkitMaskImage: 'linear-gradient(180deg, transparent 0%, #000 20%, #000 80%, transparent 100%)',
    maskImage: 'linear-gradient(180deg, transparent 0%, #000 20%, #000 80%, transparent 100%)',
    pointerEvents: 'none' as const,
  });

  const enterButton = h(
    'button',
    {
      type: 'button',
      style: {
        font: '600 13px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        letterSpacing: '0.16em',
        textTransform: 'uppercase',
        color: '#ffffff',
        background: 'rgba(255,255,255,0.08)',
        border: '1px solid rgba(255,255,255,0.45)',
        borderRadius: '999px',
        padding: '13px 26px',
        cursor: 'pointer',
      },
      onClick: (event: Event) => {
        event.stopPropagation();
        close();
      },
    },
    'Enter Zivai'
  );

  render(
    h(
      'div',
      {
        className: 'zivai-hero',
        style: { position: 'relative', width: '100%', height: '100%', overflow: 'hidden' },
      },
      [
        h('div', { key: 'glow-left', 'aria-hidden': 'true', className: 'zivai-hero-glow', style: sideGlow('left') }),
        h('div', { key: 'glow-right', 'aria-hidden': 'true', className: 'zivai-hero-glow', style: sideGlow('right') }),
        h(NeonHello, {
          word: 'zivai',
          colors: [
            '#ffffff', '#f4f4f5', '#e4e4e7', '#d4d4d8',
            '#c0c0c0', '#ffffff', '#a1a1aa', '#c0c0c0',
          ],
          frame: false,
          scale: 0.72,
          speed: 1,
          loop: false,
          interactive: true,
          label: 'zivai',
          children: enterButton,
        }),
      ]
    ),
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
