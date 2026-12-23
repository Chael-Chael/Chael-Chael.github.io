import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import ResearchArticlePage from '@/components/blog/ResearchArticlePage';
import { getPostBySlug } from '@/lib/blog';

export const dynamic = 'force-static';

const slug = 'proactive-context-engineering-v2';

// Keep the comparison draft outside the main blog index.
const getPreview = cache(() => getPostBySlug('previews/' + slug));

export function generateMetadata(): Metadata {
  const post = getPreview();
  return {
    title: post?.title,
    description: post?.excerpt,
    robots: { index: false, follow: false },
  };
}

export default function ArticlePreviewPage() {
  const post = getPreview();
  if (!post) notFound();
  return <ResearchArticlePage post={{ ...post, slug }} />;
}
