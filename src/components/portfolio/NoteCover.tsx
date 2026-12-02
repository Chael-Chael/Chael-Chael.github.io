import styles from './PortfolioHome.module.css';

/**
 * A blog post's cover as a landscape hardback: the generated cover on a board, with a cloth hinge
 * on the left, a sheen across the board and a page edge under it. The image keeps the post's
 * shared-element key, so it still morphs into the article's header.
 */
export default function NoteCover({ src, vt }: { src: string; vt?: string }) {
  return (
    <span className={styles.noteCover}>
      <img src={src} alt="" data-vt={vt} />
    </span>
  );
}
