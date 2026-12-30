'use client';

import { ditherMask } from '@/lib/dither/pattern';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type ComponentProps, type CSSProperties } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { PiEnvelopeSimple, PiGithubLogo, PiGraduationCap, PiXLogo } from 'react-icons/pi';
import { SiXiaohongshu } from 'react-icons/si';
import { PiArrowRight as ArrowRight, PiArrowUpRight as ArrowUpRight, PiCaretDown as ChevronDown, PiX as X } from 'react-icons/pi';
import ReactMarkdown, { type Components, type ExtraProps } from 'react-markdown';
import type { Element, ElementContent, Root } from 'hast';
import type { HomeFeaturedItem, ShowcaseHomeLocaleData } from '@/types/showcase';
import { vtKey } from '@/lib/viewTransition';
import styles from './PortfolioHome.module.css';
import SchemeToggle from './SchemeToggle';
import PublicationThumb from './PublicationThumb';
import ProjectBox from './ProjectBox';
import NpmDownloads from './NpmDownloads';
import InkFill from './InkFill';
import NoteCover from './NoteCover';
import ContributionTimeline from './ContributionTimeline';
import PhotoGrid from '@/components/photography/PhotoGrid';

interface PortfolioHomeProps {
  data: ShowcaseHomeLocaleData;
}

type GalleryItem = HomeFeaturedItem;

function isExternal(href: string) {
  return /^https?:\/\//.test(href) || href.startsWith('mailto:');
}

// Number words in reading order, including the first word of each decorated link.
function rehypeHeroWords() {
  return (tree: Root) => {
    let count = 0;
    const walk = (node: Root | Element) => {
      const dissolve = node.type === 'element' && node.properties.title === 'shimmer';
      let offset = 0;
      const next: ElementContent[] = [];
      for (const child of node.children) {
        if (child.type === 'text') {
          for (const part of child.value.split(/(\s+)/)) {
            if (!part) continue;
            if (/^\s+$/.test(part)) {
              next.push({ type: 'text', value: part });
            } else {
              next.push({ type: 'element', tagName: 'span', properties: { dataVt: count, ...(dissolve ? { dataOffset: offset } : {}) }, children: [{ type: 'text', value: part }] });
              count++;
              offset += Array.from(part).length;
            }
          }
          continue;
        }
        if (child.type === 'element') {
          const first = count;
          walk(child);
          if (child.tagName === 'a' && count > first) child.properties.dataVtFirst = first;
        }
        if (child.type !== 'doctype') next.push(child);
      }
      node.children = next;
    };
    walk(tree);
  };
}

// Keep inline words intact so the question can wrap during the reveal.
const HERO_EFFECTS = ['shimmer', 'normal', 'emphasis', 'brand', 'hust', 'ustc', 'mair', 'butter', 'sky', 'mint', 'lilac'];
const dissolveMasks = Object.fromEntries(
  [1, 2, 3, 4, 5, 6, 7].map(step => [`--dots-${step}`, ditherMask(step / 8)])
) as CSSProperties;

// Stable random timing keeps server markup and hydration in sync.
function revealDelay(index: number) {
  let seed = Math.imul(index + 1, 0x9e3779b1);
  seed = Math.imul(seed ^ (seed >>> 16), 0x85ebca6b);
  const delay = (seed >>> 0) % 2400;
  return { '--reveal-delay': delay + 'ms' } as CSSProperties;
}

function HeroLink({ node, href = '', title, children }: ComponentProps<'a'> & ExtraProps) {
  const first = node?.properties?.dataVtFirst;
  const delay = typeof first === 'number' ? revealDelay(first) : undefined;
  const effect = title && HERO_EFFECTS.includes(title) ? title : '';
  if (effect === 'shimmer') return <span className={styles.ditherQuestion}>{children}</span>;
  if (effect === 'emphasis') return <strong className={styles.emphasis}>{children}</strong>;
  const className = ['brand', 'hust', 'ustc', 'mair'].includes(effect)
    ? styles[effect]
    : effect ? `${styles.pastelLink} ${styles[effect]}` : undefined;
  const content = <>{['brand', 'hust', 'ustc'].includes(effect) && <span className={`${styles.brandLogo} ${styles[`${effect}Logo`]}`} aria-hidden="true" />}{effect === 'mair' && <img src="/ascii-logo/MAIR_logo.png" alt="" aria-hidden="true" />}{children}</>;
  return isExternal(href)
    ? <a className={className} href={href} target={href.startsWith('http') ? '_blank' : undefined} rel={href.startsWith('http') ? 'noreferrer' : undefined} style={delay}>{content}</a>
    : <Link className={className} href={href} style={delay}>{content}</Link>;
}

