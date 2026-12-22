'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { PiArrowUpRight as ArrowUpRight, PiBookOpen as BookOpen, PiCheck as Check, PiCopy as Copy, PiFileText as FileText, PiImage as ImageIcon, PiInfo as Info, PiQuotes as Quote, PiX as X } from 'react-icons/pi';
import type { Publication } from '@/types/publication';
import type { DetailLink, DetailPair } from '@/types/showcase';
import home from '@/components/portfolio/PortfolioHome.module.css';
import { Cover } from '@/components/portfolio/PublicationThumb';
import FlowShell, { FlowMarkdown, FlowSection } from './FlowShell';
import styles from './Flow.module.css';

interface PublicationDetailPageProps {
  publication: Publication;
  /** `publications:<id>`, shared with the thumbnail that leads here. */
  coverKey: string;
  venue?: string;
  /** The paper figure (`preview`). */
  cover?: string;
  /** The generated book cover and the first page behind it, when the paper has one. */
  book?: { image?: string; page?: string };
  details: DetailPair[];
  links: DetailLink[];
}

export function CopyBlock({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className={styles.codeBlock}>
      <pre>{text}</pre>
      <button type="button" className={styles.copy} onClick={copy} aria-live="polite">
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

export default function PublicationDetailPage({ publication, coverKey, venue, cover, book, details, links }: PublicationDetailPageProps) {
  const summary = publication.description || publication.summary || publication.abstract;
  const where = publication.journal || publication.venue;
  const intro = [venue, publication.year].filter(Boolean).join(', ');

  const [zoomed, setZoomed] = useState(false);
  useEffect(() => {
    if (!zoomed) return;
    const close = (event: KeyboardEvent) => event.key === 'Escape' && setZoomed(false);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [zoomed]);

  const info = (
    <>
      <p className={styles.detailAuthors}>
        {publication.authors.map((author, index) => (
          <span key={`${author.name}-${index}`}>
            {author.isHighlighted ? <strong>{author.name}</strong> : author.name}
            {author.superscript?.includes('*') && <sup>*</sup>}
            {author.isCorresponding && <sup>†</sup>}
            {index < publication.authors.length - 1 && ', '}
          </span>
        ))}
      </p>
      {(publication.conference || where) && (
        <p className={styles.detailMeta}>{publication.conference && <span>{publication.conference}</span>}{[where, publication.year].filter(Boolean).join(' / ')}</p>
      )}
      {publication.tldr && <p className={styles.tldr}>{publication.tldr}</p>}
      {publication.stats && (
        <dl className={styles.stats}>
          {publication.stats.map((stat) => <div key={stat.label}><dt>{stat.value}</dt><dd>{stat.label}</dd></div>)}
        </dl>
      )}
      {links.length > 0 && (
        <div className={`${home.publicationActions} ${styles.detailActions}`}>
          {links.map((link) => <a href={link.href} target="_blank" rel="noreferrer" key={link.href}>{link.label} <ArrowUpRight aria-hidden="true" /></a>)}
        </div>
      )}
    </>
  );

  return (
    <FlowShell
      lead={publication.title}
      intro={intro ? `${intro}.` : undefined}
      title="Publication"
      icon={BookOpen}
      back={{ href: '/publications', label: 'All publications' }}
      aside={publication.year}
      barKey="publications"
    >
      <FlowSection>
        {book?.image ? (
          <div className={styles.bookHead}>
            <Cover src={book.image} alt={publication.title} vt={{ 'data-vt': coverKey }} className={styles.detailBook} lazy={false} />
            <div className={styles.detailHead}>{info}</div>
          </div>
        ) : (
          <div className={styles.detailHead}>
            {cover && <img className={styles.cover} src={cover} alt={publication.badge || publication.title} data-vt={coverKey} />}
            {info}
          </div>
        )}
      </FlowSection>

      {summary && (
        <FlowSection title="Abstract" icon={FileText}>
          <FlowMarkdown content={summary} />
        </FlowSection>
      )}

      {book?.image && cover && (
        <FlowSection title="Figure" icon={ImageIcon}>
          <figure className={styles.plate}>
            <button type="button" onClick={() => setZoomed(true)} aria-label="Enlarge figure">
              <img src={cover} alt={publication.figureCaption || publication.title} loading="lazy" />
            </button>
            {publication.figureCaption && <figcaption><b>Fig. 1</b>{publication.figureCaption}</figcaption>}
          </figure>
          {zoomed && createPortal(
            <div className={home.lightbox} onClick={() => setZoomed(false)} role="presentation">
              <figure className={home.lightboxCard} onClick={(event) => event.stopPropagation()}>
                <img src={cover} alt={publication.figureCaption || publication.title} />
              </figure>
              <button type="button" className={home.close} onClick={() => setZoomed(false)} aria-label="Close figure"><X /></button>
            </div>,
            document.body,
          )}
        </FlowSection>
      )}

      {details.length > 0 && (
        <FlowSection title="Details" icon={Info}>
          <dl className={styles.pairList}>
            {details.map((pair) => (
              <div className={styles.pair} key={pair.label}>
                <dt>{pair.label}</dt>
                <dd>{pair.value}</dd>
              </div>
            ))}
          </dl>
        </FlowSection>
      )}

      {publication.bibtex && (
        <FlowSection title="BibTeX" icon={Quote}>
          <CopyBlock text={publication.bibtex} />
        </FlowSection>
      )}

    </FlowShell>
  );
}
