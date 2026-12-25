export interface TimelineEvent {
  /** YYYY-MM-DD, or YYYY-MM when only the month is known. */
  date: string;
  label: string;
  /** Used where the full label does not fit. */
  shortLabel?: string;
  href: string;
  /** Papers sit above the bars, posts and projects below. */
  side: 'up' | 'down';
}
