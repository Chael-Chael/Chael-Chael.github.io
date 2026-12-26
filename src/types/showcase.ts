import type { SiteConfig } from '@/lib/config';
import type { Photo } from '@/types/photography';
import type { Author } from '@/types/publication';
import type { TimelineEvent } from '@/types/timeline';

export type ShowcaseKind =
  | 'about'
  | 'publication'
  | 'blog'
  | 'photo'
  | 'card'
  | 'text'
  | 'news'
  | 'link';

export interface ShowcaseItem {
  id: string;
  title: string;
  href: string;
  kind: ShowcaseKind;
  image?: string;
  /** Paper first page shown behind a publication cover. */
  page?: string;
  accent?: string;
  /** npm package whose download count the project card shows. */
  npm?: string;
  meta?: string;
  badge?: string;
  date?: string;
  description?: string;
  authors?: Author[];
  external?: boolean;
  links?: DetailLink[];
}

export interface ShowcaseSection {
  id: string;
  title: string;
  href: string;
  kind: ShowcaseKind;
  intro?: string;
  email?: string;
  items: ShowcaseItem[];
}

export interface HomeFeaturedItem {
  id: string;
  title: string;
  href: string;
  image: string;
  meta?: string;
  description?: string;
  external?: boolean;
}

export interface HomeContentConfig {
  cover?: {
    share: string;
  };
  hero: {
    markdown: string;
  };
  profile: {
    institution_short: string;
    profile_line_1: string;
    profile_line_2: string;
    bio: string;
    collaboration: string;
  };
  experiences: Array<{
    organization: string;
    role: string;
    period: string;
    location: string;
    image: string;
    href: string;
    details: string[];
    tags: string[];
  }>;
  limits: {
    publications: number;
    projects: number;
  };
  research_interests: Array<{
    title: string;
    description: string;
  }>;
  gallery: HomeFeaturedItem[];
}

export interface ShowcaseHomeLocaleData {
  author: SiteConfig['author'];
  social: SiteConfig['social'];
  home: HomeContentConfig;
  sections: ShowcaseSection[];
  timeline: TimelineEvent[];
  /** Photos picked for the homepage. */
  photos: Photo[];
}

export interface DetailPair {
  label: string;
  value: string;
}

export interface DetailLink {
  label: string;
  href: string;
}
