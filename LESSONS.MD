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

## 封面（扁平，2026-12 改版）

- 书本、软件盒子、精装书这类拟物封面已整体删除，用户明确否决，不要再加阴影、书脊、反光之类的装饰。现在所有封面都走 `PublicationThumb.tsx` 里的 `Cover` 组件（`.cover`：圆角 8px，1px 淡描边，白底）。
- 论文：直接用论文首页（bib 里的 `first_page`），竖版 3:4。项目：用 `open-source.toml` 里的 `image`（用户上传的 logo/banner）。只有博客用生成的封面。
- 博客封面由 `scripts/gen-covers.mjs` 生成（在 toml 里写 `[cover]` 表），风格参考 Wenhao Chai 的博客：纯白底（不要米黄）、黑色 grotesk 标题、等宽小标签、黑色线稿配一种橙色强调。中文标题要在 `[cover] title` 里另写一个英文短标题，因为嵌入的 Space Grotesk 没有中文字形。
- `cover.svg` 每次 `npm run dev` / `build` 都会被 `gen-covers.mjs` 重写，手工做的封面不能用这个文件名；用别的名字，再在 toml 的 `[cover] image` 里指过去。动画封面用 SVG + CSS（在 `<img>` 里能播放，比 WebP 小很多），社交分享图另给一张 PNG（`[cover] share`），因为多数平台不认 SVG。
- 论文到列表项的映射仍然有两份（`src/lib/showcase.ts` 和 `DynamicPageClient.tsx`），都调用 `src/lib/publicationImages.ts`，改封面来源只改这一个文件。
- `.workRow > img` 有一条旧规则把图片固定成 94×68，博客行的封面要单独覆盖 `width:100%; height:auto`。

## 论文详情页

- 子页面外层的 FlowShell 带 transform/filter，里面的 `position: fixed` 会被限制在中间那一栏，遮罩盖不满屏幕。弹窗类元素要用 `createPortal(..., document.body)` 挂到 body 上。
- 详情页的共享元素（`data-vt`）必须和列表缩略图是同一张图、同一个比例，否则点开时的放大动画会从竖版书封变成横版配图，看起来是坏的。
- `tldr` / `stats` / `figure_caption` 都写在 bib 里（`stats={值 | 说明; 值 | 说明}`），而且只用论文里真实存在的数字。

## 开源项目卡片

- `DynamicPageClient.tsx` 的 `cardToShowcaseItem` 和 `src/lib/showcase.ts` 的 `cardToItem` 又是两份映射。`accent` 只加在后者，`/open-source` 页面上书脊颜色就一直不生效。卡片新增字段时两处都要加。
- 卡片交换动效用 `z-index` 过渡加延迟（`z-index 0s linear 220ms`）：先移开，再在中途换层级。

## 验证方式

- Orca 内置浏览器在后台会暂停 rAF、scroll 事件和动画，也不支持视口模拟。截图验证要用 headless Edge：`msedge --headless=new --window-size=W,H --virtual-time-budget=8000 --screenshot=...`，宽度至少约 500px。
- dev server 偶尔会卡死，表现为 500、`localStorage.getItem is not a function`，或 Google 字体请求失败。处理方法：杀掉占用 3517 端口的进程，然后重启。

## 子页面外壳（FlowShell）

- 子页面统一用 FlowShell：页头只出现一次，左栏目录 FlowRail（窄于 1140px 时整个隐藏，不再变成横排胶囊）会自动收集带 `id` 的 `h2`（FlowSection 没传 `id` 时按标题自动生成）。标题区块少于 2 个时不显示左栏。博客文章传 `rail={false}`，因为它有自己的 ArticleScale。
- 页面的滚动容器是 `[data-scroll-root]`，不是 window。滚动监听和"当前区块"的计算都要挂在这个容器上。
- Orca 内置浏览器在后台时 rAF、scroll 事件和 CSS 动画都暂停，而且 `orca viewport` 改不了布局宽度。在里面测不出滚动联动和窄屏效果，要改用无头 Edge：`msedge --headless=new --window-size=W,H --virtual-time-budget=8000 --screenshot=...`。无头 Edge 的窗口最小宽度约 500px，比这更窄时截图会被裁掉，看起来像溢出。
- 时间线（News / Awards / Services）按年份分组。如果一组条目只有年份、没有月份，就隐藏日期列，避免留出一列空白。

