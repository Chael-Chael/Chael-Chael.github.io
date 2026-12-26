import type { Metadata } from 'next';
import HomePageClient from '@/components/home/HomePageClient';
import { getConfig } from '@/lib/config';
import { getTomlContent } from '@/lib/content';
import { getShowcaseHomeData } from '@/lib/showcase';
import type { HomeContentConfig } from '@/types/showcase';

export function generateMetadata(): Metadata {
  const share = getTomlContent<HomeContentConfig>('home.toml')?.cover?.share;
  if (!share) return {};

  const { site } = getConfig();
  const preview = {
    title: site.title,
    description: site.description,
    images: [{ url: share, alt: `${site.title} — homepage introduction` }],
  };

  return {
    openGraph: {
      ...preview,
      type: 'website',
      locale: 'en_US',
      siteName: site.title,
      url: '/',
    },
    twitter: { ...preview, card: 'summary_large_image' },
  };
}

export default function Home() {
  return <HomePageClient data={getShowcaseHomeData()} />;
}
