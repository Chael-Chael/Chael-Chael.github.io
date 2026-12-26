import { getPageConfig } from '@/lib/content';
import type { Photo, PhotoSeries } from '@/types/photography';

/** content/photography.toml: every series, and the photos picked for the homepage. */
export function getPhotography(locale?: string): { series: PhotoSeries[]; featured: Photo[] } | null {
  const config = getPageConfig<{ featured?: string[]; series: PhotoSeries[] }>('photography', locale);
  if (!config) return null;

  const photos = new Map(config.series.flatMap((series) => series.photos).map((photo) => [photo.id, photo]));
  const featured = (config.featured ?? []).map((id) => {
    const photo = photos.get(id);
    if (!photo) throw new Error(`content/photography.toml: featured photo "${id}" is not in any series`);
    return photo;
  });
  return { series: config.series, featured };
}
