'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import rehypeKatex from 'rehype-katex';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import {
  ArrowLeft,
  Award,
  BookOpen,
  BriefcaseBusiness,
  FileText,
  GraduationCap,
  Hash,
  Lightbulb,
  type LucideIcon,
  Wrench,
} from 'lucide-react';
import { slugifyHeading } from '@/lib/heading';
import { vtKey } from '@/lib/viewTransition';
import home from '@/components/portfolio/PortfolioHome.module.css';
import styles from './Flow.module.css';
import SchemeToggle, { type Scheme } from '@/components/portfolio/SchemeToggle';
import AsciiSkyBackdrop from '@/components/portfolio/AsciiSkyBackdrop';
import { VizFigure } from '@/components/viz/Viz';
import { InlineReadMore } from '@/components/blog/ReadMore';

/** Custom Markdown tags: `<viz-figure data-src="/data/….json">` (components/viz/Viz.tsx) and `<read-more data-href="/experiments/…">` (components/blog/ReadMore.tsx). */
const vizComponents = {
  'viz-figure': (props: Record<string, unknown>) => <VizFigure src={typeof props['data-src'] === 'string' ? props['data-src'] : undefined} />,
  'read-more': (props: Record<string, unknown>) => <InlineReadMore href={typeof props['data-href'] === 'string' ? props['data-href'] : undefined} />,
} as unknown as Components;

/* ------------------------------------------------------------ shell */

interface FlowShellProps {
  /** The page's display title, set in ink; `intro` follows it muted. Without a lead the head is a compact crumb (`title`). */
  lead?: ReactNode;
  intro?: ReactNode;
  title: string;
  icon: LucideIcon;
  back?: { href: string; label: string };
  /** Small note at the end of the head: a count, a date. */
  aside?: ReactNode;
  /** Shared-element key of the head title: the homepage section title morphs into it. */
  barKey: string;
  /** Article pages: a wider column on wide screens (see .wideFlow). */
  wide?: boolean;
  /** The section rail beside the column (off for articles, which bring their own scale). */
  rail?: boolean;
  children: ReactNode;
}

/**
 * A subpage: one head (back, title, intro, aside) at the top of the homepage's dashed column, a rail of
 * the column's sections beside it on wide screens (a row of chips on narrow ones), then the sections.
 */
export default function FlowShell({ lead, intro, title, back = { href: '/', label: 'Back to home' }, aside, barKey, wide, rail = true, children }: FlowShellProps) {
  const flowRef = useRef<HTMLDivElement>(null);
  const [scheme, setScheme] = useState<Scheme>('light');
  return (
    <div className={home.root}>
      <SchemeToggle onChange={setScheme} />
      <section className={home.left} data-scroll-root>
        <AsciiSkyBackdrop scheme={scheme} className={styles.headSky} />
        <div className={styles.heroSpacer} aria-hidden="true" />
        <div className={`${home.flow} ${styles.skyFlow} ${wide ? styles.wideFlow : ''}`} ref={flowRef}>
          <header className={`${styles.pageHead} ${lead ? '' : styles.pageHeadCompact}`}>
            <Link className={styles.back} href={back.href} aria-label={back.label} title={back.label}>
              <ArrowLeft aria-hidden="true" />
            </Link>
            <h1 className={styles.headTitle} data-vt={barKey}>
              <strong>{lead ?? title}</strong>
              {lead && intro && <> {intro}</>}
            </h1>
            {aside && <span className={styles.headAside}>{aside}</span>}
          </header>
          {rail && <FlowRail flowRef={flowRef} />}
          {children}
        </div>
      </section>
    </div>
  );
}

interface RailEntry { id: string; label: string; count?: string }

