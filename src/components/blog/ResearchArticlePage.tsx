'use client';

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PiFlask as FlaskConical, PiNotePencil as NotebookPen } from 'react-icons/pi';
import type { BlogPost, RelatedEntry } from '@/types/blog';
import FlowShell, { FlowFooter, FlowMarkdown, FlowSection } from '@/components/flow/FlowShell';
import flow from '@/components/flow/Flow.module.css';
import Code from '@/components/flow/Code';
import { VizLang } from '@/components/viz/Viz';
import { ReadMoreCard, RelatedContext } from './ReadMore';

const SITE_URL = 'https://chael-chael.github.io';
/** The GitHub picture, as on the homepage. */
const AVATAR = 'https://github.com/Chael-Chael.png?size=96';
const LANG_KEY = 'blog-lang';
/** A language switch: the text fades out, is swapped, and comes in. Matches the lang-* rules in Flow.module.css. */
const LANG_OUT = 140;
const LANG_IN = 760;
const GLYPH_WAIT = 450;
const LANG_LABEL: Record<string, string> = { en: 'EN', zh: '中文' };

function bibtex(post: BlogPost, section: string) {
  const date = new Date(post.date);
  const year = Number.isNaN(date.getTime()) ? '' : String(date.getFullYear());
  const author = post.author || 'Chenyu Zhu';
  const key = `${author.split(' ').pop()?.toLowerCase() ?? 'blog'}${year}${post.slug.replace(/[^a-z0-9]/gi, '').slice(0, 16)}`;
  return [
    `@misc{${key},`,
    `  title  = {${post.title}},`,
    `  author = {${author}},`,
    `  year   = {${year}},`,
    `  url    = {${SITE_URL}/${section}/${post.slug}},`,
    `  note   = {${section === 'blog' ? 'Blog post' : 'Experiment page'}}`,
    '}',
  ].join('\n');
}

const STATUS_ZH: Record<string, string> = { planned: '计划中', running: '进行中', done: '已完成' };
function statusLabel(status: string, zh: boolean) {
  return zh ? STATUS_ZH[status.toLowerCase()] ?? status : status;
}

interface ResearchArticlePageProps {
  post: BlogPost;
  /** Blog post (default) or experiment page: changes the page bar, the dates shown and the citation. */
  kind?: 'blog' | 'experiment';
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en', { month: 'long', day: 'numeric', year: 'numeric' }).format(date);
}


const NO_RELATED: RelatedEntry[] = [];

/** Loads the Chinese web font's slices for `text`, so the page does not reflow as they trickle in. */
function loadGlyphs(text: string) {
  const glyphs = Array.from(new Set(text)).filter((c) => c > '\u007f').join('');
  if (!glyphs || !document.fonts) return Promise.resolve();
  return Promise.all(['400', '700'].map((weight) => document.fonts.load(`${weight} 16px 'Noto Sans SC'`, glyphs))).then(() => {}, () => {});
}

/**
 * Lays out only the blocks on screen, and the rest a few at a time once `after` ms have passed: the first
 * layout of a long Chinese post takes a quarter of a second, which would freeze the switch. Returns a cancel.
 */
function layOutLater(article: HTMLElement, after: number) {
  const blocks = Array.from(article.querySelectorAll<HTMLElement>(`.${flow.article} > *`));
  for (const block of blocks) {
    block.style.setProperty('content-visibility', 'auto');
    block.style.setProperty('contain-intrinsic-size', 'auto 120px');
  }
  let timer = 0;
  const release = () => {
    const start = performance.now();
    while (blocks.length && performance.now() - start < 6) {
      for (const block of blocks.splice(0, 4)) {
        block.style.removeProperty('content-visibility');
        block.style.removeProperty('contain-intrinsic-size');
      }
      void article.offsetHeight; // lay this batch out now, so the time spent is known
    }
    if (blocks.length) timer = window.setTimeout(release, 16);
  };
  timer = window.setTimeout(release, after);
  return () => window.clearTimeout(timer);
}

interface ArticleBodyProps { content: string; lang: string; takeaways?: string[]; related: RelatedEntry[]; citation: string }

/** The post itself. Memoized: it is long, and the page around it re-renders at every step of a language switch. */
const ArticleBody = memo(function ArticleBody({ content, lang, takeaways, related, citation }: ArticleBodyProps) {
  const zh = lang === 'zh';
  const context = useMemo(() => ({ entries: related, lang }), [related, lang]);
  return (
    <>
      {takeaways && takeaways.length > 0 && (
        <div className={`${flow.prose} ${flow.article}`}>
          <h2 id="takeaways" data-rail="">{zh ? '要点' : 'Takeaways'}</h2>
          <ol className={flow.takeaways}>{takeaways.map((item) => <li key={item}>{item}</li>)}</ol>
        </div>
      )}
      <RelatedContext.Provider value={context}>
        <VizLang.Provider value={lang}>
          <FlowMarkdown key={lang} content={content} article />
        </VizLang.Provider>
      </RelatedContext.Provider>
      <div className={`${flow.prose} ${flow.article}`}>
        <h2 id="cite" data-rail="">{zh ? '引用' : 'Cite'}</h2>
        <Code text={citation} lang="bibtex" wrap />
      </div>
    </>
  );
});

