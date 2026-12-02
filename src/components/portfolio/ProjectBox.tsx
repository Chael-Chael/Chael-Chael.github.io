import type { CSSProperties } from 'react';
import type { ShowcaseItem } from '@/types/showcase';
import styles from './PortfolioHome.module.css';

/**
 * An open-source project as a boxed piece of software: a box turned a little toward the viewer,
 * its front the generated box art (scripts/gen-paper-covers.mjs -> /images/projects/<repo>/box.svg,
 * drawn in one of the paper-cover styles), its spine in the project's accent with the repo name.
 * It turns further when its card is hovered. Projects off GitHub show their screenshot on the front.
 */
export default function ProjectBox({ item }: { item: ShowcaseItem }) {
  const repo = item.href.match(/^https:\/\/github\.com\/[^/]+\/([^/#?]+)/)?.[1]?.toLowerCase();
  const front = repo ? `/images/projects/${repo}/box.svg` : item.image;
  const name = item.title.split('/').pop()?.trim() || item.title;
  return (
    <span className={styles.boxStage} aria-hidden="true">
      <span className={styles.box} style={item.accent ? ({ '--spine': item.accent } as CSSProperties) : undefined}>
        <span className={styles.boxShadow} />
        <span className={styles.boxTop} />
        <span className={styles.boxSide}><b>{name}</b></span>
        <span className={styles.boxFront}>{front && <img src={front} alt="" loading="lazy" />}</span>
      </span>
    </span>
  );
}
