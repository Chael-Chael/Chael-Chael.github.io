/**
 * Syntax highlighting with Shiki, loaded only when a page has a code block.
 * Fine-grained: a few grammars, two themes and the JavaScript regex engine (no WASM).
 */
import type { HighlighterCore, ThemedToken } from 'shiki/core';

const LANGS: Record<string, string> = {
  ts: 'typescript', typescript: 'typescript',
  js: 'typescript', javascript: 'typescript',
  json: 'json',
  sh: 'shellscript', bash: 'shellscript', shell: 'shellscript', shellscript: 'shellscript',
  bib: 'bibtex', bibtex: 'bibtex',
  diff: 'diff',
  py: 'python', python: 'python',
};

/** The grammar a fence name maps to, or null for plain text. */
export const grammarOf = (lang?: string) => (lang && LANGS[lang.toLowerCase()]) || null;

let loading: Promise<HighlighterCore> | null = null;

function highlighter() {
  loading ??= (async () => {
    const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] = await Promise.all([import('shiki/core'), import('shiki/engine/javascript')]);
    return createHighlighterCore({
      themes: [import('@shikijs/themes/vitesse-light'), import('@shikijs/themes/vitesse-dark')],
      langs: [
        import('@shikijs/langs/typescript'),
        import('@shikijs/langs/json'),
        import('@shikijs/langs/shellscript'),
        import('@shikijs/langs/bibtex'),
        import('@shikijs/langs/diff'),
        import('@shikijs/langs/python'),
      ],
      engine: createJavaScriptRegexEngine(),
    });
  })();
  return loading;
}

/** Finished blocks. The two languages of a post share most of their code, so a switch finds it here. */
const done = new Map<string, ThemedToken[][]>();
const keyOf = (code: string, grammar: string) => `${grammar}\n${code}`;
export const highlighted = (code: string, grammar: string) => done.get(keyOf(code, grammar)) ?? null;

/** Blocks are coloured one at a time while the browser is idle: a long post has dozens. */
const idle = () => new Promise<void>((resolve) => {
  if ('requestIdleCallback' in window) window.requestIdleCallback(() => resolve(), { timeout: 1500 });
  else setTimeout(resolve, 16);
});
let queue: Promise<unknown> = Promise.resolve();

/** Lines of tokens; each token carries --shiki-light / --shiki-dark colours for CSS to pick. */
export function tokenize(code: string, grammar: string): Promise<ThemedToken[][]> {
  const job = queue.then(async () => {
    const h = await highlighter();
    const key = keyOf(code, grammar);
    const known = done.get(key);
    if (known) return known;
    await idle();
    const { tokens } = h.codeToTokens(code, { lang: grammar, themes: { light: 'vitesse-light', dark: 'vitesse-dark' }, defaultColor: false });
    done.set(key, tokens);
    return tokens;
  });
  queue = job.catch(() => {});
  return job;
}
