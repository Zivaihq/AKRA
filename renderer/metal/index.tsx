/* AKRA metal buttons — real metal-fx WebGL rings on the app's existing
   buttons. The original buttons stay in place (their listeners, focus and
   ARIA are untouched); a pointer-events:none React layer paints the metal
   ring over each visible button. Falls back to plain buttons when WebGL2
   is not available because metal-fx does that itself. */
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MetalFx } from 'metal-fx';

type Box = {
  id: number;
  left: number;
  top: number;
  width: number;
  height: number;
  circle: boolean;
};

const ids = new WeakMap<HTMLButtonElement, number>();
let nextId = 1;
function idOf(el: HTMLButtonElement): number {
  let id = ids.get(el);
  if (!id) { id = nextId++; ids.set(el, id); }
  return id;
}

// Only main actions carry the metal ring. Toolbar buttons, icon buttons and
// ordinary buttons stay plain; mark a main action with data-metal-primary.
function eligible(el: Element): el is HTMLButtonElement {
  if (!(el instanceof HTMLButtonElement)) return false;
  if (!el.hasAttribute('data-metal-primary')) return false;
  if (el.disabled) return false;
  if (el.closest('#typing-bar-wrap, #typing-bar')) return false;
  const label = (el.getAttribute('aria-label') || el.title || el.textContent || '').trim();
  if (!label) return false;
  return true;
}

function collect(): HTMLButtonElement[] {
  const out: HTMLButtonElement[] = [];
  document.querySelectorAll('button').forEach((el) => {
    if (eligible(el)) out.push(el);
  });
  return out;
}

function MetalLayer() {
  const tracked = useRef<HTMLButtonElement[]>([]);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const reduced = typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    let raf = 0;
    let lastScan = 0;
    let signature = '';

    const tick = (now: number) => {
      if (now - lastScan > 600) {
        lastScan = now;
        tracked.current = collect();
      }
      const next: Box[] = [];
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      for (const el of tracked.current) {
        if (!el.isConnected) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 6 || rect.height < 6) continue;
        if (rect.right < 0 || rect.bottom < 0 || rect.left > vw || rect.top > vh) continue;
        const circle = Math.abs(rect.width - rect.height) <= 2 && rect.width <= 44;
        next.push({
          id: idOf(el),
          left: Math.round(rect.left * 2) / 2,
          top: Math.round(rect.top * 2) / 2,
          width: Math.round(rect.width * 2) / 2,
          height: Math.round(rect.height * 2) / 2,
          circle,
        });
      }
      const sig = next.map((b) => `${b.id}:${b.left}:${b.top}:${b.width}:${b.height}:${b.circle ? 1 : 0}`).join('|');
      if (sig !== signature) {
        signature = sig;
        setBoxes(next);
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, []);

  return (
    <>
      {boxes.map((b) => (
        <div
          key={b.id}
          style={{
            position: 'absolute',
            left: b.left,
            top: b.top,
            width: b.width,
            height: b.height,
            pointerEvents: 'none',
          }}
        >
          <MetalFx
            preset="chromatic"
            strength={0.85}
            theme="light"
            variant={b.circle ? 'circle' : 'button'}
            borderRadius={0}
            paused={reduced}
            style={{ width: '100%', height: '100%', pointerEvents: 'none', background: 'transparent' }}
          >
            <div style={{ width: '100%', height: '100%', background: 'transparent' }} />
          </MetalFx>
        </div>
      ))}
    </>
  );
}

function mount() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('akra-metal-layer')) return;
  const layer = document.createElement('div');
  layer.id = 'akra-metal-layer';
  layer.setAttribute('aria-hidden', 'true');
  layer.style.cssText = 'position:fixed;inset:0;z-index:2147483600;pointer-events:none;overflow:hidden;';
  document.body.appendChild(layer);
  try {
    createRoot(layer).render(<MetalLayer />);
  } catch (err) {
    console.warn('[AKRA metal] disabled:', err && err.message ? err.message : err);
    layer.remove();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount, { once: true });
} else {
  mount();
}

(window as unknown as { AKRA_METAL?: { mount: typeof mount } }).AKRA_METAL = { mount };
