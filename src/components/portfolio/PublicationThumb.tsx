'use client';

import { useRef, useState, type ReactNode } from 'react';
import type { ShowcaseItem } from '@/types/showcase';
import styles from './PortfolioHome.module.css';

type Front = 'cover' | 'page';

/**
 * A generated book cover with the paper's first page tucked behind it. Hovering swaps the two
 * (keyframes in PortfolioHome.module.css). A swap always plays to its end; a hover change that
 * arrives mid-swap is queued, so the cards never jump back to a keyframe start.
 */
export function Book({ cover, page, alt = '', vt, className, lazy = true }: {
  cover: string;
  page?: string;
  alt?: string;
  vt?: Record<string, string | undefined>;
  className?: string;
  lazy?: boolean;
}) {
  const [front, setFront] = useState<Front | undefined>(undefined);
  const shown = useRef<Front>('cover');
  const wanted = useRef<Front>('cover');
  const busy = useRef(false);

  const swap = (next: Front) => {
    wanted.current = next;
    if (busy.current || next === shown.current) return;
    busy.current = true;
    shown.current = next;
    setFront(next);
  };
  const settle = () => {
    busy.current = false;
    if (wanted.current !== shown.current) swap(wanted.current);
  };

  const loading = lazy ? 'lazy' : undefined;
  return (
    <span
      className={`${styles.publicationBook} ${className ?? ''}`}
      data-front={page ? front : undefined}
      onPointerEnter={page ? () => swap('page') : undefined}
      onPointerLeave={page ? () => swap('cover') : undefined}
    >
      {page && <img className={styles.publicationPage} src={page} alt="" loading={loading} />}
      <img src={cover} alt={alt} loading={loading} onAnimationEnd={settle} {...vt} />
    </span>
  );
}

/**
 * A publication's thumbnail in the homepage list: the book when the paper has a first page,
 * else the plain image, with the date under it. `vt` lets the cover morph into the detail page.
 */
export default function PublicationThumb({ item, vt }: { item: ShowcaseItem; vt?: Record<string, string | undefined> }): ReactNode {
  if (!item.image) return null;
  return (
    <span className={styles.publicationPreview}>
      {item.page ? <Book cover={item.image} page={item.page} vt={vt} /> : <img src={item.image} alt="" loading="lazy" {...vt} />}
      <small>{item.date}</small>
    </span>
  );
}