/** Jump links to the column's titled sections; the one in view is marked. Hidden with fewer than two. */
function FlowRail({ flowRef }: { flowRef: React.RefObject<HTMLDivElement | null> }) {
  const [entries, setEntries] = useState<RailEntry[]>([]);
  const [active, setActive] = useState('');

  useEffect(() => {
    const flow = flowRef.current;
    if (!flow) return;
    const headings = Array.from(flow.querySelectorAll<HTMLElement>(`h2.${styles.titled}[id]`));
    setEntries(headings.map((h) => ({
      id: h.id,
      label: h.firstChild?.textContent?.trim() || h.id,
      count: h.querySelector(`.${styles.sectionCount}`)?.textContent ?? undefined,
    })));
    if (headings.length < 2) return;
    // the marked section is the last one whose title has passed a line near the top of the stage;
    // at the very bottom the last section is marked, since short sections can never reach the line
    const root = flow.closest<HTMLElement>('[data-scroll-root]');
    if (!root) return;
    // a handful of rect reads per scroll event: cheap enough to run directly
    const update = () => {
      const line = root.getBoundingClientRect().top + Math.min(root.clientHeight * 0.3, 180);
      let current = headings[0].id;
      for (const h of headings) if (h.getBoundingClientRect().top <= line) current = h.id;
      if (root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 2) current = headings[headings.length - 1].id;
      setActive(current);
    };
    update();
    root.addEventListener('scroll', update, { passive: true });
    return () => root.removeEventListener('scroll', update);
  }, [flowRef]);

  if (entries.length < 2) return null;
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <nav className={styles.rail} aria-label="Sections">
      <ul>
        {entries.map((entry) => (
          <li key={entry.id}>
            <a href={`#${entry.id}`} aria-current={entry.id === active ? 'true' : undefined} onClick={(event) => { event.preventDefault(); jump(entry.id); }}>
              <span>{entry.label}</span>
              {entry.count && <small>{entry.count}</small>}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/* ------------------------------------------------------------ sections */

interface FlowSectionProps {
  title?: string;
  icon?: LucideIcon;
  id?: string;
  count?: ReactNode;
  flush?: boolean;
  children: ReactNode;
}

/** One dashed band of the column, titled the way the homepage titles its sections. */
export function FlowSection({ title, id, count, flush, children }: FlowSectionProps) {
  return (
    <section className={`${home.flowSection} ${flush ? home.projectsSection : ''}`}>
      {title && (
        <h2 className={`${home.sectionTitle} ${styles.titled}`} id={id ?? slugifyHeading(title)}>
          {title}
          {count !== undefined && <span className={styles.sectionCount}>{count}</span>}
        </h2>
      )}
      {children}
    </section>
  );
}

/** The closing band: a quiet line at the end of the column (the way back lives in the top bar). */
export function FlowFooter({ note }: { note: ReactNode }) {
  return (
    <section className={home.flowSection}>
      <div className={styles.footerNav}><span>{note}</span></div>
    </section>
  );
}

/* ------------------------------------------------------------ markdown */

export function FlowMarkdown({ content }: { content: string }) {
  return (
    <div className={styles.prose}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath, remarkBreaks]}
        rehypePlugins={[rehypeRaw, rehypeKatex]}
        components={{
          h2: ({ children }) => <h2 id={slugifyHeading(String(children))}>{children}</h2>,
          h3: ({ children }) => <h3 id={slugifyHeading(String(children))}>{children}</h3>,
          p: ({ node, children }) => {
            const onlyImage = node?.children?.some((child) => child.type === 'element' && child.tagName === 'img');
            return onlyImage ? <>{children}</> : <p>{children}</p>;
          },
          a: ({ href = '', children }) => {
            const external = /^https?:\/\//.test(href);
            if (external || href.startsWith('mailto:') || href.startsWith('#')) {
              return <a href={href} target={external ? '_blank' : undefined} rel={external ? 'noreferrer' : undefined}>{children}</a>;
            }
            return <Link href={href}>{children}</Link>;
          },
          img: ({ src, alt, title }) => {
            if (alt === 'HUST') return <img src="/ascii-logo/HUST.png" alt={alt} className={styles.inlineLogo} />;
            // Obsidian paste names ("Pasted image 2025…") are not captions.
            const caption = alt && !/^pasted image/i.test(alt) ? alt : '';
            return (
              <figure>
                <img src={typeof src === 'string' ? src : undefined} alt={caption} loading="lazy" />
                {(caption || title) && (
                  <figcaption>
                    {caption && <span>{caption}</span>}
                    {title && <span className={styles.figNote}>{title}</span>}
                  </figcaption>
                )}
              </figure>
            );
          },
          ...vizComponents,
        }}
      >
        {content.replace(/==([\s\S]*?)==/g, '<mark>$1</mark>')}
      </ReactMarkdown>
    </div>
  );
}

interface MarkdownPart {
  title?: string;
  body: string;
}

/** Splits markdown at its `## ` headings (outside code fences) so each becomes a column section. */
export function splitMarkdownSections(content: string): MarkdownPart[] {
  const parts: MarkdownPart[] = [{ body: '' }];
  let fenced = false;

  for (const line of content.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const heading = !fenced && line.match(/^##\s+(.+?)\s*#*$/);
    if (heading) {
      parts.push({ title: heading[1].trim(), body: '' });
    } else {
      parts[parts.length - 1].body += `${line}\n`;
    }
  }

  return parts.filter((part) => part.title || part.body.trim());
}

const SECTION_ICONS: Array<[RegExp, LucideIcon]> = [
  [/educat|school|degree/i, GraduationCap],
  [/experience|work|intern|employ/i, BriefcaseBusiness],
  [/skill|tool|stack/i, Wrench],
  [/award|honou?r|prize/i, Award],
  [/publication|paper/i, BookOpen],
  [/abstract|summary|overview/i, FileText],
  [/why|idea|interest|research/i, Lightbulb],
];

export function iconForHeading(title: string): LucideIcon {
  return SECTION_ICONS.find(([pattern]) => pattern.test(title))?.[1] ?? Hash;
}

/** Markdown rendered as a run of column sections, one per `##` heading. */
export function MarkdownSections({ content }: { content: string }) {
  return (
    <>
      {splitMarkdownSections(content).map((part, index) => (
        <FlowSection
          key={`${part.title ?? 'lead'}-${index}`}
          title={part.title}
          id={part.title ? slugifyHeading(part.title) : undefined}
          icon={part.title ? iconForHeading(part.title) : undefined}
        >
          {part.body.trim() && <FlowMarkdown content={part.body} />}
        </FlowSection>
      ))}
    </>
  );
}

/** `data-vt` for an element that stands for the page at `href`. */
export function vtAttr(href: string): { 'data-vt'?: string } {
  const key = vtKey(href);
  return key ? { 'data-vt': key } : {};
}