export default function ResearchArticlePage({ post: base, kind = 'blog' }: ResearchArticlePageProps) {
  const isExp = kind === 'experiment';
  const section = isExp ? 'experiments' : 'blog';
  const versions = base.versions ?? [];
  const [lang, setLang] = useState(versions[0]?.lang ?? base.language ?? 'en');
  // the pill moves at once; the text follows, since swapping a long post blocks the page for a moment
  const [picked, setPicked] = useState(lang);
  const [phase, setPhase] = useState<'out' | 'in' | undefined>();
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // ?lang=zh wins, then the reader's last choice; the static render is always the default (English).
  useEffect(() => {
    let wanted: string | null = new URLSearchParams(window.location.search).get('lang');
    if (!wanted) { try { wanted = localStorage.getItem(LANG_KEY); } catch { /* storage blocked */ } }
    if (wanted && wanted !== lang && versions.some((v) => v.lang === wanted)) { setLang(wanted); setPicked(wanted); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const articleRef = useRef<HTMLElement>(null);
  const swapping = useRef(false);
  useLayoutEffect(() => {
    if (!swapping.current || !articleRef.current) return undefined;
    swapping.current = false;
    return layOutLater(articleRef.current, LANG_IN);
  }, [lang]);

  // pointing at the switch is a good hint: have the other language's glyphs ready by the click
  const glyphs = useRef<Record<string, Promise<void>>>({});
  const warm = (next: string) => {
    const v = versions.find((item) => item.lang === next);
    if (!v) return Promise.resolve();
    return (glyphs.current[next] ??= loadGlyphs(`${v.title}${v.excerpt ?? ''}${v.content}`));
  };

  const choose = (next: string) => {
    if (next === picked) return;
    setPicked(next);
    window.clearTimeout(timer.current);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setLang(next);
    else {
      setPhase('out');
      const swap = () => {
        window.clearTimeout(timer.current);
        swapping.current = next !== lang;
        setLang(next);
        setPhase('in');
        timer.current = window.setTimeout(() => setPhase(undefined), LANG_IN);
      };
      // normally right after the fade; on a slow connection the glyphs get a little longer
      const limit = window.setTimeout(swap, GLYPH_WAIT);
      timer.current = limit;
      const faded = new Promise((resolve) => { window.setTimeout(resolve, LANG_OUT); });
      void Promise.all([faded, warm(next)]).then(() => { if (timer.current === limit) swap(); });
    }
    try { localStorage.setItem(LANG_KEY, next); } catch { /* storage blocked */ }
    const url = new URL(window.location.href);
    if (next === versions[0]?.lang) url.searchParams.delete('lang'); else url.searchParams.set('lang', next);
    window.history.replaceState(window.history.state, '', url);
  };

  const version = versions.find((v) => v.lang === lang);
  const post = version ? { ...base, ...version, language: version.lang } : base;
  const zh = post.language === 'zh';
  const related = base.relatedEntries ?? NO_RELATED;

  return (
    <FlowShell
      title={isExp ? 'Experiments' : 'Blogs'}
      icon={isExp ? FlaskConical : NotebookPen}
      back={{ href: '/blog', label: 'All notes' }}
      barKey={section}
    >
      <FlowSection>
        <div className={flow.detailHead}>
          <div className={flow.articleTop}>
            <time dateTime={post.date}>
              {formatDate(post.date)}
              {isExp && <> – {post.end ? formatDate(post.end) : (zh ? '至今' : 'now')}</>}
            </time>
            {isExp && post.status && <span className={flow.statusTag}>{statusLabel(post.status, zh)}</span>}
            {versions.length > 1 && (
              <div className={flow.langSwitch} role="group" aria-label="Language" data-moving={phase && ''}>
                <i aria-hidden="true" style={{ width: `calc((100% - 4px) / ${versions.length})`, transform: `translateX(${versions.findIndex((v) => v.lang === picked) * 100}%)` }} />
                {versions.map((v) => (
                  <button key={v.lang} type="button" aria-pressed={v.lang === picked} onPointerEnter={() => void warm(v.lang)} onFocus={() => void warm(v.lang)} onClick={() => choose(v.lang)}>
                    {LANG_LABEL[v.lang] ?? v.lang}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className={flow.articleHead} data-lang-phase={phase}>
            <p key={lang} className={`${flow.articleTitle} ${isExp ? '' : flow.blogTitle}`} role="heading" aria-level={1}>
              {post.slug === 'proactive-context-engineering'
                ? post.title.replace(' to ', ' to \n').replace(/[:：] */, '$&\n').split('\n').map((line, index) => (
                    <span className={flow.titleLine} key={index}>{line}</span>
                  ))
                : post.title}
            </p>
            {post.excerpt && <p className={flow.articleExcerpt}>{post.excerpt}</p>}
          </div>
          <div className={flow.byline}>
            <img src={AVATAR} alt="" width={40} height={40} onError={(event) => { event.currentTarget.hidden = true; }} />
            <span>{zh ? '作者' : 'By'} <strong>{post.author || 'Chenyu Zhu'}</strong></span>
          </div>
          {post.image && <img className={`${flow.cover} ${flow.articleCover}`} src={post.image} alt="" data-vt={`${section}:${post.slug}`} />}
        </div>
        {related.map((entry) => <ReadMoreCard key={entry.href} entry={entry} lang={post.language ?? 'en'} />)}
      </FlowSection>

      {/* one continuous read: takeaways, the post, the citation; their ## headings feed the rail */}
      <FlowSection>
        <article ref={articleRef} className={flow.langBody} lang={post.language ?? 'en'} data-lang-phase={phase}>
          <ArticleBody content={post.content} lang={post.language ?? 'en'} takeaways={post.takeaways} related={related} citation={bibtex(post, section)} />
        </article>
      </FlowSection>

      <FlowFooter note="Thanks for reading." />
    </FlowShell>
  );
}
