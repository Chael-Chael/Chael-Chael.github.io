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
  /** Flat cover (scripts/gen-covers.mjs, or `cover.image`). When set, it replaces `image`. */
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
  motif?: 'bars' | 'surface' | 'scatter' | 'tree' | 'blocks' | 'grid';
  title?: string;
  subtitle?: string;
  labels?: string[];
  seed?: number;
  /** A hand-made cover under public/ (e.g. an animated gif); it replaces the generated svg. */
  image?: string;
  /** Static png/jpg for link previews; most sites reject svg. Falls back to the cover. */
  share?: string;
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
