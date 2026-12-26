'use client';

import PortfolioIndexPage from '@/components/portfolio/PortfolioIndexPage';
import { CardListPage, TextFlowPage } from '@/components/flow/FlowListPages';
import PhotographyPage from '@/components/photography/PhotographyPage';
import { Publication } from '@/types/publication';
import { publicationImages } from '@/lib/publicationImages';
import { BlogPostMeta } from '@/types/blog';
import {
  PublicationPageConfig,
  TextPageConfig,
  CardPageConfig,
  BasePageConfig,
} from '@/types/page';
import type { PhotoSeries } from '@/types/photography';
import type { ShowcaseItem } from '@/types/showcase';

export type DynamicPageLocaleData =
  | { type: 'publication'; config: PublicationPageConfig; publications: Publication[] }
  | { type: 'text'; config: TextPageConfig; content: string }
  | { type: 'card'; config: CardPageConfig }
  | { type: 'blog'; config: BasePageConfig; posts: BlogPostMeta[]; experiments?: BlogPostMeta[] }
  | { type: 'experiments'; config: BasePageConfig; posts: BlogPostMeta[] }
  | { type: 'photography'; config: BasePageConfig; series: PhotoSeries[] };

interface DynamicPageClientProps {
  data: DynamicPageLocaleData;
  slug: string;
}

export default function DynamicPageClient({ data: pageData, slug }: DynamicPageClientProps) {

  if (pageData.type === 'publication') {
    return (
      <PortfolioIndexPage
        title={pageData.config.title}
        description={pageData.config.description}
        variant="publications"
        items={pageData.publications.map(publicationToShowcaseItem)}
      />
    );
  }

  if (pageData.type === 'text') {
    return (
      <TextFlowPage
        title={pageData.config.title}
        description={pageData.config.description}
        content={pageData.content}
        barKey={slug}
      />
    );
  }

  if (pageData.type === 'card') {
    if (slug === 'open-source') {
      return (
        <PortfolioIndexPage
          title={pageData.config.title}
          description={pageData.config.description}
          variant="projects"
          items={pageData.config.items.map((item, index) => cardToShowcaseItem(item, index))}
        />
      );
    }

    return (
      <CardListPage
        title={pageData.config.title}
        description={pageData.config.description}
        items={pageData.config.items}
        barKey={slug}
      />
    );
  }

  if (pageData.type === 'photography') {
    return <PhotographyPage title={pageData.config.title} series={pageData.series} barKey={slug} />;
  }

  if (pageData.type === 'experiments') {
    return (
      <PortfolioIndexPage
        title={pageData.config.title}
        description={pageData.config.description}
        variant="experiments"
        items={pageData.posts.map(experimentToShowcaseItem)}
      />
    );
  }

  return (
    <PortfolioIndexPage
      title={pageData.config.title}
      description={pageData.config.description}
      variant="blog"
      items={[
        ...pageData.posts.map((post) => ({ item: blogToShowcaseItem(post), date: post.date })),
        ...(pageData.experiments ?? []).map((entry) => ({ item: experimentToShowcaseItem(entry), date: entry.date })),
      ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).map(({ item }) => item)}
    />
  );
}

function stripMarkup(value?: string): string | undefined {
  if (!value) return undefined;

  return value
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x?[0-9a-f]+;/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugFromTitle(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

function publicationToShowcaseItem(publication: Publication): ShowcaseItem {
  return {
    id: publication.id,
    title: publication.title,
    href: `/publications/${publication.id}`,
    kind: 'publication',
    ...publicationImages(publication),
    meta: [publication.journal || publication.venue, publication.year].filter(Boolean).join(' / '),
    badge: publication.conference,
    date: publication.publishedDate || (publication.month ? `${publication.year}.${String(publication.month).padStart(2, '0')}` : String(publication.year)),
    authors: publication.authors,
    description: stripMarkup(publication.description || publication.summary || publication.abstract),
    links: [
      publication.url && { label: 'Paper', href: publication.url },
      publication.code && { label: 'Code', href: publication.code },
      publication.project && { label: 'Project', href: publication.project },
    ].filter((link): link is { label: string; href: string } => Boolean(link)),
  };
}

function blogToShowcaseItem(post: BlogPostMeta): ShowcaseItem {
  return {
    id: post.slug,
    title: post.title,
    href: `/blog/${post.slug}`,
    kind: 'blog',
    image: post.image,
    meta: ['Blog', post.date, post.tags?.[0]].filter(Boolean).join(' / '),
    description: post.excerpt,
  };
}

function experimentToShowcaseItem(entry: BlogPostMeta): ShowcaseItem {
  return {
    id: entry.slug,
    title: entry.title,
    href: `/experiments/${entry.slug}`,
    kind: 'blog',
    image: entry.image,
    meta: ['Experiment', `${entry.date} – ${entry.end || 'now'}`, entry.status].filter(Boolean).join(' / '),
    description: entry.excerpt,
  };
}

function cardToShowcaseItem(item: CardPageConfig['items'][number], index: number): ShowcaseItem {
  const id = item.slug || slugFromTitle(item.title || `item-${index + 1}`);

  return {
    id,
    title: item.title,
    href: item.link || `#${id}`,
    kind: 'card',
    image: item.image,
    accent: item.accent,
    npm: item.npm,
    meta: [item.date, item.subtitle].filter(Boolean).join(' / '),
    description: stripMarkup(item.content),
    external: Boolean(item.link?.startsWith('http')),
  };
}
