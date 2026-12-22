import { Cover } from './PublicationThumb';

/** A blog post's cover. The image keeps the post's shared-element key, so it morphs into the article header. */
export default function NoteCover({ src, vt }: { src: string; vt?: string }) {
  return <Cover src={src} vt={{ 'data-vt': vt }} lazy={false} />;
}