// Keep the press animation's word nodes intact. Prefer a slightly uneven
// edge to stretching a line with only two or three spaces.
function HeroParagraph({ children }: { children?: React.ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let width = 0;
    let timer: number;
    const fit = () => {
      if (!el.isConnected || !el.clientWidth) return;
      const range = document.createRange();
      range.selectNodeContents(el);
      const box = el.getBoundingClientRect();
      const height = parseFloat(getComputedStyle(el).lineHeight);
      let best = 0;
      let lowest = Infinity;
      const apply = (spacing: number) => {
        el.style.wordSpacing = spacing + 'em';
        el.style.letterSpacing = spacing ? 'calc(var(--hero-tracking) + ' + spacing / 5 + 'em)' : '';
      };
      for (const spacing of [0, -0.015, 0.015, -0.03, 0.03, -0.045, 0.045]) {
        apply(spacing);
        const edges: number[] = [];
        for (const rect of Array.from(range.getClientRects())) {
          if (!rect.width || !rect.height) continue;
          const row = Math.floor((rect.top + rect.height / 2 - box.top) / height);
          edges[row] = Math.max(edges[row] || 0, rect.right - box.left);
        }
        const last = edges.pop() || 0;
        const cost = edges.reduce((sum, edge) => sum + (1 - edge / box.width) ** 2, 0)
          + Math.max(0, 0.35 - last / box.width) ** 2 + spacing ** 2 * edges.length;
        if (cost < lowest && el.scrollWidth <= el.clientWidth) {
          lowest = cost;
          best = spacing;
        }
      }
      apply(best);
    };
    const observer = new ResizeObserver(([entry]) => {
      if (width === entry.contentRect.width) return;
      width = entry.contentRect.width;
      window.clearTimeout(timer);
      timer = window.setTimeout(fit, 120);
    });
    observer.observe(el);
    void document.fonts.ready.then(fit);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, []);
  return <span ref={ref} className={styles.introCopy}>{children}</span>;
}

const HERO_COMPONENTS: Components = {
  p: HeroParagraph,
  a: HeroLink,
  span: ({ node, children }) => {
    const index = node?.properties?.dataVt;
    if (typeof index !== 'number') return <span>{children}</span>;
    const offset = node?.properties?.dataOffset;
    const text = String(children);
    return <span className={styles.revealWord} style={revealDelay(index)}>{typeof offset === 'number' ? Array.from(text, (char, i) => (
      <span key={i} className={styles.dissolveChar} style={{ animationDelay: 1600 + (offset + i) * 35 + 'ms' }}>{char}</span>
    )) : text}</span>;
  },
  em: ({ children }) => <em className={styles.normal}>{children}</em>,
  strong: ({ children }) => <strong className={styles.emphasis}>{children}</strong>,
};