## 深色模式栏目底色

- 中间栏 `.flow` 的深色底色曾写死成 `#121214`，页面是 `#0e0e0f`，于是栏目看起来像一张浮起的卡片，违背 design.md 里"不用卡片分段"。栏目底色必须等于页面底色；按钮外框等需要"挖空"栏目底色的地方用 `var(--flow-bg)`，不要再写死颜色。
- （已停用，见“首屏背景”）子页面抬头也用 ascii-sky（`FlowShell` 里挂 `AsciiSkyBackdrop`，样式 `.headSky`，比首页短，400px 内淡完）。为了让天空透到抬头后面，子页面的栏目背景设成透明（`.skyFlow`）；这依赖"栏目底色 = 页面底色"，两者若再分开，子页面会和首页不一致。

## 页面切换动画

- 原来的"一镜到底"（共享元素变形 + 两页整体平移 + 全屏 blur，760ms 慢起慢收）显得拖沓、发卡：开头 200ms 几乎不动，全屏 blur 每帧都要重新合成。现在改成快速淡出淡入：旧页 140ms 淡出，新页延迟 60ms 后 280ms 淡入并位移 12px，只动 opacity 和 transform。
- 拖沓的另一半是点击后等新页面加载：View Transition 期间旧画面是冻住的。dev 模式下这段要 450–500ms，生产构建配合悬停预加载（`router.prefetch`）只要 50–80ms。测切换手感要用 `next build` 的产物，不要看 dev。
- ascii-sky 每次挂载都要解码四张图、构建格子，现在按资源缓存一次，并且在浏览器空闲时才启动，不和切换动画抢主线程。
- 无头 Edge 用的是软件渲染，测到的"最长一帧"偏大（进入 /publications 时约 390ms），不能代表真机，手感要在真实浏览器里看。

## 首页 hero 灰字可读性

- 灰字原来是 `#a6a6a0`，压在 ascii 天空上几乎看不清。光加深颜色效果有限：灰字是 500 字重，笔画细，大部分像素是抗锯齿边缘，会和背景混在一起。现在三管齐下：灰色 `#55554f`、文字加页面底色的光晕（`text-shadow` 用 `var(--page)`，深色模式自动跟随）、`.skyBackdrop` 遮罩在 hero 区域淡得更快（150px 处 0.16，420px 处 0.06）。
- `.shimmer` 用 `background-clip: text` + 透明填充，继承的 `text-shadow` 会从字形里透出来变成白块；彩色胶囊里光晕会在底色上留白边。这两类要单独 `text-shadow: none`。
- 无头 Edge 截 hero：加 `--force-prefers-reduced-motion` 跳过打字动画，否则 `--virtual-time-budget` 再长也只截到一半。hero 字号用了 `3.5vh`，窗口高度太矮（如 400px）时字会变得很小，截图要用正常高度。

## 博客文章页的真实样式来源

- 文章页（`ResearchArticlePage`）走的是 `FlowShell` + `Flow.module.css` 的 `.prose` / `.article`。旧的 `ResearchBlog.module.css` 和 `ResearchBlogIndex.tsx` 早已没人引用，只剩 `ArticleScale` 在用，曾让我照着死代码做诊断。三者已删除。诊断样式前先从页面入口顺着 import 找，别按文件名猜。
- `.article` 只覆盖文章内的 `.prose`；论文详情页等其他页面仍用栏目字号，不要改全局 `.prose`。

## 博客外链图片

