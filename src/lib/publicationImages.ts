import type { Publication } from '@/types/publication';

/** A publication's cover: the paper's first page, else its preview figure. */
export function publicationImages(publication: Publication): { image?: string } {
  const file = publication.firstPage || publication.preview;
  return { image: file ? `/papers/${file}` : undefined };
}
