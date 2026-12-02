# LESSONS

## Static export fails on dynamic routes with no entries

`next.config.ts` uses `output: export`. A dynamic route (`[slug]`) whose `generateStaticParams()` returns an empty array fails the build with "missing generateStaticParams()". Do not ship a new collection's route (e.g. `src/app/experiments/[slug]`) before it has at least one entry; ship the route together with its first content.

## Shipping code separately from draft content

Draft branches mix code and content commits. To ship only the code: branch from `main`, `git checkout <draft> -- src scripts`, leave `content/` and `public/data|images/blog/<slug>/` behind, then `npm run build` to check. When verifying in a separate worktree, keep it on the same drive as the main checkout: a `node_modules` junction across drives breaks webpack resolution.


## ascii-sky 主页背景（unvalley/ascii-sky, MIT）

- 包没有发布到 npm，源码直接放在 `src/lib/ascii-sky/`，素材放在 `public/ascii-sky/`。上游源码用 `./x.ts` 带扩展名的 import，Next 的 tsconfig 不认，所以搬进来时要去掉 `.ts`。
- 上游的设计是顶部一条天空横幅、正文放在横幅下面。如果把 hero 文字直接压在全强度的天空上就读不清，尤其是夜间主题（浅色底配深蓝字符，这是库本来的配色，不是 bug）。现在的做法是用 mask 让天空只在顶部浓、到 hero 区域淡下去。
- 天空主题要跟 `SchemeToggle` 给出的 scheme 同步（`setTheme(scheme)`），不能用库自带的 `"auto"`：它只看系统设置，用户手动切换主题时天空不会跟着变。
- 性能：引擎会在画布离开视口或标签页隐藏时停掉 rAF，DPR 有上限，平静时降帧；`--sky-faint` 以下的行隔帧绘制。所以 `--sky-faint` 要设在天空已经淡掉的高度（现在是 160px）。
- 在 `PortfolioHome.module.css` 里加新类名之前，先 grep 一下有没有重名。hero 链接的颜色效果（`sky` / `mint` / `butter` …）就是按 `styles[effect]` 取的类名，当初我把天空容器也叫 `.sky`，结果 `[blog](/blog "sky")` 被套上了绝对定位和 693px 高度，跑到了 hero 左上角。现在天空容器叫 `.skyBackdrop`。

## 论文封面（书本样式）

- 论文到列表项的映射原来有两份：首页用的是 `src/lib/showcase.ts`，`/publications` 页面用的是 `DynamicPageClient.tsx` 里的 `publicationToShowcaseItem`。之前只改了一份，`/publications` 就一直显示旧图。现在两处都调用 `src/lib/publicationImages.ts`，以后改封面路径只改这一个文件。
- `PortfolioHome.module.css` 后面有一条旧规则 `.publicationPreview img { width:105px; height:140px }`，会把写在它前面的新尺寸覆盖掉，封面被裁成了 72×140。书本相关的 CSS 必须写在这条规则之后。改完要截图核对实际渲染尺寸。
- 封面 SVG 由 `scripts/gen-paper-covers.mjs` 生成，`predev` 和 `prebuild` 时会自动重跑。字体以 base64 内嵌，所以每个文件有 160–340KB。图片设置了 `loading="lazy"`；论文多了以后要考虑改成栅格化的 webp。
