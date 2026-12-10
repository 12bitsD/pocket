# Pocket Papers 中英混排排版算法规格（定稿）

状态：**已定稿 · P0 + P1 核心排版已落地（2026-12-09） · 基于 `origin/main`（`fba56f8`）**

> **落地进度（Web + Android 共用前端同步生效）**：B01–B04（丢字竞态/协调器/IME/方向键）、模块 1–4（共享标点路由、平滑测度、`text-autospace` + 旧版 WebView `TreeWalker` 降级层、单遍 Tokenizer、12 字族裁剪 KaTeX 与对称编号轨道）、模块 5 核心（统一 `[data-width]` 破栏契约、CSS 计数器派生编号 + 旧前缀兼容、表格状态机切列与数值右对齐、图片 EXIF/DPR 逻辑尺寸与深色衬底、SVG 窄屏可读缩放与 DAG 破环/中文节点）、§6.1 DOM 安全批注高亮、§6.4 三级中文词级 Diff、§6.5 CJK 短语/bigram 检索与文库摘要修复、§7.1 五套主题 WCAG+APCA 双门禁色值、§7.2 打印分页防截断 + Android 原生 `PrintManager` 导出桥（Web 回退 `window.print()`）均已落地，通过 381 项前端单测、Android `testReleaseUnitTest` / Lint / R8 打包（`pocket-notes-0.2.1-arm64-v8a.apk` 约 1.24MB，远低于 5MB 门禁）与桌面/移动视口浏览器实测。剩余项：图片/语音二进制外置 IndexedDB、Tufte 页边注锚点弹性布局、搜索结果直达正文命中块、Android 边到边 IME 视口精细补偿，以及真机安装后的 ColorOS 实机走查。

本文档是 Pocket Papers（`apps/notes`）长文阅读、Typora 实时编辑、双画板、页边批注与 PDF 导出的**排版算法唯一事实源（Single Source of Truth）**。上游产品规格见 [design.md](design.md)，视觉红线见 [../design-standard.md](../design-standard.md) 第 6 节。

## 0. 适用范围、硬约束与调研方法

### 0.1 场景与硬约束

- **内容形态**：中文为主、中英深度混排（含英文术语、代码标识符、URL、数字与单位），穿插行内/行间公式、代码块、表格、图片、语音、日程卡、Mermaid 流程图、自由白板与沙箱 HTML 画板。
- **双端形态**：桌面 Web（宽留白、多栏、鼠标/键盘）+ Android Capacitor WebView（ColorOS 17 / Android 16 为基准真机，逻辑宽 `360–384dp`，1.5K OLED，同时须兼容未接入 Google Play 更新的国产 ROM WebView）。
- **体积与离线红线**：APK 硬门禁 `≤ 5MB`、OTA `≤ 20MB`；零外部字体请求；仅打包 `.woff2`；严守低饱和纸墨与**禁紫蓝**红线。
- **交互红线**：Typora 式即点即写；打字期间不打断中文输入法（IME）组合态；聚焦/失焦切换块时**零折行跳动**；批注、Diff、Git 历史依赖稳定的 `block_id` 与可重定位文本锚点。

### 0.2 调研与迭代方法

本规格经两阶段收敛：
1. **初版方案**：基于经典排版算法（Knuth–Plass、微排版、TeX 数学模型、Tufte 边注、APCA）给出初稿。
2. **6 路并行对抗评审**：按「字体与断行」「数学与代码」「图像表格与破栏」「编辑器/IME/DOM 管线」「页边注/引用/Diff/检索」「色彩/打印/移动人机工学」拆分为 6 个独立领域，逐行核对源码并验证浏览器内核行为，共产出约 **700 条问题**；主线程交叉复现、去重后筛选出 **Top 100 高价值问题**（见第 9 节矩阵），**推翻或修正了初稿中 11 项关键假设**。

### 0.3 初版假设推翻记录（防回退护栏）

后续修改排版时，**严禁**把下列已证伪的方案重新引入：

| # | 已推翻的直觉方案 | 证伪原因（实测/规范依据） | 定稿替代方案 |
| --- | --- | --- | --- |
| R01 | 用 `64ch` 或调和平均公式 $W=\frac{2N_cN_l}{N_c+N_l}\text{em}$ 定中英混排行宽 | `ch` 随首字体 `0` 宽漂移（Iowan `64ch≈32em`，Plex `≈37em`）；调和平均在纯中/纯英时退化为 `0`，英文夹 1 个汉字整栏坍缩为 `2em` | **拉普拉斯平滑脚本比例模型**（§2.1），锁定视觉行长 `34–38em`，容器查询钳制 |
| R02 | 给 `.inline-math` 套 `line-height: 1` + `overflow: hidden; max-height` 防止撑行 | CSS 2.1 §10.8：后代 `inline-block` strut 仍参与父行盒；`overflow != visible` 会把 `inline-block` 基线变为盒底边，导致公式下沉且顶部被切 | **光学字号校准** + **段落级行距归一化 `.has-tall-math`**（§4.3） |
| R03 | `import 'katex.min.css'` 或对 KaTeX 字体做字形级 `pyftsubset` | 官方 CSS 引入 60 个字体文件（>1.3MB，含 `.woff/.ttf`）；删字形不删 `fontMetricsData.js` 会导致上下标/分数线按原度量错位 | **按字族裁剪** 11–12 个完整 WOFF2（**~155KB**），自建仅 WOFF2 样式表 + 体积门禁（§4.2） |
| R04 | 用 Temml → 原生 MathML Core 省体积 | 国产 WebView 碎片化（<109 无 MathML）、缺系统 MATH 字体、Chromium 伸缩箭头/高次根号存在排版 bug；配齐 Latin Modern Math 反需 ~380KB | **锁定自绘 HTML+SVG 的 KaTeX**，注入 CJK 全角度量补丁（§4.2） |
| R05 | 在 `renderInlineMarkdown` 中用正则注入 `<span class="cjk-lat">` 或空格（pangu） | 截断批注高亮匹配、打乱源码偏移，`margin-inline` 会在行尾留下悬空间距并在边界产生非法断行 | **原生 `text-autospace: normal` 优先**；降级在最终 DOM `TreeWalker` 文本节点上包裹完整拉丁 token 用 `padding-inline`（§3.1） |
| R06 | 全局 `overflow-wrap: break-word` + `line-break: strict` + `hyphens: auto` + `text-justify: inter-ideograph` | `break-word` 不计入 `min-content`，会撑破 flex/grid 卡片；`strict` 主要面向日文假名；`lang="zh-CN"` 下 `hyphens: auto` **不会断英文单词**；`inter-ideograph` 仅 Firefox 支持且拉花汉字 | 散文 `break-word`、flex/grid 子项 `anywhere + min-width: 0`；`lang="zh-CN"` + `line-break: normal`；打印时拉丁词组标 `lang="en"`（§3.3） |
| R07 | 实时编辑器引入 Knuth–Plass（`tex-linebreak`） | 默认按空格切分，把无空格中文当成单个不可断行巨词导致溢出；改写 DOM 摧毁选区/复制/搜索，且与贪心 `<textarea>` 折行 100% 不一致 | **实时编辑器只用浏览器原生折行**；Knuth–Plass 仅作为 PDF 离屏导出可选增强（需定制中文 box/glue/penalty，§3.4） |
| R08 | 图片显示宽 `min(containerWidth, naturalWidth)` + 全局 `mix-blend-mode: multiply` | 忽略 DPR（@3x 手机小截图被放大 3 倍）；`multiply` 把彩色图表染黄，在深色纸上直接把图乘成全黑 | 摄入时记录 `logicalW = naturalW / dpr`；废弃全局 `multiply`，深色主题给位图加浅色纸衬底（§5.3） |
| R09 | 渲染时按顺序把 `Fig. N` 拼进 HTML 字符串 | 文首插一张图使下游所有图块签名变化，重解码所有 base64 图并重载所有 iframe；进入编辑态 `<figure>` 卸载导致编号闪烁 | **O(N) 纯函数 `computeNumberingPlan` + CSS 变量/计数器**，挂在永不卸载的 `.blk-wrap` 上（§5.2） |
| R10 | 页边注用 `anchor.offsetTop` + 全局贪心下推 | `.blk-wrap` 有 `position: relative` 使 `offsetTop` 几乎归零；现有 `.margin-rail` 是独立滚动的 `sticky` 容器；单卡展开引发全文批注雪崩式下移 | `getBoundingClientRect` 统一坐标系 + 全高非 sticky 轨道 + **局部簇双向弹性松弛**（§6.2） |
| R11 | 按 OKLCH 等明度步进（ΔL=0.03）生成色阶，或只看 WCAG ≥4.5:1 | 亮度约正比于 $L^{2.4}$，等 ΔL ≠ 等对比度；实测炭纸 `--ink-2` WCAG 7.96:1（AAA）但 **APCA 仅 -57.1**；亚麻纸朱砂字叠朱砂底纹 **WCAG 4.48:1 不达标** | **极性感知 OKLCH × WCAG/APCA 双门禁求解器**，按角色分级并对不透明合成底纹校验（§7.1） |

---

## 1. 模块 1：字体路由、共享标点与中英基线

对应功能：5 套阅读主题 × 3 套排版预设（`Paper` / `Editorial` / `Compact`）× 字体族切换（无衬线 / 衬线）。

### 1.1 共享标点字体路由算法

**问题**：`packages/design-system/fonts.css:9,75` 的 `unicode-range` 包含 `U+2000-206F`，而 `notes-themes.css:22` 的 `--serif` 将 `"Iowan Old Style"` 置于 `"Songti SC"` 之前。中文弯引号 `“ ” ‘ ’`（U+2018–201D）、破折号 `—`（U+2014）、省略号 `…`（U+2026）与西文共用码位，会被拉丁字体截获，导致 `“中文”` 变成紧贴字面的西文窄引号、`……` 沉到基线、`——` 中间断裂且垂直偏心。

**算法定稿**：
1. **收窄拉丁字体 `unicode-range`**：从 IBM Plex Sans / Mono 的 `unicode-range` 中剔除 `U+2018-201D, U+2026`。
2. **显式标点路由层**：在字体栈最前面增加一层仅覆盖共享标点的 `@font-face`（按当前正文字体族切换 `serif` / `sans`），将这些码位定向到 CJK 字体：
   ```css
   @font-face {
     font-family: "Pocket CJK Punct Sans";
     src: local("PingFang SC"), local("Noto Sans CJK SC"), local("Source Han Sans SC"), local("Microsoft YaHei");
     unicode-range: U+2018-201D, U+2026, U+2014, U+00B7;
   }
   ```
   - 桌面 macOS / Windows 上 `local()` 生效；Android WebView 屏蔽非白名单 `local()` 时，通过 `:lang(zh)` 下的字体回退顺序保证 CJK 字体优先于 Plex 命中这些共享标点。
3. **CJK 字体 `unicode-range` 隔离**：为 `Noto Serif CJK SC / Source Han Serif SC` 声明 `unicode-range: U+2E80-9FFF, U+3000-303F, U+3400-4DBF, U+F900-FAFF, U+FF00-FFEF`，防止装有思源字体的桌面/Linux 用 CJK 宋体附带的拉丁字形渲染整段英文。
4. **根语言标记**：`index.html` 根节点固定 `lang="zh-CN"`（触发 Noto CJK 的简体 `locl` 字形，避免 `直`、`骨`、`「」` 落为日/台字形）；繁体文档在 `.note-article` 上切换 `lang="zh-Hant"`。

### 1.2 Android 字体能力运行时探测

**问题**：AOSP 与多数国产 ROM 未预装 `Noto Serif SC`，`serif` 会把中文回退为黑体（若英文命中了 Noto Serif 则出现“英宋中黑”）；同时 `notes-themes.css:111` 全局设置 `font-synthesis-weight: none`，而许多 ROM 的 CJK 字体仅注册 400 字重，导致 `600` 标题与 `<strong>` 粗细完全消失。

**算法定稿**（启动时执行一次，结果缓存到 `localStorage`）：
1. **多字重探测**：离屏 Canvas 以 `400 24px sans-serif` 与 `700 24px sans-serif` 绘制 `“国M”`，对比 `measureText` 宽度与像素墨迹和；若两者完全一致，说明系统中文无真实粗体，则在 `<html data-cjk-bold="synth">` 下对中文回退开启 `font-synthesis-weight: weight`（Plex 拉丁仍禁用合成）。
2. **中文衬线探测**：对比 `serif` 与 `sans-serif` 绘制 `“汉永”` 的像素位图差异；若完全一致（说明中文衬线回退成了黑体），则设置 `data-cjk-serif="missing"`：此时 `Paper` 预设的中文回退采用明确的系统无衬线并搭配拉丁衬线/无衬线，不宣称“宋体正文”。
3. **字体加载防跳动**：本地 WOFF2 仅 14–22KB，将 `font-display: swap` 调整为 `block`（配合 `<link rel="preload">` 预载 Sans 400/600 与 Mono 400），并在 `document.fonts.addEventListener('loadingdone')` 中重算活动 `<textarea>` 高度与页边注位置。

