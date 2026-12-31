'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Children, isValidElement, useEffect, useRef, useState, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import rehypeKatex from 'rehype-katex';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { PiArrowLeft as ArrowLeft, PiMedal as Award, PiBookOpen as BookOpen, PiBriefcase as BriefcaseBusiness, PiFileText as FileText, PiGraduationCap as GraduationCap, PiHash as Hash, PiLightbulb as Lightbulb, PiWrench as Wrench } from 'react-icons/pi';
import type { IconType } from 'react-icons';
import { slugifyHeading } from '@/lib/heading';
import { vtKey } from '@/lib/viewTransition';
import home from '@/components/portfolio/PortfolioHome.module.css';
import styles from './Flow.module.css';
import Code from './Code';
import RailWheel from './RailWheel';
import InkFill from '@/components/portfolio/InkFill';
import SchemeToggle from '@/components/portfolio/SchemeToggle';
import { VizFigure } from '@/components/viz/Viz';
import { InlineReadMore } from '@/components/blog/ReadMore';
import type { Heading, Paragraph, Parent, PhrasingContent, Root as MdRoot } from 'mdast';

/** One post uses it, so the others do not load it. */
const AgentMap = dynamic(() => import('@/components/viz/AgentMap'), { ssr: false });

/** Custom Markdown tags: `<viz-figure data-src="/data/….json">` (components/viz/Viz.tsx), `<agent-map data-src="…">` (components/viz/AgentMap.tsx) and `<read-more data-href="/experiments/…">` (components/blog/ReadMore.tsx). */
const PcePosts = dynamic(() => import('@/components/blog/PcePosts'));
const vizComponents = {
  'pce-posts': ({ lang }: { lang?: string }) => <PcePosts zh={lang === 'zh'} />,
  'viz-figure': (props: Record<string, unknown>) => <VizFigure src={typeof props['data-src'] === 'string' ? props['data-src'] : undefined} />,
  'agent-map': (props: Record<string, unknown>) => <AgentMap src={typeof props['data-src'] === 'string' ? props['data-src'] : undefined} />,
  'read-more': (props: Record<string, unknown>) => <InlineReadMore href={typeof props['data-href'] === 'string' ? props['data-href'] : undefined} />,
} as unknown as Components;

/* ------------------------------------------------------------ shell */

