'use client';

import { useEffect, useState } from 'react';
import styles from './PortfolioHome.module.css';

/** npm caps one query at 18 months, so the all-time total is summed year by year from here. */
const FIRST_YEAR = 2026;

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

async function fetchTotal(name: string, signal: AbortSignal): Promise<number> {
  const years = Array.from({ length: new Date().getFullYear() - FIRST_YEAR + 1 }, (_, index) => FIRST_YEAR + index);
  const counts = await Promise.all(years.map(async (year) => {
    const response = await fetch(`https://api.npmjs.org/downloads/point/${year}-01-01:${year}-12-31/${name}`, { signal });
    if (!response.ok) throw new Error(`npm downloads: ${response.status}`);
    return (await response.json() as { downloads: number }).downloads;
  }));
  return counts.reduce((sum, count) => sum + count, 0);
}

/** A package's all-time npm downloads, live; renders nothing until (or unless) the count arrives. */
export default function NpmDownloads({ name }: { name: string }) {
  const [total, setTotal] = useState<number>();

  useEffect(() => {
    const controller = new AbortController();
    fetchTotal(name, controller.signal).then(setTotal).catch(() => {});
    return () => controller.abort();
  }, [name]);

  if (!total) return null;
  const label = `${total.toLocaleString('en')} npm downloads`;
  return (
    <span className={styles.projectDownloads} title={label}>
      <span>npm</span>{compact.format(total)}
    </span>
  );
}
