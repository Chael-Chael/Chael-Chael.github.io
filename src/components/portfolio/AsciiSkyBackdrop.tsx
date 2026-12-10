'use client';

import { useEffect, useRef } from 'react';
import { mountSky, type MountedSky } from '@/lib/ascii-sky';
import type { Scheme } from './SchemeToggle';
import styles from './PortfolioHome.module.css';

/** Animated ASCII sky behind the homepage hero and subpage heads (vendored from unvalley/ascii-sky, MIT). */
export default function AsciiSkyBackdrop({ scheme, className }: { scheme: Scheme; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const skyRef = useRef<MountedSky | undefined>(undefined);
  const schemeRef = useRef(scheme);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    // start once the browser is idle, i.e. after a page transition has played: the canvas fades in
    // anyway, and building the sky mid-transition would cost the transition frames
    let sky: MountedSky | undefined;
    const start = () => {
      sky = mountSky(canvas, { theme: schemeRef.current, assets: '/ascii-sky/' });
      sky.ready.catch(() => undefined); // assets failed: the page simply has no sky
      skyRef.current = sky;
    };
    const idle = 'requestIdleCallback' in window;
    const handle = idle ? window.requestIdleCallback(start, { timeout: 600 }) : window.setTimeout(start, 350);
    return () => {
      if (idle) window.cancelIdleCallback(handle); else window.clearTimeout(handle);
      sky?.stop();
      skyRef.current = undefined;
    };
  }, []);

  useEffect(() => {
    schemeRef.current = scheme;
    skyRef.current?.setTheme(scheme);
  }, [scheme]);

  return (
    <div className={`${styles.skyBackdrop} ${className ?? ''}`} aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  );
}