- Llama 3 那篇有 11 张图原来外链 51cto（还有 GitHub raw、microsoft.com）。51cto 对非浏览器请求返回 567，图片加载失败时，文章里的 figure 只剩一条带边框的空框，看起来像一条分隔线。现在都下载到 `public/images/blog/<slug>/remote/`，大图转成 webp 并缩到 2000px 宽以内。以后文章里不要外链图片，搬进仓库再引用。

## 经历 logo 框

- logo 原来是双框（外框加一层 `::after` 内框），已改成单框，不要再加内框。

## 项目动态封面

- dsh-reference-anything 的封面来自其 README 的 `images/demo.gif`。原 gif 有 29 MB，不要直接外链，要转成动态 WebP（约 2.7 MB）放进 `public/images/open-source/`。README 的 gif 更新后需重新转码：`ffmpeg -i demo.gif -vf "fps=10,scale=800:-2:flags=lanczos" -c:v libwebp_anim -quality 50 -loop 0 dsh-reference-anything-demo.webp`。

## 博客目录（section rail）
- 文章切换语言时 `FlowMarkdown key={lang}` 会整段重挂，目录只在挂载时收集一次标题会拿着已脱离 DOM 的旧标题：标签是旧语言、高亮不动、点击不跳。目录用 MutationObserver 监听正文变化重新收集。
- 可滚动的 grid 列表里放 `white-space: nowrap` 的长标签，grid 轨道会被撑到标签的 max-content 宽，行内其他元素被挤出并裁掉。用 `grid-template-columns: minmax(0, 1fr)` + 子项 `min-width: 0`。
- 目录自动跟随高亮项时只滚目录本身（`list.scrollTo`），不要用 `scrollIntoView`，它会连带滚动整页。

## 中文正文排版
- 字体链是 Hanken 在前、思源黑体在后，中文里的 “ ” — … 会被 Hanken 渲染成窄的西文形状，贴着汉字很挤。中文文章用 unicode-range 的 `CJK Punct`（系统中文字体）先接管这几个标点。
- 中文行距 1.8、字距 0.04em、段距约 1em，正文色比英文略深；开启 `text-autospace` 让中西文之间自动留空。

## 博客独立预览页的内容刷新

- 在页面模块顶层调用 getPostBySlug 时，修改 Markdown 和 TOML 后刷新页面仍可能显示旧正文和摘要。
- 在页面渲染和 generateMetadata 中读取文章，用 React cache 在同一次渲染内复用结果。验证时同时检查摘要、章节和双语切换。

## 博客图表数据与一次性改稿脚本

- 改正文的一次性脚本（删表换图、按出现顺序重编号）不是幂等的：第二次运行时，表的编号已经变了，同一套映射会把留下的表也当成要换的表替掉。这类脚本运行前先备份，跑完立刻改名为 `*.done.mjs`；如果要重跑，先从备份恢复正文和图的编号。
- 图的 JSON 由 `E:/N1/.../analysis/` 下的 diagrams.mjs → diagrams2.mjs → concrete.mjs / tables-viz.mjs 依次生成，后面的脚本覆盖前面的结果；编号写在生成脚本里，改编号时要连同脚本一起改，否则重新生成会回到旧编号。
- 用 sed 把 `save('x', {` 改成 `void ({ // 注释` 时，行尾注释会吞掉同一行剩下的属性；注释要单独占一行。
- 逐步演示的图用 card 的 `scrub` 模式（滑块 + 可点步骤 + `until` 划掉旧行），不要再把一个过程拆成时序图和状态图两张。

## Pareto 图的坐标精度

- 由已经取整的命中率和未命中输入反推输入长度，会让等值线与实测点偏离。用同一组运行记录计算输入均值和汇总命中率，在标签和提示框中再取整。
- 检查动画图表时，等点和标签显示后再核对截图，并悬停核对数值。

## 消息对照的累计费用

