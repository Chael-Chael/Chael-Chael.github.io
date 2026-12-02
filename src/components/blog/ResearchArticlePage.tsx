'use client';

import { useEffect, useState } from 'react';
import { FlaskConical, NotebookPen } from 'lucide-react';
import type { BlogPost } from '@/types/blog';
import { extractMarkdownHeadings } from '@/lib/heading';
import FlowShell, { FlowFooter, FlowSection, MarkdownSections } from '@/components/flow/FlowShell';
import flow from '@/components/flow/Flow.module.css';
import { CopyBlock } from '@/components/flow/PublicationDetailPage';
import ArticleScale from './ArticleScale';
import { VizLang } from '@/components/viz/Viz';
import { ReadMoreCard, RelatedContext } from './ReadMore';

const SITE_URL = 'https://chael-chael.github.io';
const LANG_KEY = 'blog-lang';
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

function shortDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`;
}

export default function ResearchArticlePage({ post: base, kind = 'blog' }: ResearchArticlePageProps) {
  const isExp = kind === 'experiment';
  const section = isExp ? 'experiments' : 'blog';
  const versions = base.versions ?? [];
  const [lang, setLang] = useState(versions[0]?.lang ?? base.language ?? 'en');

  // ?lang=zh wins, then the reader's last choice; the static render is always the default (English).
  useEffect(() => {
    let wanted: string | null = new URLSearchParams(window.location.search).get('lang');
    if (!wanted) { try { wanted = localStorage.getItem(LANG_KEY); } catch { /* storage blocked */ } }
    if (wanted && wanted !== lang && versions.some((v) => v.lang === wanted)) setLang(wanted);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const choose = (next: string) => {
    setLang(next);
    try { localStorage.setItem(LANG_KEY, next); } catch { /* storage blocked */ }
    const url = new URL(window.location.href);
    if (next === versions[0]?.lang) url.searchParams.delete('lang'); else url.searchParams.set('lang', next);
    window.history.replaceState(window.history.state, '', url);
  };

  const version = versions.find((v) => v.lang === lang);
  const post = version ? { ...base, ...version, language: version.lang } : base;
  const headings = extractMarkdownHeadings(post.content).filter((heading) => heading.level === 2);
  const zh = post.language === 'zh';
  const related = base.relatedEntries ?? [];

  return (
    <>
      <ArticleScale key={lang} headings={headings} />
      <FlowShell
        title={isExp ? 'Experiments' : 'Blogs'}
        icon={isExp ? FlaskConical : NotebookPen}
        back={{ href: '/blog', label: 'All notes' }}
        aside={isExp ? `${shortDate(post.date)} – ${post.end ? shortDate(post.end) : 'now'}` : shortDate(post.date)}
        barKey={section}
        wide
        rail={false}
      >
        <FlowSection>
          <div className={flow.detailHead}>
            {post.image && <img className={`${flow.cover} ${flow.articleCover}`} src={post.image} alt="" data-vt={`${isExp ? 'experiments' : 'blog'}:${post.slug}`} />}
            <div className={flow.articleHead}>
              <p className={flow.articleTitle} role="heading" aria-level={1}>{post.title}</p>
              {post.excerpt && <p className={flow.articleExcerpt}>{post.excerpt}</p>}
            </div>
            <div className={flow.byline}>
              <img src="/avatar.png" alt="" />
              <strong>{post.author || 'Chenyu Zhu'}</strong>
              <span>·</span>
              <time dateTime={post.date}>{formatDate(post.date)}</time>
              {isExp && <span>– {post.end ? formatDate(post.end) : (zh ? '至今' : 'now')}</span>}
              {isExp && post.status && <span className={flow.statusTag}>{statusLabel(post.status, zh)}</span>}
            </div>
            {versions.length > 1 && (
              <div className={flow.langSwitch} role="group" aria-label="Language">
                {versions.map((v) => (
                  <button key={v.lang} type="button" aria-pressed={v.lang === lang} onClick={() => choose(v.lang)}>
                    {LANG_LABEL[v.lang] ?? v.lang}
                  </button>
                ))}
              </div>
            )}
            {post.tags && post.tags.length > 0 && <div className={flow.tagList}>{post.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>}
          </div>
          {related.map((entry) => <ReadMoreCard key={entry.href} entry={entry} lang={post.language ?? 'en'} />)}
        </FlowSection>

        {post.takeaways && post.takeaways.length > 0 && (
          <FlowSection title={post.language === 'zh' ? '要点' : 'Takeaways'} id="takeaways">
            <ol className={flow.takeaways}>{post.takeaways.map((item) => <li key={item}>{item}</li>)}</ol>
          </FlowSection>
        )}

        <RelatedContext.Provider value={{ entries: related, lang: post.language ?? 'en' }}>
          <VizLang.Provider value={post.language ?? 'en'}>
            <MarkdownSections key={lang} content={post.content} />
          </VizLang.Provider>
        </RelatedContext.Provider>

        <FlowSection title={post.language === 'zh' ? '引用' : 'Cite'} id="cite">
          <CopyBlock text={bibtex(post, section)} />
        </FlowSection>

        <FlowFooter note="Thanks for reading." />
      </FlowShell>
    </>
  );
}
