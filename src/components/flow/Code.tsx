'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { PiCheck as Check, PiCopy as Copy } from 'react-icons/pi';
import type { ThemedToken } from 'shiki/core';
import { grammarOf, highlighted, tokenize } from '@/lib/highlight';
import styles from './Flow.module.css';

const NAMES: Record<string, string> = { typescript: 'TypeScript', json: 'JSON', shellscript: 'Shell', bibtex: 'BibTeX', diff: 'Diff', python: 'Python' };

/** Hanging indent for `key = value` lines, so a wrapped value continues under its value. */
function hang(line: string): CSSProperties | undefined {
  const m = /^\s*\w+\s*=\s*/.exec(line);
  return m ? { paddingLeft: `${m[0].length}ch`, textIndent: `-${m[0].length}ch` } : undefined;
}

/**
 * A code block: plain text at once, Shiki colours once the highlighter has loaded.
 * `wrap` wraps long lines (citations) instead of scrolling.
 */
export default function Code({ text, lang, wrap }: { text: string; lang?: string; wrap?: boolean }) {
  const grammar = grammarOf(lang);
  const [tokens, setTokens] = useState(() => (grammar ? highlighted(text, grammar) : null));
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!grammar) return;
    const ready = highlighted(text, grammar);
    if (ready) { setTokens(ready); return; }
    let live = true;
    tokenize(text, grammar).then((t) => live && setTokens(t)).catch(() => {});
    return () => { live = false; };
  }, [text, grammar]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  const lines = tokens ?? text.split('\n').map((content) => [{ content } as ThemedToken]);
  return (
    <div className={styles.codeBlock}>
      <div className={styles.codeBar}>
        <span className={styles.codeLang}>{grammar ? NAMES[grammar] : ''}</span>
        <button type="button" className={styles.copy} onClick={copy} aria-label={copied ? 'Copied' : 'Copy code'} title={copied ? 'Copied' : 'Copy'}>
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        </button>
      </div>
      <pre className={`${styles.codePre} ${wrap ? styles.codeWrap : ''}`}>
        <code>
          {lines.map((line, i) => (
            <span key={i} className={styles.codeLine} style={wrap ? hang(line.map((t) => t.content).join('')) : undefined}>
              {line.map((t, j) => <span key={j} style={t.htmlStyle as CSSProperties | undefined}>{t.content}</span>)}
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
}
