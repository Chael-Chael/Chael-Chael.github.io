'use client';

import { PiMedal as Award, PiFileText as FileText, PiHandHeart as HandHeart, PiListBullets as LayoutList } from 'react-icons/pi';
import type { IconType } from 'react-icons';
import type { CardItem } from '@/types/page';
import FlowShell, { FlowSection, MarkdownSections, vtAttr } from './FlowShell';
import styles from './Flow.module.css';

const PAGE_ICONS: Array<[RegExp, IconType]> = [
  [/award|honou?r/i, Award],
  [/service/i, HandHeart],
  [/cv|resume|curriculum/i, FileText],
];

function iconFor(title: string): IconType {
  return PAGE_ICONS.find(([pattern]) => pattern.test(title))?.[1] ?? LayoutList;
}

function plain(value?: string): string | undefined {
  return value
    ?.replace(/<[^>]+>/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

interface CardListPageProps {
  title: string;
  description?: string;
  items: CardItem[];
  barKey: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2026-11` -> year 2026, label `Nov`; `2025` -> year 2025, no label; anything else is its own label. */
function splitDate(date?: string): { year: string; label?: string } {
  const match = date?.match(/^(\d{4})(?:[-/.](\d{1,2}))?(?:[-/.](\d{1,2}))?/);
  if (!match) return { year: 'Other', label: date };
  const [, year, month, day] = match;
  const label = month ? `${MONTHS[Number(month) - 1] ?? month}${day ? ` ${Number(day)}` : ''}` : undefined;
  return { year, label };
}

/** Awards, services, news: a timeline, one band per year, the date beside each entry. */
export function CardListPage({ title, description, items, barKey }: CardListPageProps) {
  const count = `${items.length} ${items.length === 1 ? 'entry' : 'entries'}`;
  const years = new Map<string, Array<{ item: CardItem; label?: string }>>();
  for (const item of items) {
    const { year, label } = splitDate(item.date);
    years.set(year, [...(years.get(year) ?? []), { item, label }]);
  }

  return (
    <FlowShell lead={title} intro={description} title={title} icon={iconFor(title)} aside={count} barKey={barKey}>
      {Array.from(years.entries()).sort(([a], [b]) => b.localeCompare(a)).map(([year, group], groupIndex) => (
        <FlowSection key={year} title={year} count={group.length}>
          <ol className={`${styles.timeline} ${group.some((entry) => entry.label) ? '' : styles.undated}`}>
            {group.map(({ item, label }, index) => {
              const external = Boolean(item.link?.startsWith('http'));
              return (
                <li key={`${item.title}-${index}`} id={item.slug} className={groupIndex === 0 && index === 0 ? styles.latest : undefined}>
                  <time>{label}</time>
                  <div className={styles.cardCopy}>
                    {item.title && <strong>
                      {item.link
                        ? <a href={item.link} target={external ? '_blank' : undefined} rel={external ? 'noreferrer' : undefined} {...(external ? {} : vtAttr(item.link))}>{item.title}</a>
                        : item.title}
                    </strong>}
                    {item.subtitle && <small>{item.subtitle}</small>}
                    {item.content && <p>{plain(item.content)}</p>}
                    {item.tags && item.tags.length > 0 && <div className={styles.tagList}>{item.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>}
                  </div>
                </li>
              );
            })}
          </ol>
        </FlowSection>
      ))}
    </FlowShell>
  );
}

interface TextFlowPageProps {
  title: string;
  description?: string;
  content: string;
  barKey: string;
}

/** Markdown pages (the CV): every `##` heading opens a titled band of the column. */
export function TextFlowPage({ title, description, content, barKey }: TextFlowPageProps) {
  return (
    <FlowShell lead={title} intro={description} title={title} icon={iconFor(title)} barKey={barKey}>
      <MarkdownSections content={content} />
    </FlowShell>
  );
}
