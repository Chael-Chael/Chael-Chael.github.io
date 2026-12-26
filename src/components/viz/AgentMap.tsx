'use client';

import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AUTOMATED, TOPIC_VARS, mapHeight, mountAgentMap, type AgentMapData, type MapHit } from './agentMapEngine';
import { VizLang } from './Viz';
import viz from './Viz.module.css';
import s from './AgentMap.module.css';

const TOPICS: Record<string, string[]> = {
  en: ['Research', 'Building tools', 'Study', 'Site & creative', 'Everyday', 'Automated runs'],
  zh: ['科研', '做工具', '学习', '网站与创作', '日常', '自动运行'],
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const count = (n: number) => n.toLocaleString('en-US');
/** Height over width before the data arrives (R = 452), so the text below does not jump. */
const SHAPE = 1000 / mapHeight(452);

function details(hit: MapHit, zh: boolean) {
  if (!zh) {
    return [
      `${hit.agent}, ${hit.date}`,
      `${count(hit.prompts)} ${hit.prompts === 1 ? 'prompt' : 'prompts'}, ${count(hit.replies)} ${hit.replies === 1 ? 'reply' : 'replies'}`,
      hit.shares > 0 && `Shares files with ${hit.shares}`,
    ];
  }
  const [month, day] = hit.date.split(' ');
  return [
    `${hit.agent}，${MONTHS.indexOf(month) + 1} 月 ${day} 日`,
    `${count(hit.prompts)} 条提问，${count(hit.replies)} 条回复`,
    hit.shares > 0 && `和 ${hit.shares} 段对话改过相同的文件`,
  ];
}

/** `<agent-map data-src="…">` in a post: a year of agent conversations as draggable circles (agentMapEngine.ts draws them). */
export default function AgentMap({ src }: { src?: string }) {
  const lang = useContext(VizLang), zh = lang === 'zh', topics = TOPICS[zh ? 'zh' : 'en'];
  const [data, setData] = useState<AgentMapData | null>(null);
  const [failed, setFailed] = useState(false);
  const [focus, setFocus] = useState(-1);
  const [hit, setHit] = useState<MapHit | null>(null);
  const stage = useRef<HTMLDivElement>(null), base = useRef<HTMLCanvasElement>(null), over = useRef<HTMLCanvasElement>(null), tip = useRef<HTMLDivElement>(null);
  const map = useRef<ReturnType<typeof mountAgentMap> | null>(null);

  // the data is fetched when the figure comes near the screen
  useEffect(() => {
    const el = stage.current;
    if (!src || !el) return;
    let on = true;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      fetch(src)
        .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
        .then((d: AgentMapData) => { if (on) setData(d); })
        .catch(() => { if (on) setFailed(true); });
    }, { root: el.closest('[data-scroll-root]'), rootMargin: '800px' });   // the page scrolls inside this element, not the window
    io.observe(el);
    return () => { on = false; io.disconnect(); };
  }, [src]);

  useEffect(() => {
    if (!data || !stage.current || !base.current || !over.current) return;
    const m = mountAgentMap(stage.current, base.current, over.current, data, setHit);
    map.current = m;
    return () => { map.current = null; m.destroy(); };
  }, [data]);
  useEffect(() => { map.current?.setFocus(focus); }, [focus, data]);

  useLayoutEffect(() => {
    const el = tip.current, box = stage.current;
    if (!hit || !el || !box) return;
    const above = hit.y - hit.r - el.offsetHeight - 10;
    el.style.left = `${Math.max(0, Math.min(box.clientWidth - el.offsetWidth, hit.x - el.offsetWidth / 2))}px`;
    el.style.top = `${above < 0 ? hit.y + hit.r + 10 : above}px`;
  }, [hit]);

  if (failed) return <figure className={viz.viz}><p className={viz.err}>Figure data failed to load: {src}</p></figure>;
  return (
    <figure className={viz.viz}>
      <div ref={stage} className={s.stage} style={{ aspectRatio: SHAPE }}>
        <canvas ref={base} role="img" aria-label={zh ? '2026 年的每段 Agent 对话，按主题聚成一个圆，用线连到所用的 Agent' : 'Every agent conversation of 2026 as a circle, grouped by topic and tied by threads to the agent used'} />
        <canvas ref={over} className={s.over} aria-hidden="true" />
        {hit && (
          <div ref={tip} className={viz.tip} role="status">
            <div className={viz.th}>{hit.name ?? topics[hit.topic]}</div>
            {details(hit, zh).map((line) => line && <div key={line} className={s.detail}>{line}</div>)}
          </div>
        )}
      </div>
      <div className={s.legend} role="group" aria-label={zh ? '按主题筛选' : 'Filter by topic'} data-on={focus >= 0 || undefined}>
        {topics.map((name, i) => (
          <button key={name} type="button" aria-pressed={focus === i} onClick={() => setFocus(focus === i ? -1 : i)}>
            <i style={{ background: `var(${TOPIC_VARS[i]})` }} />{name} <span>{data ? count(data.n.filter((n) => n[3] === i).length) : ''}</span>
          </button>
        ))}
      </div>
      <figcaption className={viz.cap}>
        <p>
          {zh
            ? <><b>每个圆是一段对话，</b>越大消息越多。线连到所用的 Agent，名字旁是我发出的提问数。灰线连接改过相同文件的对话。{topics[AUTOMATED]}由程序发起，没有连线。</>
            : <><b>Each circle is one conversation,</b> sized by its messages. Threads lead back to the agent I used, with my prompts counted beside its name. Gray lines join conversations that touched the same files. Automated runs were started by a program and have no thread.</>}
        </p>
      </figcaption>
    </figure>
  );
}
