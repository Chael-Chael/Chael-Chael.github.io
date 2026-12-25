'use client';

import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { PiMonitor as Monitor, PiMoon as Moon, PiSun as Sun } from 'react-icons/pi';
import styles from './PortfolioHome.module.css';

export type Scheme = 'light' | 'dark';
type Preference = Scheme | 'system';

const SCHEME_KEY = 'home-scheme';
const NEXT: Record<Preference, Preference> = { system: 'light', light: 'dark', dark: 'system' };
const LABEL: Record<Preference, string> = { system: 'System theme', light: 'Light mode', dark: 'Dark mode' };

function readPreference(): Preference {
  try {
    const stored = localStorage.getItem(SCHEME_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch { /* storage blocked: fall back to the system */ }
  return 'system';
}

function systemScheme(): Scheme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/**
 * Theme switch shared by the homepage and every subpage. Cycles system → light → dark; the applied
 * scheme lives on <html data-scheme>, and "system" follows the OS live.
 */
export default function SchemeToggle({ onChange }: { onChange?: (scheme: Scheme) => void }) {
  const [preference, setPreference] = useState<Preference>('system');

  useEffect(() => {
    setPreference(readPreference());
  }, []);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const scheme = preference === 'system' ? systemScheme() : preference;
      document.documentElement.dataset.scheme = scheme;
      onChange?.(scheme);
    };
    apply();
    if (preference !== 'system') return undefined;
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preference]);

  const cycle = () => {
    const next = NEXT[preference];
    const root = document.documentElement;
    const scheme = next === 'system' ? systemScheme() : next;
    const commit = () => {
      root.dataset.scheme = scheme;
      setPreference(next);
    };
    const changes = (root.dataset.scheme ?? 'light') !== scheme;
    if (changes && 'startViewTransition' in document && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // the other scheme refreshes the page from the top (dither-fx.css); the token keeps a quick second click's marker
      const token = String(performance.now());
      root.dataset.schemeSwap = token;
      const transition = document.startViewTransition(() => flushSync(commit));
      transition.ready.catch(() => { /* skipped: the scheme still changed */ });
      void transition.finished.finally(() => {
        if (root.dataset.schemeSwap === token) delete root.dataset.schemeSwap;
      });
    } else commit();
    try {
      if (next === 'system') localStorage.removeItem(SCHEME_KEY);
      else localStorage.setItem(SCHEME_KEY, next);
    } catch { /* storage blocked: the choice still applies for this visit */ }
  };

  const Icon = preference === 'system' ? Monitor : preference === 'dark' ? Moon : Sun;

  return (
    <button
      type="button"
      className={styles.schemeToggle}
      onClick={cycle}
      aria-label={`${LABEL[preference]} (click to switch to ${LABEL[NEXT[preference]].toLowerCase()})`}
      title={LABEL[preference]}
    >
      <Icon aria-hidden="true" />
    </button>
  );
}