export default function PortfolioHome({ data }: PortfolioHomeProps) {
  const reduceMotion = useReducedMotion();
  const [selected, setSelected] = useState<GalleryItem | null>(null);
  const [repoStars, setRepoStars] = useState<Record<string, number>>({});
  const [expandedExperience, setExpandedExperience] = useState<string | null>(data.home.experiences[0]?.organization ?? null);

  const publications = data.sections.find((section) => section.id === 'publications');
  const openSource = data.sections.find((section) => section.id === 'open-source');
  const blogs = data.sections.find((section) => section.id === 'blog');
  const news = data.sections.find((section) => section.id === 'news');
  const { hero, profile, experiences, limits } = data.home;


  useEffect(() => {
    const controller = new AbortController();
    const repositories = (openSource?.items ?? []).filter((item) => item.href.startsWith('https://github.com/'));

    void Promise.all(repositories.map(async (item) => {
      try {
        const repository = new URL(item.href).pathname.replace(/^\//, '');
        const response = await fetch(`https://api.github.com/repos/${repository}`, {
          headers: { Accept: 'application/vnd.github+json' },
          signal: controller.signal,
        });
        if (!response.ok) return null;
        const result = await response.json() as { stargazers_count?: number };
        return typeof result.stargazers_count === 'number' ? [item.id, result.stargazers_count] as const : null;
      } catch {
        return null;
      }
    })).then((entries) => {
      if (!controller.signal.aborted) setRepoStars(Object.fromEntries(entries.filter((entry) => entry !== null)));
    });

    return () => controller.abort();
  }, [openSource]);

  useEffect(() => {
    if (!selected) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selected]);

  const email = data.social.email ? `mailto:${data.social.email}` : '/';
  const github = data.social.github || 'https://github.com/Chael-Chael';
  const heroMarkdown = hero.markdown
    .replace(/==(.+?)==/g, '[$1](# "shimmer")')
    .replace(/\[\[(.+?)\]\]/g, '[$1](# "normal")')
    .replace(/!!(.+?)!!/g, '[$1](# "emphasis")')
    .replaceAll('{github}', github)
    .replaceAll('{email}', email);
  const heroContent = useMemo(() => ReactMarkdown({
    children: heroMarkdown, rehypePlugins: [rehypeHeroWords], components: HERO_COMPONENTS,
  }), [heroMarkdown]);
  const githubHandle = github.split('/').filter(Boolean).pop() || 'Chael-Chael';
  const githubAvatar = `${github.replace(/\/$/, '')}.png`;
  const scholar = typeof data.social.google_scholar === 'string' ? data.social.google_scholar : undefined;
  const x = typeof data.social.x === 'string' ? data.social.x : undefined;
  const xLabel = typeof data.social.x_label === 'string' ? data.social.x_label : undefined;
  const xiaohongshu = typeof data.social.xiaohongshu === 'string' ? data.social.xiaohongshu : undefined;
  const xiaohongshuLabel = typeof data.social.xiaohongshu_label === 'string' ? data.social.xiaohongshu_label : undefined;
  const photographyAccount = typeof data.social.xiaohongshu_photography === 'string' ? data.social.xiaohongshu_photography : undefined;
  const photographyLabel = typeof data.social.xiaohongshu_photography_label === 'string' ? data.social.xiaohongshu_photography_label : undefined;

  return (
    <div className={styles.root}>
      <SchemeToggle />
      <section className={styles.left} aria-label="Portfolio feed" data-scroll-root>
        <div className={styles.introHero} style={dissolveMasks}>
          {heroContent}
        </div>

        <div className={styles.flow}>

          <section className={`${styles.flowSection} ${styles.profileSection}`}>
            <header className={styles.profileHeader}>
              <img className={styles.avatar} src={githubAvatar} alt={`${data.author.name} on GitHub`} />
              <div>
                <h1>{data.author.name}</h1>
                <p className={styles.profileStatus}><span>{profile.profile_line_1}</span><span>{profile.profile_line_2}</span></p>
              </div>
            </header>

            <div className={styles.profileBody}>
              {profile.bio.split(/\r?\n\s*\r?\n/).map(paragraph => (
                <p key={paragraph} className={styles.profileBio}>{paragraph}</p>
              ))}
              <p className={styles.profileCollaboration}>{profile.collaboration.replace(/email me\.$/, '')}<a href={email}>email me</a>.</p>

              <div className={styles.socialPills}>
                <a href={github} target="_blank" rel="noreferrer" aria-label={`GitHub: ${githubHandle}`}><PiGithubLogo aria-hidden="true" /><span>{githubHandle}</span><InkFill /></a>
                {scholar && <a href={scholar} target="_blank" rel="noreferrer" aria-label={`Google Scholar: ${data.author.name}`}><PiGraduationCap aria-hidden="true" /><span>{data.author.name}</span><InkFill /></a>}
                <a href={email} aria-label={`Email: ${data.social.email}`}><PiEnvelopeSimple aria-hidden="true" /><span>{data.social.email}</span><InkFill /></a>
                {x && xLabel && <a href={x} target="_blank" rel="noreferrer" aria-label={`X: ${xLabel}`}><PiXLogo aria-hidden="true" /><span>{xLabel}</span><InkFill /></a>}
                {xiaohongshu && xiaohongshuLabel && <a href={xiaohongshu} target="_blank" rel="noreferrer" aria-label={`小红书: ${xiaohongshuLabel}`}><SiXiaohongshu aria-hidden="true" /><span>{xiaohongshuLabel}</span><InkFill /></a>}
                {photographyAccount && photographyLabel && <a href={photographyAccount} target="_blank" rel="noreferrer" aria-label={`小红书: ${photographyLabel}`}><SiXiaohongshu aria-hidden="true" /><span>{photographyLabel}</span><InkFill /></a>}
              </div>

              <ContributionTimeline username={githubHandle} events={data.timeline} />
            </div>
          </section>




          <section className={styles.flowSection}>
            <h2 className={styles.sectionTitle} data-vt="publications">Publications</h2>
            <div className={styles.workList}>
              {(publications?.items ?? []).slice(0, limits.publications).map((item) => (
                <article className={styles.publicationEntry} key={item.id}>
                  <Link className={styles.workRow} href={item.href}>
                    <PublicationThumb item={item} vt={{ 'data-vt': vtKey(item.href) }} />
                    <span className={styles.workCopy}>
                      <strong>{item.title}</strong>
                      <small className={styles.publicationAuthors}>{item.authors?.map((author, index) => <span key={`${author.name}-${index}`}>{author.isHighlighted ? <strong>{author.name}</strong> : author.name}{author.superscript?.includes('*') && <sup>*</sup>}{index < item.authors!.length - 1 && ', '}</span>)}</small>
                      <small className={styles.publicationMeta}>{item.badge && <span>{item.badge}</span>}{item.meta}</small>
                    </span>
                    <ArrowRight aria-hidden="true" />
                  </Link>
                  <div className={styles.publicationActions}>
                    {item.links?.map((link) => <a href={link.href} target="_blank" rel="noreferrer" key={link.label}>{link.label} <ArrowUpRight aria-hidden="true" /><InkFill /></a>)}
                  </div>
                </article>
              ))}
              <Link className={styles.viewAll} href={publications?.href || '/publications'}>View all publications <ArrowRight aria-hidden="true" /><InkFill /></Link>
            </div>
          </section>
          <section className={styles.flowSection}>
            <h2 className={styles.sectionTitle} data-vt="blog">Blogs</h2>
            <div className={styles.workList}>
              {(blogs?.items ?? []).slice(0, 3).map((item, index) => index === 0 ? (
                <Link className={styles.featureNote} href={item.href} key={item.id}>
                  {item.image && <NoteCover src={item.image} vt={vtKey(item.href)} />}
                  <span className={styles.featureCopy}><strong>{item.title}</strong>{item.description && <span>{item.description}</span>}{item.meta && <small>{item.meta}</small>}</span>
                </Link>
              ) : (
                <Link className={`${styles.workRow} ${styles.coverRow}`} href={item.href} key={item.id}>
                  {item.image ? <NoteCover src={item.image} vt={vtKey(item.href)} /> : <span />}
                  <span className={styles.workCopy}><strong>{item.title}</strong>{item.meta && <small>{item.meta}</small>}</span>
                  <ArrowRight aria-hidden="true" />
                </Link>
              ))}
              <Link className={styles.viewAll} href={blogs?.href || '/blog'}>View all blogs <ArrowRight aria-hidden="true" /><InkFill /></Link>
            </div>
          </section>
          <section className={`${styles.flowSection} ${styles.projectsSection}`}>
            <h2 className={styles.sectionTitle} data-vt="open-source">Open Source Projects</h2>
            <div className={styles.projectGrid}>
              {(openSource?.items ?? []).slice(0, limits.projects).map((item) => {
                const meta = repoStars[item.id] === undefined ? item.meta : item.meta?.replace(/^★\s*\d+/, `★ ${repoStars[item.id]}`);
                const [stars, language] = meta?.split(/\s*·\s*/) ?? [];
                return <div className={styles.projectCell} key={item.id}>
                  <a className={styles.projectCard} href={item.href} target="_blank" rel="noreferrer">
                    <ProjectBox item={item} />
                    <span className={styles.projectDetails}>
                      <span className={styles.projectTitleRow}>
                        <strong>{item.title}</strong>
                        <span className={styles.projectStars} aria-live="polite">{item.npm && <NpmDownloads name={item.npm} />}{stars}</span>
                      </span>
                      <span className={styles.projectDescription}>{item.description}</span>
                      <span className={styles.projectFooter}>
                        
                        <em>{language}</em>
                      </span>
                    </span>
                  </a>
                </div>;
              })}
            </div>
            <div className={styles.projectViewAll}>
              <Link href={openSource?.href || '/open-source'}>View all projects <ArrowRight aria-hidden="true" /><InkFill /></Link>
            </div>
          </section>
          <section className={styles.flowSection}>
            <h2 className={styles.sectionTitle}>Experiences</h2>
            <div className={styles.experienceList}>
              {experiences.map((item) => {
                const expanded = expandedExperience === item.organization;
                return <article className={styles.experienceItem} data-open={expanded} key={item.organization}>
                  <button className={styles.experienceRow} type="button" aria-expanded={expanded} onClick={() => setExpandedExperience(expanded ? null : item.organization)}>
                    <span className={styles.experienceLogo}><img src={item.image} alt="" /></span>
                    <span className={styles.experienceMain}><strong>{item.organization}</strong><small>{item.role}</small></span>
                    <span className={styles.experienceMeta}><strong>{item.period}</strong><small>{item.location}</small></span>
                    <ChevronDown aria-hidden="true" />
                  </button>
                  <div className={styles.experienceDetailsClip} aria-hidden={!expanded}>
                    <div className={styles.experienceDetailsInner} inert={!expanded}>
                      <div className={styles.experienceDetails}>
                        <ul>{item.details.map((detail) => <li key={detail}>{detail}</li>)}</ul>
                        <div className={styles.experienceTags}>{item.tags.map((tag) => <span key={tag}>{tag}</span>)}<a href={item.href} target="_blank" rel="noreferrer">Visit <ArrowUpRight aria-hidden="true" /></a></div>
                      </div>
                    </div>
                  </div>
                </article>;
              })}
            </div>
          </section>
          <section className={styles.flowSection}>
            <h2 className={styles.sectionTitle}>News</h2>
            <div className={styles.newsList}>
              {(news?.items ?? []).slice(0, 3).map((item) => <article className={styles.newsItem} id={item.id} key={item.id}>
                <time dateTime={item.meta}>{item.meta?.replace(/-/g, '.')}</time>
                <p>{item.description || item.title}</p>
              </article>)}
              <Link className={styles.viewAll} href={news?.href || '/news'}>View all news <ArrowRight aria-hidden="true" /><InkFill /></Link>
            </div>
          </section>
          {data.photos.length > 0 && <section className={styles.flowSection}>
            <h2 className={styles.sectionTitle} data-vt="photography">Photography</h2>
            <PhotoGrid photos={data.photos} justify />
            <div className={styles.projectViewAll}>
              <Link href="/photography">View all photos <ArrowRight aria-hidden="true" /><InkFill /></Link>
            </div>
          </section>}
          <footer className={styles.visitorCounter}>
            <img
              src="https://eva-counter.2792357190.workers.dev/@profile"
              alt="Profile and website views"
              width={630}
              height={200}
            />
          </footer>
        </div>
      </section>

      <AnimatePresence>
        {selected && (
          <motion.div
            className={styles.lightbox}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.15 } }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            onClick={() => setSelected(null)}
            role="presentation"
          >
            <motion.figure
              className={styles.lightboxCard}
              initial={reduceMotion ? false : { opacity: 0, scale: 0.96, filter: 'blur(4px)' }}
              animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
              exit={{ opacity: 0, scale: 0.96, filter: 'blur(4px)', transition: { duration: 0.15 } }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              onClick={(event) => event.stopPropagation()}
            >
              <img src={selected.image} alt={selected.title} />
              <figcaption>
                <span>{selected.title}</span>
                <a
                  href={selected.href}
                  target={selected.external || isExternal(selected.href) ? '_blank' : undefined}
                  rel={selected.external || isExternal(selected.href) ? 'noreferrer' : undefined}
                >
                  view project <ArrowUpRight />
                </a>
              </figcaption>
            </motion.figure>
            <button type="button" className={styles.close} onClick={() => setSelected(null)} aria-label="Close preview">
              <X />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
