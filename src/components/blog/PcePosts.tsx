import { useEffect, useState } from 'react';
import { FaXTwitter } from 'react-icons/fa6';
import { PiArrowUpRight, PiArrowsClockwise, PiBookmarkSimple, PiChartBar, PiChatCircle, PiHeartFill } from 'react-icons/pi';
import posts from './pce-posts.json';
import styles from './PcePosts.module.css';

const media = '/images/blog/proactive-context-engineering/';
const external = { target: '_blank', rel: 'noopener noreferrer' };

function PostQuote({ post, zh }: { post: typeof posts[number]; zh: boolean }) {
  const [current, setCurrent] = useState(post);
  const [expanded, setExpanded] = useState(false);
  const own = post.handle === 'ChaelChaelAGI';
  const excerpt = own ? post.text.split('\n\n')[2] : post.text.split('（')[0];
  const text = expanded ? post.text : excerpt;
  const leadEnd = own ? -1 : text.indexOf('：');

  useEffect(() => {
    if (!expanded || current !== post) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    async function refresh() {
      const id = post.url.split('/').pop();
      try {
        const response = await fetch(`https://api.fxtwitter.com/i/status/${id}`, {
          signal: controller.signal, referrerPolicy: 'no-referrer', cache: 'no-store',
        });
        if (!response.ok) return;
        const { tweet } = await response.json();
        if (tweet?.id !== id) return;
        const { replies, retweets, likes, bookmarks, views } = tweet;
        const counts = { replies, retweets, likes, bookmarks, views };
        if (!Object.values(counts).every(n => Number.isSafeInteger(n) && n >= 0)) return;
        setCurrent({ ...post, ...counts });
      } catch {
        // Keep this post's dated snapshot if the provider is unreachable.
      }
    }
    void refresh();
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [expanded, current, post]);

  return (
    <figure className={styles.quote}>
      <figcaption className={styles.source}>
        <a href={post.url} {...external}>
          <img src={media + post.avatar} alt="" width={22} height={22} loading="lazy" />
          {post.name} <FaXTwitter aria-hidden />
          <PiArrowUpRight aria-hidden />
        </a>
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? (zh ? '收起' : 'Show less') : (zh ? '展开全文' : 'Read full post')}
        </button>
      </figcaption>
      <blockquote cite={post.url} lang="zh" className={styles.text}>
        {leadEnd > 0 ? (
          <><strong>{text.slice(0, leadEnd)}</strong>{text.slice(leadEnd)}</>
        ) : text}
      </blockquote>
      {expanded && (
        <div className={styles.extra}>
          {own ? (
            <a href="https://x.com/yifanxu_ephai/status/2137105307126092045" {...external}>
              @yifanxu_ephai · <span lang="zh">多 Agent 用 A2A 沟通，今天看上去还可以。变成成百上千个呢？…</span>
            </a>
          ) : (
            <a href={post.url} {...external}>
              <img src={media + 'share.png'} loading="lazy" alt="Proactive Context Engineering" />
            </a>
          )}
          <div className={styles.stats}>
            <span title={zh ? '回复' : 'Replies'}><PiChatCircle />{current.replies}</span>
            <span title={zh ? '转发' : 'Reposts'}><PiArrowsClockwise />{current.retweets}</span>
            <span title={zh ? '喜欢' : 'Likes'}><PiHeartFill />{current.likes}</span>
            <span title={zh ? '收藏' : 'Bookmarks'}><PiBookmarkSimple />{current.bookmarks}</span>
            <span title={zh ? '浏览' : 'Views'}><PiChartBar />{current.views.toLocaleString('en-US')}</span>
          </div>
          <div className={styles.foot}>
            <time dateTime="2026-12-27">{zh ? '2026年12月27日' : 'Dec 27, 2026'}</time>
            <a href={current.url} {...external}>{zh ? '在 X 查看' : 'View on X'} <PiArrowUpRight /></a>
          </div>
          {current === post && <small>{zh ? '互动数据截至 2026年12月28日' : 'Engagement as of Dec 28, 2026'}</small>}
        </div>
      )}
    </figure>
  );
}

export default function PcePosts({ zh }: { zh: boolean }) {
  return (
    <aside className={styles.discussion} aria-label={zh ? 'X 上的讨论' : 'Discussion on X'}>
      {posts.map(post => <PostQuote key={post.url} post={post} zh={zh} />)}
    </aside>
  );
}