- 图 5.4a 与图 5.5 使用同一批十轮日志。按模型标价计算美元与按实验权重计算 token 得到的费用排序可能在不同轮次发生变化。分别汇总 `multi.handoff.usage` 和截至该轮的 `multi.rounds[].usage`，核对末轮总量等于来源和读者的 `usageTotal` 之和，再按各自权重换算。首次交接只计一次。

## PCE 预览覆盖率要固定比较样本

2026-12-23。离线脚本按预算跳过能放下全文的会话。跨预算比较时，固定同一批会话，将能放下全文的会话按 100% 补回，注明依据汇总值折算。peopleKeptMean 是逐会话计算后取平均的用户消息覆盖率，部分显示也计入。allPeopleKept 统计用户消息全部入选的会话数。核对样本数与百分比来自同一批输出。见 proactive-context-engineering 中英文 §3.5 表 3.1。

## 博客正文中的美元符号

2026-12-23。PCE 英文版第 5.4 节在同一段连续写多个美元金额时，Markdown 把两处美元符号之间的文字渲染成了行内公式。正文把金额写成 `\$0.006`，图表 JSON 保留原样。刷新英文页，核对金额和英文单词都按普通文本显示，费用段落没有 `.katex` 节点。

## 未发布的博客草稿

2026-12-24。src/lib/blog.ts 会把 content/blog/ 顶层的文章元数据直接加入列表，空正文或 draft = true 都不会隐藏文章。未发布的 Markdown 和 TOML 放在 content/blog/drafts/。准备发布时只把正文和元数据移到上一级，资料留在草稿目录。

## X 上的博客介绍视频

2026-12-24。PCE 介绍视频在 videos/pce-dots/（发布版，点阵，几何和配色取自 scripts/gen-pce-cover.py）和 videos/pce-intro/（第一版，等距薄片，带 CPU 缓存类比，用户已否决该类比），都已加入 .gitignore。参考 Wenhao Chai 的帖子：点赞最高的两条都是 16–18 秒，白底、黑线稿、一种橙色，一个主体物件贯穿全片，数字自己增长，静音也能看懂。

- 用 huashu-motion 渲染。`om render` 默认在片尾加工具水印，根元素要写 `data-om-signature="off"`。`om render --help` 会直接开始渲染，不会显示帮助。
- `om qa` 会报“画面几乎不动”，它对标的是快剪发布片。用同一命令测参考视频再比较：参考片均值 0.22 和 0.05，本片 0.14。
- 柱状图动画里各组必须从同一个起点开始计数。上一幕留下的薄片曾让对照组从 8–11 起步、PCE 从 1 起步，看起来像不公平的比较。
- GSAP 会把 CSS 的 `translate(-50%)` 固化成像素，文字变宽后就会偏。居中用 `gsap.set(el, { xPercent: -50 })`。
- AAC 编码后峰值会升到 0 dBFS，导出时先降 1.5 dB。
- 飞入的点落位后要立刻接上目标点的高亮，两段动画之间留空会闪一下灰。抽帧检查时用每秒 30 帧截落位瞬间才看得到。
- 重跑截图脚本前先删旧截图：某条 ffmpeg 失败时旧图会留在原处，看起来像新片的画面。

## 首页成就时间线

2026-12-25。`ContributionTimeline.tsx` 替换了 GitHub 热力图，标签由 `src/lib/timeline.ts` 从内容文件生成，不要另建一份列表。

