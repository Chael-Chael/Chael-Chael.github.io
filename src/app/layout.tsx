import type { Metadata } from 'next';
import { Hanken_Grotesk } from 'next/font/google';
import '@/lib/serverStorageShim';
import './globals.css';
import './dither-fx.css';
import 'katex/dist/katex.min.css';
import '@fontsource/maple-mono/latin-400.css';
import '@fontsource/maple-mono/latin-600.css';
import { getConfig } from '@/lib/config';
import ViewTransitionProvider from '@/components/transition/ViewTransitionProvider';

export async function generateMetadata(): Promise<Metadata> {
  const config = getConfig();
  return {
    // Link previews need absolute image URLs.
    metadataBase: new URL('https://chael-chael.github.io'),
    title: {
      default: config.site.title,
      template: `%s | ${config.site.title}`,
    },
    description: config.site.description,
    keywords: [config.author.name, 'PhD', 'Research', config.author.institution],
    authors: [{ name: config.author.name }],
    creator: config.author.name,
    publisher: config.author.name,
    icons: {
      icon: config.site.favicon,
    },
    openGraph: {
      type: 'website',
      locale: 'en_US',
      title: config.site.title,
      description: config.site.description,
      siteName: `${config.author.name}'s Academic Website`,
    },
  };
}

const hanken = Hanken_Grotesk({ subsets: ['latin'], weight: 'variable', variable: '--font-hanken', display: 'swap' });

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const config = getConfig();
  return (
    <html lang="en" className={`scroll-smooth ${hanken.variable}`} suppressHydrationWarning>
      <head>
        <link rel="icon" href={config.site.favicon} type="image/svg+xml" />
        {/* Chinese glyphs: Noto Sans SC (Source Han Sans), hosted by Google Fonts; split by unicode-range, so a page only downloads the characters it uses. */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@100..900&display=swap" />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                const root = document.documentElement;
                root.classList.remove('light', 'dark');
                root.classList.add('light');
                root.setAttribute('data-theme', 'light');
                root.style.colorScheme = 'light';
                root.style.backgroundColor = '#ffffff';
                var pref = localStorage.getItem('home-scheme'); if (pref === 'dark' || (pref !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches)) root.dataset.scheme = 'dark';
              } catch (e) {
                const root = document.documentElement;
                root.classList.remove('dark');
                root.classList.add('light');
                root.setAttribute('data-theme', 'light');
                root.style.colorScheme = 'light';
                root.style.backgroundColor = '#ffffff';
              }
            `,
          }}
        />
      </head>
      <body className="editorial-body antialiased">
        <ViewTransitionProvider>
          <main>{children}</main>
        </ViewTransitionProvider>
      </body>
    </html>
  );
}
