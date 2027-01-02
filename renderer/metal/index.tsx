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
  document.querySelectorAll('button[data-metal-primary]').forEach((el) => {
    if (eligible(el)) out.push(el);
  });
  return out;
}

function MetalLayer() {
  const tracked = useRef<HTMLButtonElement[]>([]);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const reduced = typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const [hoverId, setHoverId] = useState<number | null>(null);
  // The ring shimmers for a moment when the pointer enters a main button,
  // then settles back to no WebGL work. Without this, resting the mouse on a
  // button kept the ring animating at 60fps forever (about 40% CPU).
  const [activeId, setActiveId] = useState<number | null>(null);
  // Buttons that have been hovered once keep their MetalFx instance mounted
  // (paused) so no WebGL context is created during launch and none leaks when
  // the pointer leaves.
  const [warmIds, setWarmIds] = useState<number[]>([]);
  const boxesRef = useRef<Box[]>([]);
  boxesRef.current = boxes;

  useEffect(() => {
    let signature = '';
    let timer = 0;

    // Position the ring layer from layout events, not a per-frame loop. The
    // old requestAnimationFrame ticker ran 60 times a second forever and was
    // one of the biggest idle CPU costs in the app.
    const scan = () => {
      tracked.current = collect();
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
    };
    const schedule = () => {
      if (timer) return;
      timer = window.setTimeout(() => { timer = 0; scan(); }, 80);
    };
    scan();
    // Typing in the bar changes its DOM many times a second and never moves a
    // board main button. Skip those mutations instead of rescanning layout.
    const observer = new MutationObserver((mutations) => {
      const onlyBar = mutations.every((m) => m.target instanceof Element && m.target.closest('#typing-bar-wrap, #typing-bar'));
      if (!onlyBar) schedule();
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'disabled'] });
    window.addEventListener('resize', schedule, { passive: true });
    window.addEventListener('scroll', schedule, { passive: true, capture: true });
    // Slow safety net for layout changes made through stylesheets/canvas.
    const poll = window.setInterval(scan, 1500);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      window.clearInterval(poll);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (reduced || hoverId === null) { setActiveId(null); return undefined; }
    setWarmIds((prev) => (prev.includes(hoverId) ? prev : [...prev, hoverId]));
    setActiveId(hoverId);
    const timer = window.setTimeout(() => setActiveId(null), 1100);
    return () => window.clearTimeout(timer);
  }, [hoverId, reduced]);

  // Only the button under the pointer runs its WebGL ring. Everything else
  // stays on its frozen frame, so an idle board requests no GL frames at all.
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      let found: number | null = null;
      for (const b of boxesRef.current) {
        if (e.clientX >= b.left && e.clientX <= b.left + b.width && e.clientY >= b.top && e.clientY <= b.top + b.height) {
          found = b.id;
          break;
        }
      }
      setHoverId((prev) => (prev === found ? prev : found));
    };
    const clear = () => setHoverId(null);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerleave', clear, { passive: true });
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerleave', clear);
      window.removeEventListener('blur', clear);
    };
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
          {!reduced && warmIds.includes(b.id) ? (
            <MetalFx
              preset="chromatic"
              strength={0.85}
              theme="light"
              variant={b.circle ? 'circle' : 'button'}
              borderRadius={0}
              paused={activeId !== b.id}
              style={{ width: '100%', height: '100%', pointerEvents: 'none', background: 'transparent' }}
            >
              <div style={{ width: '100%', height: '100%', background: 'transparent' }} />
            </MetalFx>
          ) : null}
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