- 论文靠 bib 的 `released`（首次公开）和 `accepted`（录用，配合 `booktitle`）上图，项目靠 `open-source.toml` 的 `created`，博客用 `date` 和 `[cover] title`。没填日期就不出现；只填到月份时放在月中，悬停只显示月份。
- 贡献数超过 40 封顶（用户定的，原为 30），否则单日高峰（2026-12-28 有 106 次）会把其他柱子压扁。悬停显示真实数字。
- 趋势线下的点阵格子取整数个设备像素，否则 125%、150% 缩放时会出现横条纹。截图检查要看真实像素，缩小后的截图会把橙色点阵显示成灰色。
- 时间线是带透镜的横向卷轴：一屏 365 天，平时透镜停在今天，往左能滑到第一个标签。用户否决过没有透镜的平移版。原生滚动只提供位移，画面由 `timelineLens.ts` 逐帧投影到固定的 canvas 上；鱼眼以鼠标为中心且中心不动，所以拖动时手下的日期不会跑。滑近时才请求旧年份的贡献数据；趋势线要用到前 28 天，所以 1 月会多请求上一年。
- 点阵先画进一像素一格的小画布再放大。逐格 `fillRect` 每帧要 37ms，改后 15ms。
- 鼠标滚轮不要改成横向滑动，否则往下翻首页会卡在这张图上。拖动在 `useDragScroll.ts`。
- 检查跨年效果时用模拟日期（在页面脚本前覆盖 `Date` 和 `fetch`），不要改组件代码。

## dithercn（src/lib/dither）

2026-12-25。

- 不要跑 `shadcn init`，它会改写 `globals.css` 里的 `--primary` 等颜色。`components.json` 是手写的最小配置。
- `shadcn add` 遇到已有的 `utils.ts` 会停下来问，非交互环境里直接退出，引擎没装上但依赖已写进 `package.json`。用 `yes n | npx shadcn@latest add ...`。装完检查：skill 会被放进 `src/.agents`、`src/.claude`，要移到根目录；多出的 `cn` 包没人用，可以卸掉；`globals.css` 会多一条重复的 dark 规则和大量空白改动。
- 引擎默认只认 `.dark`，本站深色是 `html[data-scheme='dark']`。`--dither-*` 的深色值写在这个选择器下，`src/lib/dither/color.ts` 的 `attributeFilter` 加了 `data-scheme`。更新引擎后要重新加上，否则切换主题时颜色不变。

## 首屏背景

2026-12-25。首页和子页面不放背景，这是用户最后的决定。ascii-sky、扩散轨迹、地平线，以及行星、日食、极光等小样都试过，都不要。用户没有主动提出时，不要再加。旧代码 `AsciiSkyBackdrop.tsx`、`src/lib/ascii-sky/`、`public/ascii-sky/` 已不使用，用户确认后再删。

## 点阵交互（dither-fx）

2026-12-25。标题入场、主题切换共用 `src/app/dither-fx.css`，它由 `node scripts/gen-dither-fx.mjs` 生成，不要手改。

- 列表行和项目卡片的悬停点阵做过，用户最后改成纯灰底，不要再加。
- 主题切换的刷新带每步移动 16px 的整数倍，点阵才会停在原位；否则点会跟着往下滑，看起来发糊。
- 刷新带的行程取整后会比屏幕高，实心部分必须和行程一样高，否则结束前顶部露出旧配色，看起来是闪屏。改动后用不同窗口高度检查 600–640ms 的帧。
- 主题切换只在 `html[data-scheme-swap]` 存在时用点阵，页面跳转的转场不受影响。连点两次时用 token 判断，避免先结束的那次清掉后一次的标记。
- `next dev` 里打开 `/nope/` 会报 500（`[slug]` 加 `output: export` 的限制），404 页要在 `next build` 的 `out/404.html` 上检查。
- 按钮里的点阵画布四周各多盖一格（2px），铺满后按钮底色也换成强调色。否则 125%、150% 缩放时顶边和圆角会露出黑底。
- 文章换语言曾卡顿（PCE 单次最长 259ms）。原因：正文随每次状态变化整篇重渲染、代码高亮重复计算、中文字体分片陆续到达引起重排、整篇首次排版。现在正文用 `memo`（传入的 props 必须稳定），高亮有缓存并逐块空闲执行，悬停按钮时预载字形，动画期间屏幕外的段落用 `content-visibility` 延后排版、结束后分批放开。改完最长约 50ms。不要改用 View Transition，它会在重排期间冻住整页。
- 测掉帧时给无头 Edge 加 `--disable-features=CalculateNativeWinOcclusion --disable-renderer-backgrounding`，否则会被当成后台窗口限速，出现整 1 秒的假间隔。
- 博客封面的点阵入场做过，用户不要，已删除，不要再加。

