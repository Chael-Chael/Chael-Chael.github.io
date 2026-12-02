export interface BlogPostMeta {
  slug: string;
  title: string;
  date: string;
  excerpt: string;
  image?: string;
  tags?: string[];
  author?: string;
  language?: string;
  /** Conclusions shown before the body, 1-5 lines. */
  takeaways?: string[];
  /** Generated Mono Dither cover (scripts/gen-covers.mjs). When set, it replaces `image`. */
  cover?: BlogCover | true;
  /** Pages this one links to as "Read more" cards: "/experiments/<slug>" or "/blog/<slug>". */
  related?: string[];
  /** Experiment pages only: Planned | Running | Done, and the end date (open-ended when absent). */
  status?: string;
  end?: string;
}

/** A linked blog post or experiment page, resolved at build time. */
export interface RelatedEntry {
  href: string;
  kind: 'blog' | 'experiment';
  image?: string;
  versions: Record<string, { title: string; excerpt: string }>;
}

export interface BlogCover {
  shape?: 'beam' | 'trails' | 'flare' | 'horizon';
  color?: string;
  seed?: number;
  /** Big serif word on the cover, default: first English word of the title + "." */
  word?: string;
  /** Corner date, default: post date as M.DD */
  date?: string;
  /** Bottom-right small text, default: first two tags (use \n for two lines) */
  caption?: string;
}

/** One language of a post: `<slug>.<lang>.md` (+ optional `<slug>.<lang>.toml` overriding title/excerpt/takeaways). */
export interface BlogPostVersion {
  lang: string;
  title: string;
  excerpt: string;
  takeaways?: string[];
  content: string;
}

export interface BlogPost extends BlogPostMeta {
  content: string;
  /** All available languages, English first when present. */
  versions: BlogPostVersion[];
  relatedEntries?: RelatedEntry[];
}