### 1.3 字距、抗锯齿与物理像素对齐

- **正文/标题零负字距**：中文正文与标题严格保持 `letter-spacing: normal`（Blink/WebKit 在 `letter-spacing != normal` 时会停用 `halt`/`chws` 标点压缩）。
- **抗锯齿分级**：全局 `-webkit-font-smoothing: antialiased` 仅在 `charcoal` / `sepia-dark` 深色主题开启；浅色主题恢复 `auto`，避免非 Retina 屏宋体细横画断笔。
- **移动端字号像素对齐**：移动端正文优先使用 `16px` 或 `17px`；若使用 `16.5px`，在 DPR 为分数（如 2.625/2.75）时通过 `Math.round(px * dpr) / dpr` 对齐物理像素，防止多横汉字灰阶不均。
- **`font:` 简写审计**：所有 `font: 500 13.5px var(--sans)` 必须补全行高（如 `font: 500 13.5px/1.45 var(--sans)`），避免重置为 `normal` 后在 Android CJK `usWinAscent/Descent`（可达 1.4em）下撑高或裁切。
- **等宽网格基准**：IBM Plex Mono 字宽为 `0.60em`（2 个半角 = `1.2em ≠ 1 个汉字`）。代码块设 `tab-size: 4`，含中文 ASCII 对齐图时以 `5ch = 3ic`（均为 `3.0em`）为网格基准，禁止用 `transform: scaleX` 强压字体。

---

## 2. 模块 2：平滑脚本比例测度、标题层级与垂直节奏

对应功能：窄栏/标准/舒适/宽幅测度切换、H1/H2/H3、段落与块间距、空文档首段。

### 2.1 拉普拉斯平滑脚本比例测度模型（Script-Aware Measure）

**目标**：纯中文每行约 **34–38 字**，纯英文每行约 **68–76 字符**，任意中英混排比例下**视觉行长（em）稳定在 `34–38em`**，且不受字体 `0` 宽差异影响。

**算法**：
1. **语料清洗**：遍历 `note.blocks`，仅统计 `paragraph / heading / quote / callout / list / entry_stamp` 的文本；先剥离行内代码、URL、LaTeX 公式与 Markdown 标记（复用 §4.1 Tokenizer）。
2. **按码点统计**：用 `for (const ch of text)` 迭代码点（正确处理 `U+20000+` 增补汉字）：
   - $N_c$：汉字/假名/谚文及全角字符数（`East_Asian_Width ∈ {W, F}` 或 Han 脚本）。
   - $N_l$：拉丁字母与半角数字数。
3. **平滑比例与视觉行长**（先验伪计数 $k = 80$，防止短文档/单字抖动）：
   $$p = \frac{N_c + k}{N_c + N_l + 2k}, \quad C = 36p + 72(1-p), \quad \bar{w} = 1.0p + 0.50(1-p)$$
   $$W_{\text{target}} = C \cdot \bar{w} \;\text{(em)} \quad \text{—— 恒有 } W_{\text{target}} \in [36\text{em}, 36.5\text{em}]$$
   - 纯中文（$p\to 1$）：$C=36$ 字/行，$W=36\text{em}$；纯英文（$p\to 0$）：$C=72$ 字符/行，$W=36\text{em}$；50/50 混排：约 54 字符/行，$W\approx 36.2\text{em}$。
4. **预设倍率与硬钳制**：
   - `Paper`：$1.0 \times W_{\text{target}}$（约 `36em`，桌面 `600–650px`）；
   - `Editorial`：$1.08 \times W_{\text{target}}$（约 `39em`）；
   - `Compact`：$1.16 \times W_{\text{target}}$（约 `42em`）；
   - 四档微调（窄栏/标准/舒适/宽幅）乘以 `0.90 / 1.0 / 1.08 / 1.18`，并对最终 em 值施加 **`[28em, 44em]` 硬钳制**（杜绝现有 `wide: 980px` 达 59 汉字/行的超宽行）。
5. **容器查询落位与更新时机**：
   - 在 `.note-stage` 上启用 `container-type: inline-size`；在 `.note-article` 层级一次性计算绝对像素 `--note-measure-px: min(calc(W_em * 1em), calc(100cqi - 2 * var(--stage-pad-x)))`，子块统一继承该固定长度。
   - **更新时机**：仅在打开文档、切换预设/字号/字体时重算；编辑过程中锁定不变（若确需后台更新，需失焦 ≥1500ms 且比例变化 >8% 滞回阈值），严禁打字时左右边界漂移。
   - **大字体兜底**：若检测到 Android `textZoom` 导致 `stageWidth / emPx < 20`，自动将舞台水平 padding 收敛至 `12px`。

### 2.2 标题比例尺与分组间距（接近律）

| 元素 | 字号 | 行高 | 字重（浅色 / 深色） | 块前间距 / 块后间距 |
| --- | --- | --- | --- | --- |
| 文档大标题 `.note-title` | `clamp(1.7rem, 2.6vw, 2.2rem)` | `1.38` | `600 / 500` | `0 / 0.75U` |
| `H1 .blk-h1` | `1.70em` | `1.35`（多行量化为 `2.5U`） | `600 / 500` | `2.0U / 0.75U` |
| `H2 .blk-h2` | `1.375em` | `1.40`（多行量化为 `2.0U`） | `600 / 500` | `1.5U / 0.5U` |
| `H3 .blk-h3` | `1.125em` | `1.45`（多行量化为 `1.5U`） | `600 / 500` | `1.25U / 0.5U` |
| 图注 `.blk-caption` | `0.85em`（正文字体，编号用 `--mono`） | `1.55` | `400` | `0.25U / 0.5U` |

- **深色主题降字重**：深色纸上细宋体/黑体在 `600` 下光晕膨胀粘连，标题字重统一降为 `500`。
- **接近律硬约束**：任意标题的 `块前间距 ≥ 2.2 × 块后间距`，使标题明确归属于下文；文档首个块的块前间距为 `0`。

### 2.3 单一数据源亚像素垂直节奏

- **节奏单元**：`--u: calc(var(--note-size) * var(--note-leading))`（保留亚像素精度，**禁止 `round()` 到 1px**，避免长文累积漂移）。
- **消灭双 margin 折叠**：移除 `.blk-h1..h3` 与 `.blk-p` 自身的 `margin`（设为 `0`），所有纵向间距统一由 `.blk-wrap` 的 `padding-block` 或 `.blk-wrap + .blk-wrap { margin-block-start }` 按块类型查表生成（普通段落间 `0.75U`，`Paper` 预设 `0.65U`，`Compact` 预设 `0.5U`）。这样即使为长文启用 `content-visibility: auto`（含布局 containment）或切换编辑态，间距也绝不翻倍或坍缩。
- **空段零跳动**：`.blk-p.is-empty { min-height: 1lh; }`（回退 `min-height: calc(1em * var(--note-leading))`），替代硬编码 `1.8em`。

---

## 3. 模块 3：中西文微间距、标点压缩与断行契约

对应功能：正文段落、列表、引用、标题、文库卡片、日常流。

### 3.1 中西文/中数自动间距（双层渐进增强）

**第一层：原生 CSS（首选，零 DOM 开销）**
```css
.note-article, .paper-card, .typora-input {
  text-autospace: normal;
}
.inline-code, .inline-math, .mention-chip, .tag-inline, .kicker, [style*="letter-spacing"] {
  text-autospace: no-autospace;
}
```
- **实测探针**：启动时在隐藏容器中分别渲染 `汉A`（开启 `text-autospace: normal`）与 `汉`、`A` 分离宽度之和，若差值 `< 0.03em`（说明 WebView <140 不支持），启用第二层降级。
- **为何芯片/代码要关 `no-autospace`**：`.inline-code` 自带 `padding: 1px 5px`，若叠加 `text-autospace` 的 `0.125ic`，`使用 `useState` 时` 两侧空隙会超过 `9px`。

**第二层：旧 WebView DOM 降级（仅在只读渲染视图上运行）**
1. 在块 HTML 挂载并完成批注高亮**之后**，用 `TreeWalker(root, NodeFilter.SHOW_TEXT)` 遍历纯文本节点（跳过 `code, .katex, .no-autospace, textarea`）。
2. 用正则匹配完整拉丁/数字 token：`/[A-Za-z0-9]+(?:[-_./+][A-Za-z0-9]+)*/g`（排除全角 `U+FF01–FF5E`、上下标 `U+2070–209C` 及紧邻的 `%/℃`）。
3. 当且仅当 token 紧邻汉字（且中间没有用户已输入的空格）时，将 token 包裹为 `<span class="lat-run">`，设 `padding-inline: 0.125em`；若 token 位于行首/行尾贴边侧，通过 `padding` 方向裁剪避免行尾留白；`≤12` 字符的 token 加 `white-space: nowrap`。
4. **铁律**：源模型 `blk.text` 永不插入空格或标签；任何 Range→offset 映射只累加 `textContent.length`；粘贴/导出时绝不夹带 `U+2009` 等不可见空格。

### 3.2 中文标点压缩与两字标点保护

- **标点压缩**：优先探测 `text-spacing-trim: space-first`（压缩折行后的行首全角标点空白，保留首行完整）。需用 `Range.getClientRects()` 实测行首 `（` 是否左移——若字体缺 OpenType `halt`/`chws` 表，Blink 会静默忽略该属性。带左边框的 `.blk-quote / .note-abstract / .blk-callout` 强制 `hanging-punctuation: none`。
- **跨行内标签标点挤压修复**：`“**重点**”` 被拆成多个 shaping run 后，`halt/chws` 失效，引号内侧留出 0.5em 大缝。Tokenizer 在配对全角引号/括号紧贴 `<strong>/<em>/<code>` 时，将内侧标点并入相邻标签或施加 `.punct-tight { margin-inline: -0.25em }`。
- **不可拆分两字标点**：将 `……`（含用户输入的 `......` 规范化）与 `——` 包裹为 `<span class="kinsoku-pair">`（`white-space: nowrap`），禁止在两字中间折断。
- **跨标签避头尾保护**：内联解析时将尾随/前置中文标点移到格式标签**外侧**（`**加粗，**` → `**加粗**，`），并对紧邻短 token 的开引号/开括号 `“foo` 绑定 `nowrap`，防止跨 run 禁则失效导致 `，` 落行首或 `“` 孤悬行尾。
- **数值与单位不拆行**：将 `\d+(?:\.\d+)?(?:%|℃|px|ms|kg|万|亿|元|倍)` 及 `2026年12月9日`（总长 ≤12 字符）包裹为 `nowrap`。

### 3.3 断行、折行与中文词界均衡

| 容器类型 | CSS 契约 | 原因 |
| --- | --- | --- |
| 定宽散文（`.blk-p, .blk-h1..h3, .blk-quote, .note-title`） | `overflow-wrap: break-word; word-break: normal; line-break: normal;` | 英文按整词折行，仅超长无空格串硬断；`zh-CN` 下 `normal` 已完整覆盖中文避头尾 |
| Flex/Grid 子项（`.task-row span, .cmt-body, .paper-card-excerpt, td`） | `overflow-wrap: anywhere; min-width: 0;` | `break-word` 不参与 `min-content` 计算，长串会撑破 flex/grid 布局 |
| 文档标题 / H1–H3 / 卡片标题 | 中文词界包裹 + `word-break: keep-all; overflow-wrap: anywhere; text-wrap: balance;` | 防止 `中华人 / 民共和国` 切词，同时让多行标题长度均衡 |
| 阅读态短段落（<1200 字符，非编辑态） | `text-wrap: pretty;` | 减少段尾单字孤行（注意 Chromium 仅优化末 4 行，编辑态关闭以避免重算开销） |
| 行内公式 / 数学内部 | `.katex, .katex * { overflow-wrap: normal; word-break: normal; white-space: nowrap; }` | 防止祖先 `anywhere` 在 `.vlist-s` 的 `\u200b` 处把分式拦腰折断 |

- **中文词界包裹**：Chrome 的 `word-break: auto-phrase` 目前仅支持 `ja/ko`，对中文无效。对标题与卡片标题，用 `Intl.Segmenter('zh-CN', { granularity: 'word' })` 将 2–6 字词语包为 `<span class="zh-word">`，再叠加 `balance`。同时将 `.paper-card-title` 从 `display: flex` 改为 `display: block`（红点改用 `::before` 内联绘制），否则 `text-wrap: balance` 完全失效。
- **软换行机会注入**：对超过 20 字符的 URL / 标识符，在 `/ _ - . ? & =` 之后以及小写→大写驼峰边界（`([a-z])([A-Z])`）注入 `<wbr>`，避免 `break-word` 先把长词整体推到下一行留出半行空白再硬切。
- **粘贴清洗**：`paste` 散文时剥离 PDF 残留的软连字符 `U+00AD`、零宽空格 `U+200B`、`U+FEFF`，修复 PDF 跨行断词（英文 `(\w)-\n(\w)` 拼接，中文跨行去换行），并将两侧均为汉字的 ASCII 标点（`, ; : ! ? ( )`）规范化为全角标点。

