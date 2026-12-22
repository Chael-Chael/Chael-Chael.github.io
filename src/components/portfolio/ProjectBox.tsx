import type { ShowcaseItem } from '@/types/showcase';
import { Cover } from './PublicationThumb';

/** An open-source project's cover: the logo / banner set as `image` in open-source.toml. */
export default function ProjectBox({ item }: { item: ShowcaseItem }) {
  return item.image ? <Cover src={item.image} /> : null;
}