## 摄影作品

2026-12-26。照片来自用户自己的小红书笔记，只放实拍作品。《都市：天际线》游戏截图和 AI 生成图用户明确不要，以后重新抓取时跳过。

- 用 `opencli xiaohongshu user <id>` 列笔记，再用 `download` 逐篇下载。下载偶尔会无声失败，要核对每篇的图片数。
- 下载的图宽多为 1080–1440px，右下角带「小红书」水印，水印尺寸按图宽等比。入库前裁掉底边（图宽的 2.7%）或右边（图宽的 4.5%），取损失面积小的一侧。有原图时用 `node scripts/add-photo.mjs <原图> <同一个 id>` 覆盖，并更新 toml 里的宽高。
- 笔记首图常是拼图，全景常另切成几张 3:4，和原图重复的不要入库。例外：朝霞的两张竖排三连（`before-sunrise-triptych`、`sunrise-triptych`）是用户要放的，里面有没单独发过的照片。去水印时三格底部各裁 28px，保持等高。
- 大图用原生 `<dialog>` 的 `showModal()`。它在浏览器顶层显示，不受栏目 transform 影响，不需要 createPortal。
- 试过暗房主题（红灯、晾片绳、显影动画、显影盘），用户看过后否决，保持简洁网格，不要再加拟物或主题化效果。
- 不要在 effect 的清理函数里调用 `dialog.close()`：它会触发 `onClose`，开发模式的双重挂载会让弹层一打开就关掉。

## Agent 对话图（agent-map）

2026-12-26。文章 `my-2026-with-agents`，图在 `src/components/viz/AgentMap.tsx`，绘制和物理在 `agentMapEngine.ts`，封面由 `python scripts/gen-agents-cover.py` 生成。

- 正文只要一段引入加图。小节、发现列表和图下说明都做过，用户不要，不要再加。
- 页面在 `[data-scroll-root]` 里滚动，不是 window。`IntersectionObserver` 要提前加载时，`root` 必须设为这个元素，否则 `rootMargin` 不起作用。
- 画布文字不要等 `document.fonts.ready`，Google Fonts 慢时图会一直空白。只等用到的那个字体，并设上限（现为 1.2 秒）。
- 组件和引擎不要只差大小写（`AgentMap.tsx` 和 `agentMap.ts`），Windows 上会冲突。
- SVG 封面用 CSS 动画时，每个块要写明结束关键帧；位移和形变分放在两层 `<g>`，否则文字会跳到左上角。
- `map.json` 会公开，只放位置、日期、数量和外号，不放对话标题和原文。
- 每次 `next build` 都会改写 `proactive-context-engineering/cover.svg`，提交别的内容时不要带上它。
- 一个浏览器里开多个标签页测动画，后台标签会暂停。每页单独开一个浏览器。

## 双语文章校对
PCE 英文代码注释曾把图中和中文的 B#3 ← A@16 写成 A@21，两版文献 8、9 的顺序也不同。校对时按段检查示例版本号、图表路径、表格数值和文献链接，调整文献顺序时同步调整正文锚点。实验结果同时核对分母和基线。

## 文章图表的标签和图题

- 图 5.1（`bins`）的圆点从固定位置开始画，标签超过约 28 个英文字符就会压住圆点。条件名写进 `sub`，单独占一行。
- 图题改成结论时，要核对数据里的每个模型和每个切换视图：切换视图各有自己的标题。对少数样本或 p 值不显著的结果，只写“平均”，不要写成普遍结论。
- dev server 的文章页全部报 500（`Jest worker encountered 2 child process exceptions`）而首页正常时，是它的子进程崩了，不一定是代码问题。复制一份到同盘目录跑 `next build` 可以确认。