### 3.4 读写态折行一致性铁律（Zero-Jump Contract）

当前代码中，阅读态与编辑态 `.typora-input` 在宽度、字号、内边距、边框上存在大量不一致（代码块 `13.5px` vs `0.88em`、H1 `1.5em` vs 统一 `1.32em`、引用块 `16px` 缩进+墨线 vs `padding: 0`、突围块丢失 `width-outset`），导致每次点击块都发生折行跳动。

**定稿契约**：
1. 画幅（`data-width`）、左侧引用线、Callout 底色与内边距、标题前后间距**全部上移到 `.blk-wrap`**，编辑态与阅读态共用同一个外壳盒模型。
2. `.typora-input` 与对应 `.blk-*` 共享同一组 CSS 变量：`font-family, font-size, line-height, letter-spacing, padding, white-space: pre-wrap, overflow-wrap, word-break, text-autospace, tab-size`。
3. 编辑态保留代码块眉行骨架高度；空段与自动撑高使用 `1lh` / `field-sizing: content`（回退 `scrollHeight`，不加魔法 `+2px`）。
4. 含高分式公式的段落进入编辑态时，记录切换前 `row.offsetHeight` 作为临时 `min-height`，失焦后释放，防止下文瞬间上跳。

### 3.5 两端对齐与 Knuth–Plass 的边界（仅离屏打印可选）

- **屏幕端**：所有手机竖屏（`<28em`）与编辑器**强制左对齐**。
- **PDF / 打印端**：桌面宽栏（`≥32em`）或 A4 打印可开启两端对齐。
  - **禁用 `text-justify: inter-ideograph`**（Chrome/Safari 不支持，且强拉汉字间距会形成“麻点阵”）。
  - 若使用 CSS 原生 `text-align: justify` + `hyphens: auto`，必须在打印克隆 DOM 中给连续 ≥6 字母的拉丁词组包 `<span lang="en">`（CSS 连字符按元素 `lang` 选词典，`lang="zh-CN"` 不会断英文），并设 `hyphenate-limit-chars: 8 4 3; hyphenate-limit-lines: 2`；代码/URL/标签内设 `hyphens: none`。
  - 若追求出版级灰度均匀，可在**离屏打印管线**运行定制 Knuth–Plass：以 `Intl.Segmenter` 中文词组为 box，词内汉字间插 `penalty(80)`，词间插 `penalty(0)`，避头尾标点处插 `penalty(∞)`；三层 glue：英文空格 `0.28em (+0.14/-0.09)`，中英交界 `0.16em (+0.08/-0.06)`，中文词间 `0 (+0.06/-0.04)`；连续两行连字符罚分 `+300`，末行 `<0.25` 行宽罚分 `+500`；行尾全角标点施加 `-0.5em` 悬挂。

---

## 4. 模块 4：单遍 Inline Tokenizer 与数学公式排版

对应功能：行内 `$...$`、`math` 公式块、代码块、行内代码、链接、标签与 `@mention`。

### 4.1 单遍状态机 Inline Tokenizer（替换正则套娃）

**现有硬伤**（`apps/notes/src/domain/blocks.js:65-108`）：
- 多轮正则 + `\u0000S{n}\u0000` 单次还原：`[含 $x$ 和 `code` 的链接](url)` 外层链接先 stash 后，内层公式 token 不会被二次展开，最终 DOM 残留字面 NUL 字符。
- 金额误吞：`单价$100、$200`、`$100-$200`、`花费 \$100 与 \$200` 均被误判为数学公式。
- 先 `escapeHtml` 再 `unescapeMath` 会破坏 `\text{AT&amp;T}` 等字面实体。
- 表格 `block-renderers.js:93` 直接 `.split('|')`，`| $f(x)=|x|$ |` 被劈成两列。