interface FlowShellProps {
  /** The page's display title, set in ink; `intro` follows it muted. Without a lead the head is a compact crumb (`title`). */
  lead?: ReactNode;
  intro?: ReactNode;
  title: string;
  icon: IconType;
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
export default function FlowShell({ lead, title, back = { href: '/', label: 'Back to home' }, aside, barKey, wide, rail = true, children }: FlowShellProps) {
  const flowRef = useRef<HTMLDivElement>(null);
  return (
    <div className={home.root}>
      <SchemeToggle />
      <section className={home.left} data-scroll-root>
        <div className={styles.heroSpacer} aria-hidden="true" />
        <div className={`${home.flow} ${styles.skyFlow} ${wide ? styles.wideFlow : ''}`} ref={flowRef}>
          <header className={styles.pageHead}>
            <Link className={styles.back} href={back.href} aria-label={back.label} title={back.label}>
              <ArrowLeft aria-hidden="true" />
              <InkFill />
            </Link>
            <h1 className={styles.headTitle} data-vt={barKey}>
              <strong>{lead ?? title}</strong>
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

interface RailEntry { id: string; label: string; level: 2 | 3; count?: string }

/**
 * Table of contents at the window's left edge. With room for it (wide windows) it lists every title,
 * the section in view marked; otherwise it is a wheel of ticks (RailWheel). Hidden with fewer than two entries.
 * Re-reads the headings whenever the column's DOM changes, since an article swaps its whole body on a
 * language switch (keeping old, detached headings was what made the rail go stale).
 */
function FlowRail({ flowRef }: { flowRef: React.RefObject<HTMLDivElement | null> }) {
  const [entries, setEntries] = useState<RailEntry[]>([]);
  const [active, setActive] = useState('');
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const flow = flowRef.current;
    const root = flow?.closest<HTMLElement>('[data-scroll-root]');
    if (!flow || !root) return;
    let headings: HTMLElement[] = [];
    // the marked section is the last one whose title has passed a line near the top of the stage;
    // at the very bottom the last section is marked, since short sections can never reach the line
    const update = () => {
      if (!headings.length) return;
      const line = root.getBoundingClientRect().top + Math.min(root.clientHeight * 0.3, 180);
      let current = headings[0].id;
      for (const h of headings) if (h.getBoundingClientRect().top <= line) current = h.id;
      if (root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 2) current = headings[headings.length - 1].id;
      setActive(current);
    };
    const collect = () => {
      headings = Array.from(flow.querySelectorAll<HTMLElement>(`h2.${styles.titled}[id], h2[data-rail][id], h3[data-rail][id]`));
      setEntries(headings.map((h) => ({
        id: h.id,
        label: h.dataset.label || h.firstChild?.textContent?.trim() || h.id,
        level: h.tagName === 'H3' ? 3 : 2,
        count: h.querySelector(`.${styles.sectionCount}`)?.textContent ?? undefined,
      })));
      update();
    };
    let frame = 0;
    const observer = new MutationObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(collect); });
    observer.observe(flow, { childList: true, subtree: true });
    collect();
    root.addEventListener('scroll', update, { passive: true });
    return () => { observer.disconnect(); cancelAnimationFrame(frame); root.removeEventListener('scroll', update); };
  }, [flowRef]);

  // keep the marked bar in view inside a long rail, moving only the rail (never the page)
  useEffect(() => {
    const list = listRef.current;
    const item = list?.querySelector<HTMLElement>('[aria-current]');
    if (!list || !item || list.scrollHeight <= list.clientHeight) return;
    const target = item.offsetTop - list.clientHeight / 2 + item.offsetHeight / 2;
    list.scrollTo({ top: target, behavior: 'smooth' });
  }, [active]);

  if (entries.length < 2) return null;
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <nav className={styles.rail} aria-label="Sections">
      <RailWheel entries={entries} active={active} onJump={jump} />
      <ul ref={listRef}>
        {entries.map((entry, index) => (
          <li key={entry.id} data-level={entry.level} style={{ animationDelay: `${Math.min(index, 20) * 18}ms` }}>
            <a href={`#${entry.id}`} aria-current={entry.id === active ? 'true' : undefined} onClick={(event) => { event.preventDefault(); jump(entry.id); }}>
              <i aria-hidden="true" />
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
  icon?: IconType;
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

/**
 * Articles are written one thought per line (Obsidian style). After remark-breaks turns those lines into
 * `<br>`s, split each such paragraph at its breaks so every line is a real paragraph with paragraph spacing.
 */
function remarkLinesToParagraphs() {
  return (tree: MdRoot) => {
    const walk = (node: Parent) => {
      const next: Parent['children'] = [];
      for (const child of node.children) {
        if (child.type === 'paragraph' && child.children.some((c) => c.type === 'break')) {
          let run: PhrasingContent[] = [];
          const flush = () => {
            if (run.some((c) => c.type !== 'text' || c.value.trim())) next.push({ type: 'paragraph', children: run } as Paragraph);
            run = [];
          };
          for (const c of child.children) {
            if (c.type === 'break') flush(); else run.push(c);
          }
          flush();
          continue;
        }
        if ('children' in child) walk(child as Parent);
        next.push(child);
      }
      node.children = next as typeof node.children;
    };
    walk(tree);
  };
}

/** Numbers an article's sections: `##` → 1, 2 …; `###` → 1.1, 1.2 … (none before the first `##`).
 *  Skipped when the author already numbered the headings ("## 1. Intro"), so the two never stack. */
function remarkSectionNumbers() {
  return (tree: MdRoot) => {
    const leadText = (h: Heading) => { const first = h.children[0]; return first?.type === 'text' ? first.value : ''; };
    const manual = tree.children.some((n) => n.type === 'heading' && (n as Heading).depth <= 3 && /^\d+(\.\d+)*\.?\s/.test(leadText(n as Heading)));
    if (manual) return;
    let major = 0;
    let minor = 0;
    for (const node of tree.children) {
      if (node.type !== 'heading') continue;
      const heading = node as Heading;
      if (heading.depth === 2) { major += 1; minor = 0; }
      else if (heading.depth === 3 && major > 0) minor += 1;
      else continue;
      heading.data = { ...heading.data, hProperties: { ...heading.data?.hProperties, dataNum: heading.depth === 2 ? String(major) : `${major}.${minor}` } };
    }
  };
}

/** Plain text of rendered children, for heading ids. */
function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node && typeof node === 'object' && 'props' in node) return textOf((node.props as { children?: ReactNode }).children);
  return '';
}

/**
 * Markdown as column prose. `article`: one continuous read (blog posts) — reading type scale from
 * `.article`, and its `##` headings feed the section rail.
 */
export function FlowMarkdown({ content, article }: { content: string; article?: boolean }) {
  return (
    <div className={article ? `${styles.prose} ${styles.article}` : styles.prose}>
      <ReactMarkdown
        remarkPlugins={article ? [remarkGfm, remarkMath, remarkBreaks, remarkLinesToParagraphs, remarkSectionNumbers] : [remarkGfm, remarkMath, remarkBreaks]}
        rehypePlugins={[rehypeRaw, rehypeKatex]}
        components={{
          h2: ({ node, children }) => {
            const num = node?.properties?.dataNum;
            const text = textOf(children);
            return (
              <h2 id={slugifyHeading(text)} data-rail={article ? '' : undefined} data-label={num ? `${num} ${text}` : undefined}>
                {num && <span className={styles.secNum}>{String(num)}</span>}{children}
              </h2>
            );
          },
          h3: ({ node, children }) => {
            const num = node?.properties?.dataNum;
            const text = textOf(children);
            return <h3 id={slugifyHeading(text)} data-rail={article ? '' : undefined} data-label={num ? `${num} ${text}` : undefined}>{num && <span className={styles.secNum}>{String(num)}</span>}{children}</h3>;
          },
          table: ({ children }) => (<div className={styles.tableWrap}><table>{children}</table></div>),
          pre: ({ children }) => {
            const code = Children.toArray(children)[0];
            if (!isValidElement<{ className?: string; children?: ReactNode }>(code)) return <pre>{children}</pre>;
            const lang = /language-(\S+)/.exec(code.props.className ?? '')?.[1];
            return <Code text={textOf(code.props.children).replace(/\n$/, '')} lang={lang} />;
          },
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

const SECTION_ICONS: Array<[RegExp, IconType]> = [
  [/educat|school|degree/i, GraduationCap],
  [/experience|work|intern|employ/i, BriefcaseBusiness],
  [/skill|tool|stack/i, Wrench],
  [/award|honou?r|prize/i, Award],
  [/publication|paper/i, BookOpen],
  [/abstract|summary|overview/i, FileText],
  [/why|idea|interest|research/i, Lightbulb],
];

export function iconForHeading(title: string): IconType {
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
