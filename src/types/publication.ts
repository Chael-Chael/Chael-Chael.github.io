export interface Author {
  name: string;
  isMainAuthor?: boolean;
  affiliation?: string;
  email?: string;
  orcid?: string;
  isHighlighted?: boolean;
  isCorresponding?: boolean;
  isCoAuthor?: boolean;
  superscript?: string;
}

export interface Publication {
  id: string;
  title: string;
  authors: Author[];
  abstract?: string;
  journal?: string;
  conference?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  year: number;
  month?: string;
  affiliations?: Record<string, string>;
  publishedDate?: string;
  /** First public version and acceptance, YYYY-MM-DD or YYYY-MM; the homepage timeline places its labels by them. */
  released?: string;
  accepted?: string;
  doi?: string;
  arxivId?: string;
  pmid?: string;
  url?: string;
  code?: string;
  project?: string;
  dataset?: string;
  badge?: string;
  pdfUrl?: string;
  tags: string[];
  keywords?: string[];
  type: PublicationType;
  status: PublicationStatus;
  citations?: number;
  impactFactor?: number;
  quartile?: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  bibtex?: string;
  venue?: string;
  location?: string;
  awards?: string[];
  featured?: boolean;
  selected?: boolean;
  preview?: string;
  /** Generated book cover style (scripts/gen-paper-covers.mjs); its cover replaces `preview` in lists. */
  cover?: string;
  /** First page of the paper, shown behind the cover in lists. Path under public/papers/. */
  firstPage?: string;
  /** One-line contribution shown beside the cover on the detail page. */
  tldr?: string;
  /** Key numbers on the detail page, from `stats={1.63× | speedup; 85.63 | NavScore}`. */
  stats?: { value: string; label: string }[];
  /** Caption of the `preview` figure on the detail page. */
  figureCaption?: string;
  summary?: string;
  researchArea: ResearchArea;
  description?: string;
}

export type PublicationType =
  | 'journal'
  | 'conference'
  | 'workshop'
  | 'book-chapter'
  | 'book'
  | 'thesis'
  | 'preprint'
  | 'patent'
  | 'technical-report';

export type PublicationStatus =
  | 'published'
  | 'accepted'
  | 'under-review'
  | 'submitted'
  | 'in-preparation'
  | 'draft';

export type ResearchArea =
  | 'ai-healthcare'
  | 'signal-processing'
  | 'reliability-engineering'
  | 'quantum-computing'
  | 'machine-learning'
  | 'fault-diagnosis'
  | 'neural-networks'
  | 'transformer-architectures'
  | 'biomedical-engineering'
  | 'other';

