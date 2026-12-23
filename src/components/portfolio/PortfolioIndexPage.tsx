'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { PiArrowRight as ArrowRight, PiArrowUpRight as ArrowUpRight, PiBookOpen as BookOpen, PiCalendarBlank as CalendarDays, PiCode as Code2, PiFlask as FlaskConical, PiNotePencil as NotebookPen } from 'react-icons/pi';
import type { ShowcaseItem } from '@/types/showcase';
import FlowShell, { FlowSection, vtAttr } from '@/components/flow/FlowShell';
import flow from '@/components/flow/Flow.module.css';
import homeStyles from './PortfolioHome.module.css';
import { Cover } from './PublicationThumb';
import ProjectBox from './ProjectBox';
import NpmDownloads from './NpmDownloads';
import NoteCover from './NoteCover';

type IndexVariant = 'projects' | 'publications' | 'blog' | 'experiments';

interface PortfolioIndexPageProps {
  title: string;
  description?: string;
  variant: IndexVariant;
  items: ShowcaseItem[];
}

/** Bar titles and icons match the homepage section each page grows out of. */
const VARIANTS: Record<IndexVariant, { bar: string; icon: typeof BookOpen; key: string; noun: [string, string] }> = {
  publications: { bar: 'Publications', icon: BookOpen, key: 'publications', noun: ['paper', 'papers'] },
  projects: { bar: 'Open Source Projects', icon: Code2, key: 'open-source', noun: ['project', 'projects'] },
  blog: { bar: 'Blogs', icon: NotebookPen, key: 'blog', noun: ['note', 'notes'] },
  experiments: { bar: 'Experiments', icon: FlaskConical, key: 'experiments', noun: ['experiment', 'experiments'] },
};

/** One book on the publications shelf: the cover (first page behind it), the short name, the rest of the title, the venue. */
function ShelfBook({ item }: { item: ShowcaseItem }) {
  const [name, ...rest] = item.title.split(':');
  const subtitle = rest.join(':').trim();
  return (
    <Link className={homeStyles.shelfBook} href={item.href} title={item.title}>
      {item.image ? (
        <Cover src={item.image} vt={vtAttr(item.href)} />
      ) : (
        <span className={`${homeStyles.cover} ${homeStyles.plainCover}`} {...vtAttr(item.href)}>{name}</span>
      )}
      <strong>{subtitle ? name : item.title}</strong>
      {subtitle && <span className={homeStyles.shelfSubtitle}>{subtitle}</span>}
      <small>{item.badge || item.meta?.replace(/:[^\s/]+/, '').replace(' / ', ' ')}</small>
    </Link>
  );
}

export default function PortfolioIndexPage({ title, description, variant, items }: PortfolioIndexPageProps) {
  const [repoStars, setRepoStars] = useState<Record<string, number>>({});
  const config = VARIANTS[variant];

  useEffect(() => {
    if (variant !== 'projects') return;
    const controller = new AbortController();
    const repositories = items.filter((item) => item.href.startsWith('https://github.com/'));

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
  }, [items, variant]);

  // publications shelve by year; notes lead with the newest as a feature, the rest by year
  const feature = variant === 'blog' || variant === 'experiments' ? items[0] : undefined;
  const years = useMemo(() => {
    if (variant === 'projects') return [];
    return groupByYear(variant === 'publications' ? items : items.slice(1));
  }, [items, variant]);

  const count = `${items.length} ${items.length === 1 ? config.noun[0] : config.noun[1]}`;

  return (
    <FlowShell lead={title} intro={description} title={config.bar} icon={config.icon} aside={count} barKey={config.key}>
      {variant === 'projects' && (
        <section className={`${homeStyles.flowSection} ${homeStyles.projectsSection}`}>
          <div className={homeStyles.projectGrid}>
            {items.map((item) => {
              const meta = repoStars[item.id] === undefined ? item.meta : item.meta?.replace(/^★\s*\d+/, `★ ${repoStars[item.id]}`);
              const [stars, language] = meta?.split(/\s*·\s*/) ?? [];
              return (
                <div className={homeStyles.projectCell} key={item.id}>
                  <a className={homeStyles.projectCard} href={item.href} target="_blank" rel="noreferrer">
                    <ProjectBox item={item} />
                    <span className={homeStyles.projectDetails}>
                      <span className={homeStyles.projectTitleRow}>
                        <strong>{item.title}</strong>
                        <span className={homeStyles.projectStars} aria-live="polite">{item.npm && <NpmDownloads name={item.npm} />}{stars}</span>
                      </span>
                      <span className={homeStyles.projectDescription}>{item.description}</span>
                      <span className={homeStyles.projectFooter}>
                        <span className={homeStyles.projectCta}>View Project <ArrowUpRight aria-hidden="true" /></span>
                        <em>{language}</em>
                      </span>
                    </span>
                  </a>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {variant === 'publications' && years.map(([year, group]) => (
        <FlowSection key={year} title={year} icon={CalendarDays} count={group.length}>
          <div className={homeStyles.shelf}>
            {group.map((item) => <ShelfBook item={item} key={item.id} />)}
          </div>
        </FlowSection>
      ))}

      {(variant === 'blog' || variant === 'experiments') && (feature ? (
        <FlowSection>
          <Link className={homeStyles.featureNote} href={feature.href}>
            {feature.image && <NoteCover src={feature.image} vt={vtAttr(feature.href)['data-vt']} />}
            <span className={homeStyles.featureCopy}>
              <strong>{feature.title}</strong>
              {feature.description && <span>{feature.description}</span>}
              {feature.meta && <small>{feature.meta}</small>}
            </span>
          </Link>
        </FlowSection>
      ) : (
        <FlowSection>
          <p className={flow.empty}>{variant === 'blog' ? 'Research notes are being prepared. The first one will live here soon.' : 'No experiments yet.'}</p>
        </FlowSection>
      ))}

      {feature && years.map(([year, group]) => (
        <FlowSection key={year} title={year} icon={CalendarDays} count={group.length}>
          <div className={homeStyles.workList}>
            {group.map((item) => (
              <Link className={`${homeStyles.workRow} ${homeStyles.coverRow}`} href={item.href} key={item.id}>
                {item.image ? <NoteCover src={item.image} vt={vtAttr(item.href)['data-vt']} /> : <span />}
                <span className={homeStyles.workCopy}>
                  <strong>{item.title}</strong>
                  {item.description && <small>{item.description}</small>}
                  {item.meta && <small>{item.meta}</small>}
                </span>
                <ArrowRight aria-hidden="true" />
              </Link>
            ))}
          </div>
        </FlowSection>
      ))}

    </FlowShell>
  );
}

/** Items in one band per year (from `date`, else `meta`), newest year first. */
function groupByYear(items: ShowcaseItem[]): [string, ShowcaseItem[]][] {
  const groups = new Map<string, ShowcaseItem[]>();
  for (const item of items) {
    const year = (item.date || item.meta || '').match(/\d{4}/)?.[0] ?? 'Other';
    groups.set(year, [...(groups.get(year) ?? []), item]);
  }
  return Array.from(groups.entries()).sort(([a], [b]) => b.localeCompare(a));
}
