'use client';

import Link from 'next/link';
import { createContext, useContext } from 'react';
import { PiArrowRight as ArrowRight } from 'react-icons/pi';
import type { RelatedEntry } from '@/types/blog';
import styles from './ReadMore.module.css';

/** The related pages of the current article and the language it is shown in. */
export const RelatedContext = createContext<{ entries: RelatedEntry[]; lang: string }>({ entries: [], lang: 'en' });

const KIND_LABEL: Record<RelatedEntry['kind'], { en: string; zh: string }> = {
  blog: { en: 'Blog', zh: '博客' },
  experiment: { en: 'Experiment', zh: '实验' },
};

export function ReadMoreCard({ entry, lang }: { entry: RelatedEntry; lang: string }) {
  const v = entry.versions[lang] ?? entry.versions.en ?? Object.values(entry.versions)[0];
  if (!v) return null;
  const kind = KIND_LABEL[entry.kind][lang === 'zh' ? 'zh' : 'en'];
  const href = lang === 'zh' && entry.versions.zh ? `${entry.href}?lang=zh` : entry.href;
  return (
    <Link href={href} className={`${styles.card} ${entry.image ? styles.withImage : ''}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {entry.image && <img className={styles.thumb} src={entry.image} alt="" loading="lazy" />}
      <span className={styles.copy}>
        <span className={styles.kicker}>Read more · {kind}</span>
        <strong className={styles.title}>{v.title}</strong>
        {v.excerpt && <span className={styles.excerpt}>{v.excerpt}</span>}
      </span>
      <ArrowRight className={styles.arrow} aria-hidden="true" />
    </Link>
  );
}

/** `<read-more data-href="/experiments/x">` inside Markdown: a card for one of the article's related pages. */
export function InlineReadMore({ href }: { href?: string }) {
  const { entries, lang } = useContext(RelatedContext);
  const clean = href?.replace(/\/$/, '');
  const entry = entries.find((e) => e.href.replace(/\/$/, '') === clean);
  return entry ? <ReadMoreCard entry={entry} lang={lang} /> : null;
}
