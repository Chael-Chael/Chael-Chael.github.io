import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import ResearchArticlePage from '@/components/blog/ResearchArticlePage';
import { getAllPosts, getPostBySlug } from '@/lib/blog';

export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return getAllPosts().map((post) => ({ slug: post.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const post = getPostBySlug(slug);
  if (!post) return {};

  const share = (typeof post.cover === 'object' && post.cover.share) || post.image;
  return {
    title: post.title,
    description: post.excerpt,
    openGraph: {
      type: 'article',
      title: post.title,
      description: post.excerpt,
      images: share ? [share] : undefined,
    },
  };
}

export default async function BlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = getPostBySlug(slug);
  if (!post) notFound();

  return <ResearchArticlePage post={post} />;
}