## Hero paragraph layout
The Hero contains inline logos and React-managed VerseText words. In the local test Justif 0.10 left the paragraph unchanged and Good Rag replaced the word nodes. Preserve node identity when tuning line breaks. Check narrow widths, link spacing and the running print animation.

## 可视化图表的像素密度

Edge 只模拟切换 DPR 时，devicePixelRatio 会更新，但 resolution 的 change 和 resize 事件可能都不触发。保留 matchMedia 监听，在画布重新可见、窗口聚焦和指针进入时核对倍率。验证时固定 CSS 宽度，检查 canvas.width 是否跟随倍率变化。

## 图表入场节奏

从 transition 迁移到 keyframes 时，保留条形和圆点的 cubic-bezier(.2, .7, .2, 1)，圆点淡入 300ms、缩放 400ms。统一改成 ease-out 会减弱起步的弹性感。

## Homepage typography previews
Preserve the 720px hero, 18px inline padding and responsive display size. Run the introCopy spacing fit after fonts load. Check variable font widths against wdth 100 using glyph metrics, since internal family names can be misleading.
For file previews resolve absolute /_next font URLs and logo URLs explicitly. Verify the actual Hanken face and line breaks against a reference at the matching pixel ratio before comparing fonts.
Blog titles use .articleTitle on a role=heading paragraph. Check them separately from the shared .headTitle and prose headings.
For remote type testers, wait for the specific FontFace to load and verify rendered paragraph and strong glyphs with CSS.getPlatformFontsForNode. A successful document.fonts.check alone can still show fallback.
FlowShell can insert the rail nav between header and first section. Target the first section by type. Measure heading text bounds with Range because full-width pseudo-elements can inflate scrollWidth.
For publication dates, prefer explicit BibTeX year/month, then released. A runtime year fallback can promote old entries every January. Test project title wrapping with both npm downloads and stars populated.
For high-contrast InkFill buttons, test hover before hydration and after canvas initialization. A zero-width canvas needs a CSS fill fallback to keep the label readable.

Mobile hero animation profiling should include offscreen paints. Animated SVG blog covers kept repainting below the fold. Reserve their 16:9 space and attach the image source only near the viewport. Check scroll-away and return under CPU throttling.

Inline InkFill links need overflow: clip to preserve their text baseline. Keep nested strong text on currentColor and let the canvas inherit its own fill variable. Verify both themes after hydration.
Check theme changes with the pointer stationary over a filled button. Canvas pixels retain their previous color until repainted.

## Turbopack 字体预览
共享样式改动后遇到字体未生效，先检查本地页面实际引用的 CSS 中的字体变量。本次开发服务仍返回旧版 globals.css，重启该项目的开发服务后恢复。

## 手机首页开场排版
320px 视口下，24px 开场文字的首行会与右上角固定的主题按钮重叠。用首行右浮动占位避让，修改字号后同时检查 320px 和 390px。

## 贡献时间线的标签碰撞
标签变宽后，固定行数与按距离淘汰会让无关的早期事件消失。静止时按实际排布计算行数，悬停时保持图高，移出后验证标签位置与初始状态一致。

## 开发启动缺少 TOML 依赖
如果 predev 的封面脚本报找不到 smol-toml，先核对 package.json 和锁文件。两处已有声明时，运行 npm install 补齐当前工作区的依赖，再用 npm run dev 验证封面生成和首页响应。

## 博客公式与图表标签

- 长公式的横向滚动放在 `.katex-display`，内部公式至少铺满容器，过宽时按内容展开。窄屏检查滚动起点是否保留公式左端。
- SVG 标签随 viewBox 缩放。字号统一后，用实际渲染边界核对标签留白和重叠，优先调整图内坐标与排布。旋转标签要检查变换后的边界。
