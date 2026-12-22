import type { ReactNode } from 'react';
import type { ShowcaseItem } from '@/types/showcase';
import styles from './PortfolioHome.module.css';

/** A flat 16:9 cover (scripts/gen-covers.mjs). `vt` lets it morph into the detail page. */
export function Cover({ src, alt = '', vt, className, lazy = true }: {
  src: string;
  alt?: string;
  vt?: Record<string, string | undefined>;
  className?: string;
  lazy?: boolean;
}) {
  return <img className={`${styles.cover} ${className ?? ''}`} src={src} alt={alt} loading={lazy ? 'lazy' : undefined} {...vt} />;
}

/** A publication's thumbnail in the homepage list: its cover, with the date under it. */
export default function PublicationThumb({ item, vt }: { item: ShowcaseItem; vt?: Record<string, string | undefined> }): ReactNode {
  if (!item.image) return null;
  return (
    <span className={styles.publicationPreview}>
      <Cover src={item.image} vt={vt} />
      <small>{item.date}</small>
    </span>
  );
}
