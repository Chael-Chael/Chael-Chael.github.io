import type { Publication } from '@/types/publication';

/** List thumbnails for a publication: the generated book cover (or the preview figure) and the first page behind it. */
export function publicationImages(publication: Publication): { image?: string; page?: string } {
  return {
    image: publication.cover ? `/images/papers/${publication.id}/cover.svg` : publication.preview ? `/papers/${publication.preview}` : undefined,
    page: publication.firstPage ? `/papers/${publication.firstPage}` : undefined,
  };
}
