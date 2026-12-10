'use client';

import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { normalizePath } from '@/lib/viewTransition';

/*
 * Page-to-page transition: a quick fade-through, not a seamless "one take".
 *
 * A same-site link click runs inside document.startViewTransition. The old page fades out fast,
 * the new one fades in a beat later and settles a few pixels in the direction of travel (down into a
 * subpage, up back to its parent). Only opacity and transform on the two root snapshots: no blur, no
 * shared-element morph, so the compositor never repaints a full-screen layer mid-flight.
 */

const OUT = { duration: 140, easing: 'cubic-bezier(0.4, 0, 1, 1)' };
const IN = { duration: 280, delay: 60, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' };
const RISE = 12;

/** Where the homepage was scrolled when it was left, to land back on the same spot. */
let homeScroll: number | null = null;

function scroller(): HTMLElement {
  const stage = document.querySelector<HTMLElement>('[data-scroll-root]');
  if (stage && stage.scrollHeight > stage.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(stage).overflowY)) return stage;
  return (document.scrollingElement as HTMLElement) || document.documentElement;
}

type ViewTransitionLike = { ready: Promise<void>; finished: Promise<void> };
type StartViewTransition = (update: () => Promise<void>) => ViewTransitionLike;

export default function ViewTransitionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const arrived = useRef<(() => void) | null>(null);
  const running = useRef(false);

  // the new page has committed (its own layout effects ran first): let the transition read it
  useLayoutEffect(() => {
    arrived.current?.();
    arrived.current = null;
  }, [pathname]);

  useEffect(() => {
    const root = document.documentElement;

    const go = (href: string, from: string, to: string) => {
      const start = (document as Document & { startViewTransition?: StartViewTransition }).startViewTransition?.bind(document);
      if (from === '/') homeScroll = scroller().scrollTop;
      root.dataset.vtNav = 'true'; // the homepage skips replaying its hero once navigated
      if (!start || running.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        router.push(href);
        return;
      }

      const up = to === '/' || from.startsWith(`${to}/`);
      running.current = true;

      let pushed = false;
      const push = () => {
        if (pushed) return;
        pushed = true;
        router.push(href, { scroll: false });
      };
      const transition = start(async () => {
        await new Promise<void>((resolve) => {
          arrived.current = resolve;
          window.setTimeout(resolve, 2500);
          push();
        });
        const stage = scroller();
        if (to === '/' && homeScroll !== null) stage.scrollTop = homeScroll;
        else if (!href.includes('#')) stage.scrollTop = 0;
      });

      // a page that is not rendering (a background tab) never captures the old frame: just go
      window.setTimeout(() => {
        if (pushed) return;
        (transition as ViewTransitionLike & { skipTransition?: () => void }).skipTransition?.();
        push();
      }, 400);

      transition.ready.then(() => {
        const rise = up ? -RISE : RISE;
        root.animate(
          [{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: `translateY(${-rise / 2}px)` }],
          { ...OUT, fill: 'both', pseudoElement: '::view-transition-old(root)' },
        );
        root.animate(
          [{ opacity: 0, transform: `translateY(${rise}px)` }, { opacity: 1, transform: 'translateY(0)' }],
          { ...IN, fill: 'both', pseudoElement: '::view-transition-new(root)' },
        );
      }).catch(() => {});

      transition.finished.finally(() => { running.current = false; });
    };

    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.('a');
      if (!anchor || !anchor.href || anchor.hasAttribute('download')) return;
      if (anchor.target && anchor.target !== '_self') return;

      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      const from = normalizePath(window.location.pathname);
      const to = normalizePath(url.pathname);
      if (from === to) return; // same page or an in-page anchor

      event.preventDefault();
      go(`${to}${url.search}${url.hash}`, from, to);
    };

    // fetch the page on hover / touch, so the click does not hold the frozen old frame while it loads
    const prefetched = new Set<string>();
    const onIntent = (event: Event) => {
      const anchor = (event.target as Element | null)?.closest?.('a');
      if (!anchor || !anchor.href || (anchor.target && anchor.target !== '_self')) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      const to = normalizePath(url.pathname);
      if (prefetched.has(to) || to === normalizePath(window.location.pathname)) return;
      prefetched.add(to);
      router.prefetch(to);
    };

    // capture: runs before next/link, which then sees the click as handled
    document.addEventListener('click', onClick, true);
    document.addEventListener('pointerover', onIntent, { passive: true });
    document.addEventListener('touchstart', onIntent, { passive: true });
    document.addEventListener('focusin', onIntent);
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('pointerover', onIntent);
      document.removeEventListener('touchstart', onIntent);
      document.removeEventListener('focusin', onIntent);
    };
  }, [router]);

  return <>{children}</>;
}