**定稿状态机规则**：
1. **状态集合**：`PROSE` / `CODE_SPAN`（等长反引号串匹配）/ `MATH_INLINE` / `LINK_TEXT` / `LINK_DEST`。
2. **`$` 定界符判定（Pandoc `tex_math_dollars` + CJK 扩展）**：
   - 向前统计连续反斜杠 `\` 个数：奇数个表示转义，在 `PROSE` 中输出字面 `$`；偶数个才作为候选定界符。
   - 开 `$`：右侧紧邻字符不得为空白或标点（中英文标点均排除）。
   - 闭 `$`：左侧紧邻字符不得为空白；右侧紧邻字符不得为数字 `[0-9０-９]`。
   - 货币保护：若开 `$` 后紧跟数字，且闭 `$` 前不含任何 LaTeX 命令（`\`）或字母变量，判为货币字面量（兼容 `$100-$200`、`$100、$200`）。
   - 允许单个 `\n`（禁止空行）；粘贴时同时识别 `\(...\)` 并规范化为 `$...$`。
3. **输出结构**：每个 token 携带 `{ type, raw, content, start, end }`（源码 UTF-16 偏移区间）。同一份 token 流供四个消费者复用：
   - HTML 渲染器（在节点上写 `data-src-start/end`，支持点击公式精确定位光标）；
   - 纯文本投影器（剥离 `**`、`$`，供全文搜索、卡片摘要与批注锚定）；
   - 表格切列器（仅在 `PROSE` 状态的未转义 `|` 处切列）；
   - 复制序列化器（选区命中数学节点时还原为 `$rawTeX$`）。
4. **触发器与快捷键感知**：`/` 与 `@` 菜单检测、`Cmd+B/I` 先查询光标所在 token 类型——在 `CODE_SPAN` / `MATH_INLINE` 内不弹 `/`、`@`；在公式内按 `Cmd+B` 插入 `\mathbf{}` / `\boldsymbol{}` 而非 `**`。

### 4.2 KaTeX 离线裁剪与中文度量增强

**引擎选型**：锁定 KaTeX（固定确切版本，覆写类名前核对该版本 CSS，注意 0.19+ 已将 `.base/.strut/.tag` 更名为 `.katex-base/.katex-strut/.katex-tag`）。

1. **字族级裁剪（~155KB，零度量风险）**：
   - **保留 12 个完整 WOFF2**：`Main-Regular`, `Main-Italic`, `Main-Bold`, `Math-Italic`, `Math-BoldItalic`, `Size1-Regular`, `Size2-Regular`, `Size3-Regular`, `Size4-Regular`, `AMS-Regular`, `Caligraphic-Regular`, `Script-Regular`。
   - **剔除**：`Fraktur×2`, `SansSerif×3`, `Typewriter`, `Main-BoldItalic`, `Main-BoldItalic`, `Caligraphic-Bold` 及全部 `.woff/.ttf`。
   - **硬门禁**：构建脚本断言 `dist/` 数学字体总数 `≤ 200KB`，且不存在 `.woff` / `.ttf` 文件。**严禁做字形级子集化**。
2. **懒加载就绪门控（防双重 FOUC）**：首个含 `$` / `math` 块的文档打开时，`Promise.all([import('katex'), loadMathCss(), preloadFonts(['KaTeX_Main-Regular','KaTeX_Math-Italic','KaTeX_Size1','KaTeX_Size2'])])` 全部 resolve 前，公式位置显示等宽源码占位 `.math-pending`，就绪后一次性替换。
3. **CJK 安全包装与符号归一化（实测修正）**：KaTeX 原生在 math 模式下对裸中文度量全为 `0`（导致 `$z_{常数}$` 下标与底字重叠）。
   - **实测修正**：KaTeX 0.19.1 的 `__setFontMetrics(font, metrics)` 是**整表替换**（`fontMetricsData[font] = metrics`），直接调用会冲掉 `Main-Regular` 全部原生度量导致 `\left(` 崩溃。因此改为**零私有 API 方案**：在 `normalizeMathSource` 中将非 `\text{}/\mathrm{}` 区间内的连续裸中文自动包装为 `\text{中文}`，交由 KaTeX 原生支持的亚洲文字 text 模式渲染（高度非零、下标不重叠，支持扩展 A 区汉字）。
   - CSS 覆写 `.katex .textrm { font-family: KaTeX_Main, var(--note-body-font); }`，使公式内中文跟随正文的宋体/黑体预设。
   - 预处理：在数学模式（非 `\text{}`）内，将全角 `（）［］｛｝＋－＝＜＞，；：` 与 `U+3000` 映射为 ASCII 等价符，`² ³ ¹` 转为 `^{2}` 等。
4. **安全与缓存参数**：
   ```js
   const KATEX_OPTS = Object.freeze({
     throwOnError: false,
     trust: false,
     strict: (code) => code === 'unicodeTextInMathMode' ? 'ignore' : 'warn',
     maxExpand: 500,
     maxSize: [20, 200],
     minRuleThickness: 0.05
   });
   ```
   - 单条公式源码上限 16KB；使用容量 500 条的 LRU 缓存（key = `${displayMode}:${expr}`），编辑中的未完成公式不写入缓存，编辑态保留“上一次合法渲染结果”并在源码框下方显示淡朱砂错误行列提示。
5. **主题、复制与无障碍**：`.katex { color: var(--ink); letter-spacing: normal; font-weight: 400; font-style: normal; }`；错误色使用 `var(--vermilion)`；视觉层 `.katex-html { aria-hidden: true }`，外层容器提供可读 `aria-label`；拦截 `copy` 事件写入 `text/plain = $rawTeX$`，避免 MathML + HTML 双重粘贴。

### 4.3 行内公式光学校准与段落节奏归一化

- **光学字号校准**：KaTeX 默认 `font-size: 1.21em` 会使 `$x$` 在中文段落里突兀放大并逼近行高。按正文字体族拆分为正交 token：
  - `[data-note-preset="paper"], [data-note-font="serif"] { --math-inline-scale: 1.05; }`
  - `[data-note-preset="editorial"], [data-note-font="sans"] { --math-inline-scale: 0.96; }`
  - `.inline-math .katex { font-size: calc(1em * var(--math-inline-scale, 1)); line-height: 1.05; }`
- **段落级行距归一化**：绝不用 `overflow: hidden` 或 `max-height` 裁切公式。渲染后读取行内公式的 `height + depth`（或 `.katex-strut` 高度），若 `> 1.35em`，给其所在 `<p>` / `<li>` 添加 `.has-tall-math { line-height: calc(var(--note-leading) + 0.25); }`，让**整段**行距一致微增，消除单行凸起；`Compact` 预设正文行高下限提至 `1.7`。
- **超宽行内公式**：若渲染宽度 `> 0.9 × 正文测度`，在顶层 `=` / `+` 后注入换行机会，并提供“转为独立公式块”一键操作。

### 4.4 独立公式：对称三列轨道居中 + 编号 + 全向可滚

**问题**：`text-align: center; overflow-x: auto` 在公式超宽时，左半部分溢出到负 `scrollLeft` 区域，LTR 容器无法向左滚动，手机端公式左端永久丢失；右侧绝对定位的 `(N)` 又会压字或使公式偏离中心。

**定稿结构**：
```html
<div class="math-viewport">
  <div class="math-track">
    <span class="math-tag-spacer" aria-hidden="true"></span>
    <div class="math-display">...KaTeX displayMode...</div>
    <span class="math-tag">(1.2)</span>
  </div>
</div>
```
```css
.math-viewport { overflow-x: auto; overscroll-behavior-x: contain; padding-inline: 12px; }
.math-track {
  display: grid;
  grid-template-columns: minmax(3.2em, 1fr) auto minmax(3.2em, 1fr);
  width: max-content;
  min-width: 100%;
  align-items: center;
}
.math-display { justify-self: center; font-size: 1.08em; }
.math-tag { justify-self: end; font: 400 0.85em var(--mono); color: var(--ink-3); }
```
- **窄屏降级链**：容器 `<420px` 时先将 `.arraycolsep` 收紧至 `0.22em` → 公式字号降至 `1.0em` → 横向滚动（溢出侧显示 16px 渐隐遮罩）→ 点击全屏阅读。**严禁 `transform: scale()` 缩小公式**（会导致 WebView 光栅化发虚与选区坐标错乱）。
- **编号与 `\eqref`**：编号与章节联动（开启章节编号时为 `(1.1)`，否则为 `(1)`），由 §5.2 统一编号器派发；渲染前单遍扫描收集 `\label{...}` 映射，将 `\eqref` 解析为可点击锚点。

### 4.5 代码块排版契约

- 阅读态与编辑态统一 `--code-size: 13.5px`、`line-height: 1.7`（兼容中文注释下伸部）、`padding: 14px 16px`、`tab-size: 4`；接入统一 `.blk-wrap[data-width]`（默认 `outset`，可切 `body/wide`）。
- 行内代码 `.inline-code`：`font: 400 0.88em/1.45 var(--mono); padding: 0.06em 0.32em; box-decoration-break: clone; overflow-wrap: break-word;`。
- 可选轻量纸墨单色着色器（自研 ~3KB，不引入彩虹色库）：注释 `--ink-3`、字符串 `--pine`、关键字 `500` 字重、数字 `tabular-nums`，严守禁紫蓝红线。

---

## 5. 模块 5：多轨破栏网格、自动编号、图像、表格与画板

对应功能：`body / outset / wide / fullscreen` 四档画幅、`Fig. N / Table N / Eq. N` 题注、图片/语音、表格、Mermaid、白板与 HTML 沙箱画板。

### 5.1 显式多轨文章网格（替代 `.blk-wrap:has(.width-*)`）

**现有问题**：`notes.css:212-218` 仅靠 `.blk-wrap:has(.width-outset)` 把包装器 `max-width` 放大到 `860px`：
- 宽栏预设 `--note-measure: 980px` 时，`outset (860px) < body (980px)` 倒挂；
- 桌面同时展开左侧栏与右侧批注栏时，舞台不足 `860px`，破栏完全失效且无任何提示；
- 进入编辑态子元素被 `<textarea>` 替换，`:has()` 失配导致宽度瞬间坍缩；
- 批注栏在 `notes.css`（`1120px`）与 `papers.css`（`1180px`）断点不一致，`1121–1180px` 区间页边栏掉到文档下方。

**定稿网格算法**：
1. 在 `.note-article`（或 `.note-blocks`）上建立显式网格轨道：
   ```css
   .note-blocks {
     display: grid;
     grid-template-columns:
       [full-start] minmax(0, 1fr)
       [wide-start] minmax(0, var(--bleed-wide, 120px))
       [outset-start] minmax(0, var(--bleed-outset, 64px))
       [body-start] minmax(0, var(--note-measure-px))
       [body-end] minmax(0, var(--bleed-outset, 64px))
       [outset-end] minmax(0, var(--bleed-wide, 120px))
       [wide-end] minmax(0, 1fr)
       [full-end];
   }
   ```
   - 当右侧批注栏可见（容器查询 `@container (min-width: 1060px)`）时，压缩右侧 `1fr` 外轨并将右侧 `bleed` 收窄，优先保证正文光学中心稳定。
   - 舞台容器 `<900px` 时 `--bleed-wide: 32px; --bleed-outset: 16px`；`<640px`（含所有手机竖屏与手机横屏）全部收拢为单列 `[full]`。
2. **统一块宽度调度**：所有块（含 `code`、`table`、`math`、`events`、`media`、`diagram`、`whiteboard`、`html_canvas`）均由外层 `.blk-wrap[data-width="body|outset|wide"]` 决定跨轨范围（`body → body轨`，`outset → outset轨`，`wide → wide轨`）；各块类型的默认画幅：散文/列表/公式 `body`，图片/代码/表格/Mermaid `outset`，HTML 画板/白板/周日程 `wide`（均尊重 `blk.width` 覆盖）。
3. **状态保留**：全屏查看使用单一顶层 `<dialog>.showModal()`，将目标节点 `appendChild` 移入（保留 iframe、Canvas 与音频状态），退出时插回原占位符；沙箱 iframe 内的 `Esc` 通过桥接 `postMessage` 转发退出；全屏 inset 计入 `--safe-*` 与 `--safe-keyboard`，并置于 Android 返回键栈顶。

### 5.2 派生自动编号与交叉引用

**定稿算法**：
1. **纯函数编号计划**：
   ```js
   computeNumberingPlan(blocks, { scheme: 'global' | 'per-h1', locale: 'zh' | 'en' })
   // => Map<blockId, { fig?: string, tbl?: string, eq?: string }>
   ```
   - 单遍 O(N) 扫描 `blocks`：**有非空 `caption` 或 `props.numbered === true`** 的 `media(image) / diagram / whiteboard / html_canvas` 计入 `fig`；带题注的 `table` 计入 `tbl`；`math` 块计入 `eq`（装饰图、逻辑宽 `<160px` 的小图标默认不计数）。
   - `locale='zh'` 输出 `图 1 / 表 1 / 式 (1)`，`'en'` 输出 `Fig. 1 / Table 1 / (1)`；`scheme='per-h1'` 时在每个 H1 处重置计数并输出 `Fig. 2.1 / (2.1)`。
2. **零 DOM 重建挂载**：编号结果**绝不拼进 HTML 字符串、绝不写入 `blk.caption` 或 Git 持久层**。协调器仅更新稳定 `.blk-wrap` 上的 `style.setProperty('--fig-label', '"Fig. 3 · "')`，由 `.blk-caption::before { content: var(--fig-label, ""); user-select: none; }` 绘制；编辑态 `<textarea>` 替换内部内容时 `.blk-wrap` 不卸载，编号绝不闪烁。清理存量数据中硬编码的 `"Fig. · "` 前缀。
3. **交叉引用**：正文支持 `[@fig:blk_id]` / `[@eq:blk_id]`，渲染时查同一份 `NumberingPlan` 输出 `<a href="#blk_..." class="xrf">Fig. 3</a>`；目标缺失时显示 `[引用缺失]`。
4. **题注位置**：图题在图下方、居中、宽随图（窄图注宽 `min(100%, 图片渲染宽)`，长图注回退正文宽）；表题在表格**上方**、左对齐。

### 5.3 图像逻辑尺寸、EXIF 归一化与零抖动（CLS = 0）

**摄入管线**（`media-capture.js`）：
1. 用 `createImageBitmap(blob, { imageOrientation: 'from-image' })` 统一按 EXIF 方向旋转并绘制到 Canvas，导出为 WebP/PNG（消除 EXIF 方向与 `aspect-ratio` 颠倒）；HEIC/AVIF 统一转码。
2. 长边 `> 2048px` 时降采样至 `2048px`（防止 48MP 原图在 WebView 解码 OOM）。
3. 二进制存入 IndexedDB / 云端资产哈希 `/v1/assets/<hash>`，`blk.props` **只存资产 ID 与轻量元数据**（严禁把 4MB base64 塞进 `props`，否则每次按键 `blockSig` 的 `JSON.stringify` 都会卡帧）；渲染时映射为会话 `blob:` URL（扩展 `SAFE_MEDIA_SRC` 允许本会话 `blob:`）。
4. 记录元数据：`{ width, height, dpr: window.devicePixelRatio || 1 }`（或从文件名 `@2x/@3x` 推断 DPR）。

**渲染与显示宽度算法**：
1. **预留空间**：`<img width="..." height="..." style="aspect-ratio: W/H">`；存量无尺寸图片先用 `16/10` 占位，`onload` 后回填元数据并做滚动锚定补偿。
2. **逻辑显示宽**：`logicalW = props.width / (props.dpr || 1)`；初始显示宽 `W_show = min(tierWidth, logicalW * (props.zoom || 1))`（杜绝 HiDPI 小截图放大 2–3 倍）；提供缩放档位与 `body/outset/wide` 画幅切换、全屏 Lightbox。
3. **长截图分流**：若纵横比 `W/H < 0.55`（手机长截图），预览高度钳制为 `min(68dvh, 640px)`、`object-fit: cover; object-position: top`，底部渐隐并提供“展开全图 / 1:1 平移查看”。
4. **纸面融合与深色适配**：**废弃全局 `mix-blend-mode: multiply`**。浅色主题默认 `background: var(--card)`；深色主题（`charcoal / sepia-dark`）下给位图加 `#f8f7f4` 浅色纸衬底（`padding: 8px; border-radius: 6px`），防止透明底黑线学术配图在暗底上隐形。仅对用户显式开启“线稿融纸”的灰度图提供亮度转 Alpha 预处理。
5. **编辑模型**：媒体块点击图注直接编辑 `caption`，点击图片工具栏编辑 `alt`（无障碍描述），分离查看大图与进入文本编辑。

### 5.4 表格解析、列宽分配与数值对齐

1. **状态机切列与对齐**：用 §4.1 Tokenizer 跳过 `` `a|b` ``、`$|x|$`、`\|`，仅在散文态 `|` 处切列；统一补齐每行 `<td>` 数至最大列数；解析分隔行 `:--- / :---: / ---:` 作为显式列对齐（优先级最高）。
2. **严格数值列识别启发式**：
   - 候选值清洗：剥离首尾货币符号 `¥$€`、千分位 `,`、百分号 `%`、常见单位（`ms/s/kg/px/万/亿`），将 Unicode 减号 `−` 归一为 `-`，支持会计负数 `(120)`。
   - **排除假阳性**：含多个小数点（`1.2.3`）、连字符区间（`10-20`）、ISO 日期（`2024-01`）、前导零编号（`00123`，单个 `0` 与 `0.x` 除外）、版本前缀 `v2.0`、反引号代码的一律判为文本。
   - 判定条件：非空单元格数 `N_valid ≥ 3` 且 `N_numeric / N_valid ≥ 0.75` → 该列右对齐并开启 `tabular-nums`；纯数值列按最大小数位数在右侧补隐形 `0` 实现小数点对齐。
3. **两遍列宽分配**：
   - 每列计算 `minW_i = max(表头 4 个汉字宽, 最长不可断 token 宽)`，`prefW_i = min(40ch, P90 单元格内容宽)`；
   - 先分配 `ΣminW_i`，剩余宽度按 `(prefW_i - minW_i)` 加权分配，写入 `<colgroup>` 并设 `table-layout: fixed; overflow-wrap: anywhere`；
   - **移除全局首列 `white-space: nowrap`**（仅当首列 P90 长度 `≤16ch` 时设 `nowrap`）。
4. **移动端与可访问性**：容器 `scrollWidth > clientWidth` 时显示右侧渐隐阴影；超宽表在移动端冻结首列（`position: sticky; left: 0; background: var(--card)`），包装器加 `tabindex="0" role="region" aria-label="数据表格（可横向滚动）"`，表头加 `scope="col"`。

### 5.5 矢量图、白板与沙箱 HTML 画板可读性下限

1. **DAG 流程图（`dag-layout.js` / `math-diagram.js`）**：
   - **先破环再分层**：三色 DFS 识别回边并临时反转，再跑最长路径分层（修复有环图膨胀到 120 层缩成灰尘的 P0 缺陷）；
   - 节点 ID 正则放宽至 `[\p{L}\p{N}_-]+` 支持无引号中文 ID；用 Canvas `measureText` 实测字宽并按 ≤18 字素折行为 `<tspan>`；
   - 采用 2 次上下双向重心法（Barycenter）排序减少交叉；纵向 `TD` 图使用垂直切线贝塞尔；回边走右侧预留通道的正交折线；菱形判定框外接矩形放大为 `2×(textW+pad)`；仅对汇点（`outDegree===0`）施加朱砂强调。
2. **SVG 最小可读缩放（流程图与白板共用）**：
   - 当 `viewBox.width / containerWidth > 1.6` 时，**禁止继续整体缩小**（否则 360px 屏幕上字号跌破 3–5px）；自动切换为 **1:1 等比平移 + 双指捏合缩放视口**，保证渲染字号 `≥ 11px`；
   - 白板分离「浏览模式」（单指平移画布、双指缩放、页面可正常滚动）与「编辑模式」（点击“编辑节点”后才启用 `touch-action: none` 拖拽）；补齐触屏双击重命名；包围盒计算纳入所有箭头折点防止裁切。
3. **沙箱 HTML 画板（`canvas-html.js`）**：
   - 高度测量取 `Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)`，阈值改为 `<1px` 并用 `Math.ceil`（消除现有 `<2px` 死区逐字裁剪 bug）；检测 `100vh` 引起的连续单调增高 3 次后锁定并转为内部滚动；
   - 注入标准 `<meta name="viewport">`；桥接 `<style>` 放在 `<head>` 最前且不加 `!important`；
   - 主题切换时向存活画板发送 `postMessage({ type: 'pocket-theme', vars })` 无刷新更新配色；
   - 提供 `props.allowExternal` 显式开关放行白名单 CDN（jsDelivr/unpkg/cdnjs），否则提供本地轻量运行库，避免 Agent 生成的 ECharts/D3 画板被 CSP 拦截成裸 HTML；
   - 手机端默认覆盖“点击启用交互”透明罩，未激活时单指滑动穿透给正文滚动，消除“滚动牢笼”。

---

## 6. 模块 6：页边批注、References、中文 Diff 与检索

对应功能：划词/块级批注（桌面页边栏 + 手机底部 Sheet）、文末 References & Backlinks、Git Block Diff、Cmd+K 全局搜索与文库首页卡片。

### 6.1 基于纯文本映射的批注锚定与高亮（废弃 HTML 字符串 `.replace`）

**现有 P0 缺陷**（`block-renderers.js:31-39`）：`highlightInline` 对渲染后的 HTML 字符串执行 `html.replace(escaped, '<mark...>')`——批注 `"in"` 会匹配进 `class="inline-code"` 撕碎标签；跨加粗/公式的引文永远匹配失败；同块重复词句永远只高亮第一处。

**定稿算法**：
1. **双锚点模型**：持久化 W3C `TextQuoteSelector`（基于**剥离 Markdown 后的纯文本** `exact + prefix + suffix`）+ 源码 `TextPositionSelector`（`blockId + start + end`）。
2. **DOM 文本流高亮**：块挂载后，用 `TreeWalker(SHOW_TEXT)`（跳过 `.katex-html, .blk-toolbar, script/style`）拼接纯文本并记录每个字符对应的 `(TextNode, nodeOffset)`；用 `prefix/suffix` 上下文打分定位唯一命中区间；若多条批注重叠，用**扫描线算法**按起止偏移切成原子片段，每段记录 `data-cmt-ids` 输出扁平 `<mark>`。
3. **跨版本自愈重定位**：在前端实现纯函数 `resolveCommentAnchor(comment, blocks)`（不依赖云端 `comment.list` 传 `ref`）：先在原块原偏移附近做精确/空白归一化匹配，失败则在原偏移窗口内做编辑距离 `≤0.2` 的模糊匹配；原块删除时，综合前后缀相似度（0.5）+ 章节路径相似度（0.3）+ 块距离衰减（0.2）在全文打分重定位，置信度不足则温和降级为「历史锚点」。
4. **语义色分离**：作者 `==高亮==` 用暖琥珀底纹，批注锚点用极淡朱砂底纹 + 细虚线下划线（悬停加深），Diff 删除用删除线 + 左侧刻度，消除三者撞色。

### 6.2 Tufte 页边注几何布局：局部簇双向弹性松弛

**坐标系与轨道**：
- 取消 `.margin-rail` 的 `position: sticky; overflow-y: auto; max-height`，使其成为与 `.notes-workspace` 等高的相对定位轨道（卡片 `position: absolute; top: 0; transform: translate3d(0, var(--cmt-y), 0)`）；
- 统一使用容器查询 `@container (min-width: 1060px)` 原子切换三栏与页边栏显隐（消除 `1121–1180px` 断点真空）；`<1060px` 退化为段尾微角标 + 底部 Sheet。

**布局求解算法**：
1. **理想位置 $y_i^*$**：行内批注取引文 `Range.getClientRects()[0].top - railRect.top`（精确到被批注的那一行，而非段首）；块级批注取 `.blk-wrap` 顶边；文档级批注固定在 rail 顶部独立分组。
2. **排序与聚簇**：按 `(y_i*, created_at)` 升序排列；将同一行或同一块（`|y_i^* - y_j^*| < 28px`）的多条批注聚为一簇，默认仅展开首条/激活条，其余折叠为单行摘要。
3. **双向弹性松弛（避免多米诺雪崩）**：
   - 最小间距 $G = 12\text{px}$；先执行一次前向 pass：$y_i = \max(y_i^*, y_{i-1} + h_{i-1} + G)$；
   - 若卡片 $k$ 被下推超过阈值（如 `>48px`），在其所属局部簇内执行一次**向上回吸**：利用上方卡片与其理想位置之间的富余间隙向上分摊位移，直到间距触及 $G$；
   - 底部边界约束：若最后一张卡超出文档底部，执行一次反向 pass 向上分摊；仍超限则将末尾折叠为「还有 N 条批注」；
   - 长线程展开（高度增加 `>120px`）改为原位 Popover 展示，不推动文档流几何。
4. **批量读写与引导线**：`ResizeObserver` 仅记录尺寸变化，统一在下一帧 `requestAnimationFrame` 中读取锚点 `getBoundingClientRect` → 求解 → 仅对 `|Δy| > 0.5px` 的卡片写入 CSS 变量；仅当 `|y_i - y_i^*| > 24px` 且卡片处于 `:hover / :focus-within / .is-active` 时绘制正交两段引导线。

### 6.3 References 双层引用图与不撑行上标

1. **正向引用与反向链接**：前序遍历摘要与正文 Tokenizer 收集外链、`[@...]` 与 `pocket_ref`，按规范化主键（URL 去 `utm_*/fbclid`、排序 query、去尾斜杠；识别 DOI/arXiv）去重，按**首次出现顺序**编号 `[1..N]`；文末分「参考文献」与「被引用 / Backlinks」两区（Backlinks 依赖同步元数据中的 `outbound_refs`，确保未水合的 Stub 文档也参与统计）。
2. **不撑行上标引注**：正文首次及后续引用处注入 `<sup class="cite-ref">[n]</sup>`，样式固定为：
   ```css
   sup.cite-ref { line-height: 0; font-size: 0.72em; vertical-align: baseline; position: relative; top: -0.42em; padding-inline: 0.1em; }
   ```
   （`line-height: 0` + 相对位移不改变父行盒高度）。
3. **对齐与跳转**：文末列表用 `display: grid; grid-template-columns: max-content 1fr`，编号右对齐 `tabular-nums`，支持 `[10]`、`[100]` 不错位；所有跳转目标设 `scroll-margin-top: calc(68px + var(--safe-top))`。

### 6.4 三级中文语义 Diff（消除“红绿纸屑”）

现有云端 `notes_diff.py` 按单字切分中文，且 Python `SequenceMatcher` 默认 `autojunk=True`（忽略高频的“的、，”），前端 `diffBlockLists` 只输出整块增删改。**定稿三级算法**：
1. **分词规范化**：用 `Intl.Segmenter('zh-CN', { granularity: 'word' })` 切分中文，拉丁合并 `[A-Za-z0-9_\-'.]+`，全半角标点等价比较，纯空白变化弱化显示。在纯文本投影上做 **Myers O(ND) Diff**。
2. **三级粒度下钻**：
   - 默认展示**词级**增删；
   - 对 `replace` 片段，若长度 `≤12` 字且相似度 `>0.4`，下钻至**字符级**高亮精确改动；
   - 若整句相似度 `<0.3`，直接渲染「整句删除行 + 整句新增行」，拒绝字符交织成红绿纸屑。
3. **按块类型分发**：代码块走双栏行号 `+/-` 行级 Diff；公式块上下堆叠 Before/After KaTeX 渲染预览；白板/画板输出结构化变更摘要（`+2 节点 · ~1 文本`）+ 缩略图并排对比；仅改画幅/任务勾选时只显示属性徽章（`画幅：正文 → 破栏`），不重复倾倒整段文字；删除项按 LCS 文档顺序原位输出，不堆在列表末尾。

### 6.5 CJK 检索、命中直达与文库卡片摘要

1. **CJK 查询编译与打分**：
   - 英文/数字按空白切词（NFKD 去重音 + 全半角归一）；中文连续段同时生成**去空格短语**与 **bigram（二元字组）**，用 BM25 + 字段权重打分（标题短语 +100、标题分词 +30、标签/合集 +20、正文词频、置顶 +15），替代现有的 `split(/\s+/).every(includes)`（修复 `"机器 学习"` 搜不到 `"机器学习"`）。
   - 语料按 `(note_id, head_commit_id)` 缓存纯文本投影（含 `blk.content` 中的图表/白板文字），输入防抖 100ms，所有键盘事件首先守卫 `if (ev.isComposing || ev.keyCode === 229) return`。
2. **命中上下文与直达**：搜索结果展示以命中点为中心、按词/字素边界截取的上下文片段（`<mark>` 高亮），回车打开文档后自动滚动至首个命中块并提供 `1/N` 上下跳转。
3. **文库卡片摘要与标题**：
   - 摘要复用 Tokenizer 纯文本投影（剥离 `**`、`$...$`、反引号），跳过与 `note.title` 重复的 H1，取前 1–2 个正文段落至 ~140 字在句读处截断；**删除 `papers.js:74` 中吃掉段首数字/`x` 的字符类清洗正则**（普通段落绝不跑 `^[#>\-*+\s\d.[\]x]+` 清洗）。
   - 卡片标题 `-webkit-line-clamp: 2` + §3.3 中文词界 `balance`；标签区限单行（溢出 `+N`），保证网格卡片基线整齐；修复卡片标签 `t.name` 输出 `"undefined"` 的数据模型不一致 bug。

---

## 7. 模块 7：感知色彩双门禁求解器与分页/PDF 导出

对应功能：5 套纸墨主题 Token 生成与校验、4 套 PDF 模板导出、桌面与 Android 打印。

### 7.1 极性感知 OKLCH × WCAG/APCA 双门禁求解器

**实测现状**（基于 `notes-themes.css` 实际色值，按 WCAG 2.2 相对亮度与 APCA-W3 0.1.9 计算）：

| 主题 · 令牌对 | WCAG | APCA $L_c$ | 判定 |
| --- | --- | --- | --- |
| 亚麻纸 `vermilion` on `vermilion-wash`（合成 `#f0e3da`） | **4.48:1** | 61.9 | ❌ WCAG 未达 4.5 |
| 亚麻纸 `ink-3` on `subtle` `#ede7db` | 5.21:1 | 68.0 | ⚠️ 小字（11–12px）感知余量不足 |
| 炭纸 `ink-2 #b4ada0` on `paper #191816` / `subtle #2b2925` | 7.96 / 6.52:1 | **-57.1 / -54.6** | ❌ WCAG AAA 但 APCA 次级正文不达标 |
| 炭纸 `ink-3 #a69e91` on `paper` / `subtle` | 6.69 / 5.48:1 | **-49.1 / -46.6** | ❌ 11–12px 元信息字感知对比不足 |
| 炭纸 `vermilion #e86a4f` on `vermilion-wash` | 4.51:1 | **-39.5** | ❌ 文字陷进同色底纹，双低 |
| 炭纸 `pine #58a67e` on `pine-wash` | 4.76:1 | **-41.9** | ❌ 小字芯片/新增 Diff 难读 |
| 暖棕暗夜 `ink-2 / ink-3` on `subtle #312c27` | 6.48 / 5.37:1 | **-56.0 / -47.1** | ❌ 同炭纸问题 |
| 浅色占位符 `ink-3` × `opacity: 0.55` | **2.32:1** | 43.2 | ❌ 严重不达标 |

**定稿求解算法**：
1. **输入**：主题纸面基准色（`paper / card / subtle` 固定色相 $h$ 与低彩度 $C \le 0.02$，深色底明度提升至 $L \approx 0.22–0.25$ 缓解 OLED 低亮度拖影，或提供纯黑 `#000` 档位）、强调色色相（朱砂 $h\approx 32°$、松烟绿 $h\approx 158°$，**色相禁区 `[240°, 300°]`**）。
2. **底纹不透明化**：所有承载文字的 wash（如 `--vermilion-wash`、`--pine-wash`）用 `color-mix(in oklab, var(--accent) 8%, var(--paper))` 生成确定的不透明表面色，纳入对比度校验底面集合。
3. **二分求解明度 $L$（恒色相、色域内保最大彩度）**：对每个文字角色，在目标底面集合 $B = \{\text{paper}, \text{card}, \text{subtle}, \text{wash}\}$ 上二分搜索 $L$，每次将彩度 $C$ 二分收缩至 sRGB 色域内最大值，使得 $\forall bg \in B$ 同时满足：

| 角色 Token | 典型字号/字重 | WCAG 门禁 | APCA 对比度绝对值门禁 |
| --- | --- | --- | --- |
| `--ink`（正文主墨） | 15–18px / 400 | `≥ 10:1` | `≥ 80`（深色防光晕上限 `≤ 95`） |
| `--ink-2`（引用/摘要/次级正文） | 14–16px / 400 | `≥ 6.5:1` | `≥ 68` |
| `--ink-3`（图注/时间/元信息小字） | 11–13px / 400 | `≥ 5.5:1` | `≥ 60`（推荐 `65+`） |
| `--vermilion-ink` / `--pine-ink`（文字专用，与线条/微点分离） | 11–14px / 500 | `≥ 5.0:1` | `≥ 60` |
| 占位符 `::placeholder` | 15–16px / 400 | 禁用 `opacity` | 直接使用 `--ink-3` |

4. **求解器参考输出（深色主题已复验达标）**：

| 主题 · 令牌 | 原值 | 求解器输出（保持纸墨色温） | 复验最低 WCAG / APCA 绝对值 |
| --- | --- | --- | --- |
| 炭纸 `--ink-2` | `#b4ada0` | `#cac5bc` | 8.45:1 / 68.1 |
| 炭纸 `--ink-3` | `#a69e91` | `#bdb7ae` | 7.29:1 / 60.2 |
| 炭纸 `--pine-ink`（wash 降透明至 10%） | `#58a67e` | `#78c69c` | 7.64:1 / 60.3 |
| 炭纸 `--vermilion-ink`（wash 降透明至 10%） | `#e86a4f` | `#ff9a83`（文字专用；微点/边框仍用 `#e86a4f`） | 7.85:1 / 60.2 |
| 暖棕暗夜 `--ink-2` / `--ink-3` | `#bcb09f` / `#aba08f` | `#cec6b9` / `#c0b8ab` | ≥7.03:1 / ≥60.1 |

> 注：`--vermilion` 与 `--pine` 拆分为 `--*-ink`（文字）与 `--*-line`（圆点/进度条/边框），避免为了小字达标而把品牌朱砂微点也漂白成浅粉。

### 7.2 分页高度预算与 PDF 导出管线

**现有 P0 缺陷**：
- `notes-themes.css:316-326` 对所有 `.blk-code, .blk-table-wrap, .blk-math` 一刀切 `break-inside: avoid`，导致超过一页的代码/表格在 Chromium 打印中被推至新页后**超出页底直接截断**；
- `Editorial` 模板未重置 `--paper/--ink`，在暗夜主题下导出整页黑底 PDF；
- 沙箱 iframe 在打印中不会跨页展开，常打印为空白或只印首屏；
- **Android WebView 的 `window.print()` 是静默空操作**，且 `papers.css:1196` 在 `≤560px` 直接隐藏了 PDF 按钮。

**定稿分页与导出算法**：
1. **高度预算分页策略**：在打印前计算 A4 可用页高 $H_{\text{page}} \approx 257\text{mm}$（约 `972px` @96dpi）：
   - 块高 `< 0.85 × H_page` 的图片、公式、短引用、短代码卡：设 `break-inside: avoid`；
   - 块高 `≥ 0.85 × H_page` 的长代码、长表格、多行推导、长画板：**允许跨页**（移除 `avoid`），表格设 `thead { display: table-header-group } tr, li { break-inside: avoid }`；长代码按行包裹 `.code-line`，折行设 `padding-inline-start: 2ch; text-indent: -2ch` 悬挂缩进；
   - 标题全局设 `break-after: avoid`；散文设 `orphans: 3; widows: 3`。
2. **打印专用 DOM 构建**：
   - 克隆正文到独立的打印容器（重置 `.is-fullscreen`、所有突围宽度收敛为 `100%` 版心宽，`@page` 控制页边距：A4 上下 `22mm`、左右 `25mm` 恰好约 37 汉字/行）；
   - `await document.fonts.ready` 并对所有 `<img>` 执行 `await img.decode()`；
   - 向每个沙箱 iframe 请求静态快照（Canvas/serialize 为 PNG/SVG），打印期间用 `.print-snapshot` 替换 iframe；
   - 默认全部模板（`paper / editorial / clean`）强制映射为**白纸深墨打印令牌**；仅 `artboard` 模板提供“保留纸墨底色”显式开关；
   - 批注若开启导出，在文末生成《批注与审阅记录》附录，正文 `.quote-hl::after` 标注 `[批注 n]`；不导出批注时清除正文 `.quote-hl` 打印样式。
3. **两端输出通道**：
   - **桌面 Web**：Chrome 131+ 支持 `@page { @bottom-center { content: counter(page) " / " counter(pages); } }`（提示用户在打印对话框关闭浏览器默认“页眉和页脚”以防重复；`string-set` / `target-counter` / `float: footnote` 仍不支持，章节名用静态页眉）。
   - **Android**：恢复移动端 PDF 入口（移入 `⋯` 菜单），通过原生 Capacitor 插件调用 Android `PrintManager` + `PrintDocumentAdapter`，并按模板设置 `PrintAttributes.MediaSize.ISO_A4`（`artboard` 调 `.asLandscape()`）；或调用云端无头浏览器生成矢量 PDF 下发保存。

---

## 8. 浏览器 / Android WebView 特性探测与降级矩阵

所有现代排版特性必须**运行时实测探测**，不得仅依赖 UA 或 `CSS.supports()`（字体缺 OpenType 表时 `CSS.supports()` 仍返回 true）。

| 特性 | 支持基线 | 探测方式 | 不支持时的降级方案 |
| --- | --- | --- | --- |
| `text-autospace: normal` | Chrome/Edge 140+、Safari 18.4+、FF 145+ | 对比 `汉A` 整宽与 `汉`+`A` 分宽（差值 >0.03em） | §3.1 DOM `TreeWalker` 包裹 `.lat-run`（`padding-inline: 0.125em`） |
| `text-spacing-trim` | Chrome 123+（需字体含 `halt`/`chws`） | 探针测折行后行首 `（` 的 x 偏移是否收缩 | 保持全角字面；仅对跨标签引号内侧做 `.punct-tight` 补偿 |
| `text-wrap: pretty / balance` | Chrome 114/117+、Safari 17.5/18+ | `CSS.supports('text-wrap', 'balance')` | 忽略（原生贪心折行），中文标题保留 `Intl.Segmenter` 词界包裹 |
| `word-break: auto-phrase` | Chrome 119+ **仅 `ja/ko`** | 不对中文启用 | `Intl.Segmenter('zh-CN', { granularity: 'word' })` + `keep-all` |
| `Intl.Segmenter` | Chrome 87+、Safari 14.1+ | `typeof Intl.Segmenter === 'function'` | 内置轻量 CJK bigram + 拉丁正则分词器（供检索/Diff/断行兜底） |
| `hyphens: auto`（英文断词） | 按元素 `lang` 选词典；Android WebView 常缺词典 | 窄容器渲染 `typography` 检查是否断词 | 离屏打印引入 `hypher` + `en-us` 规则（gzip ~25KB），仅作用于 `lang="en"` 词组 |
| 容器查询 `cqi` / `@container` | Chrome 105+、Safari 16+ | `CSS.supports('container-type', 'inline-size')` | `ResizeObserver` 读取 `.note-stage.clientWidth` 写入 `--stage-w-px` |
| `1lh` / `field-sizing: content` | Chrome 109/123+、Safari 16.4/18.2+ | `CSS.supports('height', '1lh')` | `calc(1em * var(--note-leading))` / `scrollHeight` 自动撑高 |
| MathML Core | Chrome 109+（早期有伸缩符 bug） | 不作为主路径 | 统一使用 KaTeX HTML+SVG 输出 |
| `@page` margin boxes | 桌面 Chrome 131+ | 仅桌面打印使用；Android WebView 不支持 | Android 走原生 `PrintManager` 页眉页脚或云端生成 PDF |
| 系统 CJK 多字重 / 衬线 | 因 ROM 而异 | Canvas 墨迹对比探测（§1.2） | 中文开启 `font-synthesis-weight: weight`；衬线缺失时显式混排 |

---

## 9. Top 100 高价值问题 → 算法对策 → 验收标准对照矩阵

从约 700 条候选中按「破坏正确性 / 显著影响阅读舒适度 / 跨端一致性」筛选出的 Top 100（代码路径均相对仓库根目录，`notes/` 指 `apps/notes/src/`，`ds/` 指 `packages/design-system/`）。

### A. 字体路由与度量（Q01–Q14 · 对应模块 1）

| # | 级别 | 问题与复现场景（来源） | 算法定稿 | 验收标准 |
| --- | --- | --- | --- | --- |
| Q01 | P0 | 中文弯引号 `“中文”` 被渲染成西文窄引号（`ds/fonts.css:9,75` `U+2000-206F`） | §1.1 收窄 Plex `unicode-range` + CJK 标点路由层 | macOS/Android 下 `“中文”` 引号字面与汉字框对齐，不紧贴文字 |
| Q02 | P0 | 中文 `……` 沉在基线、`——` 中间断裂偏心（同上 + Iowan 前置） | §1.1 标点路由 + `kinsoku-pair` | `……` 居中连续，`——` 无断开且不在两字间断行 |
| Q03 | P0 | `Noto Serif CJK SC` 在 `Georgia` 前吞掉整段英文（`ds/notes-themes.css:22`） | §1.1 CJK `@font-face` 限定 `unicode-range` | 装有思源宋体的设备上英文仍由 Georgia/Iowan 渲染 |
| Q04 | P0 | Android `serif` 将中文回退为黑体，出现“英宋中黑” | §1.2 Canvas 衬线探测 + `data-cjk-serif` | 无中文衬线的 ROM 自动切换混排策略，不声称宋体 |
| Q05 | P0 | 全局 `font-synthesis-weight: none` 使单字重 ROM 中文粗体消失（`ds/notes-themes.css:111`） | §1.2 墨迹探测，中文按需开启合成加粗 | 中文标题 `600` 与正文 `400` 在 ColorOS 上肉眼可辨粗细 |
| Q06 | P1 | 标题 `600` 内 `<strong>`（700）无字重可用 | §1.2 标题内 `strong` 允许 `synthesis-weight` | H1/H2 内 `**强调**` 视觉权重高于普通标题字 |
| Q07 | P1 | `<em>` 使复杂汉字倾斜切角粘连（`notes/domain/blocks.js:96`） | `:lang(zh) em` 用 `text-emphasis` 或下划线，拉丁保留斜体 | `*中文强调*` 不倾斜发虚，`*English*` 正常斜体 |
| Q08 | P1 | `font-display: swap` 导致首帧折行与光标列跳动（`ds/fonts.css:6`） | §1.2 改 `block` + preload + `loadingdone` 重算 | 冷启动首屏至字体就绪无折行跳变（CLS 增量 ≈0） |
| Q09 | P1 | `letter-spacing != normal` 关闭 Blink CJK 标点压缩 | §1.3 中文正文/标题强制 `letter-spacing: normal` | 中文标题无负字距，行首标点压缩生效 |
| Q10 | P1 | 大量 `font:` 简写未带行高导致 Android CJK 行盒膨胀（`notes/styles/papers.css:96,402`） | §1.3 全部改为 `font: w s/lh family` | 按钮/标签/元信息行盒高度与设计 token 一致 |
| Q11 | P1 | 16.5px 在分数 DPR 下多横汉字灰阶不均 | §1.3 移动端整数像素对齐 | ColorOS 1.5K 屏 `算`、`書` 横画清晰均匀 |
| Q12 | P1 | IBM Plex Mono `0.6em` 与汉字 `1.0em` 导致代码中文注释对齐错位 | §1.3 `tab-size: 4`，对齐网格按 `5ch = 3ic` | 含中文注释的代码块缩进整齐、无光标错位 |
| Q13 | P1 | `† ‡` 分处 latin 与 latin-ext 子集、希腊字母随机回退（`ds/fonts.css`） | §1.3 合并 latin 子集 + 补常用希腊字母或明确数学回退 | `α β π` 与 `† ‡` 基线一致、不触发双字体混搭 |
| Q14 | P2 | 浅色主题强制 `antialiased` 使宋体细横消失（`notes/styles/notes.css:13`） | §1.3 仅深色主题开启灰阶抗锯齿 | 浅色宋体在非 Retina 屏笔画完整 |

### B. 测度、层级与垂直节奏（Q15–Q26 · 对应模块 2）

| # | 级别 | 问题与复现场景（来源） | 算法定稿 | 验收标准 |
| --- | --- | --- | --- | --- |
| Q15 | P0 | `--note-measure: 64ch` 随字体漂移，衬线下仅 ~32 汉字宽（`ds/notes-themes.css:23,115`） | §2.1 平滑脚本比例模型（`34–38em`） | 纯中 34–38 字/行、纯英 68–76 字符/行，切字体行长不跳 |
| Q16 | P0 | 初稿调和平均公式在纯中/纯英退化为 `0` | §2.1 拉普拉斯平滑 $k=80$ 线性加权 | 输入 0 汉字、1 汉字、全英文时 $W$ 均落在 `[34em, 38em]` |
| Q17 | P1 | 打字时实时重算比例会导致左右边界抖动 | §2.1 仅打开文档/切预设时重算 + 滞回 | 连续输入 100 字中英文，正文左右边界位移为 0px |
| Q18 | P1 | `clamp(620px, 54vw, 780px)` 用 `vw`，展开双侧栏时撑破舞台（`ds/notes-themes.css:144`） | §2.1 `.note-stage` 容器查询 `cqi` | 1280px 展开双侧栏时正文无横向溢出 |
| Q19 | P1 | `wide: 980px` 达 59 汉字/行，超出舒适区（`ds/notes-themes.css:146`） | §2.1 硬钳制 `[28em, 44em]` | 任意预设+宽幅下每行汉字数 ≤44 |
| Q20 | P1 | 360dp 下 Callout 双侧 padding 吞噬测度，仅剩 17.5 字/行（`notes/styles/notes.css:444`） | ≤480px Callout 水平 padding 降至 `12px`、Quote 右侧归零 | 360dp 下 Callout 内每行 ≥19 汉字 |
| Q21 | P0 | `.blk-wrap` 与 `.blk-h1` 双 margin 依赖脆弱折叠，加 containment 即翻倍（`notes/styles/notes.css:310,329`） | §2.3 子元素 `margin: 0`，间距统一由 `.blk-wrap` 派发 | 开关 `content-visibility` 或编辑态，标题前后间距不翻倍 |
| Q22 | P1 | 纯 1.25 比例尺使 H3 过响、H1 与文档大标题等大（Q21 评审遗留） | §2.2 学术压缩比例尺 `1.70/1.375/1.125em` | H1>H2>H3>正文层级一眼可辨且 H3 不抢戏 |
| Q23 | P1 | 标题上下间距接近，归属模糊 | §2.2 `gap_before ≥ 2.2 × gap_after` | 任意标题前距 ≥2.2× 后距 |
| Q24 | P1 | 多行标题使后续段落基线偏离节奏 0.2U | §2.2 标题行高量化为 `1.5U/2U/2.5U` | 两行 H2 后正文基线仍对齐 `U` 网格 |
| Q25 | P0 | 空段硬编码 `min-height: 1.8em` 在 Compact 下点击跳动（`notes/styles/papers.css:216`） | §2.3 改用 `1lh` | 三档预设下点击空段首行，下方块位移 `<1px` |
| Q26 | P1 | 中文大标题 `line-height: 1.28` 两行粘连（`notes/styles/notes.css:231`） | §2.2 中文标题行高 `1.38–1.42` | 两行宋体大标题上下字面不接触 |

### C. 中西文混排与断行（Q27–Q40 · 对应模块 3）

| # | 级别 | 问题与复现场景（来源） | 算法定稿 | 验收标准 |
| --- | --- | --- | --- | --- |
| Q27 | P1 | 中西文/中数间无自动间距（`的Transformer模型`） | §3.1 `text-autospace: normal` + 实测探针 | 支持的内核下 `汉A` 比 `汉`+`A` 宽 `0.08–0.25em` |
| Q28 | P0 | 国产旧 WebView（<140）不支持 `text-autospace` | §3.1 第二层 DOM `TreeWalker` `.lat-run` 降级 | 禁用 `text-autospace` 时仍有均匀间距，且源码零改动 |
| Q29 | P1 | `使用 `useState` 时` 中芯片 padding 与 autospace 叠加成巨缝 | §3.1 芯片/代码/公式设 `no-autospace` | 行内代码两侧净间距 ≤6px |
| Q30 | P0 | 在 `renderInlineMarkdown` 注入 span 会截断批注高亮（`notes/ui/block-renderers.js:31`） | §3.1 降级仅在高亮后的最终 DOM 文本节点运行 | 跨越中英边界的批注引文 100% 正常高亮 |
| Q31 | P1 | `“**重点**”` 跨 shaping run 导致引号内侧留出 0.5em 大缝 | §3.2 内侧标点并入标签或 `.punct-tight` | `“**重点**”` 引号内侧空白 ≤0.25em |
| Q32 | P1 | `这是<strong>，加粗</strong>` 跨标签边界导致 `，` 落行首 | §3.2 中文标点移出格式标签边界 | 任意宽度下 `，` `。` 均不出现在行首 |
| Q33 | P0 | 全局 `overflow-wrap: anywhere` 把普通英文单词随意切碎（`notes/styles/papers.css:43`） | §3.3 定宽散文改 `break-word` | `readability` 等普通英文词不在字母间断开 |
| Q34 | P0 | 全局改 `break-word` 会撑破 flex/grid 卡片（`min-content` 不收缩） | §3.3 flex/grid 子项保留 `anywhere + min-width: 0` | 批注卡/待办行塞入 80 字符无空格串不撑破容器 |
| Q35 | P1 | 中文标题 `中华人 / 民共和国` 切词，且 `auto-phrase` 不支持中文 | §3.3 `Intl.Segmenter` 词界包裹 + `keep-all` + `balance` | 多行中文标题优先在词边界折行且两行长度均衡 |
| Q36 | P0 | `.paper-card-title` 是 `display: flex`，`text-wrap: balance` 失效（`notes/styles/papers.css:786`） | §3.3 改为块级容器，红点用 `::before` | 两行卡片标题左右边缘均衡、无孤字短行 |
| Q37 | P0 | 点击代码块/H1/引用块时宽度、字号、缩进突变导致全文跳行（`notes/styles/papers.css:238-276`） | §3.4 读写态共享 `.blk-wrap` 盒模型与排版 token | 逐块点击聚焦/失焦，块首行文本折行位置 100% 不变 |
| Q38 | P1 | 长 URL/驼峰标识符被整体推下留半行空白再硬切 | §3.3 在 `/ _ - .` 与驼峰处注入 `<wbr>` | 长 URL 优先在 `/` 或 `.` 后折行 |
| Q39 | P1 | PDF 粘贴残留 `U+00AD` 软连字符与中文跨行断句 | §3.3 粘贴清洗不可见字符并拼接断词 | 粘贴 PDF 段落后无随机 `typo-\ngraphy` |
| Q40 | P1 | `lang="zh-CN"` 下 `hyphens: auto` 不断英文，两端对齐出大洞 | §3.5 打印时拉丁词组包 `lang="en"`，禁用 `inter-ideograph` | 打印两端对齐时无超 1em 词间大洞、汉字不被拉散 |

### D. Tokenizer、公式与代码（Q41–Q56 · 对应模块 4）

| # | 级别 | 问题与复现场景（来源） | 算法定稿 | 验收标准 |
| --- | --- | --- | --- | --- |
| Q41 | P0 | `[含 $x$ 的链接](url)` 在 DOM 残留 `\u0000S0\u0000`（`notes/domain/blocks.js:67-107`） | §4.1 单遍状态机 Tokenizer | 嵌套链接+公式+代码渲染无任何控制字符 |
| Q42 | P0 | `单价$100、$200`、`$100-$200`、`\$100` 被吞成公式（`notes/domain/blocks.js:48,79`） | §4.1 Pandoc + CJK 边界 + 反斜杠奇偶 | 上述金额用例全部原样输出为文本 |
| Q43 | P0 | 表格内 `$f(x)=\|x\|$` 被 `.split('\|')` 切碎（`notes/ui/block-renderers.js:93`） | §4.1 Tokenizer 感知切列 | 含绝对值公式与 `` `a\|b` `` 的表格列数正确 |
| Q44 | P1 | 在 `$a / b$` 或 `` `@user` `` 中误弹 `/`、`@` 菜单 | §4.1 光标处于 code/math token 时禁用唤起 | 公式与代码内输入 `/`、`@` 不弹菜单 |
| Q45 | P0 | 直接 `import 'katex.min.css'` 会打包 60 个字体（>1.3MB） | §4.2 自维护仅 WOFF2 的 12 字族裁剪 CSS | `dist/` 无 `.woff/.ttf`，数学字体总计 ≤200KB |
| Q46 | P0 | 对 KaTeX 做字形级子集化会导致 TFM 度量错位 | §4.2 只按字族裁剪，完整保留 Size1–4/AMS | `\left(\frac{a}{b}\right)`、`\mathbb{R}`、`\sum` 无错位缺字 |
| Q47 | P0 | `$x_{最大值}$` 裸中文度量全为 0，下标重叠（KaTeX `fontMetrics.js`） | §4.2 归一化时自动将裸中文包为 `\text{...}`（避免 `__setFontMetrics` 整表覆盖） | 裸中文下标、`\text{中文}` 不重叠，`\left(` 正常伸缩 |
| Q48 | P1 | `\text{中文}` 在 Paper 预设下回退为黑体夹宋体 | §4.2 `.katex .textrm` 接入 `var(--note-body-font)` | 公式内中文与正文字体族一致 |
| Q49 | P1 | 中文输入法在公式中输入 `（）＝＋，` 导致报错或无间距 | §4.2 数学模式全角算符预归一化 | `$f（x）＝1，x＞0$` 正常排版为 $f(x)=1, x>0$ |
| Q50 | P1 | 懒加载 KaTeX 时 MathML+未定位 HTML 双重闪现 | §4.2 JS+CSS+核心字体 Promise 全就绪再替换 | 慢速模拟下公式只渲染一次，无重影跳动 |
| Q51 | P1 | 复制含 KaTeX 段落会双倍粘贴公式 | §4.2 拦截 `copy` 输出 `$rawTeX$` | 复制 `$E=mc^2$` 粘贴得到干净的 `$E=mc^2$` |
| Q52 | P0 | `.inline-math { line-height: 1 }` 无法阻止分式撑爆单行（`notes/styles/notes.css:462`） | §4.3 光学缩放 + `.has-tall-math` 整段行距归一化 | 含 `$\frac{a}{b}$` 的段落各行间距均匀，无单行凸起 |
| Q53 | P0 | 超宽居中公式在 `overflow-x: auto` 中左端永远无法滚到（`notes/styles/notes.css:447`） | §4.4 `max-content` 三列对称轨道 | 360px 下宽公式左右两端均可滑到，且右侧 `(N)` 不压字 |
| Q54 | P1 | 代码块按 `Tab` 缩进后未触发保存，点别处即丢失（`notes/ui/shell-events.js`） | `Tab` 修改后调用 `onInput`，支持 `Shift+Tab` | 代码块按 Tab 缩进后立即失焦刷新，缩进保留 |
| Q55 | P1 | 点击段落中间的公式，光标总是跳到段尾（`notes/main.js`） | §4.1 `data-src-start/end` + `caretRangeFromPoint` | 点击公式左半/右半，光标落在对应源码边界 |
| Q56 | P1 | 软折行段落首行按 `ArrowDown` 直接跳出块（`notes/ui/editor-controller.js`） | 比较 caret `getClientRects` 视觉行 | 3 行软折行段落内按 ↓ 依次落在第 2、3 视觉行 |

### E. 破栏网格、自动编号、图像表格与画板（Q57–Q72 · 对应模块 5）

| # | 级别 | 问题与复现场景（来源） | 算法定稿 | 验收标准 |
| --- | --- | --- | --- | --- |
| Q57 | P0 | 宽栏预设 `980px` 下 `outset (860px)` 比正文还窄（`notes/styles/notes.css:212`） | §5.1 显式多轨网格，破栏为正文轨的相对增量 | 任意预设下恒满足 `body < outset < wide ≤ stage` |
| Q58 | P0 | `blockSig` 漏掉 `blk.width` / `caption`，切画幅 DOM 不更新（`notes/domain/blocks.js:244`） | 补齐签名或画幅走 `dataset.width` 直改 | 点击“画幅”立即切换宽度，无需刷新 |
| Q59 | P0 | 全屏/切源码触发 `root.innerHTML` 重建，iframe/画布状态全丢（`notes/main.js`） | §5.1 `<dialog>` + 节点移动；浮层独立挂载 | 进入/退出全屏后 iframe 内滑块与 Canvas 状态保留 |
| Q60 | P0 | 渲染期拼接 `Fig. N` 导致插一张图重建全部下游 DOM | §5.2 `computeNumberingPlan` + `.blk-wrap` CSS 变量 | 文首插图后，下游图片/画板 DOM 节点零替换，编号自动 +1 |
| Q61 | P1 | 进入图注编辑态 `<figure>` 卸载导致编号闪烁，且残留 `Fig. · Fig. 3` | §5.2 计数挂 `.blk-wrap` + 清理硬编码前缀 | 编辑图注时编号稳定，无重复前缀 |
| Q62 | P0 | @3x 手机小截图被放大到整栏（未除 DPR） | §5.3 摄入记录 `dpr`，按 `logicalW = W/dpr` 显示 | 360dp @3x 截图初始显示宽约 360px（不放大模糊） |
| Q63 | P0 | 手机竖拍 JPEG EXIF 旋转与 `aspect-ratio` 方向颠倒 | §5.3 `createImageBitmap` 按 `from-image` 归一化落盘 | 竖拍照片预留框与实绘方向一致，CLS=0 |
| Q64 | P1 | 4MB base64 内联在 `props` 中使每次按键 `JSON.stringify` 卡顿 | §5.3 二进制移入 IndexedDB/资产哈希 | 插入 5 张图后连续打字无序列化掉帧 |
| Q65 | P0 | 透明底黑线配图在炭纸主题下完全隐形 | §5.3 深色主题默认加浅色纸衬底 | 炭纸/暖棕暗夜下透明 PNG 架构图清晰可读 |
| Q66 | P1 | 表格 `1.2.3`、`2024-01`、`00123` 被误判为数值右对齐 | §5.4 严格数值文法排除版本/日期/前导零 ID | 版本号与日期列左对齐，金额/百分比列右对齐等宽 |
| Q67 | P0 | 表格首列全局 `nowrap` 把其余中文列压成单字竖条（Q40 评审遗留） | §5.4 两遍列宽分配，仅短首列 `nowrap` | 长中文首列正常折行，其余列 ≥4 字宽 |
| Q68 | P0 | 有向环流程图使 `dag-layout.js` 膨胀到 120 层缩成灰尘（`notes/domain/dag-layout.js`） | §5.5 三色 DFS 破环 + 重心法排序 | `A->B->C->B` 正常分层渲染，回边不穿节点 |
| Q69 | P0 | 中文节点 ID `开始 --> 结束` 解析失败退化为纯文本（`notes/domain/math-diagram.js:12`） | §5.5 ID 正则支持 `\p{L}\p{N}` | 无引号中文节点正常建图，标签不溢出盒子 |
| Q70 | P0 | 宽流程图/白板在 360px 手机上缩成 2.4–5.4px 微字 | §5.5 `viewBox/container > 1.6` 时切 1:1 平移缩放 | 手机端 SVG 文字渲染字号始终 ≥11px |
| Q71 | P0 | 切换主题后已打开的 HTML 画板仍停留在旧亮色（`notes/ui/canvas-html.js`） | §5.5 `postMessage({type:'pocket-theme'})` 推送变量 | 切暗夜主题，所有非隔离画板 100ms 内同步变色不重载 |
| Q72 | P1 | `canvas-html.js` 的 `<2px` 高度死区导致打字后底部被逐像素裁切 | §5.5 阈值 `<1px` + `Math.ceil` + `100vh` 循环保护 | 画板内连续输入 30 行文字无底部裁切、无无限增高 |

### F. 页边批注、References、Diff 与检索（Q73–Q88 · 对应模块 6）

| # | 级别 | 问题与复现场景（来源） | 算法定稿 | 验收标准 |
| --- | --- | --- | --- | --- |
| Q73 | P0 | 批注 `"in"` 通过 HTML `.replace` 插进 `class="inline-code"` 撕碎 DOM（`notes/ui/block-renderers.js:36`） | §6.1 `TreeWalker` 纯文本流锚定 | 对 `"in"`、`"href"` 等子串批注，HTML 结构完整无注入 |
| Q74 | P0 | 跨加粗/公式的引文批注永远无法高亮，同块重复词只高亮首处 | §6.1 纯文本↔源码双向映射 + `prefix/suffix` 打分 | `**核心**观点` 整句高亮，第 3 次出现的词精准定位 |
| Q75 | P0 | `.blk-wrap` 有 `position: relative` 使 `offsetTop` 归零，`.margin-rail` sticky 独立滚动 | §6.2 `getBoundingClientRect` 统一坐标系 + 非 sticky 全高轨道 | 批注卡随正文同步滚动，锚点误差 <4px |
| Q76 | P1 | 10 行段落的第 8 行被批注，卡片却浮在第 1 行旁 | §6.2 锚点取引文 `Range.getClientRects()[0]` | 行内批注卡顶边与被批注行垂直对齐（未碰撞时） |
| Q77 | P1 | 展开一条长批注导致下方 20 张批注卡雪崩式下移 | §6.2 局部簇双向弹性松弛 + 同簇折叠 + Popover | 展开长线程时，远隔 >2 屏的批注卡位移为 0 |
| Q78 | P0 | 回复/解决批注后页边栏不刷新（签名只看 `comments.length`） | 签名纳入 `status/replies.length/updated_at` | 回复与 Resolve 立即反映在页边栏与角标上 |
| Q79 | P0 | 1121–1180px 视口下页边栏掉到整篇文档下方 | §6.2 容器查询 `1060px` 原子切换 | 1120–1180px 连续拖宽窗口无网格错乱 |
| Q80 | P1 | 文末 References 无正文 `[n]` 对应、无外链与 Backlinks、重复引用未去重 | §6.3 双层引用图 + URL/DOI 规范化去重 | 正文 `[1]` 与文末条目双向跳转，同 URL 仅出现一次 |
| Q81 | P1 | `<sup>[1]</sup>` 使用默认 `vertical-align: super` 撑高行盒 | §6.3 `line-height: 0; position: relative; top: -0.42em` | 含引注行与相邻纯文本行行距完全一致 |
| Q82 | P0 | 中文逐字 Diff 产生满屏“红绿纸屑”，且 `autojunk` 忽略“的、，” | §6.4 词级 Myers → 短替换字符下钻 → 低相似整句替换 | 重写一句 30 字中文，Diff 以词块清晰呈现不碎裂 |
| Q83 | P1 | 修改白板/画板后 Diff 显示两条空白，删除项全堆在末尾 | §6.4 按 `kind` 分发 Diff + LCS 原位输出 | 画板变更有摘要，删第 2 段显示在第 2 段位置 |
| Q84 | P0 | 中文搜索 `"机器 学习"` 搜不到 `"机器学习"`（`notes/domain/blocks.js:214`） | §6.5 中文短语 + bigram + BM25 | 带空格与不带空格中文查询均可召回目标段落 |
| Q85 | P0 | Cmd+K 打拼音按 Enter 选词直接误打开文档（缺 `isComposing` 守卫） | §6.5 所有搜索/标题快捷键守卫 `isComposing` | IME 组合态按 Enter/Esc 仅上屏/取消候选，不触发跳转 |
| Q86 | P1 | 搜索只显示文档摘要，打开后停在页首找不到命中处 | §6.5 命中上下文片段 + 打开直达首个命中块 | 点击搜索结果直接定位并高亮正文命中词 |
| Q87 | P0 | 文库摘要正则吃掉段首数字与 `x`（`2026 年` → `年`）（`notes/domain/papers.js:74`） | §6.5 结构化纯文本投影，按 `blk.kind` 清洗 | `2026 年研究…`、`x 轴表示…` 摘要完整保留 |
| Q88 | P0 | 文库卡片标签 `t.name` 渲染为 `"undefined"`，点击筛选为空（`notes/ui/papers-home.js:54`） | §6.5 统一字符串标签模型 | 卡片标签显示真实名称，点击正确过滤 |

### G. 色彩、PDF 导出与移动端人机工学（Q89–Q100 · 对应模块 7 与前置契约）

| # | 级别 | 问题与复现场景（来源） | 算法定稿 | 验收标准 |
| --- | --- | --- | --- | --- |
| Q89 | P0 | 炭纸 `ink-2/ink-3` WCAG 过 AAA 但 APCA 仅 -47~-57，小字发虚 | §7.1 双门禁求解器，提明度至 `#cac5bc` / `#bdb7ae` | 5 套主题全部文字角色同时满足 §7.1 WCAG + APCA 表 |
| Q90 | P0 | 亚麻纸朱砂字叠朱砂底纹 WCAG 4.48:1；炭纸叠底纹 APCA -39.5 | §7.1 拆分 `--*-ink` / `--*-line`，wash 用不透明低彩度合成 | 强调文字在其底纹上 WCAG ≥5.0 且 APCA 绝对值 ≥60 |
| Q91 | P1 | 占位符 `opacity: 0.55` 对比度仅 2.32:1（`notes/styles/papers.css:171,258`） | §7.1 禁用透明度，直接使用 `--ink-3` | 空标题/空段/输入框占位符 WCAG ≥5.5:1 |
| Q92 | P0 | 超一页的代码块/表格被 `break-inside: avoid` 截断（`ds/notes-themes.css:324`） | §7.2 高度预算 `<0.85 H_page` 才 avoid，表格重复表头 | 120 行代码与 60 行表格导出 PDF 完整跨页无裁切 |
| Q93 | P0 | 暗夜主题导出 Editorial PDF 为整页黑底；iframe 打印空白 | §7.2 打印强制浅色令牌 + iframe 静态快照替换 | 任意主题导出的 PDF 均为可读纸面且画板可见 |
| Q94 | P0 | Android WebView `window.print()` 静默无效，且 ≤560px 隐藏 PDF 按钮（`notes/styles/papers.css:1196`） | §7.2 移动端入口移入 `⋯`，原生 `PrintManager` 桥接 | Android 真机可导出/保存纵向与横向 A4 PDF |
| Q95 | P0 | A 块输入后 700ms 内点 B 块，A 的修改未入队未提交直接丢失（`notes/ui/editor-controller.js:179`） | 前置契约 B01：`focusout` 按源块 ID 提交 | 快速 A→B 点击后杀进程重开，A 的修改不丢失 |
| Q96 | P0 | `reconcileBlockRows` 在无变化时仍对每行执行 `insertBefore`（`notes/ui/reconcile-blocks.js:73`） | 前置契约 B02：修正游标比较，零变化零 DOM 移动 | `MutationObserver` 监测空操作重绘，`childList` 变更为 0 |
| Q97 | P1 | 跨块按方向键无条件写库，30 次按键冲掉全部 30 条本地版本 | 前置契约 B04：仅内容真实变化才 `updateBlock` | 纯光标移动 100 次，commit 数与网络请求数为 0 |
| Q98 | P0 | Android 15/16 边到边下 `adjustResize` 不缩视口，底抽屉/`/` 菜单被键盘遮挡 | 前置契约 B05：`--app-height` / `visualViewport` 消费 `--safe-keyboard` | ColorOS 17 弹起输入法时输入框与 `/` 菜单完整可见 |
| Q99 | P1 | ≤480px 媒体查询把触控热区压回 26px；`setSupportZoom(false)` 禁双指缩放 | 前置契约 B05：粗指针热区规则后置（≥44px），开启原生缩放 | 手机端所有图标热区 ≥44px 且不重叠，页面可双指放大 |
| Q100 | P1 | 切换主题/字号/预设后阅读位置跳走（`scrollY` 未锚定） | 前置契约 B06：记录视口顶部块 ID + 块内比例，重排后恢复 | 长文中途切换 `Paper ↔ Compact`，正在读的段落保持在视口原处 |

---

## 10. 前置阻断项（工程依赖契约）与分期实施路线

### 10.1 前置阻断项（P0 阶段必须先修，否则上层排版算法无法稳定工作）

- **B01 · 编辑提交竞态丢字**（对应 Q95）：`flushTextarea` 的 `setTimeout(0)` 与 700ms 防抖均依赖 `store.ui.editingBlockId === bid`，切换焦点后双双中止。提交必须绑定发起编辑的 `data-edit-block`，并在 `visibilitychange === 'hidden'` / `pagehide` 时同步落盘。
- **B02 · 协调器与缓存签名完整性**（对应 Q58/Q60/Q78/Q96）：修复 `reconcile-blocks.js:73` 游标先前进导致全量 `insertBefore` 的问题；`blockSig` 补齐 `width/caption`；页边栏签名补齐批注状态与回复数；移除高频 `:has()` 祖先选择器改为显式 `data-*` 属性。
- **B03 · 中文 IME 组合态保护窗口**（对应 Q85）：从 `compositionstart` 到 `compositionend` 期间锁定当前输入控件的 DOM 与值，暂停防抖保存回写、远端水合覆盖与全局 Enter/Esc 快捷键。
- **B04 · 视觉行方向键与空操作零写库**（对应 Q56/Q97）：用 caret 客户端矩形判断视觉首末行并记忆目标 `goalX`；所有 `updateBlock` 调用前做相等性短路。
- **B05 · Android 键盘、安全区与触控热区**（对应 Q94/Q98/Q99）：统一通过原生 `WindowInsetsAnimationCompat` 或 `visualViewport` 注入 `--safe-keyboard` 与 `--app-height`；横屏手机（`max-height: 500px` 且粗指针）强制单栏；开启 WebView 双指缩放。
- **B06 · 阅读位置锚定**（对应 Q100）：主题、字号、测度、侧栏折叠引起的重排前后，按「视口顶部块 ID + 块内相对偏移比例」恢复滚动位置。

### 10.2 分期实施路线

| 阶段 | 目标 | 范围（对应模块/矩阵） | 完成门禁 |
| --- | --- | --- | --- |
| **P0 · 正确性与零跳动地基** | 修完阻断项，统一读写态盒模型 | B01–B06、模块 1（标点路由/字体探测）、§3.4 读写一致契约；Q01–Q06, Q21, Q25, Q33–Q37, Q41–Q43, Q54–Q56, Q58–Q59, Q73–Q74, Q78, Q85–Q88, Q95–Q99 | 新增单测通过；读写切换逐块折行零跳变；IME 组合态零打断 |
| **P1 · 核心阅读排版算法** | 中英混排、公式、网格、图像与页边注全面达标 | 模块 2（平滑测度/垂直节奏）、模块 3（autospace/词界断行）、模块 4（裁剪 KaTeX + CJK 补丁 + 段落节奏）、模块 5（多轨网格/派生编号/图像逻辑尺寸/表格/DAG 破环）、§6.2 页边注布局 | 测度/Tokenizer/编号/锚点性质测试通过；数学字体 ≤200KB；APK ≤5MB |
| **P2 · 感知色彩、语义 Diff/检索与出版导出** | 双门禁色彩、三级中文 Diff、CJK BM25、可靠 PDF | 模块 7（OKLCH×WCAG/APCA 求解器、高度预算分页、Android 打印桥）、§6.3–§6.5（References、三级 Diff、检索直达） | 5 主题 × 全表面对比度双门禁脚本通过；长代码/长表/画板 PDF 完整无裁切 |

### 10.3 每次落地后的标准验证命令

```sh
npm run style:report
npm test
npm run check
npm run style:diff
npm run build
# Android 发版前：bash scripts/build-android-apk.sh <version>（校验 ≤5MB 与无 .woff/.ttf）
```

