/**
 * Minimal wrapper: renders ONLY the Spotlight typing bar and its drawer/contents.
 * No page background, no footer, no theme switcher, no specs.
 * Reports its content height to the host (Electron) so the iframe can fit exactly.
 */

import React, { useEffect, useRef } from 'react';
import { SpotlightBar } from './components/SpotlightBar';

export default function App() {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;

    let raf = 0;
    const post = () => {
      const height = Math.ceil(el.getBoundingClientRect().height);
      try {
        window.parent?.postMessage({ type: 'tb-height', height }, '*');
      } catch {
        /* ignore */
      }
    };

    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(post);
    });
    ro.observe(el);
    post();

    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div
      ref={rootRef}
      className="w-full flex flex-col items-center justify-end bg-transparent pb-2 pt-1"
      style={{ background: 'transparent' }}
    >
      <SpotlightBar />
    </div>
  );
}
