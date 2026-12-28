import { useEffect, useState } from 'react';
import { FaXTwitter } from 'react-icons/fa6';
import { PiArrowUpRight, PiArrowsClockwise, PiBookmarkSimple, PiChartBar, PiChatCircle, PiHeartFill } from 'react-icons/pi';
import posts from './pce-posts.json';
import styles from './PcePosts.module.css';

const media = '/images/blog/proactive-context-engineering/';
const external = { target: '_blank', rel: 'noopener noreferrer' };

export default function PcePosts({ zh }: { zh: boolean }) {
  const [current, setCurrent] = useState(posts);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1000px)');
    const sync = () => setWide(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  useEffect(() => {
    if (!wide) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    posts.forEach(async post => {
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
        setCurrent(prev => prev.map(item => item.url === post.url ? { ...item, ...counts } : item));
      } catch {
        // Keep this post's dated snapshot if the provider is unreachable.
      }
    });
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [wide]);
  return (
    <aside className={styles.rail} aria-label={zh ? 'X 上的讨论' : 'Discussion on X'}>
      <div className={styles.stack}>
        {current.map(post => (
          <div className={styles.card} key={post.url}>
            <a href={post.url} {...external}>
              <span className={styles.head}>
                <img src={media + post.avatar} alt="" width={34} height={34} />
                <span><strong>{post.name}</strong><small>@{post.handle}</small></span>
                <FaXTwitter aria-hidden />
              </span>
              <span className={styles.text} lang="zh">{post.text}</span>
            </a>
            {post.handle === 'ChaelChaelAGI' ? (
              <a className={styles.quote} href="https://x.com/yifanxu_ephai/status/2137105307126092045" {...external}>
                <strong>Yifan Xu</strong> @yifanxu_ephai
                <span lang="zh">多 Agent 用 A2A 沟通，今天看上去还可以。变成成百上千个呢？…</span>
              </a>
            ) : (
              <a className={styles.preview} href={post.url} {...external}>
                <img src={media + 'share.png'} loading="lazy" alt="Proactive Context Engineering" />
                chael-chael.github.io
              </a>
            )}
            <div className={styles.stats}>
              <span title={zh ? '回复' : 'Replies'}><PiChatCircle />{post.replies}</span>
              <span title={zh ? '转发' : 'Reposts'}><PiArrowsClockwise />{post.retweets}</span>
              <span title={zh ? '喜欢' : 'Likes'}><PiHeartFill />{post.likes}</span>
              <span title={zh ? '收藏' : 'Bookmarks'}><PiBookmarkSimple />{post.bookmarks}</span>
              <span title={zh ? '浏览' : 'Views'}><PiChartBar />{post.views.toLocaleString('en-US')}</span>
            </div>
            <div className={styles.foot}>
              <time dateTime="2026-12-27">{zh ? '2026年12月27日' : 'Dec 27, 2026'}</time>
              <a href={post.url} {...external}>{zh ? '在 X 查看' : 'View on X'} <PiArrowUpRight /></a>
            </div>
            {posts.includes(post) && <small>{zh ? '互动数据截至 2026年12月28日' : 'Engagement as of Dec 28, 2026'}</small>}
          </div>
        ))}
      </div>
    </aside>
  );
}
