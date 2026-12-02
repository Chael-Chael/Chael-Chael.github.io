import type { ShowcaseItem } from '@/types/showcase';
import styles from './PortfolioHome.module.css';

/**
 * A publication's thumbnail in the homepage and /publications lists: the book cover, with the
 * paper's first page tucked behind it when there is one. `vt` is the shared-element attribute
 * that lets the cover morph into the detail page.
 */
export default function PublicationThumb({ item, vt }: { item: ShowcaseItem; vt?: Record<string, string | undefined> }) {
  if (!item.image) return null;
  return (
    <span className={styles.publicationPreview}>
      <span className={item.page ? styles.publicationBook : undefined}>
        {item.page && <img className={styles.publicationPage} src={item.page} alt="" loading="lazy" />}
        <img src={item.image} alt="" loading="lazy" {...vt} />
      </span>
      <small>{item.date}</small>
    </span>
  );
}
