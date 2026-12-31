'use client';

import { useEffect, useRef, useState } from 'react';
import styles from './PortfolioHome.module.css';

/** Animated SVG images can keep painting far below the fold even with native lazy loading. */
export default function NoteCover({ src, vt }: { src: string; vt?: string }) {
  const ref = useRef<HTMLImageElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const image = ref.current;
    if (!image) return;
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), {
      rootMargin: '180px 0px',
    });
    observer.observe(image);
    return () => observer.disconnect();
  }, []);

  // Keep the same node, aspect ratio and shared-element key through scroll and navigation.
  return <img ref={ref} className={styles.cover} width={640} height={360} src={near ? src : undefined} alt="" data-vt={vt} />;
}
