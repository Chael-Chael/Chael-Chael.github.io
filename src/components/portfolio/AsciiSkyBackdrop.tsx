'use client';

import { useEffect, useRef } from 'react';
import { mountSky, type MountedSky } from '@/lib/ascii-sky';
import type { Scheme } from './SchemeToggle';
import styles from './PortfolioHome.module.css';

/** Animated ASCII sky behind the homepage hero (vendored from unvalley/ascii-sky, MIT). */
export default function AsciiSkyBackdrop({ scheme }: { scheme: Scheme }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const skyRef = useRef<MountedSky | undefined>(undefined);
  const schemeRef = useRef(scheme);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const sky = mountSky(canvas, { theme: schemeRef.current, assets: '/ascii-sky/' });
    sky.ready.catch(() => undefined); // assets failed: the page simply has no sky
    skyRef.current = sky;
    return () => {
      sky.stop();
      skyRef.current = undefined;
    };
  }, []);

  useEffect(() => {
    schemeRef.current = scheme;
    skyRef.current?.setTheme(scheme);
  }, [scheme]);

  return (
    <div className={styles.skyBackdrop} aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  );
}
