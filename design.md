# Design

主页和子页面共用一套栏目样式（`src/components/portfolio/PortfolioHome.module.css` 的 `.flow`，子页面经 `FlowShell.tsx` 复用）。改 UI 先读这里。

## 分隔

页面不画分隔线（虚线已移除，`--dash-h` / `--dash-v` 为 `none`）。区块之间靠留白分开，不要再加横线或卡片边框来分段。
图表组件（`src/components/viz/`）里的虚线有含义（图例、准线），保留。

## 字号

定义在 `.root` 上，新样式只用这些变量，不写零散像素值。

| 变量 | 值 | 用途 |
|---|---|---|
| `--type-display` | clamp(22–31px) | 主页 hero、子页面头部大标题 |
| `--type-title` | 20px | 区块标题（Publications、Experiences…）、正文 h1/h2 |
| `--type-heading` | 18px | 条目标题（经历、项目）、正文 h3、文章页面包屑 |
| `--type-body` | 16px | 正文、正文 h4 |
| `--type-small` | 14px | 元信息、日期、按钮 |
| `--type-caption` | 13px | 标签、图注 |

字重：区块标题 700，条目标题 600–700，正文 400，元信息 500。

## 间距

| 位置 | 值 |
|---|---|
| 区块上方 `--space-section` | 44px |
| 区块标题 → 内容 | 10px |
| 列表行内边距（悬停底色区域） | 12px |
| 正文 h1/h2 上方 | 40px，下方 10px |
| 正文 h3 上方 | 32px，下方 10px |
| 正文 h4 上方 | 24px |
| 段落之间 | 14px |

原则：标题离上一块远、离自己的内容近，让标题归属一眼可见。
