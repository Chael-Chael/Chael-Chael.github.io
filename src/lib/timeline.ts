import type { BlogPostMeta } from '@/types/blog';
import type { CardItem } from '@/types/page';
import type { Publication } from '@/types/publication';
import type { TimelineEvent } from '@/types/timeline';

/** Homepage timeline labels, derived from the same content files as the lists. Undated entries are left out. */
export function buildTimeline(publications: Publication[], posts: BlogPostMeta[], projects: CardItem[]): TimelineEvent[] {
  const events: TimelineEvent[] = [];

  for (const { id, title, conference, released, accepted } of publications) {
    const name = title.split(':')[0];
    const href = `/publications/${id}`;
    if (released) events.push({ date: released, label: name, href, side: 'up' });
    if (accepted && conference) {
      const venue = conference.replace(/\s+main$/i, '');
      events.push({ date: accepted, label: `${name} at ${venue}`, shortLabel: venue, href, side: 'up' });
    }
  }
  for (const { slug, title, date, cover } of posts) {
    const short = typeof cover === 'object' ? cover.title : undefined;
    events.push({ date, label: short || title, href: `/blog/${slug}`, side: 'down' });
  }
  for (const { title, created, link } of projects) {
    if (created && link) events.push({ date: created, label: title, href: link, side: 'down' });
  }

  return events.sort((a, b) => a.date.localeCompare(b.date));
}
