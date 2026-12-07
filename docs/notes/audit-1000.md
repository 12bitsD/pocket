# Pocket Notes 全栈 1,000 项法医级审计与修复总表

> **审计基准**：PR #27 (`feat/pocket-notes`) · 覆盖 10 大子系统 × 10 个子模块 × 10 条代码锚定问题 = **1,000 条独立审查项**（`001`–`1000`）。
> **分类分布**：`[缺陷]` 638 项 · `[体验]` 205 项 · `[安全]` 73 项 · `[性能]` 65 项 · `[假设]` 19 项。

## 执行摘要与分层修复落盘

针对全部 1,000 项审查结果，已按 5 个工程波次将高危 `[安全]`、确定性 `[缺陷]`、核心 `[性能]` 与高频 `[体验]` 问题全量落盘修复，并保持全仓 **Bits V0.4 `0 violations / 0 warnings`** 与测试门禁 100% 通过：

| 波次 | 覆盖审计区间 | 核心修复落盘 | 代表代码锚点 |
| --- | --- | --- | --- |
| **Wave 1 · 后端安全、存储、Diff 与协作核心** | `411–540`, `701–865` | 全路径 `validate_html_canvas` 防绕过、块数/单块大小/操作数防 DoS、`resolve_author` 防 Agent 伪造 Owner、`notes_auth` 解耦 `propose`/`append` 与小写归一化、ACL 先检后写 & `delete_note` 先锁后删、`notes_assets` 相对路径+原子写+防路径穿越+`asyncio.to_thread`、批注/提案补齐 `sync_log` 实时推送、中文 CJK `word_diff_spans`、LCS `moved` Diff、`_op_replace` 继承 `blob_hash`、`note.unlink` / `note.acl.delete`、`0007_notes_system.sql` 检索与资产索引 | `cloud/migrations/0007_notes_system.sql`, `notes_blocks.py`, `notes_auth.py`, `notes_dsl.py`, `notes_views.py`, `notes_diff.py`, `notes_store.py`, `notes_read_svc.py`, `notes_svc.py`, `notes_git_svc.py`, `notes_links_svc.py`, `notes_proposals.py`, `notes_comments.py`, `notes_assets.py`, `deliveries.py` |
| **Wave 2 · HTTP REST、MCP、零依赖 CLI 与打包分发** | `801–980` | RFC 9110 `Accept` q 权重协商 + `Vary: Accept` + 1MB 限流 + `X-Request-Id` 校验 + `Cache-Control: private, no-store` / `ETag`；MCP 扩展至 12 工具并校验 `jsonrpc=="2.0"`、保留 `RpcError` code/hint、`redirect_stdout(sys.stderr)`、`view="read"` 去重省 Token；CLI 修复 `HTTPException`/禁重定向、`--namespace`/`--base-url` 全位置可用、`cli_profile` 原子写+`--token-stdin`、`cli_notes_sync` 防目录符号链接穿越+安全 H1 剥离+同步刷新 `blocks_meta`、`build-pocket-cli.py` `chmod 0o755` + `compressed=True` + 零依赖 Python 3.14 实测通过 | `notes_routes.py`, `notes_http.py`, `mcp_tools.py`, `mcp_server.py`, `cli_http.py`, `cli.py`, `cli_commands.py`, `cli_profile.py`, `cli_notes.py`, `cli_notes_collab.py`, `cli_notes_sync.py`, `cli_skill.py`, `scripts/build-pocket-cli.py`, `skills/pocket/SKILL.md` |
| **Wave 3 · 领域排版、LaTeX、Mermaid、5 色主题与 PDF** | `001–300`, `541–590` | 递归平衡花括号 LaTeX 解析器（修复默认 `\frac{\sqrt{\pi}}{2}` 与嵌套上下标）+ `.math-sqrt`/`.math-rad` 顶盖横线；货币安全 `$...$` + `~~strike~~` + CJK `@mention`/`#tag` + `\u0000` 清洗；完整 Mermaid 节点形状/箭头/回边贝塞尔曲线 + 拓扑分层 DAG 白板布局；5 色主题 `--ink-3` 达 WCAG AA、`:root` `color-scheme`、4 套 PDF 模板完整打印分页规则；动态 2/3 列工作区、居中 `.note-abstract`、移动端侧栏抽屉、5 种 `callout` 语气与 `:focus-visible` | `apps/notes/index.html`, `packages/design-system/notes-themes.css`, `apps/notes/src/styles/notes.css`, `latex.js`, `markdown-export.js`, `blocks.js`, `dag-layout.js`, `math-diagram.js`, `seed.js` |
| **Wave 4 · 双画板沙箱、自由白板、状态、离线同步与媒体** | `101–200`, `301–540`, `601–700` | HTML 沙箱严格 CSP + 前置 `<head>` 注入 + 消除高度无限增长死循环 + 全套规范 Token + 独立主题切换 + 导出带主题样式完整 HTML；自由白板消除原生 `prompt()`、支持 `pointermove` 实时预览/`getScreenCTM()` 精准坐标、新增连线/删节点/色盘/椭圆/画幅；Editor 补齐可勾选任务列表/表格/分割线/锁定态只读拦截/块间插入与 4.5s 删除撤销；Store 独立持久化 `offlineQueue`、401/403/409 不静默丢稿、远端 ID 重映射、云端 `note.diff` 按需拉取、WebSocket `PONG` 心跳超时与全实体监听、录音锁定目标文档与图片防爆压缩 | `canvas-html.js`, `whiteboard.js`, `whiteboard-ops.js`, `block-renderers.js`, `editor.js`, `modals.js`, `panels.js`, `block-presets.js`, `actions.js`, `media-capture.js`, `shell-events.js`, `main.js`, `persistence.js`, `collab-ops.js`, `store-collab.js`, `store.js`, `sync-socket.js`, `cloud-sync.js`, `cloud-client.js` |
| **Wave 5 · 自动化回归测试与设计门禁** | `981–1000` | `scripts/check-apps.js` 新增 Notes 设计规范门禁（禁 `transition: all` / 禁紫靛色 / 禁原生 `prompt`/`alert`）；前端 `notes-core.test.js` 与后端 `test_notes_unit.py` 补齐安全、LaTeX、Mermaid、白板、3 级批注、离线同步、RFC 9110 协商、CLI 同步与 12 MCP 工具回归测试 | `scripts/check-apps.js`, `apps/notes/test/notes-core.test.js`, `cloud/tests/test_notes_unit.py` |

> 说明：标记为 `[假设]` 的长期演进项（如独立矢量手绘引擎、多端增量 `workspace.sync` 协议、无头浏览器打印截图基线等）及依赖生产数据库压测/后台 GC 调度器的基础设施项已沉淀为后续里程碑路线图，其余可执行代码级安全、功能、排版与稳定性问题均已在本分支逐项修复并验证。

---

## 一、应用外壳、侧边栏、导航、搜索与双空间切换（001–100）
锚点：`apps/notes/index.html`、`apps/notes/src/main.js`、`apps/notes/src/ui/actions.js`、`apps/notes/src/ui/icons.js`、`apps/notes/src/domain/blocks.js`、`apps/notes/src/domain/seed.js`、`apps/notes/src/styles/notes.css`（联动 `state/store.js`、`ui/panels.js`、`packages/design-system/notes-themes.css`）

### 1.1 HTML 壳层、初始化与视口安全区（001–010）
1. `[缺陷]` `apps/notes/index.html:1-12` 缺少 `<link rel="icon">`、`<meta name="theme-color">` 与 `<meta name="description">`，浏览器标签页显示默认空白地球图标，切暗色主题（`charcoal`/`sepia-dark`）时移动端系统栏出现刺眼闪白。
2. `[缺陷]` `apps/notes/index.html:12` 静态 `<body data-note-theme="linen" data-note-preset="paper" data-note-font="sans">` 缺失 `data-note-size`、`data-note-measure` 与 `data-pdf-template`，在 `main.js:25-33` 的 `applyBodyPrefs` 执行前后，正文列宽会从 `paper` 默认 `64ch` 突跳至 `DEFAULT_PREFS.measure: 'balanced'` 的 `68ch`（首屏排版闪烁）。
3. `[体验]` `apps/notes/src/main.js:73-111` `renderApp` 从未动态同步 `document.title`，浏览器多标签打开多篇笔记时全部显示固定 `Pocket Notes`，建议同步为 `${note.title} · Pocket Notes`。
4. `[缺陷]` `apps/notes/src/main.js:25-33` `applyBodyPrefs` 仅写入 `document.body.dataset`，未同步更新 `<meta name="theme-color">` 与 `document.documentElement.style.colorScheme`，导致 iOS Safari/安卓 WebView 顶部安全区底色与纸面主题割裂。
5. `[体验]` `apps/notes/index.html:13` `<div id="app"></div>` 缺少首屏加载占位与 `<noscript>` 降级提示，脚本加载慢或禁用 JS 时页面呈现纯空白。
6. `[缺陷]` `apps/notes/src/styles/notes.css:29-41` `.notes-topbar` 缺少 `padding-top: env(safe-area-inset-top, 0px)` 及左右 `safe-area-inset-inline`，在刘海屏/挖孔屏与横屏安全区下会被系统栏裁切。
7. `[缺陷]` `apps/notes/src/styles/notes.css:7-14` `body` 缺少 `overflow-x: clip`，当宽幅块工具栏（`right: -52px`）或未折行的代码/公式略微溢出时，会触发整页横向滚动条破坏阅读沉浸感。
8. `[缺陷]` `apps/notes/src/main.js:292-308` `mount()` 未监听 `window` 的 `storage` 事件，同浏览器多标签页同时打开 Pocket Notes 时，一方写入 `localStorage` 后另一方旧状态会静默覆盖最新笔记。
9. `[体验]` `apps/notes/src/main.js:82-106` 应用外壳缺少首焦「跳至正文（Skip to main content）」链接，键盘与读屏用户每次进入都必须先 Tab 穿过 10 余个顶栏与侧边栏按钮。
10. `[缺陷]` `apps/notes/src/styles/notes.css:1-14` 全站未定义统一的 `:focus-visible` 焦点环规范，而 `.note-title`（L187）、`.typora-input`（L534）、`.quick-record-bar input`（L676）直接设置 `outline: none` 且无替代焦点态，严重违背无障碍可见焦点要求。

### 1.2 顶栏布局、图标按钮与触控热区（011–020）
11. `[缺陷]` `apps/notes/src/main.js:93-97` 顶栏 5 枚纯图标 `.icon-btn`（theme/comments/history/pdf/cloud）仅有 `title` 属性而无 `aria-label`，移动端读屏不朗读 `title`；`ui/panels.js:188,232,267,280,291` 弹窗/抽屉关闭键更是 `title` 与 `aria-label` 双缺失。
12. `[体验]` `apps/notes/src/main.js:94` 批注按钮 `<button data-open-drawer="comments">${ICONS.comment}<span>${openCmtCount}</span></button>` 内部 `<span>` 无独立角标样式且未设 `aria-expanded` / 激活高亮态，数字紧贴图标缺乏层次。
13. `[缺陷]` `apps/notes/src/main.js:83-100` & `notes.css:1087-1093` 顶栏同时平铺 9 个控件，在 `<=780px` 下被迫 `flex-wrap: wrap` 折成两行占去近 100px 竖向空间，违背 `docs/design-standard.md` 单行顶栏与低频项收纳原则。
14. `[缺陷]` `apps/notes/src/main.js:91-99` 在 360px 窄屏下，`.top-right` 内 7 个按钮与文字键（`搜索`、`新建`）缺少 `white-space: nowrap` 与紧凑收纳，极易换行挤压或横向溢出。
15. `[缺陷]` `apps/notes/src/styles/notes.css:707-711` `.icon-btn` 仅 `padding: 6px` 包裹 `16px` SVG，实际可点击尺寸仅 `28×28px`，远低于 WCAG 2.5.8 与设计标准的 `38–44px` 触控热区要求。
16. `[体验]` `apps/notes/src/styles/notes.css:679-711` `.primary-btn`、`.mini-btn`、`.icon-btn`、`.chip-opt` 全部缺失 `:hover`、`:active`、`:disabled` 状态样式，点击与悬停完全没有材质与按压反馈。
17. `[体验]` `apps/notes/src/main.js:97` 顶栏云端连接图标 `[data-open-modal="cloud"]` 未反映 `store.cloud.status`（`online`/`error`/`local`）及 `store.state.offlineQueue.length`，在线/断连/有待传队列时用户无感知（按设计标准在线态应展示松烟绿微点，异常展示朱砂微点）。
18. `[假设]` `apps/notes/src/main.js:85` `.brand-mark`（`$ pocket/notes`）目前为静态 `<span>`，可评估改为按钮，点击时平滑滚回当前文档顶部。
19. `[体验]` `apps/notes/src/styles/notes.css:29-41` `.notes-topbar` 使用 `position: sticky` 吸顶，但页面向下滚动后无轻微纸阶分隔或背景微调，滚入的标题文字在边框处缺乏层次过渡。
20. `[缺陷]` `apps/notes/src/ui/icons.js:1-24` `ICONS.pdf`（L14）与 `ICONS.docs`（L8）外轮廓完全同构、辨识度低；`ICONS.check`（L21）与 `ICONS.link`（L23）导出但全仓零引用；同时缺少移动端侧边栏菜单、撤销、代码块、列表、标题、图片上传等核心图标。

### 1.3 双空间切换（记录 / 文库）与状态一致性（021–030）
21. `[缺陷]` `apps/notes/src/main.js:86-89` `.space-tabs` 内两个 `.space-tab` 按钮缺少 `aria-pressed`（或 `role="tab"` + `aria-selected`），读屏用户无法获知当前处于「记录」还是「文库」空间。
22. `[体验]` `apps/notes/src/ui/actions.js:115` 触发 `store.setSpace(d.setSpace)`（`state/store.js:83-91`）时，每次切回空间都强行定位到该空间第一篇笔记（`notes.find`），不会记住每个空间上次打开的文档 ID，频繁在记录与文库间对照查阅时极度打断心流。
23. `[缺陷]` `apps/notes/src/state/store.js:83-91` & `main.js:35-55` 当目标空间暂无文档时，`setSpace` 改了 `state.space` 却未重置 `activeNoteId`，导致左侧栏显示空「DOCS LIBRARY」而主内容区仍在渲染「DAILY RECORD」，空间与内容严重分裂。
24. `[缺陷]` `apps/notes/src/state/store.js:93-97` `resetNoteUi()` 未清除 `ui.fullscreenBlockId` 与 `ui.drawer`，导致在画板全屏态通过 `Cmd+K` 切文档或打开历史/批注抽屉后切换空间时，旧覆盖层状态残留错乱。
25. `[缺陷]` `apps/notes/src/main.js:98` & `actions.js:139` 顶栏主按钮 `[data-new-doc]` 无论在哪个空间都写死 `s.createDoc('新研究笔记', '随笔')` 并强跳「文库」空间，在「记录」空间下无法创建新的日常 Record。
26. `[缺陷]` `apps/notes/src/domain/seed.js:288` `createSeedState()` 使用 `new Date().toISOString().slice(0, 10)` 取 UTC 日期，在 UTC+8 时区凌晨 00:00–07:59 首次打开时，今日记录标题与 `anchor_date` 会错误显示为「昨天」。
27. `[缺陷]` `apps/notes/src/domain/seed.js:19` `DEMO_BRIEF_HTML` 硬编码了 `2026-12-06 · LIVE CANVAS`，与 `createSeedState()`（L288）动态生成的 `today` 脱节，日期自相矛盾。
28. `[体验]` `apps/notes/src/main.js:73-111` & `actions.js:115-121` 切换空间或切换文档时未将主视口滚回顶部（或恢复各文档独立滚动位置），从长文档末尾切到另一篇短文时会停留在底部空白处。
29. `[体验]` `apps/notes/src/ui/actions.js:116-121` 通过 Record 中的 `pocket_ref` 或日历芯片跨空间跳入「文库」文档后，缺少「返回上一篇」导航历史栈或面包屑按钮，读完关联文档难以一键回到今日记录。
30. `[体验]` `apps/notes/src/main.js:208-233` 全局快捷键仅绑定了 `Cmd/Ctrl+K` 与 `Esc`，缺少在「记录 / 文库」间快速切换及快速新建文档的键盘快捷键（与 Pocket Calendar 终端快捷键哲学不一致）。

### 1.4 侧边栏列表、移动端导航与笔记管理（031–040）
31. `[缺陷]` `apps/notes/src/styles/notes.css:1097-1102` `@media (max-width: 780px)` 直接将 `.notes-sidebar` 设为 `display: none`，但 `main.js:83-100` 顶栏中**完全没有移动端侧边栏抽屉入口**，手机用户在多篇文档间无法浏览或切换笔记列表（P0 阻断性缺陷）。
32. `[缺陷]` `apps/notes/src/main.js:35-55` `renderSidebar` 当 `filtered.length === 0` 时只输出空 `.side-kicker` 标题，没有任何空态引导文案或新建入口。
33. `[体验]` `apps/notes/src/main.js:37-40` `renderSidebar` 未按 `pinned` 置顶与 `updated_at`/`anchor_date` 倒序排列；`seed.js:171,211` 虽定义了 `pinned: true`，但侧边栏既不排序也无任何置顶印记。
34. `[体验]` `apps/notes/src/main.js:40-50` 侧边栏 `.side-note-btn` 缺少 `aria-current="page"` 语义，也未以微点呈现文档是否有待审 Proposal（朱砂点）或未解决批注数，用户不点开文档看不到协作待办。
35. `[体验]` `apps/notes/src/main.js:35-55` 侧边栏缺少基础笔记管理操作（删除文档、置顶切换、按 `collection` 集合分组或按 `#tag` 过滤），文库文档超过 10 篇后检索与整理成本飙升。
36. `[缺陷]` `apps/notes/src/main.js:43` 侧边栏元信息写死 `${(n.blocks || []).length} 块`，对于云端懒加载的 `_stub: true` 占位文档（`cloud-client.js:120-125`），`blocks` 为空数组，界面错误显示 `0 块` 误导用户文档为空（应显示 `云端摘要` 或真实块数元数据）。
37. `[缺陷]` `apps/notes/src/styles/notes.css:97-103` `.notes-sidebar` 缺少 `position: sticky; top: 54px; max-height: calc(100dvh - 54px); overflow-y: auto;`，阅读长文档向下滚动时侧边栏直接滚出视野，无法随时切文。
38. `[体验]` `apps/notes/src/styles/notes.css:113-141` `.side-note-btn` 缺少 `:hover` 态与 `title` 全名提示（`.side-note-title` 被 `text-overflow: ellipsis` 截断后无法查看完整标题），`.side-note-meta` 也缺少防折行省略样式。
39. `[体验]` `apps/notes/src/main.js:52-54` 侧边栏标题使用全大写英文 `DAILY RECORD` / `DOCS LIBRARY`，与顶栏中文「记录 / 文库」割裂且违背 `docs/design-standard.md` 去全大写英文噪音规范。
40. `[缺陷]` `apps/notes/src/styles/notes.css:89-95` `.notes-workspace` 桌面端硬编码三列 `grid-template-columns: 240px minmax(0, 1fr) 260px`，即使当前文档没有开放批注（`renderMarginComments` 返回空串），右侧仍白白空出 `260px`，导致正文向左偏心且破栏画板被迫变窄。

### 1.5 全局搜索弹窗（Cmd/Ctrl+K）与命令面板（041–050）
41. `[缺陷]` `apps/notes/src/main.js:279-287` & `panels.js:230-235` 搜索弹窗不支持 `ArrowUp`/`ArrowDown` 高亮切换与 `Enter` 确认打开结果，只能用鼠标点选，完全违背 `Cmd+K` 命令面板的键盘优先体验。
42. `[体验]` `apps/notes/src/ui/actions.js:133-138` & `main.js:216-231` 关闭搜索弹窗时未清空 `store.ui.searchQuery`（且弹窗内缺少清除输入键与结果计数），再次按 `Cmd+K` 打开时残留上次搜索词且未全选，需手动退格。
43. `[缺陷]` `apps/notes/src/domain/blocks.js:191-208` `searchNotes` 仅拼接 `blocks.map(blockPreview)` 检索，而 `blockPreview`（L181-189）既只截取前 72 字符，又优先取 `summary`/`caption` 忽略 `text`/`content`，导致长段 72 字后正文、带图注的公式/图表源码完全无法被搜到！
44. `[体验]` `apps/notes/src/domain/blocks.js:191-208` `searchNotes` 仅做整串 `includes` 匹配，不支持空格多关键词组合查询，也不按「标题命中 > 标签命中 > 正文命中」排序。
45. `[缺陷]` `apps/notes/src/styles/notes.css:872-915` & `panels.js:194-205` `.cmd-list` 既无 `max-height` 与 `overflow-y: auto`（结果超过 15 条会撑破视口无法点选），也不展示命中关键词高亮和正文上下文摘要（snippet）。
46. `[体验]` `apps/notes/src/main.js:92` 顶栏搜索按钮仅写「搜索」未展示快捷键提示（`⌘K` / `Ctrl K`）；且 `panels.js:232` 弹窗标题写「全局搜索与命令」，但列表里仅搜文档、没有任何快捷命令动作（新建文档、切换主题、导出等）。
47. `[缺陷]` `apps/notes/src/main.js:210-215` 在编辑某正文块时按 `Cmd/Ctrl+K` 会直接打开搜索弹窗，期间未先提交当前正在编辑的文本，且关闭弹窗后焦点不会回到触发前元素。
48. `[缺陷]` `apps/notes/src/main.js:64-70` `restoreFocusAfterRender` 在 `modal === 'search'` 时强制 `inp.setSelectionRange(inp.value.length, inp.value.length)`，若后台云端同步恰好触发重绘，用户在搜索框中间修改字符的光标会被瞬间拉回末尾。
49. `[缺陷]` `apps/notes/src/main.js:109` & `panels.js:223-227` 模态弹窗打开时底层 `.notes-shell` 未设 `inert` 也无焦点陷阱（Focus Trap），按 `Tab` 键会穿透遮罩聚焦到底层顶栏和文档内容。
50. `[体验]` `apps/notes/src/domain/blocks.js:191-208` 对云端未水合的 `_stub: true` 笔记（`blocks: []`），搜索结果区未诚实提示「未打开的云端文档仅匹配标题与标签」，用户误以为全文搜索无结果。

### 1.6 渲染架构、全量重绘性能与状态竞争（051–060）
51. `[性能]` `apps/notes/src/main.js:81-110` `renderApp` 每次状态或 UI 微小变化都执行整树 `root.innerHTML = ...` 销毁重建，导致页面内全部 HTML 沙箱 `<iframe srcdoc>` 反复重载闪烁、内部交互状态清零、正在播放的 `<audio>` 被中断、底部速记输入草稿丢失、日历 `<details>` 折叠态被重置。
52. `[缺陷]` `apps/notes/src/main.js:176-179` **高危数据污染缺陷**：`handleFocusOut` 中 `noteTitle` 使用 `setTimeout(() => store.renameActiveTitle(txt), 0)` 延迟提交；若用户改完标题直接点击另一篇侧边栏笔记，`openNote` 先执行切换了 `activeNoteId`，随后 `setTimeout` 触发，会把**新打开笔记的标题误覆盖成上一篇笔记的标题**！
53. `[缺陷]` `apps/notes/src/main.js:181-205` `handleFocusOut` 中 `editBlock` 与 `canvasSrc` 同样使用 `setTimeout(..., 0)` 延迟提交，当编辑态下直接点击「导出 Markdown」「切换文档」或「提交云端同步」时，`click` 处理器先于 `setTimeout` 运行，导致导出旧数据或因 `activeNote` 切换而静默丢失刚刚编辑的内容。
54. `[缺陷]` `apps/notes/src/main.js:160-172` & `278` 编辑块失焦时无论文本是否变动，`commitEditedBlock` 都会触发 `store.emitUi()` 全量重建 DOM；当用户在编辑态点击任意工具栏按钮（批注/删除/顶栏图标）时，`mousedown` 引发 `focusout` 重建销毁目标按钮，导致**首次点击经常失效**。
55. `[缺陷]` `apps/notes/src/main.js:113-125` & `store.js:126-137` `mountToastHost` 的 Toast 容器缺少 `aria-live="polite"`；且 `store.flash` 未记录与取消上一个 `setTimeout` ID，连续触发两次相同文案 Toast（如连续删除两块）时，前一次的 2800ms 定时器会提前关掉后一次提示。
56. `[缺陷]` `apps/notes/src/main.js:235-260` `createSyncCoordinator` 中 `scheduleSync` 在 `flushTimer` 存在时直接 `return`，若同步执行中（`store._syncing === true`）又产生新离线操作，`syncCloudWorkspace` 直接 `return false`（`cloud-client.js:228`），新操作不会被重新排期，滞留在离线队列中直到下次无关编辑。
57. `[缺陷]` `apps/notes/src/main.js:160-172` 正在编辑某块时，如果 WebSocket 推送触发云端拉取重绘（`syncCloudWorkspace` → `emit()` → `renderApp`），用户 `<textarea>` 中尚未 `blur` 提交的文字会被整页重绘直接抹掉。
58. `[性能]` `apps/notes/src/main.js:81-110` & `ui/canvas-html.js:23-37` 单篇文档含多个 HTML 画板时，每次 `renderApp` 为每个画板重复调用 `readCurrentThemeVars()` 执行 `getComputedStyle(document.body)`，造成冗余样式重算。
59. `[性能]` `apps/notes/src/state/store.js:64-73` 每次 `store.emit()` 都对整个 `state`（含全部笔记最多 30 份全量 `blocks` 历史快照及内联 base64 图片/语音）同步执行 `JSON.stringify` 写入 `localStorage`，随着编辑和媒体增多主线程会明显卡顿并迅速爆仓（5MB 限额）。
60. `[体验]` `apps/notes/src/main.js:262-290` `bindEvents` 直接在 `window` 上注册永久监听器（`keydown`、`pointerup`、`pointercancel`、`message`）无解绑句柄与防重复挂载守卫，不利于模块化嵌入与自动化测试隔离。

### 1.7 事件分发、快捷键与防误操作体系（061–070）
61. `[缺陷]` `apps/notes/src/ui/actions.js:145` 点击 `[data-delete-block]` 直接无确认删除内容块且无「撤销（Undo）」Toast 闭环或 `Cmd+Z` 快捷键，极易误删大段正文、画板或白板。
62. `[体验]` `apps/notes/src/ui/actions.js:247-269` `handleActionClick` 通过遍历 `CLICK_HANDLERS` 键名匹配 `key in d`，分发优先级隐式依赖对象属性声明顺序；且若事件来自 `<a>` 标签内部子元素仅放行 `a.inline-link`，未区分 `a.blk-pocket-ref`。
63. `[缺陷]` `apps/notes/src/ui/editor.js:67-68` & `actions.js:247-250` `pocket_ref` 生成的外部深链 `href="pocket-calendar://..."` 在未注册自定义协议的浏览器中直接触发默认跳转，无友好提示或网页版 Calendar 兜底降级。
64. `[缺陷]` `apps/notes/src/main.js:216-231` 按 `Escape` 键时一次性把 `modal`、`drawer`、`commentBlockId`、`fullscreenBlockId`、`editingBlockId` 全部清空，而非按「Modal → Drawer → Fullscreen → Editing」逐层关闭；更严重的是编辑块时按 `Escape` 直接静默丢弃用户正在输入的所有文字！
65. `[缺陷]` `apps/notes/src/ui/actions.js:256-261` `closeBackdrop` 仅在 `click` 时判断 `target === el`，用户在弹窗输入框内拖选文字并把鼠标拖出到遮罩松开时，会误触发遮罩 `click` 意外关闭弹窗并丢失表单内容。
66. `[缺陷]` `apps/notes/src/ui/actions.js:172-176` `triggerPrint` 仅用硬编码 `setTimeout(() => window.print(), 60)` 等待关闭弹窗，但关闭弹窗触发 `renderApp` 重建了所有 `<iframe srcdoc>`，60ms 内画板 iframe 往往尚未完成加载与自适应高度回调，导致打印/PDF 里的 HTML 画板变成空白或截断！
67. `[缺陷]` `apps/notes/src/ui/actions.js:122` `newEventNote` 点击未关联文档的日历脉络芯片（`cal-pulse-chip`）时每次都会新建一篇纪要，却**未把新 `note_id` 写回对应的 `calendarEvents` 项**，连点两次同一会议芯片会重复创建多篇同名纪要！
68. `[体验]` `apps/notes/src/ui/actions.js:43-51,177-196` `exportMd` / `exportGit` 导出文件名写死为 `${note.note_id}.md`（如 `doc_a1b2c3d4.md`）极不友好，应改用净化后的文档标题；且 `downloadText` 创建的 `<a>` 未临时挂载至 `document.body`，在部分 Safari/嵌入式 WebView 中不会触发下载。
69. `[缺陷]` `apps/notes/src/ui/actions.js:158-161` & `store.js:338-354` `resolveComment` 带 `mergeProposalId` 时，未校验对应 proposal 是否仍为 `open`（若已被独立忽略或合并仍会无差别执行），且成功后先 flash「已采纳提案」紧接着被「批注已解决」瞬间覆盖。
70. `[体验]` `apps/notes/src/ui/actions.js:151-155` 历史抽屉点击「回滚」（`revertCommit`）直接覆盖当前文档全部内容块，没有任何二次确认或预览提示，误触成本偏高。

### 1.8 主题/排版弹窗、CSS Token 一致性与对比度（071–080）
71. `[缺陷]` `apps/notes/src/ui/panels.js:252-265`、`state/collab-ops.js:132` & `packages/design-system/notes-themes.css:137-140` 选中 `Paper` 预设会将 `prefs.measure` 设为 `'paper'`（`64ch`），但主题弹窗的列宽芯片只有 `narrow`/`balanced`/`wide` 三项，**没有 `paper` 选项**，导致选中 `Paper` 预设后列宽三个按钮全部熄灭；且宽栏文案写 `76ch 宽栏` 而 CSS 实际定义是 `74ch`！
72. `[体验]` `apps/notes/src/ui/panels.js:241-272` 主题弹窗缺失「正文字号（小 `sm` / 中 `md` / 大 `lg`）」切换选项，尽管 `main.js:30` 与 `notes-themes.css:134-136` 已完整实现该 Token。
73. `[体验]` `apps/notes/src/ui/panels.js:241-272` 主题弹窗缺失「显示页边批注（`showComments`）」开关，尽管 `persistence.js:12` 与 `panels.js:14` 已预留该偏好项，用户无法隐藏右侧批注栏获得纯静沉浸阅读。
74. `[缺陷]` `apps/notes/src/styles/notes.css:86` `.space-tab.is-active` 阴影写死 `rgba(26, 25, 23, 0.08)`，在 `charcoal` / `sepia-dark` 夜间主题下几乎不可见，应改为主题感知阴影 Token 或 `1px solid var(--border)`。
75. `[缺陷]` `packages/design-system/notes-themes.css:5-85` `linen` 主题 `--ink-3: #787166` 在 `--subtle: #ede7db` 上对比度仅约 `3.95:1`（在 `--paper: #f6f3ec` 上约 `4.39:1`），`sage` 主题 `--ink-3: #6c776f` 在 `--subtle: #e3eae0` 上仅约 `3.79:1`，均低于 WCAG AA `4.5:1` 标准，侧边栏元信息、工具栏图标与注释小字偏淡。
76. `[缺陷]` `apps/notes/src/styles/notes.css:209-215,701-705,916-919` 浅色主题中 `--vermilion`（`#c44326` / `#ba442a`）叠加 `--vermilion-wash` 渲染 `11px–12px` 小字（`.policy-tag`、`.cmd-kind`、`.media-badge`）时对比度接近临界，暗色/护眼主题下应校准确保 `>= 4.5:1`。
77. `[缺陷]` `packages/design-system/notes-themes.css:143-183` 开启章节自动编号 `data-numbered="on"` 后，若文档首个标题是 `h2` 而非 `h1`，CSS 计数器会渲染出 `0.1 标题`；且 `h1`/`h2`/`h3` 点击进入编辑态时编号瞬间消失引起文本左右跳动。
78. `[体验]` `apps/notes/src/ui/panels.js:243-245` 纸面色彩主题 5 个 `.chip-opt` 仅展示纯文字名称，缺少双色微型色标预览（纸底 + 墨字/朱砂点），用户无法在点击前直观判断色温与明暗。
79. `[缺陷]` `packages/design-system/notes-themes.css:211-224` `@media print` 在夜间主题（`charcoal`/`sepia-dark`）下选择 `paper`/`editorial`/`artboard` 打印模板时，会按 `body { background: var(--paper) !important }` 强制整页黑底打印，极度浪费墨粉且未提示切换到浅色或 `clean` 模板。
80. `[缺陷]` `packages/design-system/notes-themes.css:51-85` `ivory` 与 `sage` 主题未显式重定义 `--backdrop` 与 `--elev-2`，一旦依赖的 `:root` 样式表加载顺序变化会导致阴影和遮罩色温漂移。

### 1.9 抽屉、弹窗、Toast 与云端连接交互（081–090）
81. `[缺陷]` `apps/notes/src/ui/actions.js:271-295` `handleCloudSubmit` 在 `catch` 捕获云端连接失败后，L293 仍无条件执行 `store.ui.modal = null` 强行关闭弹窗，用户刚填错服务地址或 Token 就被关掉表单，无法直接修正重试！
82. `[安全]` `apps/notes/src/ui/panels.js:295` & `state/store.js:67` 云端连接表单将明文 `store.cloud.token` 直接渲染进 DOM `value` 属性且明文持久存在 `localStorage` 中，易被同源脚本/截图泄露，且缺少「断开并清除令牌」按钮。
83. `[体验]` `apps/notes/src/ui/panels.js:289-299` & `actions.js:271-295` 云端连接表单未对 `baseUrl` 做 `http(s)://` 协议校验与公网域名自动补 `https://`，也缺少「当前连接状态 / 离线队列数量 / 立即重试同步」展示。
84. `[缺陷]` `apps/notes/src/main.js:136-149` `#new-comment-form` 提交纯空白文本时，`if (note && body)` 为真却未创建批注，反而把用户已选中的 `store.ui.commentBlockId` 锚点清空，且没有任何校验提示。
85. `[体验]` `apps/notes/src/main.js:150-154` 批注回复表单 `[data-reply-form]` 提交空内容无提示，且提交回复后触发整页重绘导致焦点丢失、抽屉滚回顶部，连续追问体验差。
86. `[缺陷]` `apps/notes/src/styles/notes.css:872-878` `.modal-card` 缺少 `max-height: 88dvh; overflow-y: auto;`，在手机横屏或低矮窗口下弹窗顶部和底部提交按钮被截出视口无法操作。
87. `[体验]` `apps/notes/src/styles/notes.css:785-806,872-878` 遮罩、侧抽屉与居中弹窗均无平滑入场动效（`packages/design-system/tokens.css:68-87` 已定义 `backdrop-in`、`panel-reveal`、`sheet-up` 却完全未在 `notes.css` 复用），开关生硬。
88. `[缺陷]` `apps/notes/src/styles/notes.css:1000-1012` `.notes-toast` 写死 `bottom: 78px`，未叠加 `env(safe-area-inset-bottom, 0px)`，在带底部手势条的全面屏手机上会与加高的 `.quick-record-bar` 重叠遮挡。
89. `[缺陷]` `apps/notes/src/ui/panels.js:183-191` 右侧抽屉 `.drawer-panel` 缺少 `role="dialog"`、`aria-modal="true"` 与 `aria-label`，打开抽屉后焦点未移入抽屉内，读屏与键盘用户迷失。
90. `[缺陷]` `apps/notes/src/ui/actions.js:123-132` `openModal` 未清除 `s.ui.drawer`，`openDrawer` 未清除 `s.ui.modal`，按 `Cmd+K` 时会在已打开的抽屉上叠加模态弹窗，造成双层同级 `z-index: 50` 遮罩冲突。

### 1.10 响应式断点、移动单手体验与无障碍合规（091–100）
91. `[缺陷]` `apps/notes/src/styles/notes.css:945-950,1087-1126` 缺少 `<= 480px` 窄屏断点：PDF 导出弹窗 `.pdf-grid` 恒为 `1fr 1fr` 两列，在 360px 手机屏内单卡宽仅 ~140px，文案严重折行拥挤，且底部 3 个 `.modal-foot` 按钮会挤出弹窗。
92. `[缺陷]` `apps/notes/src/styles/notes.css:489-515` `.canvas-bar` 在移动端（360–420px）横向排列标题、元信息标签与 4 个操作按钮且未设置 `flex-wrap: wrap`，会直接冲出卡片右边界并被 `.blk-canvas-card { overflow: hidden }` 裁切掉导出/全屏按钮！
93. `[缺陷]` `apps/notes/src/styles/notes.css:1120-1125` 780px 断点中的 `.width-outset, .width-wide { margin-left: 0; transform: none; }` 覆盖的是根本未设置过的属性（死代码），却未处理 `.blk-wrap` 内嵌宽表/宽代码在窄屏的边距保护。
94. `[缺陷]` `apps/notes/src/styles/notes.css:653-668,1112-1114` 移动端 `.quick-record-bar` 同时设置了 `bottom: 18px` 与 `padding-bottom: calc(10px + env(safe-area-inset-bottom, 0px))`，底部悬空 18px 又在栏内底部多撑一截空白，视觉失衡；应改为 `bottom: calc(12px + env(safe-area-inset-bottom, 0px))` 保持内部对称。
95. `[体验]` `apps/notes/src/styles/notes.css:1103-1105` 移动端 `.note-stage` 底部留白写死 `108px`，未计入 `env(safe-area-inset-bottom)`，长文底部 `.insert-strip` 在全面屏机型上容易被悬浮 `.quick-record-bar` 半遮挡。
96. `[缺陷]` `apps/notes/src/styles/notes.css:1128-1135` `@media (prefers-reduced-motion: reduce)` 一刀切将全部 `transition-duration` 压成 `0.01ms !important`，违背 `docs/design-standard.md` 仅禁用位移/缩放动画、保留柔和色彩过渡的约定。
97. `[体验]` `apps/notes/src/styles/notes.css:316-319,912-914` `:hover` 样式未包裹在 `@media (hover: hover)` 内，触控屏点按后容易残留粘滞 hover 底色。
98. `[缺陷]` `apps/notes/src/styles/notes.css:306-314,1078-1085` 在 `781px–1120px` 平板/窄窗下，`.margin-rail` 被隐藏但 `.blk-toolbar` 仍停留在 `right: -52px`，当宽幅块贴近右侧边缘时，块工具栏直接溢出到容器外无法点击。
99. `[缺陷]` `apps/notes/src/main.js:54,103-104` & `panels.js:28` 页面同时存在多个 `<aside>`（`.notes-sidebar`、`.margin-rail`、`.drawer-panel`）及 `<aside class="blk-callout">`，全部缺少 `aria-label`，违反 WCAG 地标区域唯一可区分原则。
100. `[体验]` `apps/notes/src/styles/notes.css:69-81,113-124,679-693` 交互按钮与导航项缺少 `touch-action: manipulation` 与 `user-select: none`，移动端高频点按易触发意外文本选中或延迟响应。

---

## 二、Typora 实时渲染编辑器、块模型与快捷输入（101–200）
锚点：`apps/notes/src/ui/editor.js`、`apps/notes/src/domain/blocks.js`、`apps/notes/src/ui/actions.js`、`apps/notes/src/main.js`、`apps/notes/src/domain/seed.js`、`apps/notes/src/styles/notes.css`（联动 `domain/math-diagram.js`、`ui/canvas-html.js`、`ui/whiteboard.js`、`ui/media-capture.js`）

### 2.1 Typora 即地编辑交互与光标/键盘流（101–110）
101. `[缺陷]` `apps/notes/src/main.js:58-63` `restoreFocusAfterRender` 在进入块编辑态时总是强制执行 `ta.setSelectionRange(ta.value.length, ta.value.length)`，用户点击段落前半句想改字时，光标却被弹到整段末尾，破坏 Typora 即点即改体验。
102. `[缺陷]` `apps/notes/src/ui/editor.js:110-114` 编辑态 `<textarea class="typora-input">` 完全没有键盘编辑事件：不支持 `Cmd/Ctrl+Enter` 提交退出、不支持段落内回车拆新块、不支持空块 `Backspace` 删除并回焦上一块、不支持 `↑`/`↓` 跨块连续编辑。
103. `[缺陷]` `apps/notes/src/ui/editor.js:112` `<textarea rows="${rows}">` 仅按 `\n` 计数设置初始行数，未计算自动折行（soft wrap）且无 `input` 自适应撑高逻辑；200 字单行中文段落点击编辑后被压成 2 行小框出现内部滚动条。
104. `[体验]` `apps/notes/src/styles/notes.css:524-535` `.typora-input` 一律采用等宽 `14.5px var(--mono)` 与边框背景，与阅读态的衬线/无衬线字号及 `blk-h1`（`1.4em`）差异巨大，点击编辑时整页内容剧烈上下跳动（高 CLS）。
105. `[缺陷]` `apps/notes/src/ui/editor.js:30-59,110-114` 点击 `heading`、`quote`、`callout`、`code`、`math`、`entry_stamp` 进入编辑时，`<textarea>` 仅露出纯 `blk.text` 而不反显对应 Markdown 语法标记（如 `# `、`> `、```` ```lang ````），用户无法调整标题层级 `level`、代码块语言 `lang`、提示框 `tone` 或公式/图表的 `caption`。
106. `[缺陷]` `apps/notes/src/ui/editor.js:30-120` 阅读态内容块（`<p>`、`<h1>`、`<blockquote>`、`<ul>` 等）仅依赖鼠标点击 `[data-focus-block]` 进入编辑，均未提供 `tabindex="0"` 与 `Enter`/`Space` 键盘激活，键盘用户完全无法编辑任何正文块。
107. `[体验]` `apps/notes/src/ui/editor.js:110-114` 在 `code`、`list`、`diagram` 块的 `<textarea>` 内按 `Tab` 键会直接失焦退出编辑，无法输入缩进空格。
108. `[缺陷]` `apps/notes/src/ui/editor.js:209` 文档标题 `<h1 class="note-title" contenteditable="true">` 未拦截 `Enter` 键换行与 `paste` 富文本粘贴，按回车会在标题里塞入 `<div>`/`<br>`，粘贴带样式文本会污染 DOM，且清空标题失焦后 `store.renameActiveTitle`（`store.js:308`）拒绝更新却不恢复 DOM 显示。
109. `[缺陷]` `apps/notes/src/main.js:160-172` 用户将某正文块内容全部清空后失焦，会保存一个空文本 `<p class="blk-p"></p>` 幽灵块，高度几乎塌陷为 0，之后既难看又难以再次点击聚焦删除。
110. `[体验]` `apps/notes/src/styles/notes.css:321-330` 可编辑阅读块未设置 `cursor: text` 与悬停微弱左导引线，新用户缺少「点击段落即地编辑」的可发现性提示。

### 2.2 行内 Markdown 解析边界与安全（111–120）
111. `[缺陷]` `apps/notes/src/domain/blocks.js:109-111` 行内公式正则 `/\$([^$\n]+)\$/g` 过于贪婪，自然语言出现两个美元符号（如 `预算 $100 到 $200 之间`）会被误判为数学公式渲染成斜体 `.inline-math`（应校验首尾非空白且遵循 Pandoc/KaTeX 边界规则）。
112. `[缺陷]` `apps/notes/src/domain/blocks.js:120-121` 粗体与斜体正则 `/\*\*([^*]+)\*\*/g` 与 `/\*([^*]+)\*/g` 不支持 `***粗斜体***`、不支持 `_斜体_` / `__粗体__`、不支持嵌套，也缺失 GFM 删除线 `~~text~~` 语法。
113. `[缺陷]` `apps/notes/src/domain/blocks.js:112-119` 行内链接正则 `/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g` 遇到含圆括号的 URL（如百科链接）会被提前截断；且链接文字 `label` 内已暂存的 `` `code` `` 若再混排粗体容易解析不完整。
114. `[安全]` `apps/notes/src/domain/blocks.js:100-104,131` `stash` 占位符采用固定格式 `\u0000S0\u0000`，未先剥离用户输入中的 `\u0000` 字符；若文本中含构造的 `\u0000S0\u0000`，最终还原阶段会把该占位符替换成先前暂存的 HTML 片段导致内容篡改。
115. `[缺陷]` `apps/notes/src/domain/blocks.js:121` 斜体正则 `/\*([^*]+)\*/g` 在普通算术表达式或说明文本（如 `2 * 3 * 4`、`a * b * c`）中会把中间部分错误吞掉变成斜体 `<em> 3 </em>`。
116. `[缺陷]` `apps/notes/src/domain/blocks.js:123-126` `@mention` 正则 `/(^|\s)(@[a-z0-9][a-z0-9_-]{1,30})\b/gi` 强制要求前导空白，中文语境下紧贴汉字或中文标点（如 `让@work-agent总结`、`（@work-agent）`）无法识别为 `.mention-chip`。
117. `[缺陷]` `apps/notes/src/domain/blocks.js:127-130` `#tag` 正则 `/(^|\s)(#[\w\u4e00-\u9fa5/-]{1,24})/g` 同样在中文逗号/括号后失效（如 `，#pocket`），却会把空格后的纯数字序号（`#1`）或十六进制色值（`#1a1917`）误染为 `.tag-inline`。
118. `[缺陷]` `apps/notes/src/domain/blocks.js:98-132` `renderInlineMarkdown` 完全未将段落内部的换行符 `\n` 转为 `<br>`，用户在段落 `<textarea>` 中手动换行后，退出编辑所有软换行全部塌陷粘连成一整行！
119. `[缺陷]` `apps/notes/src/domain/blocks.js:106-108` 行内代码正则 ``/`([^`]+)`/g`` 不支持标准 Markdown 双反引号语法（如 `` `` `foo` `` ``），无法在行内代码中书写反引号字符。
120. `[安全]` `apps/notes/src/domain/blocks.js:116-117` 外链 `<a>` 仅设 `rel="noreferrer"`，建议显式补全 `rel="noopener noreferrer"` 以兼容旧版 WebView 防止 `window.opener` 风险。

### 2.3 数学公式（LaTeX）与 Mermaid 图表渲染（121–130）
121. `[缺陷]` `apps/notes/src/domain/blocks.js:78-86` & `ui/actions.js:75` **必现 P0 渲染缺陷**：`formatLatexTokens` 先用不支持嵌套花括号的 `/\\frac\{([^{}]+)\}\{([^{}]+)\}/g` 替换分式，再替换 `\sqrt`，导致系统内置「+ 公式」按钮默认插入的 `\\int_0^\\infty e^{-x^2} dx = \\frac{\\sqrt{\\pi}}{2}` 根本无法解析 `\frac`，页面直接露出原始源码 `\frac{√π}{2}`！
122. `[缺陷]` `apps/notes/src/domain/blocks.js:74-92` `formatLatexTokens` 对 `^{...}`、`_{...}` 同样不支持嵌套花括号（如 `e^{\frac{1}{2}}` 渲染失败），也不支持 `\text{}`、`\mathbf{}`、`\left/\right`、多行对齐 `\\` 与矩阵环境。
123. `[缺陷]` `apps/notes/src/domain/blocks.js:38-68` `GREEK` 符号表仅含 29 个符号，大量高频学术符号（`\partial`、`\nabla`、`\forall`、`\exists`、`\cup`、`\cap`、`\subset`、`\leq`、`\geq`、`\Rightarrow`、`\equiv`、`\ldots`、`\cdots` 及半数希腊字母）未映射，直接裸露反斜杠命令。
124. `[体验]` `apps/notes/src/domain/blocks.js:75-77` 常用算子命令（`\sin`、`\cos`、`\log`、`\ln`、`\exp`、`\lim`、`\max`、`\min`、`\arg`）未被识别为正体算子，原样输出带 `\` 前缀破坏论文观感。
125. `[缺陷]` `apps/notes/src/domain/blocks.js:85` & `styles/notes.css:364-390` `formatLatexTokens` 生成了 `<span class="math-sqrt">√<span class="math-rad">...</span></span>`，但 **`notes.css` 完全遗漏了 `.math-sqrt` 与 `.math-rad` 样式定义**，根号缺少顶盖横线（`border-top`）呈现畸形。
126. `[缺陷]` `apps/notes/src/styles/notes.css:364-376` `.blk-math` 未设置 `overflow-x: auto`，移动端遇到长公式时会横向撑破阅读列宽；且无图注 `caption` 的就地编辑入口。
127. `[缺陷]` `apps/notes/src/domain/math-diagram.js:5,24-60` Mermaid 解析器 `parseMermaidFlow` 仅支持简单 `A[label] --> B` 语法，遇到 `sequenceDiagram`、`stateDiagram`、菱形 `{}`、圆角 `()`、虚线 `-.->`、`subgraph` 直接退化为纯文本 `<pre>`。
128. `[缺陷]` `apps/notes/src/domain/math-diagram.js:96-104` `layoutGraphNodes` 仅按节点出现顺序线性横排或两列交错排布，完全忽略有向图拓扑层级，分支与回边会直接穿过中间节点与文字。
129. `[缺陷]` `apps/notes/src/domain/math-diagram.js:88-93,113` SVG 节点宽度写死 `nw: 164`，中文超过 11 字或英文超过 20 字符时文字直接溢出矩形框左右两侧。
130. `[体验]` `apps/notes/src/ui/editor.js:50-53` `diagram` 块缺乏工具栏（无法像 HTML 画板那样切换 `body/outset/wide` 画幅、全屏查看或导出 SVG），且点击编辑时直接藏掉预览图变成纯 `<textarea>`，无法对照图形微调。

### 2.4 块类型完整性、富块渲染与插入能力（131–140）
131. `[缺陷]` `apps/notes/src/ui/editor.js:86-95` & `domain/blocks.js:172` `list` 块渲染器将所有列表写死为 `<ul>` 且只剥离 `[-*+]`，既不支持有序列表（`1. `）和嵌套缩进，也把 `- [ ]` 任务项渲染成死板的 `[ ] 文字`，无法勾选完成！
132. `[缺陷]` `apps/notes/src/ui/editor.js:39-42` & `styles/notes.css:332-343` `callout` 块白名单支持 `note`/`tip`/`important`/`warning`/`accent` 五种语气，但 `notes.css` 仅实现了默认态和 `.tone-accent`，其余 4 种语气完全无视觉差异。
133. `[体验]` `apps/notes/src/ui/editor.js:43-46` & `styles/notes.css:345-362` `code` 块缺失「一键复制代码」按钮，且 `.code-lang` 绝对定位在右上角 `top: 8px; right: 12px` 会覆盖较长的第一行代码；同时固定 `width-outset` 无法切换画幅。
134. `[缺陷]` `apps/notes/src/ui/editor.js:70-85` `media` 块当 `props.kind === 'image'` 但 `safeMediaSrc(blk.props?.src)` 返回空（如损坏路径或非 https）时，代码直接 fallthrough 到下方语音分支，把图片块错渲染为「语音记录 · 0:08」！
135. `[缺陷]` `apps/notes/src/ui/editor.js:73-76` 图片 `media` 块点击后触发 `data-focus-block`，直接把图片隐藏替换为编辑 `alt` 的 `<textarea>`，用户既无法放大看图、无法切换画幅、也无法直接编辑 `caption` 图注。
136. `[体验]` `apps/notes/src/ui/editor.js:77-84` 语音 `media` 块点击转写文字进入编辑态后，整个 `<audio>` 播放器被替换成 `<textarea>` 消失，用户无法边听录音回放边校对修改转写文本。
137. `[缺陷]` `apps/notes/src/styles/notes.css:392-399` `.blk-entry` 的第三列 `.entry-body` 未设 `min-width: 0; overflow-wrap: anywhere;`，记录中粘贴长链接或长 token 会撑破 3 列网格导致右侧溢出。
138. `[缺陷]` `apps/notes/src/ui/editor.js:60-69` & `ui/actions.js:116-121` `pocket_ref` 指向已被删除或不存在的笔记时，点击 `data-open-note` 返回 `null` 毫无提示，用户误以为按钮卡死。
139. `[体验]` `apps/notes/src/ui/editor.js:245-251` & `ui/actions.js:67-105` 底部 `.insert-strip` 仅有 5 种块（段落/公式/Mermaid/HTML 画板/自由白板），缺失高频基础块入口：标题、代码块、引用、提示框（Callout）、列表/任务清单、上传图片。
140. `[缺陷]` `apps/notes/src/ui/editor.js:245-251` & `ui/actions.js:107-112` 当前仅支持 `store.appendBlock` 在文章最末尾追加块，**完全不支持在任意块之间插入新块，也不支持上移/下移或拖拽重排块顺序**，长文结构调整极度受限。

### 2.5 块级工具栏、批注锚点与文档元信息编辑（141–150）
141. `[缺陷]` `apps/notes/src/styles/notes.css:306-319` `.blk-toolbar` 固定 `right: -52px`，当 Record 的 `entry_stamp` 块多出「提炼为文库文档」按钮（共 3 个图标约 74px）时，工具栏宽度超出 `-52px` 向右溢出会与其他元素撞车。
142. `[缺陷]` `apps/notes/src/styles/notes.css:167-173,306-314` 对 `width-outset` / `width-wide` 破栏块（画板/白板/Mermaid/代码块），`.blk-toolbar` 挂在 `right: -52px` 会在 1280px 桌面视口中直接压到右侧 `.margin-rail` 批注卡片上。
143. `[缺陷]` `apps/notes/src/ui/editor.js:182-184` & `styles/notes.css:306-319` 有未解决批注的段落徽章 `.blk-cmt-badge` 被包在 `.blk-toolbar` 内默认 `opacity: 0`，桌面端不悬停在段落上根本看不到该段存在批注，违背页边批注可见性原则。
144. `[性能]` `apps/notes/src/state/store.js:318-331` & `ui/editor.js:187` 提炼块 `extractBlockToDoc` 先 `createDoc`、再切回源笔记 `appendBlock`、再 `openNote` 切回新文档，单次点击触发 3 次整页重绘与 3 次全量 `localStorage` 序列化；且生成的引用块追加在 Record 末尾而非原块下方。
145. `[体验]` `apps/notes/src/ui/editor.js:185-188` 仅允许 Record 空间的 `entry_stamp` 块「提炼为文库文档」，同页内的 `paragraph`、`quote`、`media`、`html_canvas` 均不能一键沉淀到文库。
146. `[缺陷]` `apps/notes/src/ui/editor.js:183-194` & `styles/notes.css:713-725` `.blk-cmt-add`、`.blk-del` 缺少 `aria-label`，且按钮尺寸仅约 22×22px、间距仅 4px，移动端极易在点批注时误触删除块。
147. `[体验]` `apps/notes/src/ui/editor.js:138-148` `renderProposalBanner` 仅展示 `openProps[0]`，当一篇文档存在多条待审提案时未标明总数（如 `共 3 条待审`），其余提案容易被忽略。
148. `[体验]` `apps/notes/src/ui/editor.js:165-177` `renderReferencesFooter` 底部的参考文献列表为纯静态 `<li>` 文本，无法像正文 `.blk-pocket-ref` 那样点击跳转到目标笔记或日程。
149. `[体验]` `apps/notes/src/ui/editor.js:198-218,232-234` 文档头部的 `summary`（ABSTRACT）、`tags`、`collection` 和 `write_policy` 全为只读展示，用户在界面中完全无法编辑摘要、增删标签、修改所属文集或切换保护策略（`direct`/`review`/`locked`）。
150. `[安全]` `apps/notes/src/ui/editor.js:160-163,220-252` 当文档 `write_policy === 'locked'` 时，UI 仅在元数据栏显示「已锁定」标签，但点击正文编辑、删除块、快捷栏追加与改标题**全部未做只读拦截**，锁定策略形同虚设！

### 2.6 底部快捷输入栏（Quick Record Bar）与快速语法解析（151–160）
151. `[缺陷]` `apps/notes/src/domain/blocks.js:151-179` `parseQuickInput` 仅识别 `#..###`、`> `、`$$...$$`、`- ` 四种前缀，未支持代码块（```` ```lang ````）、有序列表（`1. `）、提示框（`> [!tip]`）、四级标题与任务清单数据结构，导致输入常见 Markdown 语法回退为纯文本。
152. `[缺陷]` `apps/notes/src/domain/blocks.js:172-174` `trimmed.startsWith('- ') || trimmed.startsWith('- [ ] ')` 存在逻辑冗余（后者已被前者包含），反而漏掉了 `* ` 与 `+ ` 列表前缀（与 `editor.js:90` 渲染兼容 `[-*+]` 不对称）。
153. `[缺陷]` `apps/notes/src/domain/blocks.js:165-171` 快捷输入 `$$ $$`（中间为空白、`length > 4`）会通过校验生成一个内容为空的 `math` 块。
154. `[缺陷]` `apps/notes/src/main.js:128-135` 快捷输入栏按回车提交后，`store.appendQuickRecord` 触发整页 `root.innerHTML` 重建，导致 `#quick-record-input` **立刻丢失焦点**，无法连续敲多条碎记！
155. `[体验]` `apps/notes/src/main.js:128-135` 快捷输入追加新块到长文档末尾后，页面未自动滚动到新块位置，用户提交后视野停在原地，不确定是否成功写入。
156. `[体验]` `apps/notes/src/ui/editor.js:255-267` `#quick-record-input` 为单行 `<input type="text">`，无法使用 `Shift+Enter` 输入多行列表、引用或块级公式，长文本输入时左侧内容滚出不可见。
157. `[缺陷]` `apps/notes/src/ui/editor.js:264` & `main.js:265-268` & `ui/media-capture.js:17-82` 点击 `#voice-capture-btn` 开始录音后，按钮本身没有任何录音进行中状态（无朱砂脉冲/停止图标/计时器/ `aria-pressed="true"`），Toast 2.8 秒消失后用户完全不知道麦克风仍在持续录音！
158. `[缺陷]` `apps/notes/src/ui/editor.js:255-267` & `main.js:128-135` 当工作区无文档（`!note`）时底部速记栏仍可输入提交，但 `appendQuickRecord` 静默返回 `null`、输入框也不提示不自动建文档。
159. `[缺陷]` `apps/notes/src/ui/editor.js:262-265` `#quick-record-input` 与 `#voice-capture-btn` 均缺失 `aria-label`，辅助技术无法准确播报控件用途。
160. `[体验]` `apps/notes/src/domain/blocks.js:134-145` `makeStampBlock` 的 `props.time` 仅存 `HH:mm` 字符串，既不含秒序也不记 ISO `created_at`，同分钟内连记多条或跨午夜补记无法精准排序溯源。

### 2.7 块模型数据结构、Diff、ID 生成与 Markdown 导出（161–170）
161. `[缺陷]` `apps/notes/src/domain/blocks.js:31-34` `uid(prefix)` 采用 `Math.random().toString(16).slice(2, 10)`，当随机数为短小数（如 `0.5`）时生成的随机串可能短至 1–3 位且无加密随机性，建议优先使用 `crypto.randomUUID()` 或 `padEnd(8, '0')`。
162. `[缺陷]` `apps/notes/src/domain/blocks.js:248-275` `exportNoteMarkdown` 的 `MD_FORMATTERS` 遗漏 `whiteboard`（`blk.text` 为空导致**整块自由白板在导出 Markdown 时彻底消失**）、`callout`（丢失语气标记）、`pocket_ref`（丢失关联目标 ID）和 `media`（丢失图片/音频链接与时长）。
163. `[缺陷]` `apps/notes/src/domain/blocks.js:261-275` `exportNoteMarkdown` 导出 `math`/`diagram`/`html_canvas`/`media` 时全部丢弃了 `blk.caption` 图注；导出多行 `quote` 块时仅第一行带 `> `，其余行脱离引用块。
164. `[缺陷]` `apps/notes/src/domain/blocks.js:265-267` `exportNoteMarkdown` 固定用三反引号 ```` ``` ```` 包裹 `code`/`diagram`/`html_canvas`，若内容本身包含 ```` ``` ```` 会破坏导出 Markdown 的代码块闭合。
165. `[缺陷]` `apps/notes/src/domain/blocks.js:210-246` & `ui/panels.js:65-78` `diffBlockLists` 不检测块顺序重排，且 `blockSig` 对 `props` 直接 `JSON.stringify` 易受键序误报；在 UI 侧 `renderDiffItems` 对 `modified` 块**只展示了 `after` 文本而完全未对比 `before` 原文**，用户审阅 Proposal 或历史版本根本看不出改了什么！
166. `[体验]` `apps/notes/src/domain/blocks.js:181-189` `blockPreview` 截断超过 72 字符的文本时不附加 `…` 省略号，且当 `whiteboard`/`html_canvas` 无 `summary` 时仅返回裸英文 `whiteboard`。
167. `[体验]` `apps/notes/src/domain/blocks.js:248-259` 仅支持单篇文档导出，缺失「导入 Markdown（`.md`）创建文档」与「粘贴多段 Markdown 自动拆分为多块」能力，迁移外部笔记成本高。
168. `[体验]` `apps/notes/src/ui/actions.js:187-196` `exportGit` 导出单篇笔记原始 JSON（含内部临时字段 `_localOnly`/`_stub`），但系统内没有任何「导入恢复 JSON」功能，导出的备份文件无法回灌。
169. `[性能]` `apps/notes/src/domain/blocks.js:22-29` `escapeHtml` 连续执行 5 次全串 `.replaceAll()` 扫描，当处理含大型 base64 或大 HTML 画板 `srcdoc` 时产生 5 倍中间字符串分配，改为单遍正则查表可显著降低 GC 压力。
170. `[体验]` `apps/notes/src/domain/seed.js:45-236` 种子文档未包含 `code`、`list`、`quote` 示例块，且时间硬编码为 `${today}T18:05:00Z` 固定 UTC 时刻，上午打开应用会出现“未来时间”的 commit 记录。

### 2.8 媒体捕获（图片粘贴 / 语音速记）与存储安全（171–180）
171. `[缺陷]` `apps/notes/src/main.js:271-273` & `ui/media-capture.js:97-123` `handleImagePaste` 既未调用 `ev.preventDefault()`，也未对粘贴图片做 Canvas 尺寸/质量压缩就直接转 base64 写入 `localStorage`（5MB 限额），粘贴 1–2 张高清桌面截图即撑爆存储。
172. `[缺陷]` `apps/notes/src/ui/media-capture.js:99-120` `handleImagePaste` 接受所有 `image/*`（含 `image/svg+xml`、`image/bmp`），但 `editor.js:13-17` 的 `SAFE_MEDIA_SRC` 仅放行 `png/jpeg/webp/gif`，导致粘贴不支持格式的图片被写入状态后在阅读态错渲染成语音块。
173. `[缺陷]` `apps/notes/src/ui/editor.js:13-17` `SAFE_MEDIA_SRC` 仅允许 `https://` 外链，在本地开发或局域网自建 `http://127.0.0.1` / `http://192.168.x.x` 私有云服务场景下，云端返回的附件链接会被全部拦截失效。
174. `[性能]` `apps/notes/src/ui/media-capture.js:38-54` & `state/collab-ops.js:158` 录音生成的音频 base64 与截图 base64 直接存储在 `block.props.src` 中，每次文档产生新 commit 都会被 `structuredClone(note.blocks)` 全量复制进 `commits` 数组（最多 30 份），数次编辑后即彻底击穿 `localStorage` 配额。
175. `[缺陷]` `apps/notes/src/ui/media-capture.js:84-94` 麦克风无权限或浏览器不支持 `MediaRecorder` 时，`recordFallback()` 直接向文档写入一条伪造时长 `0:06` 的空语音块并提示「已插入语音速记块」，违背设计标准诚实状态原则（应明确提示权限不可用并询问是否插入纯文字占位）。
176. `[缺陷]` `apps/notes/src/ui/media-capture.js:30-58` 录音开始时未锁定目标 `note_id`，若用户在录音中途切换到另一篇文档再点击结束，录音块会被错塞进新切换的文档里。
177. `[体验]` `apps/notes/src/ui/media-capture.js:30-58` 录音过程中缺少最大时长提醒、麦克风异常断开监听（`track.onended`）及页面关闭前提示，意外刷新会直接丢失未结束的录音分片。
178. `[体验]` `apps/notes/src/ui/actions.js:67-112` 点击 `.insert-strip` 插入预置块（段落/公式/Mermaid）后，既不自动聚焦进入编辑态也不选中占位提示文字，用户每次都需二次点击并手动清空示例内容。
179. `[性能]` `apps/notes/src/ui/editor.js:75` 图片 `<img>` 缺少 `loading="lazy" decoding="async"` 属性，多图长文档切换时会阻塞首屏渲染。
180. `[体验]` `apps/notes/src/ui/editor.js:75` 图片块缺少加载失败降级提示（`onerror` 或占位状态），外链失效时仅显示浏览器默认破图图标。

### 2.9 双画板（HTML 沙箱 / 自由白板）与编辑器协同（181–190）
181. `[缺陷]` `apps/notes/src/ui/actions.js:205-212` & `main.js:194-205` 在 HTML 画板源码编辑态修改代码后，若不先点空白处失焦而直接点画板工具栏的「渲染」按钮，`toggleRaw` 先于 `focusout` 的 `setTimeout(0)` 执行重绘，极易造成刚改的源码丢失或二次闪烁。
182. `[缺陷]` `apps/notes/src/ui/actions.js:213-217` & `styles/notes.css:464-487` 画板/白板进入 `.is-fullscreen` 全屏画廊态时未锁定 `body` 滚动，背景页面仍可滚动穿透；且无「按 Esc 退出全屏」轻提示，白板全屏键（`whiteboard.js:117`）甚至没有文字与 `aria-label`。
183. `[体验]` `apps/notes/src/ui/actions.js:199-204` & `ui/whiteboard.js:113-118` HTML 画板「画幅」键未显示当前档位（`body/outset/wide`），而自由白板与 Mermaid 图完全缺少画幅切换按钮，违背设计标准中视觉块统一四档破栏画幅的规范。
184. `[体验]` `apps/notes/src/ui/canvas-html.js:79-99` HTML 画板数据模型已支持 `props.isolated_theme`（独立主题/跟随纸墨主题切换），但画板工具栏未暴露切换开关，用户无法手动关闭或开启主题透传。
185. `[缺陷]` `apps/notes/src/ui/whiteboard.js:209` 双击白板节点重命名调用浏览器原生 `globalThis.prompt()`，不仅与纸墨审美严重冲突，在部分桌面容器与移动端 WebView 中还会被拦截失效；同时白板缺失「新增连线」「删除节点」「切换节点颜色」能力。
186. `[体验]` `apps/notes/src/ui/whiteboard.js:250-278` 白板节点拖拽未监听 `pointermove` 做即时 SVG `transform` 位移预览，拖拽全程节点静止不动、松手后才重绘瞬移，交互手感割裂。
187. `[性能]` `apps/notes/src/ui/canvas-html.js:84,109-133` & `styles/notes.css:517-522` 每次整页重绘新建 `<iframe srcdoc>` 时高度重置为 `min-height: 160px`，待内部脚本 `postMessage` 回传高度后才突变拉高（无缓存上次测量高度），引起显著布局偏移（CLS）。
188. `[缺陷]` `apps/notes/src/ui/actions.js:218-220` HTML 画板点击「导出」直接下载裸 `blk.content`（如预设片段 `actions.js:53-56` 连 `<!doctype html>` 和 `--card`/`--ink` CSS 变量都没有），导出文件独立打开后样式完全失效。
189. `[缺陷]` `apps/notes/src/ui/canvas-html.js:44-50` `buildSandboxedSrcdoc` 透传了颜色变量但未透传 `color-scheme`（`dark`/`light`）与正文字号 Token，夜间主题下沙箱内滚动条与原生输入框仍为刺眼亮白色。
190. `[体验]` `apps/notes/src/ui/whiteboard.js:109-132` 白板在 `renderWhiteboardBlock` 中缺少画布缩放/复位视图与「清空/撤销上一步移动」机制，节点较多拖出视野后难以全局总览。

### 2.10 编辑器排版细节、打印/PDF 呈现与数据防丢（191–200）
191. `[缺陷]` `apps/notes/src/styles/notes.css:156-165,221-227` **肉眼必现排版 Bug**：L164 给 `.note-abstract` 设了 `margin-inline: auto;` 居中对齐正文，但 L224 紧接着写了 `margin: 0 0 26px;` 将左右外边距覆盖为 `0`，导致摘要栏严重左偏，与居中标题及正文脱节！
192. `[缺陷]` `apps/notes/src/styles/notes.css:89-95,167-173` 当 `.notes-sidebar`（240px）与 `.margin-rail`（260px）同屏出现时，常见 1280px/1366px 笔记本的中间主区仅剩 ~720px，导致 `width-outset`（860px）与 `width-wide`（1080px）被 `100%` 锁死，三档破栏画幅在主流笔记本上毫无视觉差异。
193. `[体验]` `apps/notes/src/styles/notes.css:321-323` `.blk-h2` 与 `.blk-h3` 未设置紧凑 `line-height`（如 `1.38`/`1.42`），继承正文 `1.78–1.82` 导致长标题折行后两行间距松散。
194. `[缺陷]` `apps/notes/src/styles/notes.css:324-338` `.blk-p`、`.blk-quote`、`.blk-callout`、`.blk-h1..3` 缺少 `overflow-wrap: break-word`，段落中出现超长 URL 或连续无空格字符串会冲破 `66ch` 阅读列宽。
195. `[缺陷]` `apps/notes/src/ui/editor.js:94` & `styles/notes.css` `.blk-list` 在 `notes.css` 中**完全没有任何样式定义**，依赖浏览器默认 `padding-left: 40px` 与默认段距，与暖纸论文的紧凑左对齐栅格不协调。
196. `[体验]` `apps/notes/src/ui/editor.js:238` & `packages/design-system/notes-themes.css:143-183` 学术章节自动编号 `data-numbered="on"` 在「记录（Record）」空间也强制生效，日常碎记里写 `# 标题` 会出现突兀的 `1.` 论文编号，应默认仅作用于 `kind === 'doc'`。
197. `[缺陷]` `apps/notes/src/ui/editor.js:135` & `packages/design-system/notes-themes.css:201-210` `@media print` 遗漏了 `.cal-pulse-strip`（未加 `no-print`）、`#notes-toast-root` 与 `.voice-player`（`<audio>` 打印成黑条），导出 PDF 时会混入无用界面元素。
198. `[缺陷]` `packages/design-system/notes-themes.css:186-239` & `domain/blocks.js:15-20` PDF 导出弹窗提供 4 个模板（`paper`/`editorial`/`clean`/`artboard`），但 `@media print` 中仅对 `clean` 和 `artboard` 定义了规则，**`paper` 与 `editorial` 打印样式完全无差异**，名不副实。
199. `[体验]` `apps/notes/src/domain/seed.js:165-282` 种子数据里 commit/comment 时间戳未按当前本地时钟生成（固定拼 `${today}T18:05:00Z`），东八区白天打开显示次日凌晨 02:05 穿越记录。
200. `[体验]` `apps/notes/src/main.js:292-308` 应用缺少 `beforeunload` 保护：当用户正在编辑正文块尚未提交，或 `store.state.offlineQueue.length > 0` 存在未上传云端的离线变更时，直接关闭标签页无任何防丢提醒。

---

## 三、学术论文排版、LaTeX 公式、Mermaid 图表与多色 Theme（201–300）
锚点：`packages/design-system/notes-themes.css`、`packages/design-system/tokens.css`、`packages/design-system/fonts.css`、`apps/notes/src/styles/notes.css`、`apps/notes/src/domain/blocks.js`、`apps/notes/src/domain/math-diagram.js`、`apps/notes/src/ui/editor.js`、`apps/notes/src/ui/panels.js`、`apps/notes/src/ui/actions.js`、`apps/notes/src/state/persistence.js`、`apps/notes/src/state/collab-ops.js`、`apps/notes/index.html`

### 3.1 论文测度、破栏画幅与三栏网格秩序（201–210）
201. `[缺陷]` `apps/notes/src/styles/notes.css:89-95` `.notes-workspace` 写死 `grid-template-columns: 240px minmax(0, 1fr) 260px`，即使 `renderMarginComments`（`panels.js:13-29`）在无批注或关闭批注时返回空字符串，右侧仍空占 `260px` 死列，导致正文偏左且白白浪费桌面宽屏空间。
202. `[缺陷]` `apps/notes/src/styles/notes.css:91,167-173` 在 1280px–1440px 常见笔记本屏上，三栏扣除左右 `240px + 260px` 与 `.note-stage` 左右 `56px` 内边距后中央列仅剩 `724px–884px`，导致 `.blk-wrap:has(.width-outset)`（`860px`）与 `.blk-wrap:has(.width-wide)`（`1080px`）双双被 `100%` 夹扁，Distill 四档破栏层次几乎完全失效。
203. `[缺陷]` `apps/notes/src/styles/notes.css:306-314` `.blk-toolbar` 使用 `position: absolute; right: -52px`，当块为 `width-wide` 或 `width-outset` 撑满 `.note-stage` 时，工具栏溢出 `.note-stage` 右侧 `28px` padding，直接与 `.margin-rail` 重叠或被视口裁切。
204. `[缺陷]` `apps/notes/src/styles/notes.css:167-173` 依赖 `:has(.width-outset)` / `:has(.width-wide)` 扩宽父容器，但 `editor.js:45` 对 `.blk-code` 硬编码 `width-outset`，而 `editor.js:48` 对 `.blk-math` 未输出任何 `width-*` 类，导致 `blk.width` 在代码块与公式块上均被忽略。
205. `[体验]` `apps/notes/src/styles/notes.css:156-165` 中 `.note-header` 与 `.note-abstract` 强制锁在 `--note-measure`，若文档处于 `wide`（`74ch`）或存在大标题时，缺少光学对齐与中英文混排 `text-wrap: pretty` / `text-wrap: balance`（`.note-title`、`.blk-h1..h3`）防末行孤字。
206. `[体验]` `apps/notes/src/styles/notes.css:143-146` `.note-stage` 底部写死 `padding-bottom: 110px`，在手机端带安全区（`env(safe-area-inset-bottom)`）或存在高 `.quick-record-bar` 时，文末 `.insert-strip` 与 References 容易被底部速记条半遮挡。
207. `[缺陷]` `apps/notes/src/styles/notes.css:1078-1085` 在 `max-width: 1120px` 隐藏 `.margin-rail` 后，桌面中屏（781–1120px）右侧批注完全消失且正文顶部无任何“切换至抽屉查看批注”提示，仅靠顶栏小图标角标提示发现性弱。
208. `[体验]` `docs/notes/design.md:75` 规划的桌面右侧「静默章节标尺（悬停展开大纲）」在 `editor.js` 与 `notes.css` 中完全缺失，长论文缺少目录导航与阅读进度锚点。
209. `[体验]` `apps/notes/src/styles/notes.css:148-154` `.note-article` 未设置 `hanging-punctuation: allow-end` 或中文标点避头尾控制，学术长文在 `Paper` 衬线模式下行末标点边缘不够齐整。
210. `[假设]` 在无右侧批注或开启「纯享阅读」时，可评估将 `.notes-workspace` 动态切换为 `240px minmax(0, 1fr)` 或居中单栏，使 `outset (860px)` / `wide (1080px)` 画板真正获得 Distill 破栏视觉呼吸感。

### 3.2 学术章节编号、页眉摘要与文末 References（211–220）
211. `[缺陷]` `packages/design-system/notes-themes.css:143-183` `.note-article[data-numbered="on"]` 仅在根节点重置 `sec-h1`、未重置 `sec-h2`/`sec-h3`；若文章以 `h2` 开头未先出现 `h1`，编号会错误输出 `0.1 `；若 `h1` 下直接跳到 `h3`，编号会错误输出 `1.0.1 `。
212. `[体验]` `packages/design-system/notes-themes.css:150-183` `.blk-h1::before` / `.blk-h2::before` / `.blk-h3::before` 为普通行内伪元素，标题折行时第二行文字回退到编号正下方而非与正文首字对齐，建议改用 `display: grid` 或悬挂缩进排版。
213. `[缺陷]` `apps/notes/src/ui/editor.js:165-177` 与 `apps/notes/src/styles/notes.css:643-651` 中 `renderReferencesFooter` 使用有序列表 `<ol>`，又在每个 `<li>` 内手工拼入 `<span class="ref-idx">[${idx + 1}]</span>` 且未设 `list-style: none`，导致文末参考文献同时渲染 `1. [1]` 双重编号。
214. `[缺陷]` `apps/notes/src/ui/editor.js:165-177` `renderReferencesFooter` 仅收集 `blk.kind === 'pocket_ref'` 块，未抽取正文段落内的外链 `[label](https://...)` 或双向引用（与 `docs/notes/design.md:74` 不符），且点击文末引用项无法跳转至对应文档或日程。
215. `[缺陷]` `apps/notes/src/ui/actions.js:76,82` 插入公式与图表时写死占位题注 `'Eq. · 数学公式'` 与 `'Fig. · Mermaid 矢量图'`，而 `notes-themes.css` 与 `editor.js` 均未实现 `Eq. N` / `Fig. N` / `Table N` 自动 CSS 计数器编号（违背 `docs/notes/design.md:76`）。
216. `[缺陷]` `apps/notes/src/ui/editor.js:209` 与 `apps/notes/src/styles/notes.css:181-188` `.note-title` 设置 `contenteditable="true"` 与 `outline: none`，键盘 Tab 聚焦时完全无焦点环（违背 WCAG 2.4.7），且未拦截 `Enter` 键（回车会在 `<h1>` 内插 `<div>/<br>`）与富文本粘贴（`paste` 会注入外部样式 HTML）。
217. `[缺陷]` `apps/notes/src/ui/editor.js:232-234` `.note-abstract` 仅静态渲染 `note.summary`，没有编辑入口，用户新建或修改长文后无法在界面中编写或更新论文摘要（Abstract / TL;DR）。
218. `[体验]` `apps/notes/src/ui/editor.js:198-218` `renderNoteHeader` 仅展示 `label · commit hash (count)` 与标签，缺失 `docs/notes/design.md:72` 要求的作者（`me / @agent`）与可读更新时间（`updated_at`），且 `note.tags` 不可点击筛选或增删。
219. `[缺陷]` `apps/notes/src/ui/editor.js:209` `note-title` 在 `main.js:176-179` 仅在 `focusout` 时 `setTimeout(() => store.renameActiveTitle(txt), 0)` 保存，但若用户清空标题再失焦，`store.js:308` 静默忽略且 DOM 停留在空白标题直至下次重绘，造成视图与状态不一致。
220. `[体验]` `apps/notes/src/styles/notes.css:209-215` `.policy-tag` 与 `.meta-tag` 在 `note-meta-line` 中缺少与「文档写保护切换（`direct / review / locked`）」的交互绑定，用户无法直接点击切换审阅保护状态。

### 3.3 正文 Block 排版覆盖度与 Typora 就地编辑（221–230）
221. `[缺陷]` `apps/notes/src/ui/editor.js:30-96` `READ_RENDERERS` 缺少 `docs/notes/design.md:111` 定义的核心块类型 `table` 与 `divider`，传入此类块时全部降级成 `<p class="blk-p">` 原始文本。
222. `[缺陷]` `apps/notes/src/ui/editor.js:12,39-42` `VALID_TONES` 声明了 `note / tip / important / warning / accent` 五种提示框语义，但 `apps/notes/src/styles/notes.css:332-343` 仅定义了 `.blk-callout` 与 `.blk-callout.tone-accent`，其余 `tip`（应为松烟绿）、`warning`、`important` 均无差异化样式。
223. `[缺陷]` `apps/notes/src/ui/editor.js:86-95` `list` 渲染器将所有列表硬编码为无序 `<ul>`，不支持有序列表（`1. `），且对 `blocks.js:172` 允许输入的任务列表 `- [ ] ` 仅剥离 `- ` 保留裸文字 `[ ] `，无法渲染可勾选复选框。
224. `[缺陷]` `apps/notes/src/styles/notes.css` 缺失 `.blk-list` 专属样式定义，导致 `<ul>` 使用浏览器默认 `margin: 1em 0; padding-left: 40px`，列表项与正文左缘和 `--note-gap` 垂直节奏脱节。
225. `[缺陷]` `apps/notes/src/ui/editor.js:43-46` 与 `apps/notes/src/styles/notes.css:345-362` 中 `.code-lang` 以 `position: absolute; top: 8px; right: 12px` 置于可横向滚动的 `<pre class="blk-code">` 内，不仅会遮挡长首行代码，且向右滚动时语言标签随内容滚走；同时代码块缺少一键复制按钮。
226. `[缺陷]` `apps/notes/src/ui/editor.js:110-114` Typora 编辑态 `<textarea class="typora-input">` 仅呈现 `blk.text` / `blk.content`，无法就地修改 `heading` 的层级（`h1/h2/h3`）、`code` 的语言（`props.lang`）、`callout` 的语义色（`props.tone`）以及 `math/diagram/media` 的题注（`caption`）。
227. `[缺陷]` `apps/notes/src/main.js:57-63` `restoreFocusAfterRender` 在进入块编辑态时强行 `ta.setSelectionRange(ta.value.length, ta.value.length)`，点击段落中间想改一个字时光标却被弹到段尾，破坏 Typora 原位手感。
228. `[缺陷]` `apps/notes/src/main.js:181-192` `handleFocusOut` 用 `setTimeout(..., 0)` 提交块编辑，若用户在编辑态按 `Escape`（`main.js:216-231`），`Escape` 会先清空 `editingBlockId` 再触发 `focusout`，导致未保存修改被无声丢弃且无确认提示。
229. `[缺陷]` `apps/notes/src/domain/blocks.js:98-132` `renderInlineMarkdown` 使用 `\u0000S${slots.length}\u0000` 占位符，未对原文中已存在的 `\u0000` 字符转义，恶意或异常文本可伪造占位符注入其他已暂存的 HTML 片段；且不支持删除线 `~~text~~` 与脚注引用 `[^1]`。
230. `[体验]` `apps/notes/src/ui/editor.js:112` `typora-input` 行数仅按 `\n` 数量计算 `raw.split('\n').length + 1`，单行长段落软折行后依然只给 2 行高度，被迫在窄文本框内滚动阅读。

### 3.4 LaTeX 数学公式解析引擎缺陷（231–240）
231. `[缺陷]` `apps/notes/src/domain/blocks.js:78-82` `formatLatexTokens` 用单次非递归正则 `/\\frac\{([^{}]+)\}\{([^{}]+)\}/g` 匹配分式，无法解析任何嵌套花括号表达式——导致 `apps/notes/src/ui/actions.js:75` 内置「+ 公式」按钮默认模板 `\int_0^\infty e^{-x^2} dx = \frac{\sqrt{\pi}}{2}` 直接渲染失败，页面裸露源码 `\frac{√π}{2}`！
232. `[缺陷]` `apps/notes/src/domain/blocks.js:89-90` 单字符上下标正则 `/\^([a-zA-Z0-9])/g` 与 `/_([a-zA-Z0-9])/g` 仅匹配 ASCII 字母数字，且执行在 `GREEK` 替换（`L75-77`）之后，导致 `\int_0^\infty` 中的 `^\infty`（已转为 `^∞`）无法被识别为上标，直接裸露 `^∞`！
233. `[缺陷]` `apps/notes/src/domain/blocks.js:87-88` 花括号上下标正则 `/\^\{([^{}]+)\}/g` 同样禁止嵌套花括号，遇到学术常见写法如 `e^{-x^{2n}}`、`a_{i_{k}}` 或 `x^{\frac{1}{2}}` 时完全失效，原样输出原始 LaTeX 大括号。
234. `[缺陷]` `apps/notes/src/domain/blocks.js:83-86` `\sqrt` 正则不支持带根指数的可选参数 `\sqrt[n]{x}`，也不支持内部嵌套分式/上下标（如 `\sqrt{\frac{a}{b}}`、`seed` 外的标准差公式 `\sqrt{\sum_{i=1}^n x_i^2}`）。
235. `[缺陷]` `apps/notes/src/domain/blocks.js:38-68` `GREEK` 符号表仅收录 29 个符号，大量学术高频命令如 `\partial`、`\nabla`、`\forall`、`\exists`、`\subset`、`\cup`、`\cap`、`\Rightarrow`、`\iff`、`\equiv`、`\propto`、`\ldots`、`\cdots`、`\dots`、`\leq`、`\geq`、`\mathbb{R}`、`\mathcal{O}`、`\text{...}`、`\mathrm{...}`、`\mathbf{...}`、`\hat{x}`、`\bar{x}`、`\vec{v}`、`\lim`、`\log`、`\sin`、`\cos` 均原样输出反斜杠源码。
236. `[缺陷]` `apps/notes/src/domain/blocks.js:74-96` 完全不支持多行对齐环境（`\begin{aligned}...\end{aligned}`）、矩阵（`\begin{bmatrix}...\end{bmatrix}`）、分段函数（`\begin{cases}...\end{cases}`）与自适应括号（`\left( ... \right)`），与 `docs/notes/design.md:76` 承诺的「内置 KaTeX 渲染」差距悬殊。
237. `[缺陷]` `apps/notes/src/domain/blocks.js:109-111` `renderInlineMarkdown` 使用 `/\$([^$\n]+)\$/g` 解析行内公式，未过滤前后空格或数字货币语境，导致正常中文/英文财务记录如 `今天花了 $5 买咖啡，$10 吃午饭` 被错误吞并为行内斜体数学公式。
238. `[缺陷]` `apps/notes/src/domain/blocks.js:75-77` 命令替换后未保留与后续字母的语义边界，且对 `\\`（LaTeX 换行）、`\,`、`\;`、`\quad`、`\%`、`\{`、`\}` 等转义控制符毫无处理，遇到转义花括号 `\{a, b\}` 会破坏外层正则匹配并残留反斜杠。
239. `[缺陷]` `apps/notes/src/domain/blocks.js:94-96` `renderLatexHtml` 先执行 `escapeHtml` 把单引号 `'` 转成 `&#39;`、连字符保持 `-`，导致导数 `f'(x)` 渲染为直引号而非数学撇号 `′`，负号 `-x` 渲染为短连字符而非数学减号 `−`。
240. `[缺陷]` `apps/notes/src/domain/blocks.js:165-171` `parseQuickInput` 仅在单行首尾均为 `$$` 时才识别为 `math` 块，不支持多行粘贴的 `$$\n...\n$$` 块级公式，也不支持在普通段落内自动识别 `$$...$$`。

### 3.5 LaTeX 公式视觉排版、溢出防护与无障碍（241–250）
241. `[缺陷]` `apps/notes/src/domain/blocks.js:85` 为根号生成 `<span class="math-sqrt">√<span class="math-rad">$1</span></span>`，但 `apps/notes/src/styles/notes.css` 与 `notes-themes.css` 中完全没有定义 `.math-sqrt` 与 `.math-rad` 样式，被开方数顶部缺少根号横线（vinculum），视觉上像普通符号 `√x + 1` 极易产生运算优先级歧义。
242. `[缺陷]` `apps/notes/src/styles/notes.css:364-371` `.blk-math` 未设置 `overflow-x: auto`，当公式较长（如长求和、展开式）在 360px–390px 手机端会直接撑破 `.note-article` 引发整页横向滚动。
243. `[缺陷]` `apps/notes/src/styles/notes.css:1021-1025` `.inline-math` 强行设置 `font-style: italic`，导致公式内的数字（`0-9`）、运算符（`+ = ∑ ∫`）与罗马函数名（`dx`、`sin`）全部倾斜；且 `fonts.css` 未内置斜体字体文件，浏览器被迫合成劣质假斜体（faux italic）。
244. `[体验]` `apps/notes/src/styles/notes.css:378-390` `.math-frac` 与 `.math-den` 缺少 `line-height: 1.25` 与分子分母水平 `padding: 0 3px`，嵌套在 `.note-article` 默认 `line-height: 1.78` 下分式上下间距过大松散，且分数线贴死分母顶端。
245. `[体验]` `apps/notes/src/styles/notes.css:373-376` `.math-display` 对 `\sum_{i=1}^{n}` / `\int_0^\infty` 的上下限仅渲染在右侧（行内样式），缺少论文级展示模式（display style）将大型算子上下限居中排布于算子正上方/正下方。
246. `[体验]` `apps/notes/src/ui/editor.js:47-49` 公式块 `.blk-math` 缺少论文常见的右对齐公式编号位（如 `(1)`）与点击复制原始 LaTeX 源码的微按钮。
247. `[缺陷]` `apps/notes/src/ui/editor.js:48` 与 `blocks.js:110` 渲染的块级与行内公式均缺失 `role="math"` 与 `aria-label`（应填入原始 LaTeX 或可读朗读文本），屏幕阅读器只能逐片段乱读 `span/sup/sub`。
248. `[体验]` `apps/notes/src/ui/editor.js:110-114` 编辑 `math` 块时点击直接整块变成纯文本 `<textarea>`，缺少 Typora 风格的「源码输入框 + 下方实时预览」联动，修改复杂公式必须反复失焦/重点击才能看到排版结果。
249. `[性能]` `apps/notes/src/domain/blocks.js:74-96` 每次 `renderApp`（任何无关操作如开抽屉、弹 Toast）都对整篇文章所有公式重新执行 7 轮正则替换，未按公式原串做轻量缓存（memoize）。
250. `[假设]` 可引入离线精简版 KaTeX（按需懒加载，含 WOFF2 数学字体子集，仅在文档含 `math` 块或行内 `$...$` 时加载），既满足 `docs/notes/design.md:76` 的学术出版标准，又保持无公式文档零首屏体积开销。

### 3.6 Mermaid 语法解析器覆盖度与容错（251–260）
251. `[缺陷]` `apps/notes/src/domain/math-diagram.js:5` `NODE_TOKEN_RE = /^(?:\|([^|]+)\|\s*)?([A-Za-z0-9_]+)(?:\[([^\]]+)\])?$/` 仅支持方括号 `[Label]` 节点，不支持 Mermaid 最常用的圆角 `A(文本)`、菱形决策 `A{条件}`、体育场 `A([起止])`、圆形 `A((节点))`、圆柱数据库 `A[(DB)]` 与带引号标签 `A["带(括号)标签"]`，遇到任一写法整行边直接静默丢弃（`L35-37`）。
252. `[缺陷]` `apps/notes/src/domain/math-diagram.js:5` 节点 ID 仅允许 `[A-Za-z0-9_]+`，不支持 Mermaid 合法且常见的短横线 ID（如 `pocket-cloud`、`work-agent`）与行尾分号 `;`，一旦包含连字符或分号立即解析失败。
253. `[缺陷]` `apps/notes/src/domain/math-diagram.js:25-28,55` 仅识别 `-->` 一种连线语法，完全不支持虚线箭头 `-.->`、粗箭头 `==>`、无箭头连线 `---`、双向箭头 `<-->` 以及内联边标签写法 `A -- 标签 --> B`。
254. `[缺陷]` `apps/notes/src/domain/math-diagram.js:49-51` `parseMermaidFlow` 仅检测 `lines[0]` 是否匹配 `TD|TB`，若首行是空行或 Mermaid 注释 `%% comment`，方向声明会被完全忽略并退回 `LR`；同时完全不支持 `RL`（右到左）与 `BT`（底到顶）方向。
255. `[缺陷]` `apps/notes/src/domain/math-diagram.js:54-58` 仅处理包含 `-->` 的行，完全忽略独立节点声明行（如 `A[仅声明节点]`）、`subgraph ... end` 分组块、`style` / `classDef` 样式指令及 `%%` 注释行（若注释行里恰含 `-->` 甚至会被误解析成图节点！）。
256. `[缺陷]` `apps/notes/src/domain/math-diagram.js:47-60` 除 `graph/flowchart` 极小子集外，完全不支持 `sequenceDiagram`（时序图）、`stateDiagram-v2`（状态图）、`classDiagram`（类图）、`erDiagram`（ER 图）与 `gantt`（甘特图），输入后全部静默降级为无提示的 `<pre class="diagram-fallback">`。
257. `[缺陷]` `apps/notes/src/domain/math-diagram.js:24-45` `parseChainedEdgeLine` 中若链式连线 `A --> B --> C` 后半段某个节点语法不合法，循环在前几段已将 `A`、`B` 和边 `A->B` 写入 `nodesMap` 与 `edges` 后才 `return`，产生半残缺的静默错误图而非回滚或报语法错误位置。
258. `[缺陷]` `apps/notes/src/domain/math-diagram.js:109-111` 降级分支 `<pre class="diagram-fallback">` 未提供任何错误原因说明或行号诊断，用户分不清是「源码还在输入」还是「该 Mermaid 语法不被支持」。
259. `[缺陷]` `apps/notes/src/domain/math-diagram.js:25` 边标签内若本身包含 `-->` 或 `|` 字符，`line.split(/\s*-->\s*/)` 与 `\|([^|]+)\|` 会直接错切导致节点丢失。
260. `[安全]` `apps/notes/src/domain/math-diagram.js:106-136` 未对节点数与边数设上限，若恶意或异常 Agent 写入数千行 Mermaid，将一次性拼出巨型 SVG 字符串阻塞主线程渲染。

### 3.7 Mermaid SVG 布局算法、连线与交互缺失（261–270）
261. `[缺陷]` `apps/notes/src/domain/math-diagram.js:96-104` `layoutGraphNodes` 在 `LR` 模式下将所有节点死板排成单行（`y = 36, x = 28 + idx * 220`），不做 DAG 分层拓扑排布；超过 5 个节点时 `viewBox` 宽度破千，缩放进正文列后字号缩成不可读的蚂蚁字。
262. `[缺陷]` `apps/notes/src/domain/math-diagram.js:99-100` `layoutGraphNodes` 在 `TD` 模式下按 `x = 40 + (idx % 2) * 220; y = 28 + idx * 92` 机械左右锯齿交替，即使简单的单链 `A -> B -> C` 也会扭曲成斜向之字形，且无法按层级并列展示同层分支节点。
263. `[缺陷]` `apps/notes/src/domain/math-diagram.js:62-82` `drawSvgEdge` 仅画直连 `<line>` 且固定锚点（`LR` 恒从 `a` 右侧连到 `b` 左侧），导致回边（`C --> A`）、跨层跳跃边（`A --> C`）和自环（`A --> A`）全部直接横穿中间节点的方框与文字！
264. `[缺陷]` `apps/notes/src/domain/math-diagram.js:72-76` 边标签 `<text>` 背后无纸色遮罩 `<rect>`，在斜向或竖向连线上箭头线段会直接划穿文字本身，严重降低可读性；且两点间存在多条边时线段与标签完全重叠。
265. `[缺陷]` `apps/notes/src/domain/math-diagram.js:84-94,113` 节点宽高写死 `nw: 164, nh: 46`，未按 `node.label` 长度动态扩宽或折行，超过约 11 个汉字或 20 个英文字符即直接溢出矩形边框。
266. `[缺陷]` `apps/notes/src/domain/math-diagram.js:121-126` 机械地把解析顺序最后一个节点（`isLast: i === graph.nodes.length - 1`）染成朱砂强调色，当图存在多分支汇合或节点声明顺序非执行顺序时，会错误高亮无关分支节点。
267. `[缺陷]` `apps/notes/src/domain/math-diagram.js:7-13,112` `hashMarkerId` 仅对 Mermaid 源码做哈希作为 SVG `<marker id="...">`，同篇文档若出现两张相同源码的图表，DOM 中会产生重复 `id`（违反 HTML 规范，隐藏其中一个时另一个箭头可能消失），应混入 `blk.id`。
268. `[缺陷]` `apps/notes/src/ui/editor.js:50-53` `diagram` 块完全缺失 `.canvas-bar` 工具栏——没有 `docs/notes/design.md:103,126` 要求的「画幅切换（`body/outset/wide`）」「源码 / 渲染切换」「全屏浏览」「SVG 导出」与「滚轮缩放 / 拖拽平移」，点击图表任意处直接整图消失变成原始 `<textarea>`。
269. `[缺陷]` `apps/notes/src/domain/math-diagram.js:131` `<svg ... aria-label="Diagram">` 硬编码英文泛称，未传入 `blk.props?.title` / `blk.caption` / `blk.summary`，无障碍读屏无法获知图表语义。
270. `[体验]` `apps/notes/src/styles/notes.css:454-462,544-548` `.blk-diagram-card` 未提供内部 `padding` 与横向滚动容器，宽图在移动端强行等比缩小至 `100%` 容器宽，建议窄屏下允许横向平移/双指缩放或给出 `min-width` 滚动。

### 3.8 五色纸墨 Theme、对比度与暗色令牌一致性（271–280）
271. `[缺陷]` `packages/design-system/notes-themes.css:13` 暖亚麻纸 `linen` 的 `--ink-3: #787166` 在 `--paper: #f6f3ec` 上对比度约 `4.35:1`，在 `--subtle: #ede7db`（如 `.canvas-bar` 的 `.canvas-meta`）上更跌至 `3.95:1`，均未达 WCAG AA `4.5:1`（反观 `tokens.css:10` 为达标的 `#6e675c`）。
272. `[缺陷]` `packages/design-system/notes-themes.css:58,76,94` 象牙 `ivory` 的 `--ink-3: #76726a`（在 `--subtle: #f3f1ea` 上 `4.29:1`）、青岚 `sage` 的 `--ink-3: #6c776f`（在 `--subtle: #e3eae0` 上 `3.92:1`）、暖棕暗夜 `sepia-dark` 的 `--ink-3: #968978`（在 `--subtle: #312c27` 上 `3.95:1`）均不满足小号辅助文字 `>= 4.5:1` 对比度红线。
273. `[缺陷]` `packages/design-system/notes-themes.css:31-49,87-105` 暗色主题 `charcoal` 与 `sepia-dark` 未覆写 `tokens.css:5-17` 继承来的浅色令牌 `--elev-1`、`--line-hair`、`--line-ctrl`、`--well`、`--bar`，且 Notes 永远不设置 `body[data-theme="black"]`（`tokens.css:36`），导致共享令牌在暗色主题下仍为浅色半透明值。
274. `[缺陷]` `packages/design-system/notes-themes.css:28,48,66,84,104` `color-scheme: light/dark` 仅写在 `body[data-note-theme=...]` 上而非 `:root` / `html`，Chrome/Safari 的页面级滚动条与橡皮筋回弹底色在 `charcoal` / `sepia-dark` 夜间主题下依然发白刺眼。
275. `[缺陷]` `apps/notes/index.html` 与 `apps/notes/src/main.js:25-33` 缺失 `<meta name="theme-color">` 及切换主题时的动态同步逻辑，Android / iOS 浏览器顶部地址栏与状态栏在深色纸面下保持刺眼浅色。
276. `[缺陷]` `apps/notes/src/styles/notes.css:86` `.space-tab.is-active` 硬编码浅色阴影 `box-shadow: 0 1px 2px rgba(26, 25, 23, 0.08)`，在 `charcoal` 与 `sepia-dark` 下几乎不可见，应改为复用主题化的 `--elev-1` 或细边框。
277. `[缺陷]` `apps/notes/src/styles/notes.css:1128-1135` `@media (prefers-reduced-motion: reduce)` 将全局 `transition-duration` 暴力设为 `0.01ms !important`，违背 `docs/design-standard.md:153`「仅关闭位移/缩放动画，保留 `80ms` 色彩过渡」的规范。
278. `[体验]` `apps/notes/src/ui/panels.js:241-272` 与 `apps/notes/src/state/persistence.js:5-14` 缺少「跟随系统（`prefers-color-scheme`）」主题模式选项（违背 `docs/design-standard.md:153`），白天夜间只能每次手动打开弹窗切换。
279. `[体验]` `apps/notes/src/ui/panels.js:243-245` 主题选择仅显示纯文字按钮（`暖亚麻纸 / 象牙论文 / 青岚护眼 / 夜间炭纸 / 暖棕暗夜`），缺少纸底 + 主墨 + 朱砂/松烟印泥双圆点的色卡微预览，切换前无法直观感知色温差异。
280. `[缺陷]` `apps/notes/src/styles/notes.css:679-711` 所有按钮（`.primary-btn`、`.mini-btn`、`.icon-btn`、`.chip-opt`、`.side-note-btn`）均缺失 `:focus-visible` 键盘焦点指示与 `@media (hover: hover)` 包裹的悬停态，触屏点击后可能滞留 hover 态且键盘导航难以定位。

### 3.9 排版预设正交配置、字体回退与设置弹窗（281–290）
281. `[缺陷]` `apps/notes/src/state/collab-ops.js:132` `PRESET_DEFAULTS.paper` 将 `measure` 设为 `'paper'`（`64ch`），而 `apps/notes/src/ui/panels.js:252-265` `renderThemeModal` 的列宽选项仅列出 `narrow / balanced / wide`，缺失 `paper (64ch)` 选项——导致用户点选「论文 Paper」预设后，列宽栏所有按钮均呈未选中态！
282. `[缺陷]` `apps/notes/src/ui/panels.js:263` 将 `measure:wide` 文案标为 `76ch 宽栏`（与 `docs/notes/design.md:93` 一致），但 `packages/design-system/notes-themes.css:140` 实际写的是 `--note-measure: 74ch`，名实不符。
283. `[缺陷]` `packages/design-system/notes-themes.css:134-136` 定义了 `body[data-note-size="sm|md|lg"]`（`15px / 16.5px / 17.5px`），`persistence.js:9` 与 `collab-ops.js:132-134` 也维护了 `size`，但 `panels.js:241-272` `renderThemeModal` 完全没有提供字号档位（小 / 中 / 大）和「显示/隐藏页边批注（`showComments`）」切换控件，导致已有能力在 UI 中成为死代码。
284. `[缺陷]` `apps/notes/src/state/persistence.js:5-14` 与 `apps/notes/index.html:12` 默认 `preset: 'paper'` 但同时写死 `font: 'sans'` 与 `measure: 'balanced'`，因 `notes-themes.css:132-140` 后置规则覆盖了 `L108-114` 的 `body[data-note-preset="paper"]`，首次打开 Notes 时号称选中的「论文 Paper」预设既不是衬线字体也不是 `64ch` 论文测度！
285. `[缺陷]` `packages/design-system/notes-themes.css:22` `--serif: "Iowan Old Style", "Songti SC", "Noto Serif CJK SC", Georgia, serif` 缺少 Windows 端中文字体回退（如 `"Source Han Serif SC"`, `"STSong"`, `"SimSun"`）与 Android/鸿蒙端衬线回退，在 Windows/Android 切至「论文衬线 Serif」时英文变衬线、中文却退回无衬线或发虚宋体。
286. `[体验]` `packages/design-system/fonts.css:1-52` 仅打包了 `IBM Plex Mono / Sans` 的 normal（非斜体）字重，正文 `*斜体*`（`<em>`）与 `.inline-math` 在所有平台都被浏览器强行合成假斜体，英文论文排版质感受损。
287. `[缺陷]` `apps/notes/src/state/store.js:112-119` `updatePrefs` 在用户切换 `preset` 时通过 `PRESET_DEFAULTS` 静默覆盖 `font / size / measure`，却不把 `numbered` 与 `Paper` 预设做清晰联动，也未在 UI 上告知「切换预设将同步更新字体与列宽」。
288. `[体验]` `apps/notes/src/ui/panels.js:252-265` 把互斥单选的「列宽（60ch / 68ch / 76ch）」与独立布尔开关「章节自动编号」混塞在同一个 `.pref-group` 的 `.chip-grid` 里，语义混淆且视觉上无法一眼区分单选组与复选开关。
289. `[体验]` `apps/notes/src/styles/notes.css:891-943` 主题/排版弹窗打开时居中遮挡整篇正文（`.modal-backdrop` 居中弹窗），用户点击不同主题、字体或列宽时完全看不见背后正文的实时排版变化，改为右侧轻抽屉或顶部浮条体验会好得多。
290. `[体验]` `apps/notes/src/state/persistence.js:16-32` 未校验从 `localStorage` 读回的 `prefs.theme` / `prefs.preset` / `prefs.measure` 是否在白名单枚举内，旧版本残留或被篡改的非法值会导致 `data-note-theme` 命中失败而失去全部主题样式。

### 3.10 多模板 PDF / 打印导出与纸面保真（291–300）
291. `[缺陷]` `packages/design-system/notes-themes.css:217-224` `@media print` 下 `body[data-pdf-template="clean"]` 仅覆写了 `--paper / --card / --subtle / --ink / --ink-2 / --border`，遗漏了 `--code-bg`、`--ink-3`、`--rule`、`--vermilion`、`--pine`！当用户在夜间炭纸/暖棕暗夜下选择「Clean 纯白」导出 PDF 时，代码块变成 `#24221f` 深黑底配 `#111111` 黑字，彻底不可读！
292. `[缺陷]` `packages/design-system/notes-themes.css:186-239` 虽然 `panels.js:274-287` 提供 `paper / editorial / clean / artboard` 四个 PDF 模板卡片，但 `@media print` 里完全没有 `body[data-pdf-template="paper"]` 和 `body[data-pdf-template="editorial"]` 的差异化打印规则，两者打印效果完全相同。
293. `[缺陷]` `packages/design-system/notes-themes.css:231-238` 打印样式仅给卡片/代码块/公式加了 `break-inside: avoid`，但未给 `.blk-h1, .blk-h2, .blk-h3` 和 `.note-header` 设置 `break-after: avoid; page-break-after: avoid;`，也未给 `.blk-p` 设置 `orphans: 3; widows: 3;`，长论文导出 PDF 极易出现孤立标题挂在页底。
294. `[缺陷]` `apps/notes/src/main.js:113-125` 挂载的 `#notes-toast-root` / `.notes-toast` 未添加 `.no-print` 类且未列入 `notes-themes.css:201-210` 打印隐藏清单，若导出前刚触发过操作提示，黑色 Toast 胶囊会直接被印进 PDF 页面中。
295. `[缺陷]` `apps/notes/src/ui/actions.js:172-176` `triggerPrint` 仅关闭弹窗并在 `60ms` 后裸调 `window.print()`，完全缺失 `docs/notes/design.md:174` 规划的分页预览、封面/目录开关、页眉页脚页码与「页边批注转脚注/侧栏」打印选项（目前批注被 `.no-print` 彻底丢弃）。
296. `[缺陷]` `packages/design-system/notes-themes.css:217-224` 与 `apps/notes/src/ui/canvas-html.js:39-44` 存在割裂：在暗色主题下选择 `Clean` 纯白模板打印时，HTML 沙箱 iframe 的 `srcdoc` 内部仍硬编码着暗色 `--paper/#191816`，导致白纸 PDF 中突兀嵌着一块黑底画板。
297. `[缺陷]` `apps/notes/src/styles/notes.css:352,461` 打印时 `.blk-code`（`overflow-x: auto`）与 `.blk-canvas-card`（`overflow: hidden`）未改写为 `white-space: pre-wrap; word-break: break-word;` 与合理高度释放，导致长代码行在 PDF 中被无情截断、超高画板内容丢失。
298. `[缺陷]` `packages/design-system/notes-themes.css:188-191` `@page artboard { size: landscape; }` 配合 `body[data-pdf-template="artboard"] { page: artboard; }` 在部分 WebKit/Safari 及 Android WebView 打印引擎中对 named `@page` 支持不完整，且 `Artboard` 模板未放大 `.blk-canvas-card` / `.blk-board-card` 的页内占幅。
299. `[缺陷]` `apps/notes/src/domain/blocks.js:248-275` `exportNoteMarkdown` 导出的 Markdown 对 `whiteboard`、`callout`、`list`、`media`、`pocket_ref` 均未在 `MD_FORMATTERS` 中定义格式，导致自由白板直接导出为空字符串（`blk.text || ''`）、语音/图片与引用丢失结构元数据，且所有块的 `caption` 全部丢失。
300. `[体验]` `apps/notes/src/ui/actions.js:177-196` 导出文件名使用内部 ID（`${note.note_id}.md`、`${note.note_id}.git-bundle.json`）而非清洗后的文档标题 + 日期，用户本地下载目录里全是难以辨认的 `doc_a1b2c3d4.md`。

---

## 四、HTML 交互画板沙箱与自由手绘白板（301–400）
锚点：`apps/notes/src/ui/canvas-html.js`、`apps/notes/src/ui/whiteboard.js`、`apps/notes/src/domain/math-diagram.js`、`apps/notes/src/ui/editor.js`、`apps/notes/src/ui/actions.js`、`apps/notes/src/main.js`、`apps/notes/src/styles/notes.css`、`apps/notes/src/ui/panels.js`、`apps/notes/src/domain/seed.js`

### 4.1 HTML 沙箱安全边界、CSP 与脚本隔离（301–310）
301. `[安全]` `apps/notes/src/ui/canvas-html.js:39-72` `buildSandboxedSrcdoc` 未在 `<head>` 顶部注入 `<meta http-equiv="Content-Security-Policy">` 策略，沙箱内任意 Agent/外部 HTML 均可加载第三方外链脚本、发起 `fetch` / `WebSocket` / `<img>` 数据外泄或嵌套外部恶意 `<iframe>`。
302. `[安全]` `apps/notes/src/ui/canvas-html.js:65-67` 使用 `src.replace(/<\/head>/i, () => ...)` 在首个 `</head>` 前注入 bridge，若 `rawHtml` 的 HTML 注释（`<!-- </head> -->`）或 `<script>` 字符串字面量内包含 `</head>`，bridge 的 `<style>/<script>` 将被错误注入注释或脚本中，轻则高度/主题失效，重则引发脚本结构破坏。
303. `[安全]` `apps/notes/src/ui/canvas-html.js:65-67` 将 bridge 注入在 `</head>` 之前（即用户 `<head>` 之后），恶意画板可在 `<head>` 顶部提前篡改 `ResizeObserver`、`parent.postMessage` 或注入 `<base href="https://attacker.tld">`，劫持相对路径与高度通信桥，应改为紧跟 `<head>` 起始处注入并锁定 CSP。
304. `[安全]` `apps/notes/src/ui/canvas-html.js:84` `<iframe>` 虽然设置了 `sandbox="allow-scripts"`，但缺少 `referrerpolicy="no-referrer"` 与权限隔离属性 `allow="camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; usb 'none'"`，未能做到纵深防泄漏与硬件权限零暴露。
305. `[安全]` `apps/notes/src/ui/canvas-html.js:109-133` `bindCanvasHeightListener` 未校验 `event.origin === 'null'`（沙箱不透明源的特征），虽然比对了 `frame.contentWindow === event.source`，补充 `event.origin !== 'null'` 检查可进一步封堵异常跨上下文消息伪造。
306. `[安全]` `apps/notes/src/ui/canvas-html.js:105-134` `bindCanvasHeightListener` 没有幂等防重入保护，重复挂载或测试中多次调用会叠加多个全局 `window` `message` 监听器，造成内存泄漏与重复高度写入。
307. `[安全]` `apps/notes/src/ui/canvas-html.js:45-48` `safeIdLiteral` 仅转义了 `<`（`\u003c`），未转义 Unicode 行分隔符 `\u2028` / `\u2029` 或 `-->`，在极端块 ID 场景下存在内联 `<script>` 语法截断隐患。
308. `[安全]` `apps/notes/src/ui/canvas-html.js:55` 沙箱内部以 `parent.postMessage(..., '*')` 发送消息，虽然不透明源无法获知父 origin，但缺乏每次渲染生成的随机 `nonce` 令牌绑定，无法区分旧渲染帧延迟到达的过期高度消息。
309. `[体验]` `apps/notes/src/ui/canvas-html.js:84` `sandbox="allow-scripts"` 默认拦截 `alert()`、`confirm()`、`<form>` 提交与 `target="_blank"` 链接跳转，但画板工具栏与空态没有任何安全边界提示，Agent 生成带表单/下载按钮的交互画板点击无反应时用户一头雾水。
310. `[安全]` `apps/notes/src/ui/actions.js:218-220` `downloadHtml` 直接将未经声明的 `blk.content` 导出为本地 `.html` 文件，一旦用户双击在 `file://` 或本地打开，该 HTML 将脱离 `sandbox="allow-scripts"` 保护以完全权限运行，导出前应提示或可选附带严格 CSP 头。

### 4.2 HTML 画板高度同步协议与无限增长漏洞（311–320）
311. `[缺陷]` `apps/notes/src/ui/canvas-html.js:54-60,125-129` 存在严重的**无限增高正反馈死循环漏洞**：子页面用 `ResizeObserver` 监听 `document.documentElement` 并上报 `Math.max(120, document.documentElement.scrollHeight, ...)`，父页面却无条件加 `+ 4` 写入 `frame.style.height = clamped + 'px'`——iframe 变高 4px → `documentElement` 跟着变高 4px → 再次触发 `ResizeObserver` → 再加 4px，直至一路狂飙撞死在 `1800px` 上限！
312. `[缺陷]` `apps/notes/src/ui/canvas-html.js:54` 用 `document.documentElement.scrollHeight` 测量内容高度，当画板内折叠面板/筛选器收起使内容变矮时，由于 `documentElement` 仍被父级已设定的高 `iframe.style.height` 撑住，画板**只能增高、永远无法回缩**，底部留下大片难看空白！应改为测量内容包裹容器的 `getBoundingClientRect().height` 或 `body` 子节点底缘。
313. `[性能]` `apps/notes/src/ui/canvas-html.js:53-62,109-133` 高度上报与父级接收均无防抖/节流（`requestAnimationFrame` 合并）及同值短路（`if (frame.style.height === next) return`），恶意或带动画的画板每帧发 `postMessage` 可直接把父页面主线程拖死在连续回流（layout thrashing）中。
314. `[缺陷]` `apps/notes/src/ui/canvas-html.js:125-129` 与 `apps/notes/src/styles/notes.css:483-487` 在全屏态（`.is-fullscreen`）下 `canvas-iframe` 被 CSS 强制 `height: 100% !important`，但 `bindCanvasHeightListener` 仍持续把全屏视口高度写入内联 `frame.style.height`，退出全屏后 iframe 被死锁在巨高尺寸无法恢复原高度！
315. `[缺陷]` `apps/notes/src/ui/canvas-html.js:127` 将画板最大高度硬截断在 `1800px`，但超长报告撞顶后没有任何提示或「展开全屏阅读」引导，且 iframe 内部出现垂直滚动条形成双滚动条体验。
316. `[缺陷]` `apps/notes/src/ui/canvas-html.js:50` 注入样式 `html,body{box-sizing:border-box;overflow-x:auto;}` 仅把 `overflow-x: auto` 加在 `html,body` 上，却未重置默认 `body` margin 或避免子元素 `100vh` 撑爆 iframe（在动态增高 iframe 中使用 `100vh` 会立即引发高度震荡）。
317. `[体验]` `apps/notes/src/ui/canvas-html.js:61` 首屏仅靠 `load` 与硬编码 `setTimeout(ping, 60)` 触发，对于异步渲染图表（Canvas/SVG 延迟绘制、图片加载）前存在明显高度跳动，且缺少初始高度持久化（`blk.props.last_height`）防重绘闪烁。
318. `[缺陷]` `apps/notes/src/ui/canvas-html.js:117-120` 每次收到任何 `pocket-canvas-height` 消息都执行全文档 `document.querySelectorAll('iframe[data-canvas-frame]')` 遍历，多画板长文场景存在不必要的 DOM 扫描，且未检查 `frame.isConnected`。
319. `[缺陷]` `apps/notes/src/ui/canvas-html.js:69-71` 当 `rawHtml` 是完整文档但不含 `</head>`（例如仅有 `<body>...</body>` 或 `<!doctype html><html><body>...`）时，代码会错误再套一层 `<!doctype html><html><head>...</head><body>...</body></html>` 导致双重 `<html>/<body>` 嵌套。
320. `[体验]` `apps/notes/src/styles/notes.css:517-522` `.canvas-iframe` 初始 `min-height: 160px` 无加载骨架或背景底色（在暗色主题加载瞬间可能短暂闪白），应设置 `background: var(--card)` 与加载过渡。

### 4.3 HTML 画板主题 Token 透传与离线字体隔离（321–330）
321. `[缺陷]` `apps/notes/src/ui/canvas-html.js:4-21` `THEME_TOKEN_NAMES` 漏传了 `docs/notes/design.md:122` 明确承诺的别名令牌 `--surface`、`--accent`、`--ok`、`--font-sans`、`--font-mono` 以及 `--code-bg`，也未透传明暗态标识（`color-scheme` 与 `data-note-theme`），导致遵循设计规范编写的 Agent HTML 画板样式全部失效。
322. `[缺陷]` `apps/notes/src/ui/canvas-html.js:4-21,50` `readCurrentThemeVars()` 虽然把 `--sans: "IBM Plex Sans", ...` 和 `--mono: "IBM Plex Mono", ...` 传进了 iframe，但沙箱 iframe 是独立不透明文档、完全没有加载 `packages/design-system/fonts.css` 中的 `@font-face`！导致所有 HTML 画板里的 `IBM Plex Sans/Mono` 字体全部静默失效退回系统默认字体。
323. `[缺陷]` `apps/notes/src/ui/canvas-html.js:23-37` `readCurrentThemeVars` 在 `style.getPropertyValue(name)` 返回空时直接丢弃该变量（`return ''`），而在 SSR/测试环境仅返回 5 个精简 fallback 变量（缺失 `--ink-2`、`--border`、`--rule`、`--subtle`、`--sans`、`--mono`），导致服务端快照与浏览器渲染严重不一致。
324. `[缺陷]` `apps/notes/src/ui/canvas-html.js:79-81` 与 `93-98` `renderHtmlCanvasBlock` 已支持 `blk.props?.isolated_theme`，但画板顶栏 `.canvas-actions` 没有任何开关让用户切换「跟随纸墨主题 / 独立原色主题（`isolated_theme`）」。
325. `[缺陷]` `apps/notes/src/ui/canvas-html.js:44,50` 当 `isolatedTheme === true` 时虽然不注入 `:root` 变量，却依然向画板注入 `html,body{box-sizing:border-box;overflow-x:auto;}`，可能意外改变独立样式画板（如预设 `content-box` 或自定义滚动容器）的布局表现。
326. `[缺陷]` `apps/notes/src/main.js:73-111` 切换 5 色纸墨 Theme 时，不是通过 `postMessage` 热更新沙箱内 CSS 变量，而是靠 `root.innerHTML = ...` 暴力销毁并重建所有 `<iframe>`——用户刚刚在交互画板里调好的筛选条件、图表缩放和表单输入瞬间清零！
327. `[体验]` `apps/notes/src/ui/canvas-html.js:50` 未在非隔离主题下为 iframe `html` 自动设置 `color-scheme: light/dark`，在 `charcoal` / `sepia-dark` 暗色主题下，画板内部的原生 `<input>`、`<select>`、`<button>` 和滚动条依然是刺眼的亮白色控件。
328. `[体验]` `apps/notes/src/domain/seed.js:12` 示例 `DEMO_BRIEF_HTML` 写死 `.grid { grid-template-columns: repeat(3, 1fr); }` 且缺少 `@media (max-width: 520px)` 响应折行，在手机端 360px 视口中 3 张 KPI 卡严重挤压变形。
329. `[体验]` `apps/notes/src/ui/canvas-html.js:44` 未把当前文档的排版参数 `--note-size`、`--note-leading`、`--note-body-font` 透传进沙箱，造成正文切换到 `Paper` 衬线或大字号后，嵌入画板的字号与气质仍停留在固定像素值。
330. `[假设]` 可为 `html_canvas` 建立轻量双向 `postMessage` 主题热更新协议（`pocket-theme-update`）并在 `srcdoc` 注入精简字体/基础纸墨 CSS 复位，使切换主题时画板无缝变色且零状态丢失。

### 4.4 HTML 画板源码编辑、独立导出与状态保活（331–340）
331. `[缺陷]` `apps/notes/src/ui/actions.js:218-220` `downloadHtml` 直接下载原始 `blk.content`，但 `seed.js:7-25` 与 `actions.js:53-56` 的画板均依赖外部注入的 `var(--card)` / `var(--ink)` / `var(--vermilion)` / `var(--pine)`，导出后脱离 Pocket 单独打开时所有 CSS 变量未定义，呈现一片白底失色乱版！
332. `[缺陷]` `apps/notes/src/main.js:194-205` 与 `apps/notes/src/ui/actions.js:205-212` 存在**编辑提交竞态 Bug**：用户在 `.canvas-source-editor` 改完源码直接点「渲染」（`data-toggle-raw`）时，`focusout` 用 `setTimeout(..., 0)` 延迟保存，而 `click` 同步先切回渲染态并用旧 `blk.content` 重建 iframe，下一毫秒 `setTimeout` 又触发 `updateBlock` 二次重载 iframe，引发双倍加载闪烁。
333. `[缺陷]` `apps/notes/src/main.js:81` `renderApp` 每次任何状态变化（编辑其他段落、打开/关闭侧抽屉、新增批注、收发同步）都直接覆盖 `root.innerHTML`，导致整页所有 `html_canvas` 的 `<iframe>` 反复卸载重载，彻底破坏「交互式画板」的状态持续性。
334. `[体验]` `apps/notes/src/ui/canvas-html.js:83` 源码编辑器 `<textarea class="canvas-source-editor" rows="10">` 写死 10 行高度、不支持 `Tab` 键缩进（按 Tab 直接跳走焦点）、不支持 `Cmd/Ctrl+Enter` 快捷切回渲染，也不提供格式化或字符数/体积提示。
335. `[缺陷]` `apps/notes/src/main.js:216-231` 按 `Escape` 仅清空 `editingBlockId`，并未关闭处于源码编辑态的 `store.ui.rawBlockIds`，也未在切换源码/渲染前先同步提交未失焦的 `<textarea>` 改动，容易丢改。
336. `[缺陷]` `apps/notes/src/ui/canvas-html.js:74-103` 与 `apps/notes/src/ui/editor.js` 未向用户提供编辑画板 `props.title`、`caption`（图注）与 `summary`（`docs/notes/design.md:124` 强调的可检索摘要）的任何入口，新建画板标题永远卡在「新建 HTML 画板」。
337. `[缺陷]` `apps/notes/src/ui/canvas-html.js:82-84` 当 `blk.content` 为空字符串或仅含空白时，直接渲染一个空 `<iframe>` 占着 `160px` 空白框，缺少优雅的空态引导（「点击右上角源码粘贴 HTML 或让 @agent 生成」）。
338. `[体验]` `apps/notes/src/ui/canvas-html.js:82-84` 不支持「分栏实时源码 + 渲染预览」（桌面端全屏模式下极实用），只能盲改源码再切回渲染看效果。
339. `[体验]` `apps/notes/src/ui/canvas-html.js:51-63` 沙箱内脚本运行报错（`window.onerror` / `unhandledrejection`）时无任何错误上报至画板底栏，Agent 生成的 HTML 若有 JS 异常仅表现为静默白屏，排查成本极高。
340. `[性能]` `apps/notes/src/ui/canvas-html.js:84` 将完整 `srcdoc` 做 `escapeHtml` 后塞进 DOM 属性字符串再随 `root.innerHTML` 解析，百 KB 级数据看板每次重绘都要做字符串转义与双倍内存分配；改用原位 DOM 协调（比对 `content` 哈希跳过重建）可彻底消除开销。

### 4.5 HTML 画板全屏画廊、移动端适配与工具栏交互（341–350）
341. `[缺陷]` `apps/notes/src/styles/notes.css:489-515` `.canvas-bar` 为不折行单行 Flex，同时塞入 `.canvas-title`、`HTML SANDBOX · WIDE` 元信息与 4 个按钮（`画幅 / 源码 / 全屏 / 导出`），在 `360px–420px` 移动端必然溢出右边界被 `.blk-canvas-card { overflow: hidden }` 无情裁切！
342. `[缺陷]` `apps/notes/src/styles/notes.css:464-473` `.is-fullscreen` 使用 `position: fixed; inset: 16px; z-index: 45`，但四周 `16px` 间隙没有半透明遮罩层（背后正文文字沿四边透出干扰视觉），且进入全屏后未锁定 `body` 滚动，滚轮在画板边缘容易带跑背后正文。
343. `[体验]` `apps/notes/src/ui/canvas-html.js:94` 「画幅」按钮文案固定为 `画幅`，不显示当前档位与下一档位（例如 `宽幅 · wide`），且无 `title` / `aria-label` 说明点击会按 `body → outset → wide` 循环。
344. `[缺陷]` `apps/notes/src/styles/notes.css:464-487` 全屏模式下若用户此前滚动过页面或处于手机端（`max-width: 780px`），`inset: 16px` 未结合 `env(safe-area-inset-top/bottom)`，在刘海屏与底部手势条手机上顶栏按钮会被系统状态栏遮挡。
345. `[缺陷]` `apps/notes/src/ui/canvas-html.js:90-99` 全屏演播态中若用户点击工具栏按钮或按 `Escape`，焦点未管理（打开全屏未聚焦全屏容器、退出全屏未把焦点归还「全屏」按钮），键盘与读屏用户体验断裂。
346. `[体验]` `apps/notes/src/ui/canvas-html.js:92` `.canvas-meta` 的全大写英文标签 `HTML SANDBOX · WIDE` 在移动端过长占空间（且偏离 `docs/design-standard.md:151` 去除冗余全大写英文噪音的收敛方向），建议精简为窄屏隐藏或简洁中文档位徽标。
347. `[体验]` `apps/notes/src/ui/actions.js:200-204` 每次点「画幅」切换都会立刻产生一条独立 Git Commit（`切换画幅 outset`）并同步云端，纯视觉阅读试切画幅会迅速污染文档版本历史。
348. `[体验]` `apps/notes/src/ui/canvas-html.js:74-103` 缺少「刷新/重载画板」按钮，若用户把交互画板里的模拟状态点乱了，目前只能切「源码」再切「渲染」绕路重置。
349. `[体验]` `apps/notes/src/styles/notes.css:454-462` `.blk-canvas-card` 与普通阅读态之间缺少悬停/聚焦时的工具栏轻量化渐显（`docs/notes/design.md:103` 要求「默认展示渲染结果，悬停/聚焦右上角提供极轻微按钮」），常驻满宽灰底 `.canvas-bar` 在沉浸论文阅读态略显笨重。
350. `[假设]` 移动端查看宽幅 HTML 数据看板时，可探索提供「适配屏宽缩放（Fit-to-width）」与「原始 1:1 横滑」一键切换，避免桌面端固定 3 列网格看板在 360px 手机屏上被挤碎。

### 4.6 自由白板核心能力缺口与交互模型（351–360）
351. `[缺陷]` `apps/notes/src/ui/whiteboard.js:1-278` 仅实现极简 SVG 矩形/菱形展示与拖拽，完全缺少 `docs/notes/design.md:127-129` 规划的「自由手绘笔触（freedraw）」、曲线/直线绘制、橡皮擦与定制 Excalidraw 懒加载能力，名义上叫「自由白板」实则无法自由绘制。
352. `[缺陷]` `apps/notes/src/ui/whiteboard.js:113-118` 与 `actions.js:221-227` 完全没有**创建、编辑或删除连线（arrow）**的交互入口！用户点 `+ 节点` / `+ 决策` 添加新节点后根本无法把它连到任何已有节点上，也无法修改已有连线的文字标签。
353. `[缺陷]` `apps/notes/src/ui/whiteboard.js:89-278` 完全没有**选中态（selection）与删除节点（Delete/Backspace）**功能，一旦误点了 `+ 节点` 只能删掉整块白板或回滚整个文档 Commit！
354. `[缺陷]` `apps/notes/src/ui/whiteboard.js:209` 双击节点改名调用浏览器原生 `globalThis.prompt('修改白板节点名称：')`，不仅直接违背 `docs/design-standard.md:144`「禁用原生弹窗」红线，而且**未传入当前节点名作为默认值**（`prompt(msg, currentLabel)`），用户想改一个字必须全部重打，且在部分 Capacitor/WebView 环境下 `prompt` 会直接静默失效！
355. `[缺陷]` `apps/notes/src/ui/whiteboard.js:45-48,114-115` `renderShape` 已编写 `ellipse`（椭圆）渲染分支，但工具栏仅提供 `rectangle`（`+ 节点`）和 `diamond`（`+ 决策`），缺少椭圆、纯文字便签与分组框工具，也无法切换节点色盘（`default / accent / ok / muted` 四种纸墨印泥色）。
356. `[缺陷]` `apps/notes/src/ui/whiteboard.js:113-118` 白板工具栏缺失「画幅切换（`data-cycle-width`）」按钮，违背 `docs/notes/design.md:114`「`html_canvas / diagram / whiteboard` 均支持四档画幅」规格；且全屏按钮（`L117`）仅有孤立图标 `${ICONS.expand}`，缺少 `aria-label`、`title` 以及全屏后切换为「退出」的语义反馈。
357. `[缺陷]` `apps/notes/src/ui/whiteboard.js:1-278` 节点尺寸写死 `176×58`，无缩放控制柄（resize handles），也无自动适配文字宽度的能力，用户无法调整任何节点大小。
358. `[体验]` `apps/notes/src/ui/whiteboard.js:110-130` 缺失白板内「缩放（`+ / - / 100% / 适配画布`）」「画布平移（空格拖拽/中键拖拽）」「点阵网格与对齐吸附」工具，节点稍多时无法精细排版。
359. `[体验]` `apps/notes/src/ui/whiteboard.js:135-153` `addWhiteboardNode` 按 `48 + (idx % 3) * 230` 固定槽位落点，若用户之前已把其他节点拖到该坐标，新节点会直接叠盖在旧节点正上方，缺少碰撞检测避让。
360. `[体验]` `apps/notes/src/ui/whiteboard.js:1-278` 缺失画板内局部撤销/重做（`Cmd/Ctrl+Z`）与快捷键（方向键微调选中节点、双击空白处快速新建节点、拖拽节点连接点拉出箭头）。

### 4.7 自由白板拖拽、多指触控与坐标缩放缺陷（361–370）
361. `[缺陷]` `apps/notes/src/ui/whiteboard.js:250-278` `bindWhiteboardDrag` 只监听 `pointerdown` 与 `pointerup`，完全没有 `pointermove` 实时跟手反馈！用户拖着节点移动时画面纹丝不动（无幽灵预览、无连线实时跟随、无 `cursor: grabbing`），松手那一刻节点才突然瞬移，交互手感严重割裂。
362. `[缺陷]` `apps/notes/src/ui/whiteboard.js:253-266` `pointerdown` 未检查 `ev.button !== 0`（右键或中键点节点也会触发拖拽），且未记录 `ev.pointerId` 或调用 `setPointerCapture`，多指触屏时另一根手指抬起即可误触发 `pointerup` 将节点瞬移到错误坐标！
363. `[缺陷]` `apps/notes/src/ui/whiteboard.js:253-266` 与 `apps/notes/src/styles/notes.css:550-552` 拖拽开始时未调用 `ev.preventDefault()`，且 `.wb-svg` 未设 `user-select: none`，在桌面浏览器拖曳节点时鼠标经常拉出大片蓝底文字选区。
364. `[缺陷]` `apps/notes/src/ui/whiteboard.js:219-232` `scaleDeltaToSvg` 简单用 `(dx * vb.width) / rect.width` 换算坐标；当白板进入 `.is-fullscreen`（`notes.css:484-486` 强制 `height: 100% !important`）时，SVG 默认 `preserveAspectRatio="xMidYMid meet"` 会在左右或上下产生留白信箱区，导致 `rect.width/height` 与真实渲染比例不符，拖拽距离严重漂移！应改用 `svg.getScreenCTM().inverse()` 精确变换。
365. `[缺陷]` `apps/notes/src/styles/notes.css:1065-1067` `.wb-svg { touch-action: none; }` 封锁了整张白板 SVG 上的所有默认触摸滚动，手机端手指滑过一张宽白板想继续往下看文章时页面直接卡死无法滚动！应仅对 `.wb-node` 设 `touch-action: none`，`.wb-svg` 保持 `touch-action: pan-x pan-y`。
366. `[缺陷]` `apps/notes/src/ui/whiteboard.js:190-191` `moveWhiteboardNode` 把节点坐标硬夹在 `Math.max(12, ...)`，无法向左/上扩展画布空间；而向右/下拖得越远，`viewBox` 的 `maxX/maxY` 无限变大，导致整张白板因 `.wb-svg { width: 100% }` 越缩越小。
367. `[缺陷]` `apps/notes/src/ui/whiteboard.js:250-278` 在 `window` 上注册全局 `pointercancel` / `pointerup` 监听器却未返回 `dispose` 清理函数，也无重复绑定守卫；同时若拖拽期间焦点切出窗口（`blur`），`dragState` 残留导致鼠标回来点击任意处都会触发异常瞬移。
368. `[缺陷]` `apps/notes/src/ui/whiteboard.js:252` 与 `253-277` 双击改名（`dblclick`）与拖拽（`pointerdown/up`）共存，虽然有 `< 4px` 阈值（`L237`），但在高 DPI 触控板或手机端快速双击手抖超过 4px 时，第一下会先触发 `moveWhiteboardNode` 导致整页 `root.innerHTML` 重建，直接把第二次点击吞掉使 `dblclick` 永远触发不了！
369. `[缺陷]` `apps/notes/src/ui/whiteboard.js:240-247` `finishWhiteboardDrag` 只按 `active.blockId` 查找当前 `store.activeNote()` 中的块，若拖到一半被快捷键切走文档或同步刷新，未校验 `note_id` 一致性。
370. `[体验]` `apps/notes/src/ui/whiteboard.js:56,121` `.wb-node` 缺少 `tabindex="0"`、`role="button"` 与键盘方向键（`↑↓←→`）移动 / `Enter` 重命名支持，纯键盘用户完全无法操作自由白板。

### 4.8 自由白板节点渲染、文本溢出与箭头路由（371–380）
371. `[缺陷]` `apps/notes/src/ui/whiteboard.js:165-182` `routedEdge` 直接做算术 `dst.x + dst.width / 2` 与 `src.x + src.width / 2`，未使用 `safeNum()` 兜底默认值！若导入的白板 JSON 中节点省略了 `width` 或 `height`（或为字符串），拖拽后立即产出 `NaN` 坐标并彻底摧毁所有关联箭头。
372. `[缺陷]` `apps/notes/src/ui/whiteboard.js:63-87` `renderArrow` 只取 `pts[pts.length - 1]` 画单段直线 `<line>`，完全丢弃 `el.points` 中的所有中间折点（拐角/贝塞尔/折线路径），导致任意多段折线箭头导入后全部退化为穿透节点的直线。
373. `[缺陷]` `apps/notes/src/ui/whiteboard.js:123-125,83-85` 所有箭头共用唯一 `<marker id="${markerId}">` 且箭头三角写死 `fill="var(--ink-2)"`，忽略箭头自身的 `el.strokeColor`，导致朱砂色或松烟绿色箭头的线段与箭头头部颜色割裂（可用 `context-stroke` 或按色生成 marker 修复）。
374. `[缺陷]` `apps/notes/src/ui/whiteboard.js:31-61` `renderShape` 将节点标签单行居中绘在 `<text>` 内，没有任何折行或宽度自适应；尤其 `diamond` 菱形节点有效内宽极窄，超过 6 个汉字即直接冲破菱形斜边！
375. `[缺陷]` `apps/notes/src/ui/whiteboard.js:97-104` 计算 `viewBox` 的 `maxX / maxY` 仅遍历 `shapes`，完全忽略 `arrows` 端点与边标签坐标，悬空箭头或超出形状包络线的连线/标签会被 `viewBox` 裁切。
376. `[缺陷]` `apps/notes/src/ui/whiteboard.js:75-80` 箭头标签 `<text>` 背后缺少纸底色 `<rect fill="var(--paper)">` 遮罩，竖向或斜向连线会直接穿过标签文字。
377. `[缺陷]` `apps/notes/src/ui/whiteboard.js:95,31-61` `shapes = scene.elements.filter((e) => e.type !== 'arrow')` 将所有非 `arrow` 元素一视同仁交给 `renderShape`，若场景 JSON 包含标准白板常见的 `text`、`line`、`freedraw`、`frame` 类型，全部会被错误渲染成一个带边框的 `<rect>`！
378. `[缺陷]` `apps/notes/src/ui/whiteboard.js:165-182` `routedEdge` 对相连两点间的双向箭头（`A -> B` 与 `B -> A`）会计算出完全重合的正反两段直线，箭头与文字互相叠死无法辨认，缺少法向偏移错开。
379. `[缺陷]` `apps/notes/src/ui/whiteboard.js:121` `<svg class="wb-svg">` 缺少 `role="img"`、`aria-label` 与 `<title>`，无障碍辅助技术无法识别白板标题与节点拓扑信息。
380. `[体验]` `apps/notes/src/styles/notes.css:537-541` `.wb-stage` 设为纯平 `background: var(--paper)`，缺少极淡暖灰点阵/网格背景（与纸墨手账感呼应），拖动与对齐节点时缺少空间参照系。

### 4.9 白板 DSL 编译器、JSON 安全校验与导入导出（381–390）
381. `[缺陷]` `apps/notes/src/domain/math-diagram.js:168-188` `compileBoardDsl` 的 `buildBoardLayout` 完全不看边拓扑关系：`LR` 模式机械按数组下标排成一长排，导致 `seed.js:27-43` 的默认示例白板中第 4 个节点 `agent` 被放在最右侧 `notes` 之后，连线 `agent -> cloud` 直接倒飞**横穿整个 `notes` 节点方框**！
382. `[缺陷]` `apps/notes/src/domain/math-diagram.js:155-156` `buildBoardArrow` 用 `edge_${edge.from}_${edge.to}` 作为箭头 ID，未拼接边索引或唯一后缀，同对节点存在多条语义边时会产生重复 ID。
383. `[缺陷]` `apps/notes/src/domain/math-diagram.js:190-208` `compileBoardDsl` 未将 `dsl.nodes` 缺失 `id` 或存在重复 `id` 的异常情况归一化，重复 `id` 会覆盖 `coords` 映射导致前序节点连线全部错乱，且 `whiteboard.js:157,186` 的 `elements.find` 永远只命中第一个重名节点。
384. `[安全]` `apps/notes/src/ui/whiteboard.js:16-29` `parseBoardScene` 对反序列化后的 `parsed.elements` 未做数组元素类型校验（如 `null`/非对象元素会在 `e.type` 处直接抛出 `TypeError` 崩溃整页渲染！）且未做元素上限截断（防大 JSON 渲染 DoS）。
385. `[缺陷]` `apps/notes/src/ui/whiteboard.js:4,11-14` `safeColor` 仅匹配 `#hex` 与 `var(--...)`，拒绝标准 `rgb()` / `rgba()` / `transparent` 颜色值，导致导入 Excalidraw 等外部矢量 JSON 时合法半透明填充全部丢失退回默认色；且未校验禁止高饱和紫/蓝紫色（违背 `docs/design-standard.md:17` 禁色红线）。
386. `[缺陷]` `apps/notes/src/ui/whiteboard.js:94` `markerId` 仅用 `String(blk.id || 'x').replace(/[^a-zA-Z0-9_-]/g, '_')` 清洗，若同文档中两个白板块 ID 仅在非法字符处不同（如 `wb:1` 与 `wb.1`），将发生 SVG `<marker>` ID 冲突。
387. `[体验]` `apps/notes/src/ui/whiteboard.js:116` 与 `apps/notes/src/ui/actions.js:225-227` 白板仅支持导出原始 `.board.json`，缺失「导入 JSON」「查看/编辑 DSL 源码」「导出矢量 SVG」「导出高清 PNG」等高频沉淀能力。
388. `[缺陷]` `apps/notes/src/ui/whiteboard.js:26-28` `parseBoardScene` 遇到损坏的 JSON 字符串时静默回退为空白画板（`elements: []`），没有任何错误提示；若用户此时误点 `+ 节点`，`addWhiteboardNode` 会直接用新场景覆盖并永久销毁原有损坏 JSON 内容！
389. `[体验]` `apps/notes/src/ui/whiteboard.js:158-160` `renameWhiteboardNode` 对空字符串静默返回原内容且无任何提示，用户想清空节点标签或误输空格时毫无反馈。
390. `[体验]` `apps/notes/src/domain/math-diagram.js:138-143` `BOARD_TONES` 仅包含 `default / accent / ok / muted` 4 种，缺少 `callout` 等效的虚线分组框（group/zone）DSL 语法，Agent 自动生成复杂系统架构图时无法按分层/边界框归纳模块。

### 4.10 双画板渲染性能、版本 Diff 可视化与移动端体验（391–400）
391. `[缺陷]` `apps/notes/src/ui/panels.js:65-78` `renderDiffItems` 对 `html_canvas` 与 `whiteboard` 变更仅输出单行摘要 `blk.summary || blk.text || blk.props?.title || ''`；当 Agent 或人类修改画板内容但未改标题/摘要时，Git History 与 Proposal Diff 面板里完全看不出改动了什么，严重违背 `docs/notes/design.md:156`「画板新旧并排 / 切换对比视图」要求。
392. `[性能]` `apps/notes/src/ui/whiteboard.js:244-247` 与 `apps/notes/src/state/store.js:186-203` 每次微调拖拽一个白板节点就立即生成一次完整 `structuredClone(note.blocks)` 的 Git Commit 并压入离线同步队列；连续整理 15 个节点就会刷出 15 条无意义提交并把 `MAX_LOCAL_COMMITS = 30`（`store.js:28`）里的宝贵历史快照挤掉一半！应按空闲时间窗聚合编辑提交。
393. `[性能]` `apps/notes/src/ui/whiteboard.js:89-90` 每次全页 `renderApp` 都会对每块白板重复执行 `JSON.parse(blk.content)` 与 SVG 字符串拼接，即使本次更新仅是打开了搜索框或修改了别的段落。
394. `[性能]` `apps/notes/src/main.js:73-111` 整页采用 `root.innerHTML = ...` 全量覆盖渲染（未像 Calendar 那样使用 `dom-reconcile` 细粒度协调，违背 `docs/design-standard.md:89`），导致白板滚动条位置、HTML 沙箱运行状态与聚焦状态在每次无关交互后全部丢失。
395. `[缺陷]` `apps/notes/src/styles/notes.css:537-548` `.wb-stage` 设了 `overflow: auto`，但内部 `.wb-svg` 写死 `width: 100%; height: auto`，导致 SVG 永远随容器缩窄而不触发水平滚动——4 节点以上的白板在 360px 手机端被压缩到文字完全糊成一团不可读！
396. `[缺陷]` `apps/notes/src/styles/notes.css:489-515` 自由白板的 `.canvas-bar` 在移动端同样将标题、`WHITEBOARD · N 节点`、`+ 节点`、`+ 决策`、`JSON` 与全屏图标硬塞在一行，窄屏下右侧按钮直接被裁切消失。
397. `[体验]` `apps/notes/src/domain/blocks.js:181-208` `searchNotes` 仅搜索 `blockPreview` 截断的前 72 字符，无法检索自由白板内部各节点的 `label` 文字（如搜白板里的 `Pocket Cloud` 搜不到），也无法在 HTML 画板缺失 `summary` 时提取纯文本标题。
398. `[体验]` `apps/notes/src/ui/editor.js:179-196` `renderBlockRow` 将 `.blk-toolbar`（批注 + 删除按钮）放在画板外右上角 `right: -52px`，对 `width-wide` 画板不仅位置偏移，且用户极易误点无二次确认的删除按钮（`data-delete-block`）直接删光耗时绘制的白板或 HTML 画板（无撤销 Toast 保护，违背 `docs/design-standard.md:143` 删除 4.5s `[撤销]` 闭环规范）。
399. `[体验]` `apps/notes/src/ui/canvas-html.js:89` 与 `apps/notes/src/ui/whiteboard.js:109` 均未在画板卡片底部或角标处展示该块的页边批注数入口，桌面宽幅画板触发批注必须费力寻找被挤到画板外侧的 `.blk-toolbar`。
400. `[假设]` 可针对 `html_canvas` 与 `whiteboard` 在块级引入独立的「可视化快照缩略图 / 双视图 Diff 抽屉」，并按 `docs/notes/design.md:128` 评估将自由白板升级为按需懒加载矢量引擎（支持手绘路径、拖拽连线与双指缩放），同时保留当前极轻 SVG 渲染作为只读/打印零开销快速回退层。

---

## 五、页边 Comment 批注、行内划词与 Merge Proposal 协作（401–500）
锚点：`apps/notes/src/ui/panels.js`、`apps/notes/src/state/collab-ops.js`、`apps/notes/src/state/store.js`、`apps/notes/src/ui/actions.js`、`apps/notes/src/main.js`、`apps/notes/src/ui/editor.js`、`apps/notes/src/state/cloud-client.js`、`apps/notes/src/styles/notes.css`、`cloud/src/pocket_cloud/notes_comments.py`、`cloud/src/pocket_cloud/notes_proposals.py`、`cloud/src/pocket_cloud/notes_diff.py`

### 5.1 页边 Margin Rail 布局与空间协同（401–410）
401. `[缺陷]` `apps/notes/src/styles/notes.css` 中 `.notes-workspace` 写死三列网格 `grid-template-columns: 240px minmax(0, 1fr) 260px`，而 `apps/notes/src/ui/panels.js` 的 `renderMarginComments` 在无未解决批注或 `showComments` 关闭时返回空字符串 `''`，导致右侧 `260px` 空白轨道持续占位、正文舞台向左偏心，应改为 `:has(.margin-rail)` 条件三列或无批注时退化为两列。
402. `[缺陷]` `apps/notes/src/state/persistence.js` 的 `DEFAULT_PREFS` 定义了 `showComments: true` 且 `panels.js` 的 `renderMarginComments` 读取了 `store.prefs.showComments`，但 `main.js` 顶栏、`panels.js` 主题弹窗与 `actions.js` 中均没有任何按钮或快捷键用于切换 `showComments`，配置项成为死代码。
403. `[体验]` `apps/notes/src/styles/notes.css` 中 `.margin-rail` 未设置 `position: sticky; top: 54px; max-height: calc(100dvh - 54px); overflow-y: auto;`，长文档滚动后页边批注立刻滚出视口顶部，且批注数量多时会把整个 `.notes-workspace` 纵向撑高。
404. `[体验]` `panels.js` 的 `renderMarginComments` 将所有批注按数组顺序垂直堆叠在 `.margin-rail` 顶部，未与正文 `[data-block-wrap]` 的纵向位置建立对齐或跟随关系，阅读到第 20 块时页边批注仍停留在文档最上方。
405. `[性能]` `notes.css` 在 `@media (max-width: 1120px)` 下仅通过 `.margin-rail { display: none; }` 隐藏页边栏，但 `main.js` 的 `renderApp` 依然每次调用 `renderMarginComments(store)` 输出整套 `.cmt-card` 与 `<form data-reply-form>` DOM，造成冗余渲染与双份表单节点。
406. `[体验]` `panels.js` 的 `renderMarginComments` 在 `.rail-kicker` 中硬编码英文 `MARGIN COMMENTS · ${list.length}`，与同区域中文按钮「解决」「采纳并解决」及抽屉标题「文档批注」语种割裂，建议统一为中文微标题（如 `页边批注 · ${list.length}`）。
407. `[体验]` `panels.js` 的 `renderCommentCard` 渲染 `.cmt-card[data-comment-id]` 后，`actions.js` 的 `CLICK_HANDLERS` 未绑定点击卡片定位到对应 `[data-block-wrap="${cmt.block_id}"]` 并短暂高亮锚点段落的交互，用户难以从页边批注回溯原文位置。
408. `[缺陷]` `notes.css` 中 `.notes-workspace` 给 `.margin-rail` 分配固定宽度 `260px`，而 `panels.js` 的 `renderCommentCard` 在 `.cmt-head` 内同一行放置 `.cmt-author`（如 `@work-agent`）与 `.mini-btn.accent`（「采纳并解决」），窄列下缺少 `gap` 与 `min-width: 0` 省略保护，作者名与按钮极易挤压折行。
409. `[缺陷]` `notes.css` 中 `.notes-workspace` 最大宽 `1480px` 减去 `240px` 侧栏与 `260px` 页边栏后仅剩 `980px`，导致 `.blk-wrap:has(.width-wide)` 设定的 `max-width: min(1080px, 100%)` 永远无法真正展开到 `1080px`，宽幅画板在有批注时被强行压缩。
410. `[假设]` 当文档无开放批注时，可在 `.note-stage` 右缘保留极轻的「+ 页边批注」悬浮触发点，仅在悬停或已有批注时展开 `.margin-rail`，避免三列与两列切换时的剧烈版面跳动。

### 5.2 行内划词锚定、原文高亮与孤儿批注漂移（411–420）
411. `[缺陷]` `apps/notes/src/state/collab-ops.js` 的 `buildCommentRecord` 与 `cloud/src/pocket_cloud/notes_comments.py` 的 `add_comment` 均设计了 `anchor_kind: 'range'` 与 `quote_exact`，但 `apps/notes/src/main.js` 和 `apps/notes/src/ui/actions.js` 完全缺少 `selectionchange` / `mouseup` 划词捕获逻辑，除种子数据 `cmt_demo1` 外用户根本无法在界面发起划词批注。
412. `[缺陷]` `apps/notes/src/ui/editor.js` 的 `READ_RENDERERS` 与 `renderBlockContent` 未根据当前文档的开放 `range` 批注（`quote_exact`）在正文内渲染高亮下划线或 `<mark>` 锚点，即使种子数据 `doc_paper_01` 的 `cmt_demo1` 携带 `quote_exact: '文字收紧、视觉破栏'`，正文中也毫无视觉标记。
413. `[缺陷]` `cloud/src/pocket_cloud/notes_comments.py` 的 `add_comment` 接收并落库了 `quote_prefix` 与 `quote_suffix`（第 181–182 行），但 `cloud/src/pocket_cloud/notes_diff.py` 的 `resolve_comment_anchor`（第 230–254 行）完全未读取这两个上下文字段，仅用 `quote in blk.get("text", "")` 做子串包含判断，短词重复出现时必然错位锚定。
414. `[缺陷]` `cloud/src/pocket_cloud/notes_comments.py` 的 `list_comments` 仅在传入 `params.get("ref")` 时拉取 `blocks` 并计算 `anchor_resolution`（第 70–84 行），而前端 `apps/notes/src/state/cloud-client.js` 的 `pullWorkspace` 调用 `this.rpc('comment.list', {})` 未传 `ref`，导致同步回前端的批注永远丢失 `anchor_resolution` 字段。
415. `[缺陷]` `apps/notes/src/ui/panels.js` 的 `renderCommentCard` 从未读取或展示 `cmt.anchor_resolution` 的 `state`（`block_changed` / `relocated` / `orphaned`），当原文块被修改或删除导致批注失锚时，用户界面没有任何提示标签或定位降级说明。
416. `[缺陷]` `cloud/src/pocket_cloud/notes_diff.py` 的 `resolve_comment_anchor`（第 238、247 行）只检索 `blk.get("text", "")`，完全忽略 `content`、`caption`、`summary`，对 `diagram`、`html_canvas`、`whiteboard` 或图注发起的带引用批注恒定误判为 `block_changed` 或 `orphaned`。
417. `[缺陷]` `apps/notes/src/state/collab-ops.js` 的 `buildCommentAddPayload`（第 206–213 行）仅输出 `ref`、`block_id`、`quote`、`body`，遗漏了 `anchor_kind`、`quote_prefix`、`quote_suffix`，导致前端即使补充划词捕获也无法将前后文锚点上下文传给云端。
418. `[缺陷]` `cloud/src/pocket_cloud/notes_comments.py` 的 `add_comment`（第 144–191 行）未校验 `params.get("block_id")` 是否存在于目标文档当前 HEAD 的 `blocks` 中，也未校验其 ID 格式，允许客户端或 Agent 写入悬空或畸形的 `block_id` 污染批注表。
419. `[缺陷]` `apps/notes/src/ui/editor.js` 的 `countOpenCommentsByBlock`（第 150–158 行）仅统计原始 `c.block_id`，未优先采用云端重定位后的 `c.anchor_resolution?.block_id`，当批注因内容搬迁被 `relocated` 到新块时，新块右侧不显示批注计数徽章。
420. `[缺陷]` `apps/notes/src/state/store.js` 的 `deleteBlock`（第 205–217 行）删除块时未检查 `this.state.comments` 中锚定到该 `blockId` 的开放批注，未将其标记为孤儿或提示用户确认，导致批注留在抽屉却指向已不存在的块。

### 5.3 批注卡片信息层级、回复线程与表单交互（421–430）
421. `[缺陷]` `apps/notes/src/ui/panels.js` 的 `renderCommentCard`（第 31–63 行）完全未展示 `cmt.created_at` 与回复 `r.created_at` 时间戳，也未展示锚点类型或所属段落预览，批注抽屉中多条评论失去时间顺序与上下文归属感。
422. `[缺陷]` `panels.js` 第 51 行 `.cmt-reply-form` 仅包含 `<input type="text" placeholder="回复或 @agent..." name="reply">`，缺少可见的提交按钮与 `enterkeyhint="send"`，移动端或习惯点击发送的用户找不到回复提交入口。
423. `[缺陷]` `apps/notes/src/main.js` 第 136–149 行 `handleFormSubmit` 处理 `#new-comment-form` 时判断 `if (note && body)`，纯空格输入 `"   "` 在 JS 中为真值，`store.addComment` 内部 `trim()` 返回 `null` 后，第 145–146 行仍会清空 `store.ui.commentBlockId = null` 并重绘，静默丢弃用户的目标块选择且没有任何校验提示。
424. `[缺陷]` `main.js` 第 150–154 行提交 `data-reply-form` 后调用 `store.replyComment` 触发全量 `renderApp`，而 `restoreFocusAfterRender`（第 57–71 行）只恢复 `[data-edit-block]` 与 `#global-search-input` 焦点，导致回复提交后焦点丢失且 `.drawer-body` 滚动条重置回顶部。
425. `[缺陷]` `panels.js` 第 40 行与第 59 行直接用 `escapeHtml(cmt.body)` 和 `escapeHtml(r.body)` 渲染批注与回复正文，未复用 `blocks.js` 的 `renderInlineMarkdown`，导致输入框占位符明确引导的 `@work-agent` 提及、行内代码与链接均退化为无样式纯文本。
426. `[缺陷]` `panels.js` 第 44–48 行仅凭 `cmt.proposal_id` 非空就渲染「采纳并解决」按钮（`data-merge-prop`），未校验该提案在 `store.state.proposals` 中是否仍处于 `status === 'open'`；若提案已在提案抽屉中被采纳或忽略，批注卡片仍展示可采纳按钮，点击后合并静默失败。
427. `[缺陷]` `panels.js` 第 43 行给已解决批注渲染 `<span class="policy-tag">已解决</span>`，复用了代表高警示语义的 `.policy-tag`（朱砂红底+红竖线，`notes.css` 第 209–215 行），与「已完成/已解决」的中性或松绿语义完全冲突。
428. `[缺陷]` `panels.js` 第 43–51 行对已解决批注移除了所有操作按钮，未提供「重新打开（Reopen）」入口，尽管后端 `notes_comments.py` 的 `resolve_comment`（第 273–275 行）原生支持 `status: "open" | "resolved"` 双向切换。
429. `[体验]` `panels.js` 第 147–149 行 `renderCommentsDrawerBody` 的 `targetHint` 展示内部技术 ID `正在批注块 <code>blk_p2</code>`，对普通用户无意义，且缺少取消锚定（退回全文批注）的 `×` 按钮，建议显示 `blockPreview(blk)` 摘要并提供清除按钮。
430. `[体验]` `panels.js` 第 155–159 行 `#new-comment-form` 的 `<textarea name="body">` 不支持 `Cmd/Ctrl + Enter` 快捷提交，且在空内容点击「添加批注」时无焦点回拉或轻提示反馈。

### 5.4 批注抽屉、块级入口与筛选管理（431–440）
431. `[缺陷]` `panels.js` 的 `renderCommentsDrawerBody`（第 143–161 行）把 `open` 与 `resolved` 批注按原始顺序混排展示，缺少「待解决 / 已解决 / 全部」筛选切换，已解决旧批注仅靠 `.cmt-card.is-resolved { opacity: 0.65 }` 弱化，容易淹没最新开放批注。
432. `[缺陷]` 通过块右侧按钮触发 `data-comment-block="${bid}"` 打开批注抽屉（`actions.js` 第 162–166 行）时，`renderCommentsDrawerBody` 仅在表单上方加一行提示，下方 `.cmt-stack` 依然列出整篇文档的全部批注而不筛选或滚动到该块的批注线程。
433. `[缺陷]` `main.js` 第 94 行顶栏批注按钮 `<button data-open-drawer="comments">` 直接输出裸 `<span>${openCmtCount}</span>`，在 `notes.css` 中未定义计数角标样式，且按钮仅有 `title="批注"` 缺少 `aria-label` 与动态未读数播报。
434. `[缺陷]` `notes.css` 第 306–314 行 `.blk-toolbar` 采用 `position: absolute; right: -52px;`，在 `.width-outset` / `.width-wide` 宽幅块或 `781px–1200px` 视口下，`right: -52px` 会直接溢出覆盖右侧 `.margin-rail` 或超出 `.note-stage` 被裁切。
435. `[缺陷]` `editor.js` 第 182–184 行将有批注块的 `.blk-cmt-badge` 放在 `.blk-toolbar` 内，而 `.blk-toolbar` 默认 `opacity: 0`（`notes.css` 第 312 行），导致用户浏览正文时完全看不出哪些段落带有未解决批注，必须逐块悬停才能发现。
436. `[缺陷]` `panels.js` 第 185 行 `.drawer-panel` 缺少 `role="dialog"`、`aria-modal="true"` 与 `aria-labelledby`，且 `actions.js` 的 `openDrawer`（第 128–132 行）打开抽屉后未将键盘焦点移入抽屉内部，Tab 键仍会穿透到背后的正文区域。
437. `[体验]` `actions.js` 的 `closeOverlay`（第 133–138 行）关闭批注/历史/提案抽屉后未记录并恢复触发按钮的焦点，键盘用户每次关闭抽屉都必须从页面顶部重新 Tab。
438. `[缺陷]` 在桌面宽屏（`> 1120px`）同时显示 `.margin-rail` 并打开「文档批注」抽屉时，`main.js` 第 104 行与第 108 行会把同一组 `.cmt-card` 与 `data-reply-form` 在屏幕右侧并排重复渲染两份，造成视觉冗余与选择器冲突。
439. `[体验]` `notes.css` 第 795–806 行 `.drawer-panel` 与 `.drawer-backdrop` 未复用 `packages/design-system/tokens.css` 已定义的 `@keyframes backdrop-in` / `panel-reveal` 动效，抽屉弹出和关闭均生硬闪现。
440. `[缺陷]` `notes.css` 第 735–783 行 `.cmt-card`、`.cmt-body`、`.cmt-quote`、`.cmt-reply` 均未设置 `overflow-wrap: anywhere` 或 `word-break: break-word`，在 `260px` 宽的 `.margin-rail` 中贴入长 URL、长代码块或英文长词会直接撑破卡片边界。

### 5.5 批注线程数据结构与前后端同步一致性（441–450）
441. `[缺陷]` `apps/notes/src/state/collab-ops.js` 的 `groupFlatComments`（第 48–77 行）在 `attachCommentReplies` 中仅查找顶层 `byId`：若云端返回二级回复（回复某条子回复）或乱序数据，第 54–56 行会把它错误提升为顶层根批注 `roots.push(...)`，打碎对话线程。
442. `[缺陷]` `apps/notes/src/state/store.js` 的 `addComment`（第 279–288 行）本地生成临时 ID `uid('cmt')` 并入队 `comment.add`，而云端 `notes_comments.py` 第 174 行会生成全新服务端 ID `f"cmt_{uuid4().hex[:10]}"`；`cloud-client.js` 第 39–53 行 `recordCreatedMapping` / `remapParamsRef` 仅映射 `note.create` 而未映射 `comment.add`，导致用户刚发批注后立刻回复或解决时，后续 `comment.reply` / `comment.resolve` 携带本地临时 ID 触发 `404 COMMENT_NOT_FOUND` 并被 `isPermanentClientError` 静默丢弃。
443. `[缺陷]` `cloud/src/pocket_cloud/notes_comments.py` 的 `add_comment`、`reply_comment`、`resolve_comment` 全程未调用 `sync_log.log_upsert`，导致 Agent 或另一端提交/回复/解决批注后 WebSocket（`NotesSyncSocket`）永远不会推送变更，前端只能靠手动刷新获知。
444. `[缺陷]` `notes_comments.py` 的 `reply_comment` 在第 223 行已计算 `author = resolve_author(identity, params)`，第 254 行又重复调用一次，且第 236–253 行 INSERT 语句未继承父批注的 `quote_prefix` 与 `quote_suffix`，导致回复行上下文锚点字段为空。
445. `[缺陷]` `notes_comments.py` 的 `reply_comment`（第 213–266 行）未检查 `parent["status"] == "resolved"`，允许在已解决线程下继续写入 `status='open'` 的子回复，前端 `groupFlatComments` 将其挂载到已解决父卡片下，导致新回复在 `.margin-rail`（仅过滤 `c.status === 'open'`）中被彻底隐藏。
446. `[缺陷]` `notes_comments.py` 的 `reply_comment` 未限制回复只能挂在根批注下（允许 `parent["parent_comment_id"]` 非空形成多层嵌套），而 `resolve_comment` 第 305 行仅更新 `WHERE comment_id = %s OR parent_comment_id = %s`（仅一层深度），导致孙级回复在线程解决后永久残留为 `open`。
447. `[缺陷]` `notes_comments.py` 的 `resolve_comment`（第 269–312 行）当用户仅点击「解决」而不传 `merge_proposal_id` 时，不会检查该批注或其子回复关联的 `open` 提案状态，导致关联提案成为悬挂待审项继续占用顶部横幅。
448. `[缺陷]` `collab-ops.js` 第 59–61 行 `attachCommentReplies` 仅在 `!parent.proposal_id` 时才把子回复的 `raw.proposal_id` 提升到父批注上；当 Agent 根据追问提交第 2 版修正提案回复时，父卡片按钮仍错误绑定已过时的第 1 版 `proposal_id`。
449. `[缺陷]` `store.js` 的 `resolveComment`（第 338–354 行）在传入 `mergeProposalId` 时未检查 `this.mergeProposal(...)` 的布尔返回值，即便提案合并失败（返回 `false`）仍会在本地把 `target.status` 置为 `'resolved'` 并把无效 `merge_proposal_id` 入队云端，造成前后端状态永久分裂。
450. `[性能]` `notes_comments.py` 的 `list_comments`（第 65–112 行）执行无 `LIMIT` 的全表查询 `ORDER BY c.created_at ASC`，且 `cloud-client.js` 第 114 行每次 `pullWorkspace()` 都不带条件拉取整个命名空间全部历史批注，随着历史累积将拖垮同步延迟与内存。

### 5.6 `@mention` 唤起 Agent 协作与通知闭环（451–460）
451. `[缺陷]` `cloud/src/pocket_cloud/notes_comments.py` 第 18 行 `MENTION_RE = re.compile(r"(?<!\w)(@[a-z0-9][a-z0-9_-]{1,30})(?!\w)")` 在 Python 3 中 `\w` 匹配中文汉字，用户输入中文无空格场景（如 `请@work-agent补充实验数据`）会因 `(?<!\w)` 失败而提取出 `mentions = []`，严重破坏中文协作唤起。
452. `[缺陷]` `notes_comments.py` 第 18 行 `MENTION_RE` 区分大小写（仅匹配小写 `[a-z0-9]`），而前端 `blocks.js` 第 124 行正则带 `/gi` 忽略大小写标志，导致输入 `@Work-Agent` 在界面高亮为合法提及芯片，后端却提取不到任何 `mentions`。
453. `[体验]` `panels.js` 第 51 行和第 157 行的占位符均提示「输入 `@work-agent` 可唤起协作」，但表单缺少 `@` 触发的 Agent 候选自动补全列表，也未展示已触发的 `delivery_id` 或响应状态（`notes_comments.py` 第 37 行序列化了 `delivery_id` 却从未被写入或渲染）。
454. `[安全]` `cloud/src/pocket_cloud/notes_routes.py` 第 66 行将 `comment.resolve` 仅限 `scope="note.comment"`（非 `admin=True`），且 `notes_comments.py` 第 280 行仅校验 `check_note_acl(..., "read")`，导致任意只读权限的 Agent 都可擅自把人类用户的开放批注标记为 `resolved`（仅在附带 `merge_proposal_id` 时才校验 Owner）。
455. `[安全]` `cloud/src/pocket_cloud/notes_read_svc.py` 第 35–42 行 `resolve_author` 优先信任 `params.get("author")` 而不约束 `identity.kind == "agent"`，允许受限 Agent Token 在调用 `comment.add`、`comment.reply`、`proposal.create` 时伪造 `author: "me"` 冒充文档所有者或其他 Agent。
456. `[缺陷]` `cloud/src/pocket_cloud/notes_comments.py` 第 88–90 行 `list_comments` 按 `params.get("mention")` 过滤时未调用 `normalize_agent_id` 补齐前导 `@`，调用方传 `mention="work-agent"` 时因库内存储 `"@work-agent"` 而返回空列表。
457. `[缺陷]` `cloud/src/pocket_cloud/notes_git_svc.py` 第 242–281 行 `_fetch_open_context_comments` 仅返回 6 个字段（`COMMENT_CTX_KEYS`），丢弃了 `quote_exact`、`anchor_kind`、`parent_comment_id` 与 `proposal_id`，导致 Agent 读取 `context.today` 时看不到划词引用内容，也无法区分待处理的根批注与已有回复的子项。
458. `[缺陷]` `notes_comments.py` 第 144–191 行 `add_comment` 与 `reply_comment` 未对 `body` 和 `quote_exact` 施加长度上限校验，超长文本批注不仅可能撑爆单条响应，还会在 `pullWorkspace()` 时导致前端 `localStorage` 溢出。
459. `[体验]` `panels.js` 第 40 行与第 55 行对 `.cmt-author` 未区分人类与 Agent（未像 `editor.js` 第 57 行 `.entry-author.is-agent` 或 `panels.js` 第 108 行 `.commit-dot.is-agent` 那样赋予松绿 `--pine` 身份色），人机对话线程缺少视觉角色区分。
460. `[假设]` 当用户在批注中 `@` 某个 Agent 后，可在卡片底部展示轻态状态行（如 `已提及 @work-agent · 等待响应` 并支持一键转为关联 Todo 唤醒任务），补齐批注到 Agent 实际执行的认知闭环。

### 5.7 Merge Proposal 顶部横幅与审阅抽屉（461–470）
461. `[缺陷]` `apps/notes/src/ui/editor.js` 第 138–148 行 `renderProposalBanner` 仅渲染 `openProps[0]`，当当前文档存在多条待审提案（`openProps.length > 1`）时完全不展示总数徽章（如 `还有 N 条待审`），用户极易遗漏其余提案。
462. `[缺陷]` `apps/notes/src/main.js` 第 91–99 行顶栏工具区提供搜索、主题、批注、历史、PDF、云端入口，唯独缺少「待审提案」全局按钮与跨文档总数角标；一旦用户切换到其他文档或滚过 `.proposal-banner`，就完全看不到待审提案提醒。
463. `[缺陷]` `apps/notes/src/ui/panels.js` 第 115–141 行 `renderProposalsBody` 仅过滤 `p.status === 'open'`，已采纳（`merged`）与已忽略（`discarded`）的历史提案彻底消失，缺少状态切换标签与历史审阅记录。
464. `[缺陷]` `panels.js` 第 65–78 行 `renderDiffItems` 与第 126 行 `renderProposalsBody` 未适配后端 `notes_diff.py` 返回的 `op: 'moved'` 与 `spans` 词级差异：`op: 'moved'` 被 `opLabels[d.op] || '修改'` 错标为「修改」，且因 `moved` 节点无 `before`/`after` 字段而渲染出空白 `<p></p>` 卡片。
465. `[缺陷]` `panels.js` 第 122–140 行 `renderProposalsBody` 未展示提案的 `created_at` 与 `base_commit_id`，也未比对 `p.base_commit_id !== note.head_commit_id` 给出「基于旧版本（可能过期）」警示标签，用户无法判断提案是否已经陈旧。
466. `[体验]` 后端 `cloud/src/pocket_cloud/notes_proposals.py` 第 144–168 行 `_select_merged_blocks` 已实现按 `block_ids` 局部勾选采纳，但前端 `panels.js` 第 122–140 行 `renderProposalsBody` 仅提供全量「采纳 / 忽略」按钮，未给每个 diff 块提供复选框以暴露局部合并能力。
467. `[体验]` `panels.js` 第 128–138 行提案卡片未展示关联批注链接（`p.comment_id`），当提案由某条批注线程派生时，审阅者无法在提案抽屉中一键回看原始讨论上下文。
468. `[体验]` `editor.js` 第 147 行 `.proposal-banner` 将破坏性操作「一键采纳」与「忽略」直接并排置于顶部，点击即刻改写全文且无预览确认，建议「一键采纳」前增加变更摘要计数（如 `+2 ~1 -0 块`）或默认引导先看 Diff。
469. `[缺陷]` `notes.css` 第 277–299 行 `.proposal-banner` 在移动端（`<= 780px`）换行后，`.banner-text { flex: 1 }` 与 3 枚按钮同行挤压导致文字竖排截断，应改为移动端独立占满首行、操作按钮在第二行左对齐排列。
470. `[缺陷]` `seed.js` 第 248 行本地种子提案使用字段名 `preview_blocks`，而后端 `notes_proposals.py` 第 33 行使用 `preview_tree`，迫使 `panels.js` 第 125 行和 `collab-ops.js` 第 242 行处处写 `p.preview_blocks || p.preview_tree`，数据结构不统一易引发漏改缺陷。

### 5.8 Proposal 后端合并、冲突处理与数据完整性（471–480）
471. `[缺陷]` `cloud/src/pocket_cloud/notes_proposals.py` 第 103–136 行 `create_proposal` 基于未水合（dehydrated）的 `base_blocks` 执行 `apply_patch_ops` 后直接把结果写入 `preview_tree`，既未把提案新增/修改的 `html_canvas`/`whiteboard`/`diagram` 存入 `note_blobs`，又让未改动的画板块缺失 `content`，导致 `preview_tree` 混合水合与脱水块、前端预览和合并异常。
472. `[缺陷]` `notes_proposals.py` 第 144–168 行 `_select_merged_blocks` 在按 `selected_ids` 局部合并时，第 165–167 行把所有新增块无条件追加到文档最末尾 `merged.append(blk)`，彻底破坏 `insert_after` 或 `append(section=...)` 指定的中间插入位置。
473. `[缺陷]` `notes_proposals.py` 第 195–241 行 `merge_proposal` 从未校验 `row["base_commit_id"] == note["head_commit_id"]`：当提案采用 `replace_all`（由 `blocks` 参数生成，第 108 行）或 `replace` 时，合并会直接覆盖人类在提案创建之后所做的全部最新编辑而不触发 `409 COMMIT_CONFLICT`。
474. `[缺陷]` `notes_proposals.py` 第 209 行 `merge_proposal` 调用了 `enforce_write_policy(identity, note, params)`，当文档为 `write_policy == "locked"` 时连 Owner 本人合并提案都会被拒绝并抛出 `403 DOC_LOCKED`（而 `notes_auth.py` 第 120 行的错误提示却误导性地建议 `"or submit a proposal"`）。
475. `[缺陷]` `notes_proposals.py` 的 `create_proposal` 与 `discard_proposal` 均未调用 `log_upsert` 写入 `sync_log`，且 `merge_proposal` 合并完成后未同步关闭关联的 `comment_id`（当单独调用 `proposal.merge` 时），导致多端提案列表无法实时刷新且关联批注继续悬空。
476. `[缺陷]` `notes_proposals.py` 第 244–261 行 `discard_proposal` 未检查对应文档是否已软删除，未锁定或返回 `note_id`，前端在多文档同步场景下仅靠返回值无法快速定位受影响的文档。
477. `[缺陷]` `apps/notes/src/state/collab-ops.js` 第 236–250 行 `applyProposalToState` 在前端乐观合并时直接用 `prop.preview_blocks || prop.preview_tree` 整树覆盖 `note.blocks`，而非对当前 `note.blocks` 重放 `prop.ops`；若用户在点击采纳前本地编辑了其他段落，乐观合并会立刻抹掉用户的本地修改。
478. `[缺陷]` `notes_proposals.py` 第 106–111 行 `if params.get("blocks") is not None and not params.get("ops"):` 若调用方同时传入 `blocks: [...]` 与空数组 `ops: []`，`not params.get("ops")` 为真会静默忽略空 `ops` 并改为整篇 `replace_all` 覆写，存在非预期覆盖风险。
479. `[性能]` `notes_proposals.py` 第 61–89 行 `list_proposals` 缺少 `LIMIT` 分页，且对查询返回的每一条提案（包括不传 `status` 时的历史 `merged` / `discarded` 提案）都与当前最新 `cur_blocks` 计算 `diff_blocks`，既浪费 CPU，又让历史已合并提案显示出荒谬的反向 Diff。
480. `[缺陷]` `store.js` 第 259 行 `mergeProposal` 与后端 `notes_proposals.py` 第 223–224 行将合并提交的 `author` 记为提案作者（如 `@work-agent`）而 `source` 记为 `identity.source`（`web`），既丢失了审阅批准人（Owner）审计记录，又造成 `author` 与 `source` 语义错配。

### 5.9 Patch Ops 引擎、安全权限与边界防护（481–490）
481. `[安全]` `cloud/src/pocket_cloud/notes_auth.py` 第 80–90 行 `note_allowed_by_rules` 在 `rules` 为空列表 `[]` 时返回 `True`（默认全开放 Fail-Open），导致新建的 Agent Token 在未配置任何 `note_acl` 时可访问全命名空间所有私密文档；而一旦为其添加一条单文档 ACL 规则，其他所有文档访问权又会瞬间断崖式收回。
482. `[缺陷]` `cloud/src/pocket_cloud/notes_diff.py` 第 85–92 行 `_op_replace` 用 `normalize_block({**raw_block, "id": target_id})` 完全替换旧块对象，若调用方仅修改画板/白板的 `caption` 或 `width` 而未重传 `content`，旧块 `props.blob_hash` 会被直接丢弃，静默清空画板内容。
483. `[缺陷]` `notes_diff.py` 第 36–59 行 `_find_section_end` 仅用大小写不敏感子串 `needle in blk.get("text", "").lower()` 匹配章节标题，存在两重缺陷：1）`section="架构"` 会误命中前置的「非架构说明」；2）空白字符串 `section="   "` 的 `needle` 为 `""`，会错误命中文档第一个任意标题。
484. `[缺陷]` `notes_diff.py` 第 104–112 行 `_op_move` 先从列表移除 `block_id` 得到 `rest`，再在 `rest` 中查找 `after_id`；当 `block_id == after_id` 时会抛出令人困惑的 `404 BLOCK_NOT_FOUND`，应视为无操作或明确返回 `422 INVALID_PATCH`。
485. `[安全]` `notes_diff.py` 第 138–144 行 `apply_patch_ops` 未对 `ops` 数组长度及补丁后总块数设置上限，恶意或失控 Agent 构造包含上万条 `append` 的提案即可导致内存飙升与超大 JSONB 落库（DoS 风险）。
486. `[缺陷]` `notes_diff.py` 第 71–82 行 `_op_append` 与 `_op_insert_after` 允许 `_incoming_blocks(raw_op)` 返回空列表 `[]` 并静默成功，导致可创建空变更提案与空 Commit 污染版本历史。
487. `[缺陷]` `notes_diff.py` 第 147–162 行 `word_diff_spans` 仅按 ASCII 空格 `split(" ")` 分词，对于无空格分隔的中文/日文段落，哪怕只改了一个标点符号，也会把整段判为整块 `del` + 整块 `add`，行内词级 Diff 在中文场景完全失效。
488. `[缺陷]` `notes_diff.py` 第 147–162 行 `word_diff_spans` 对仅修改 `width`/`caption`/`props` 而正文未变的块仍会生成 `spans: [{"op": "eq", "text": "..."}]`，前端若仅渲染 `spans` 将看不出任何改动原因。
489. `[缺陷]` `apps/notes/src/state/cloud-client.js` 第 117–125 行 `pullWorkspace` 仅对列表前 12 篇文档调用 `hydrateNote` 拉取 `proposal.list`，排名第 13 篇及以后文档上的待审提案在工作区中完全不可见，直到用户手动点击该文档触发 `hydrateStubNote`。
490. `[安全]` `cloud/src/pocket_cloud/notes_http.py` 第 42–47 行 `_source` 仅依据请求头 `x-pocket-author` 或请求体 `author` 是否以 `@` 开头就将 `source` 判定为 `"agent"`，而未结合 Bearer Token 身份类型做校验，结合第 455 条 `resolve_author` 漏洞会进一步混淆审计来源。

### 5.10 协作无障碍、键盘流与性能预算（491–500）
491. `[性能]` `apps/notes/src/main.js` 第 73–111 行 `renderApp` 每次 `store.emit()` / `emitUi()` 都执行整棵 `#app` 的 `root.innerHTML = ...` 重建，用户在批注抽屉打开/回复/点选或切换模态框时，正文里所有 `<iframe class="canvas-iframe">` 都会被销毁重载并重新测量高度、正在播放的 `.voice-player` 音频会被打断。
492. `[性能]` `apps/notes/src/state/store.js` 第 64–73 行 `emit()` 在每次状态变更（含回复批注、忽略提案、切换排版偏好）时都同步执行 `JSON.stringify(this.state)` 写入 `localStorage`，当文档包含多份本地提交快照或媒体 base64 时会造成明显主线程卡顿。
493. `[性能]` `main.js`（第 76–78 行）、`panels.js`（第 21–23、144–146 行）、`editor.js`（第 150–158 行）在单次渲染周期内对 `store.state.comments` 重复执行多达 4 次全量线性遍历，缺少按 `note_id` 索引或单次渲染聚合缓存。
494. `[缺陷]` `main.js` 第 235–260 行 `createSyncCoordinator` 收到 WebSocket 推送后触发 `syncCloudWorkspace` -> `store.updateCloud({ status: 'online' })` -> `store.emit()` -> `renderApp()`，若用户此时正在 `#new-comment-form textarea` 或 `.cmt-reply-form input` 中打字，后台同步会瞬间重写整个 DOM 并清空尚未提交的输入内容！
495. `[缺陷]` `store.js` 第 126–137 行 `flash()` 未取消前一次 `setTimeout` 定时器且 `main.js` 第 122 行 Toast 仅设 `role="status"` 缺少 `aria-live="polite" aria-atomic="true"`；同时 `notes.css` 第 1003 行 `.notes-toast` 固定 `bottom: 78px`，在带底部安全区的移动端会与 `.quick-record-bar` 重叠。
496. `[缺陷]` `notes.css` 第 782 行 `.cmt-reply-form input` 与第 1043 行 `.new-cmt-form textarea` 在移动端（`<= 780px`）均未纳入第 1115–1119 行的 `font-size: 16px` 规则（仍为 `12.5px`），在 iOS Safari / Capacitor WKWebView 聚焦输入时会触发强制页面缩放。
497. `[缺陷]` `notes.css` 中 `.mini-btn`、`.icon-btn`、`.blk-cmt-badge`、`.blk-cmt-add`、`.blk-del`、`.cmt-reply-form input` 全部缺少 `:focus-visible` 焦点环样式，键盘用户在批注卡片与提案操作间切换时完全看不到当前焦点位置。
498. `[体验]` `notes.css` 第 679–725 行 `.mini-btn`（`padding: 5px 10px` 高度仅 ~27px）与 `.icon-btn`（~28px）在移动端触控热区远小于 WCAG 2.5.8 推荐的 44×44px，提案卡片中相邻的「采纳」与「忽略」极易误触。
499. `[缺陷]` `main.js` 第 216–231 行 `bindGlobalShortcuts` 按下 `Escape` 时一次性清空 `modal`、`drawer`、`fullscreenBlockId`、`editingBlockId` 全部四层状态，而非按层级栈逐层关闭顶层浮层；且在编辑块状态下按 `Escape` 会静默丢弃用户输入而不提交也不提示。
500. `[假设]` 在协作密集型长文中，可探索划词后浮现极简纸墨悬浮气泡（「划词批注」「@Agent 改写」），与原文淡朱砂下划线高亮联动，并在点击批注卡片时平滑滚动并脉冲高亮对应原文段落。

---

## 六、Git History、Block Diff、Revert 与多模板 PDF 导出（501–600）
锚点：`apps/notes/src/ui/panels.js`、`apps/notes/src/state/store.js`、`apps/notes/src/state/collab-ops.js`、`apps/notes/src/ui/actions.js`、`apps/notes/src/domain/blocks.js`、`apps/notes/src/state/cloud-client.js`、`apps/notes/src/state/persistence.js`、`apps/notes/src/styles/notes.css`、`packages/design-system/notes-themes.css`、`cloud/src/pocket_cloud/notes_diff.py`、`cloud/src/pocket_cloud/notes_git_svc.py`

### 6.1 Git Commit 历史抽屉列表与时间线展示（501–510）
501. `[缺陷]` `apps/notes/src/ui/panels.js` 第 101–113 行 `renderHistoryBody` 完全未渲染 `c.created_at` 时间戳、`c.source`（`web`/`agent`/`local`）、`c.milestone_tag` 里程碑标签与 `c.block_count` 块数，尽管后端 `cloud/src/pocket_cloud/notes_git_svc.py` 第 53–55 行专门查询并返回了上述全部字段。
502. `[缺陷]` `panels.js` 第 101–113 行 `renderHistoryBody` 在 `note.commits` 为空数组时仅输出空 `<div class="commit-list"></div>`，缺少空态提示文案（如「暂无版本历史」或「云端历史加载中」）。
503. `[缺陷]` `panels.js` 第 109 行将 `.commit-row` 渲染为带 `data-select-commit` 的裸 `<div>`，既无 `tabindex="0"` 和 `role="button"`，也未监听 `Enter`/`Space` 键，导致键盘与读屏用户完全无法选择历史版本查看 Diff。
504. `[缺陷]` `panels.js` 第 109 行对所有提交行（包括当前 `HEAD` 提交 `c.commit_id === note.head_commit_id`）都无差别渲染了「回滚」按钮，且缺少 `HEAD` /「当前版本」徽章，用户点击最新版本的「回滚」会产生无意义的重复自回滚提交。
505. `[缺陷]` `panels.js` 第 95–99 行 `sortCommitsDesc` 仅用 `String(b.created_at || '').localeCompare(String(a.created_at || ''))` 排序，既无二级排序键（当同毫秒/同秒连续提交时顺序不稳定），也未按 `parent_commit_id` 链表拓扑序还原真实父子关系。
506. `[体验]` `notes.css` 第 836–841 行 `.commit-top` 中的「回滚」按钮未设 `margin-left: auto`，紧贴在 `.commit-author` 右侧浮动导致各行按钮参差不齐；且长作者名缺少 `min-width: 0; overflow: hidden; text-overflow: ellipsis;` 保护。
507. `[缺陷]` `apps/notes/src/state/cloud-client.js` 第 96 行 `hydrateNote` 将 `note.history` 写死为 `limit: 20`，`renderHistoryBody` 没有任何「加载更多历史」分页按钮，且后端 `notes_git_svc.py` 第 49 行本身也缺少 `before_commit_id` / `offset` 游标分页（最多只返回 100 条）。
508. `[缺陷]` `store.js` 第 28 行 `MAX_LOCAL_COMMITS = 30` 与 `collab-ops.js` 第 229 行 `.slice(-limit)` 截断旧本地提交后，保留的最早一条提交的 `parent_commit_id` 已不在数组中；选中该提交时 `panels.js` 第 88–91 行将 `prev?.blocks` 降级为 `[]`，错误地把整篇文档的所有块都标为「新增」。
509. `[缺陷]` `apps/notes/src/ui/editor.js` 第 213 行元信息栏显示 `commit ${headHash} (${count})`，其中 `count` 取自 `(note.commits || []).length`；云端文档被 `limit: 20` 截断、本地文档被 `30` 截断、stub 文档为 `0`，括号内数字并非文档真实总提交数，存在误导。
510. `[体验]` `notes.css` 第 817–870 行历史抽屉 `.drawer-body` 将 `.commit-list` 与下方 `.diff-section` 线性拼接，当存在 20–30 条提交时，`<h4>块级 Diff</h4>` 被推到折叠线远下方；用户在顶部点击切换提交时屏幕内毫无 Diff 变化反馈，应将提交列表限高滚动或改为上下分栏/行内手风琴展开。

### 6.2 云端历史 Diff 断裂与双端 Diff 引擎对比（511–520）
511. `[缺陷]` `panels.js` 第 80–93 行 `renderCommitDiffs` 仅在 `Array.isArray(cur.blocks)` 时本地计算 Diff，而云端 `list_note_history` 不返回 `blocks_tree`，导致连接 Pocket Cloud 后选中任何历史版本都永远只显示「云端摘要版本（点击回滚将调用云端版本恢复）」——前端完全未调用后端已实现的 `note.diff`（`notes_git_svc.py` 第 93–127 行），云端 Git Diff 功能形同虚设！
512. `[缺陷]` `apps/notes/src/domain/blocks.js` 第 210–246 行 `diffBlockLists` 与后端 `cloud/src/pocket_cloud/notes_diff.py` 第 185–227 行 `diff_blocks` 行为严重不一致：前端 `diffBlockLists` 既不检测 `op: 'moved'` 块位移，也不生成行内 `spans` 差异。
513. `[缺陷]` `blocks.js` 第 210–220 行 `blockSig` 使用 `JSON.stringify([..., blk.props || {}])` 未对 `props` 对象键排序（后端 `notes_diff.py` 第 181 行使用了 `sort_keys=True`），且未按 `blob_hash` 归一化脱水块，导致相同属性不同键序或水合前后比对产生误报 `modified`。
514. `[缺陷]` `panels.js` 第 65–78 行 `renderDiffItems` 对 `op === 'modified'` 仅取 `const blk = d.after || d.before || {}` 展示修改后文本，完全不展示 `d.before` 旧文本或删除/新增高亮，审阅者根本看不出到底改了哪几个字。
515. `[缺陷]` `panels.js` 第 74 行 `const txt = blk.summary || blk.text || blk.props?.title || ''` 优先展示 `summary`，导致编辑 `html_canvas`、`whiteboard`、`diagram` 块的实际 `content` 代码（而 `summary` 未变）时，Diff 卡片里显示的文字与修改前毫无差别。
516. `[体验]` `panels.js` 第 75 行在 Diff 徽章中直接拼接英文块类型 `blk.kind`（如 `新增 · html_canvas`、`修改 · entry_stamp`），未映射为中文类型名，也未提示块 `width`（画幅）或 `caption`（图注）变更。
517. `[缺陷]` `cloud/src/pocket_cloud/notes_git_svc.py` 第 108–126 行 `diff_note_commits` 直接拿未水合的 `fetch_commit_blocks` 结果交给 `diff_blocks`，导致接口返回的 `before` / `after` 中 `html_canvas` / `whiteboard` / `diagram` 缺少 `content` 字段，客户端无法展示画板源码级或可视化前后对比。
518. `[缺陷]` `cloud/src/pocket_cloud/notes_diff.py` 第 195–216 行 `diff_blocks` 存在两处逻辑缺陷：1）使用 `elif old_idx != idx:` 导致同时修改且移动的块丢失移动记录；2）在文档开头插入 1 个新块时，后续全部 N 个未改动块都会因下标顺移而被误报为 N 条 `op: "moved"` 噪音。
519. `[体验]` `panels.js` 第 101–113 行历史抽屉仅支持将所选提交与其直接父提交对比，未暴露后端 `diff_note_commits` 已支持的任意双版本对比（`from_commit_id` vs `to_commit_id`）选择器。
520. `[缺陷]` `notes.css` 第 859–870 行 `.diff-item` 内的 `<p>` 继承浏览器默认上下外边距且缺少 `white-space: pre-wrap; overflow-wrap: anywhere;`，而 `.diff-removed` 仅靠 `opacity: 0.55` 且缺少删除线（`line-through`）与区分性边框色，在暗色主题下可读性差。

### 6.3 Revert 回滚机制、安全确认与云端状态一致性（521–530）
521. `[缺陷]` `apps/notes/src/ui/actions.js` 第 151–155 行 `revertCommit` 点击历史列表中的「回滚」后零确认直接覆写当前文档并立即向云端提交 `note.revert`，极易因查看 Diff 时误点造成意外版本回退，必须增加二次确认或行内「确认回滚？」两步保护。
522. `[缺陷]` `apps/notes/src/state/cloud-client.js` 第 205–225 行 `revertNoteViaCloud` 直接绕过 `store.state.offlineQueue` 发起 `note.revert` RPC：1）无防重入锁或按钮禁用态，连点会产生重复回滚提交；2）未检查 `offlineQueue` 是否有未同步的本地编辑，直接云端回滚会导致本地离线修改与云端状态冲突或丢失。
523. `[缺陷]` `apps/notes/src/state/store.js` 第 236–252 行 `revertToCommit`（以及 `appendBlock`、`updateBlock`、`deleteBlock`）完全未在前端校验 `note.write_policy === 'locked'`，用户可以在已锁定文档上随意本地回滚和编辑，直到连接云端后被 `403 DOC_LOCKED` 静默丢弃。
524. `[性能]` `cloud/src/pocket_cloud/notes_git_svc.py` 第 130–153 行 `revert_note` 仅返回 `dict(note=updated, commit_id=commit_id, reverted_to=target)` 而不返回恢复后的水合 `blocks`，迫使 `cloud-client.js` 第 218 行每次云端回滚后都额外发起 3 次并行 RPC（`hydrateNote`: `note.get` + `note.history` + `proposal.list`）。
525. `[缺陷]` `store.js` 第 305–316 行 `renameActiveTitle` 在本地生成了一条标题重命名提交，但云端 `note_commits` 仅快照 `blocks_tree` 不存元数据，导致 `revert_note`（`notes_git_svc.py` 第 130–153 行）与前端 `revertToCommit` 都无法回滚文档标题、摘要或标签。
526. `[缺陷]` `store.js` 第 236–252 行 `revertToCommit` 回滚生成新提交后，未将 `store.ui.diffCommitId` 更新为新生成的回滚 `commit_id`，导致历史抽屉仍高亮在旧提交上、无法直观看到刚刚执行的回滚变更。
527. `[缺陷]` `store.js` 第 236–252 行 `revertToCommit` 未重置 `store.ui.editingBlockId`、`store.ui.commentBlockId` 与 `store.ui.fullscreenBlockId`，若用户正在编辑或全屏查看某个块时触发回滚，旧块消失后 UI 状态陷入悬空。
528. `[缺陷]` `cloud-client.js` 第 206–220 行 `revertNoteViaCloud` 在 `await client.rpc('note.revert', ...)` 之前捕获了 `note` 对象引用，等待期间若用户切文档或后台同步替换了 `store.state.notes` 数组，第 219 行 `Object.assign(note, fresh.note)` 会写入已脱离 store 的僵尸对象，界面不更新。
529. `[缺陷]` `cloud/src/pocket_cloud/notes_git_svc.py` 第 130–153 行 `revert_note` 未拦截 `target == note["head_commit_id"]`，允许通过 RPC 或 CLI 对当前 HEAD 反复提交无实际差异的回滚 Commit。
530. `[假设]` 在历史抽屉选中旧提交时，可增加「只读预览此版本」与「基于此版本另存为新文档」操作，让用户无需冒险覆盖当前主线即可安全找回旧段落。

### 6.4 本地 Commit 粒度、快照膨胀与存储配额（531–540）
531. `[性能]` `apps/notes/src/state/collab-ops.js` 第 148–160 行 `buildCommitRecord` 每次提交都对整个 `note.blocks` 执行全量 `structuredClone` 存入 `note.commits`，当笔记包含 200KB HTML 画板或 base64 图片/语音时，30 次本地提交会将同一大块重复复制 30 份（迅速突破浏览器 5MB `localStorage` 配额）。
532. `[体验]` `main.js` 第 160–172 行 `commitEditedBlock` 与 `whiteboard.js` 第 246 行在每次 `focusout` 或单次白板拖拽结束就生成一条新 Commit，且消息一律写死为 `"编辑正文块"` / `"调整白板节点"`，短时间内产生大量低信息量微提交（应按时间窗口合并或附带改动块摘要）。
533. `[缺陷]` `collab-ops.js` 第 149 行 `buildCommitRecord` 使用 `uid('cmt')` 生成 Commit ID，与第 21 行 `buildCommentRecord` 的批注 ID 前缀 `cmt_` 完全撞车；且 `blocks.js` 第 31–34 行 `uid()` 使用 `Math.random().toString(16).slice(2, 10)` 仅 32 bit 熵（尾数为 0 时甚至不足 8 位），存在碰撞与命名空间混淆隐患。
534. `[缺陷]` `store.js` 第 305–316 行 `renameActiveTitle` 在本地调用 `commitActive` 新增一条本地 Commit，随后入队 `note.update_meta`，但后端 `notes_svc.py` 第 246–293 行 `update_note_meta` 并不写入 `note_commits` 表，导致本地与云端提交历史条数永久不一致。
535. `[缺陷]` `store.js` 第 176 行 `note.blocks.push(blk)` 与第 192 行 `note.blocks[idx] = ...` 直接原地修改当前 `note.blocks` 数组，而第 156 行 `this.state.notes[idx] = res.note` 又做浅拷贝替换，混合可变/不可变写入容易破坏订阅者引用比较与撤销栈扩展。
536. `[缺陷]` `store.js` 第 64–72 行 `emit()` 在 `safeWriteJson(STORAGE_KEY, this.state)` 因配额不足返回 `false` 时仅弹一次 Toast 提醒，未尝试自动裁剪旧 `note.commits` 历史快照来腾出空间，导致后续所有编辑静默停止本地持久化。
537. `[缺陷]` `cloud-client.js` 第 244–252 行 `syncCloudWorkspace` 拉取云端文档后用 `mergeSyncedNotes` 覆盖 `store.state.notes`，由于云端 `commits` 不含 `blocks`，同步操作会瞬间抹除用户离线期间在本地保留的全部历史快照（直接导致历史 Diff 失效）。
538. `[缺陷]` `cloud-client.js` 第 170–184 行 `applyFlushResult` 在离线新建文档（`note.create`）同步成功拿到服务端 `remoteId` 后，仅删除了 `_localOnly` 并更新 `activeNoteId`，却未重写该文档对象的 `note_id` 及本地 `comments` / `proposals` 中引用旧 `localNoteId` 的外键。
539. `[性能]` `cloud/src/pocket_cloud/notes_store.py` 第 50–82 行 `store_blob` 与 `commit_note_blocks` 持续累积 `note_blobs` 与全量 `blocks_tree` JSONB，缺少软删除文档清理后的孤儿 Blob 垃圾回收机制。
540. `[缺陷]` `store.js` 第 186–203 行 `updateBlock` 在 `commitMsg` 为空时（第 193–196 行）直接修改 `note.blocks[idx]` 并 `emit()`，既不更新 `note.updated_at` 也不入队云端同步，若后续有调用方传入空 `commitMsg` 会造成静默丢同步。

### 6.5 多模板 PDF 导出弹窗与模板配置真实性（541–550）
541. `[缺陷]` `apps/notes/src/domain/blocks.js` 第 15–20 行与 `panels.js` 第 274–287 行在 PDF 导出弹窗宣传了 4 套差异化模板（`paper` / `editorial` / `clean` / `artboard`），但 `packages/design-system/notes-themes.css` 第 186–239 行 `@media print` 中 `body[data-pdf-template="paper"]` 与 `body[data-pdf-template="editorial"]` 完全没有任何专属打印规则！选择「Paper 论文」既不强制开启章节编号，也不切换论文衬线体或学术页边距。
542. `[缺陷]` `packages/design-system/notes-themes.css` 第 217–224 行 `body[data-pdf-template="clean"]` 仅覆盖了 6 个颜色变量，遗漏了 `--ink-3`、`--rule`、`--code-bg`、`--vermilion`、`--vermilion-wash`、`--pine`，且缺少文案承诺的「紧凑打印」字号/行距压缩规则；当用户处于夜间炭纸（`charcoal`）主题下导出 Clean 纯白 PDF 时，`--code-bg` 保持深炭黑 `#24221f` 而 `--ink` 变为 `#111111`，代码块直接变成黑字黑底无法阅读！
543. `[缺陷]` `notes-themes.css` 第 188–191 行 `body[data-pdf-template="artboard"] { page: artboard; }` 仅对 `.note-stage` / `.note-article` 移除了 `max-width`，却未在 `@media print` 中放开 `notes.css` 第 156–165 行 `.note-header`、`.note-abstract`、`.blk-wrap` 上的 `max-width: var(--note-measure)`，导致「Artboard 画册」横向打印时内容依然缩在窄窄的居中窄栏里；且 Named Page `page: artboard` 在部分 Safari/WebKit 版本下兼容性不足。
544. `[缺陷]` `apps/notes/src/ui/actions.js` 第 172–176 行 `triggerPrint` 先关闭模态框并调用 `s.emitUi()`，随后 `setTimeout(() => window.print(), 60)`；由于 `emitUi()` 触发 `renderApp()` 销毁并重建了所有 `<iframe class="canvas-iframe">`，60ms 远不足以让沙箱内脚本加载完成并回传 `pocket-canvas-height`，导致几乎所有 HTML 交互画板在打印/存为 PDF 时都被截断为 `160px` 或显示空白！
545. `[缺陷]` `notes-themes.css` 第 211–216 行在非 `clean` 模板下强制打印当前主题背景 `background: var(--paper) !important`，若用户正在 `charcoal` 或 `sepia-dark` 暗夜主题下点击「Paper 论文」导出 PDF，整页会铺满深黑背景墨色，既违背论文打印常识又严重耗墨。
546. `[体验]` `panels.js` 第 274–287 行 `renderPdfModal` 缺少模板实时预览缩略图或当前打印参数摘要（纸张方向、色温模式、是否含编号与图注），用户只能盲选后进入系统打印对话框试错。
547. `[性能]` `panels.js` 第 277 行点击 `.pdf-tpl-card` 触发 `data-set-pref="pdfTemplate:..."` -> `store.updatePrefs` -> `store.emit()` -> `renderApp()`，每次切换 PDF 模板卡片都会导致背后整篇文档 DOM 和所有 HTML 画板 iframe 全部销毁重绘。
548. `[缺陷]` `notes.css` 第 945–950 行 `.pdf-grid` 写死两列 `grid-template-columns: 1fr 1fr`，在 `<= 480px` 窄屏手机上未降级为单列 `1fr`，卡片描述文字被挤成四五窄行。
549. `[缺陷]` `notes.css` 第 970–975 行 `.modal-foot` 未设置 `flex-wrap: wrap`，而 `renderPdfModal` 底部并排放置了「导出 Markdown」「导出 Git 历史 JSON」「按模板打印 / 存为 PDF」3 个较长按钮，在 `<= 420px` 移动端必然水平溢出弹窗右边界。
550. `[缺陷]` `actions.js` 第 172–176 行 `triggerPrint` 调用 `window.print()` 前未临时将 `document.title` 设为当前文档标题 `note.title`（打印后恢复），导致浏览器「存储为 PDF」默认文件名永远是 `Pocket Notes.pdf`（源自 `index.html` 第 6 行）。

### 6.6 打印分页控制、纸墨渲染与复杂块打印保真（551–560）
551. `[缺陷]` `packages/design-system/notes-themes.css` 第 231–238 行 `@media print` 仅对卡片/代码/公式设置了 `break-inside: avoid`，完全遗漏了对 `.blk-h1`、`.blk-h2`、`.blk-h3` 与 `.note-header` 设置 `break-after: avoid; page-break-after: avoid;`，导致章节标题频繁孤立在打印页最底端。
552. `[缺陷]` `notes-themes.css` 第 186–239 行 `@media print` 未对正文段落 `.blk-p`、`.blk-list` 设置 `orphans: 3; widows: 3;`，也未对 `.blk-media-img`、`.blk-callout`、`.blk-quote`、`.blk-pocket-ref`、`.blk-entry` 设置 `break-inside: avoid;`，图片、引用与日程关联卡极易在分页处被腰斩。
553. `[缺陷]` `apps/notes/src/ui/canvas-html.js` 第 39–84 行在渲染时就把屏幕当前主题的 CSS 变量硬编码注入 iframe `srcdoc`；当用户选择 `clean` 纯白模板打印时，父页面虽通过 `@media print` 切换为白底黑字，iframe 内依然固化着屏幕暗色变量，导致 PDF 中出现突兀的黑底画板方框。
554. `[缺陷]` `canvas-html.js` 第 82–84 行与 `editor.js` 第 110–114 行在打印前未强制退出源码态（`rawBlockIds`）和块编辑态（`editingBlockId`），若用户正处于编辑某段或查看画板 HTML 源码时触发打印，导出的 PDF 会印出带滚动条的原始 `<textarea>`。
555. `[缺陷]` `notes-themes.css` 第 201–210 行隐藏了顶栏、侧栏、抽屉和模态框，但漏掉了 `#notes-toast-root` 与 `.notes-toast`（挂载在 `document.body` 下且未加 `.no-print` 类，`main.js` 第 114–124 行），若触发打印前刚有提示气泡（如「已同步」），该黑色胶囊会被直接印在 PDF 页面底部。
556. `[缺陷]` `editor.js` 第 78–80 行渲染的 `<audio class="voice-player" controls>` 在 `@media print` 中未被隐藏或替换为静态语音时长文字徽章，打印时会印出失真或发黑的原生浏览器音频控件条。
557. `[缺陷]` `notes.css` 第 352 行 `.blk-code { overflow-x: auto; }` 在 `@media print` 下未覆盖为 `white-space: pre-wrap; word-break: break-word; overflow: visible;`，长代码行在 PDF 导出时会在右边缘被无声截断。
558. `[缺陷]` `editor.js` 第 135 行 `.cal-pulse-strip`（每日记录顶部的 `<details open>` 今日日程脉络条）未添加 `.no-print` 类，导出每日记录为 PDF 时会把交互式日程按钮条原样印进正文开头。
559. `[体验]` `editor.js` 第 68 行 `.blk-pocket-ref` 与 `blocks.js` 第 116 行 `a.inline-link` 在 `@media print` 下未补充链接 URL 展示或引用编号脚注，纸质打印后超链接目标地址完全丢失。
560. `[假设]` 在 `paper` 与 `editorial` PDF 模板的 `@page` 规则中增加页眉/页脚（文档标题与 `counter(page) " / " counter(pages)` 页码），并提供「打印时附带页边批注」开关，可显著提升论文与审阅归档的出版级完成度。

### 6.7 Markdown 导出保真度与信息损失（561–570）
561. `[缺陷]` `apps/notes/src/domain/blocks.js` 第 248–275 行 `exportNoteMarkdown` 与 `MD_FORMATTERS` 仅覆盖了 7 种块类型，其余关键块在导出时发生严重数据丢失：1）`whiteboard` 落入 `blk.text || ''` 导出为空白，整张自由白板 JSON（`blk.content`）彻底丢失；2）`media` 图片与语音丢失 `props.src`、`duration` 与 `![alt](src)` 语法；3）`callout` 丢失 `tone`（未转为 `> [!NOTE]`/`> [!WARNING]`）；4）`divider` 丢失 `---` 分隔线；5）`pocket_ref` 丢失 `entity_kind` 与 `entity_id`。
562. `[缺陷]` `blocks.js` 第 248–259 行 `exportNoteMarkdown` 未输出 YAML Frontmatter（`note_id`、`kind`、`slug`、`anchor_date`、`collection`、`tags`、`write_policy`、`head_commit_id`、`updated_at`），导致文档元信息与标签体系在导出后完全蒸发。
563. `[缺陷]` `blocks.js` 第 263 行 `quote: (b) => '> ' + (b.text || '')` 未按换行符逐行补加 `> `，多行引用块导出后从第二行起逃逸为普通段落。
564. `[缺陷]` `blocks.js` 第 265–267 行对 `code`、`html_canvas`、`diagram` 固定使用三反引号 ```` ``` ```` 包裹，若内容本身包含三反引号（如 Markdown 示例代码或嵌入式脚本注释），会提前闭合代码块导致导出文件语法损坏。
565. `[缺陷]` `blocks.js` 第 262 行 `heading: (b) => '#'.repeat(b.props?.level || 1)` 未像 `editor.js` 第 32 行那样将 `level` 钳制在 `1..6` 合法区间，异常值（如负数或 `Infinity`）会直接抛出 `RangeError` 中断导出。
566. `[缺陷]` `blocks.js` 第 248–275 行 `exportNoteMarkdown` 完全未导出 `blk.caption`、`blk.summary` 与 `blk.width`，学术论文中的 `Eq. 1`、`Fig. 1` 等公式和图表题注在导出 Markdown 后全部消失。
567. `[体验]` `blocks.js` 第 254 行无条件在每个块前插入 `<!-- blk:${blk.id} -->` HTML 注释，缺少「干净出版模式（移除内部锚点注释）」选项，导入 Obsidian/Typora 或对外发布时满屏内部注释噪音。
568. `[体验]` `apps/notes/src/ui/actions.js` 第 180–185 行 `exportMd` 使用内部随机 ID `${note.note_id}.md` 作为下载文件名而非清洗后的文档标题，且下载触发后未调用 `store.flash(...)` 给出成功反馈。
569. `[缺陷]` `actions.js` 第 43–51 行 `downloadText` 存在三处跨端隐患：1）未将临时 `<a>` 挂载到 `document.body` 再点击（部分浏览器/WebView 会静默忽略）；2）MIME 类型未声明 `;charset=utf-8`，部分环境下中文内容乱码；3）`1000ms` 后立即 `URL.revokeObjectURL` 在慢速移动端下载大文件时可能提前失效。
570. `[假设]` 可在导出弹窗增加「同时导出文档批注附录」勾选项，将未解决/已解决的批注与引用摘录以 Markdown 脚注或折叠块附于文末，便于离线归档和团队邮件评审。

### 6.8 Git 历史 JSON Bundle 导出与数据完整性（571–580）
571. `[缺陷]` `apps/notes/src/ui/actions.js` 第 187–196 行 `exportGit` 仅对内存对象执行 `JSON.stringify(note, null, 2)`：在云端模式下 `note.commits` 仅保留最新 20 条不含 `blocks` 的摘要头，导出的 `.git-bundle.json` 实际上没有任何历史快照内容，名不副实！
572. `[缺陷]` `actions.js` 第 187–196 行 `exportGit` 仅序列化单个 `note` 对象，完全遗漏了存放在 `store.state.comments` 与 `store.state.proposals` 中属于该文档的全部批注与提案协作记录。
573. `[缺陷]` `actions.js` 第 192 行直接序列化原始 `note` 会泄露 `_remote`、`_localOnly`、`_stub` 等内部运行时状态标记，且导出 JSON 缺少 `format`、`schema_version` 与 `exported_at` 头部元字段。
574. `[缺陷]` `actions.js` 第 187–196 行 `exportGit` 未检查 `note._stub` 状态，若用户在文档未水合完成时触发导出，会下载到 `blocks: [], commits: []` 的空壳 JSON；且整个应用没有任何「导入 Git Bundle / 导入 Markdown」回载入口，备份形成单向死胡同。
575. `[缺陷]` `actions.js` 第 218–220 行 `downloadHtml` 直接导出原始 `blk.content || ''`，未注入 Pocket 纸墨主题 CSS 变量（`--paper`、`--card`、`--ink`、`--vermilion`、`--pine`、`--sans`、`--mono`），独立在浏览器打开导出的 `.html` 时样式全部崩塌。
576. `[体验]` `actions.js` 第 225–227 行 `wbExport` 仅支持导出原始白板 JSON 且文件名为 `${bid}.board.json`，缺少 SVG/PNG 矢量图导出与以白板标题命名的友好文件名。
577. `[缺陷]` `actions.js` 第 43–51 行 `downloadText` 未对 `filename` 进行非法文件系统字符清洗（如 `/`、`\`、`:`、`*`、`?`、`"`、`<`、`>`、`|`），后续若改为以文档/画板标题命名在 Windows/macOS/Android 上会触发非法文件名异常。
578. `[体验]` `panels.js` 第 280–286 行将「导出 Markdown」和「导出 Git 历史 JSON」藏在顶栏图标为 `ICONS.pdf`、标题提示为「PDF 导出」的弹窗底部，用户寻找文档导出或备份功能时发现成本过高，建议顶栏提示改为「导出与打印」。
579. `[性能]` `actions.js` 第 192 行同步执行 `JSON.stringify(note, null, 2)`（2 空格缩进美化）序列化包含 30 份本地快照与 base64 媒体的笔记时，会产生数倍字符串内存膨胀并阻塞主线程。
580. `[假设]` 建议在后端新增 `note.export_bundle` 接口（或前端按需调用 `note.get(commit_id=...)` 补全历史树），将完整 Commit DAG、引用 Blob、批注与提案打包为带版本校验的可重导入归档格式。

### 6.9 主题排版预设与打印/导出联动缺陷（581–590）
581. `[缺陷]` `apps/notes/src/state/collab-ops.js` 第 132 行 `PRESET_DEFAULTS.paper` 设定 `measure: 'paper'`（对应 `notes-themes.css` 第 138 行 `64ch`），但 `panels.js` 第 252–265 行 `renderThemeModal` 仅渲染了 `narrow`（`60ch`）、`balanced`（`68ch 论文`）、`wide`（`76ch 宽栏`）三个选项，导致：1）选中「论文 Paper」预设时列宽区全部未高亮；2）按钮文案 `76ch 宽栏` 与 CSS 实际值 `74ch`（`notes-themes.css` 第 140 行）不符；3）`68ch 论文` 文案与 `paper` 预设的 `64ch` 自相矛盾。
582. `[缺陷]` `apps/notes/src/state/persistence.js` 第 5–14 行 `DEFAULT_PREFS` 将默认值设为 `preset: 'paper', font: 'sans', measure: 'balanced'`，而 `notes-themes.css` 第 132–139 行 `body[data-note-font="sans"]` 覆盖了 `body[data-note-preset="paper"]` 的衬线定义，导致首次打开应用时界面标示「论文 Paper」预设生效，实际却渲染为无衬线 + 68ch，与点击一次「论文 Paper」后的效果完全不同。
583. `[缺陷]` `panels.js` 第 241–272 行 `renderThemeModal` 未暴露正文字号（`sm` / `md` / `lg`）选择芯片，尽管 `persistence.js`、`main.js` 第 30 行 `dataset.noteSize` 与 `notes-themes.css` 第 134–136 行已完整实现三档字号控制。
584. `[缺陷]` `packages/design-system/notes-themes.css` 第 143–183 行自动章节编号（`data-numbered="on"`）存在两处排版缺陷：1）若文档未先出现 H1 就直接写 H2，会渲染出丑陋的 `0.1 标题`；2）`DEFAULT_PREFS.numbered` 默认为 `true` 且未按 `note.kind` 区分，导致日常碎记（`record`）里的随手标题也被强行加上学术编号 `1.`。
585. `[体验]` `notes-themes.css` 第 150–183 行通过 CSS `::before` 伪元素注入的章节编号在浏览器复制正文和 `exportNoteMarkdown` 导出时均不会被包含，导致屏幕/PDF 编号与 Markdown 文本编号脱节。
586. `[缺陷]` `notes-themes.css` 第 51–85 行 `ivory` 与 `sage` 主题未声明 `--backdrop` 与 `--elev-2`（依赖 `:root` 或外部 `tokens.css` 兜底），破坏了主题文件的自包含性。
587. `[缺陷]` `apps/notes/index.html` 第 12 行静态写死 `<body data-note-theme="linen">`，当用户保存了 `charcoal` 或 `sepia-dark` 暗夜主题时，刷新页面在 `main.js` 执行 `applyBodyPrefs` 前会出现明显白屏闪烁（FOUC），应在 `<head>` 放极小同步脚本预读 `PREFS_KEY`。
588. `[缺陷]` `notes-themes.css` 第 6–29 行 `body[data-note-theme="linen"]` 与第 108–140 行预设/列宽规则同为 `(0, 1, 1)` 特异性，完全依赖源码声明顺序生效，任意调整 CSS 顺序都会导致 `--note-measure: 66ch` 反向覆盖用户自选列宽。
589. `[缺陷]` `panels.js` 第 237–287 行主题弹窗的 `.chip-opt` 与 PDF 弹窗的 `.pdf-tpl-card` 均缺少 `aria-pressed="true|false"`（或 `role="radiogroup"` + `aria-checked`），辅助技术无法感知当前选中的主题、预设与打印模板。
590. `[安全]` `actions.js` 第 167–170 行 `setPref` 直接拆分 `d.setPref.split(':')` 并将任意键名 `[k]: v` 写入 `store.prefs` 和 `document.body.dataset`，缺少合法键与枚举值白名单校验；且切换主题时全量重绘摧毁了画板 iframe 内部状态，而非通过 `postMessage` 增量下发主题变量。

### 6.10 历史/Diff/导出架构健壮性、离线队列与测试覆盖盲区（591–600）
591. `[缺陷]` `apps/notes/src/state/cloud-client.js` 第 149–154 行 `flushQueue` 把所有 4xx 响应（包括 `409 COMMIT_CONFLICT`、`403 DOC_LOCKED`、`404 COMMENT_NOT_FOUND`）统一判定为 `isPermanentClientError` 并静默移除出队，既不弹 Toast 提示也不保留冲突副本，用户离线编辑冲突后修改会无声消失！
592. `[性能]` `cloud-client.js` 第 117–119 行 `pullWorkspace` 一次并行水合前 12 篇文档，每篇发 3 个 RPC（`note.get` + `note.history` + `proposal.list`），单次同步瞬间并发 36+ 个 HTTP 请求，同时 `notes_git_svc.py` 第 54 行对每次历史查询都扫描 `jsonb_array_length(blocks_tree)`，极易在重连时打满连接池。
593. `[性能]` `main.js` 第 235–260 行 `createSyncCoordinator` 收到任意 WebSocket 推送后都在 450ms 后触发整库 `syncCloudWorkspace`（全量拉取 12 篇文档+全部评论+全部提案+今日上下文），而非仅针对 `seq` 增量或当前激活文档做按需刷新。
594. `[性能]` `cloud/src/pocket_cloud/notes_diff.py` 第 24–33 行与第 79–144 行在 `apply_patch_ops` 中对每个 op 都做 `O(N)` 线性查找和整数组切片复制，最后再对全部未修改块执行全量 `normalize_blocks`，大文档批量 patch 时复杂度退化为 `O(M * N)`。
595. `[缺陷]` `cloud/src/pocket_cloud/notes_git_svc.py` 第 58 行历史查询排序使用 `ORDER BY created_at DESC, commit_id DESC`，但 `notes_store.py` 第 300 行生成的 `commit_id` 是纯随机 `uuid4().hex[:12]` 而非单调有序 ID（如 ULID/UUIDv7），同一时间戳下的连续提交排序结果随机乱序。
596. `[缺陷]` `cloud/src/pocket_cloud/notes_read_svc.py` 第 222 行校验 `view` 允许 `("outline", "read", "raw", "blocks")`，但报错文案只写 `"view must be outline|read|raw"` 漏掉了 `blocks`；且 `get_note` 已支持传 `commit_id` 读取任意历史版本的水合块（第 238–253 行），前端却完全未用于历史快照预览或完整 Git Bundle 导出。
597. `[缺陷]` `apps/notes/src/ui/actions.js` 第 177–196 行 `exportMd` / `exportGit` 与 `panels.js` 的 `renderPdfModal` 在 `store.activeNote()` 为 `null`（空工作区）时弹窗依然可打开并展示 3 个可点击的导出/打印按钮，点击后无任何反应（应禁用按钮或禁止打开导出弹窗）。
598. `[缺陷]` `apps/notes/src/ui/actions.js` 第 116–121 行 `openNote` 在打开 `_stub` 文档时异步调用 `hydrateStubNote(opened, s)`，但 `renderArticle` / `renderHistoryBody` 没有任何加载骨架或「加载中…」状态标识，用户瞬间看到空白正文与 `commit (0)`。
599. `[缺陷]` `apps/notes/test/notes-core.test.js` 覆盖了基础 `diffBlockLists`、`groupFlatComments` 和本地 `revertToCommit`，但完全缺失对以下高危路径的自动化回归测试：二级回复分组与 `resolveComment` 失败分支、云端 `note.diff` / `revertNoteViaCloud`、`exportNoteMarkdown` 覆盖 `whiteboard`/`media`/`callout`/多行 `quote`、以及 `PRESET_DEFAULTS` 与主题面板选项一致性。
600. `[假设]` 可为 Git History、Proposal Diff 与多模板 PDF 建立一套纯函数渲染契约测试与无头浏览器 `@media print` 截图基线（覆盖 `linen` / `charcoal` × `paper` / `clean` / `artboard` 6 组组合），防止打印回归反复出现。

---

## 七、前端状态、离线队列、语音/图片采集与 WebSocket 实时同步（601–700）
锚点：`apps/notes/src/state/store.js`、`apps/notes/src/state/cloud-client.js`、`apps/notes/src/state/sync-socket.js`、`apps/notes/src/state/persistence.js`、`apps/notes/src/ui/media-capture.js`（联动 `collab-ops.js`、`main.js`、`ui/editor.js`、`ui/actions.js`）

### 7.1 `NotesStore` 状态初始化、订阅与一致性（601–610）
601. `[缺陷]` `apps/notes/src/state/store.js` `NotesStore.constructor`（L33–36）：读取 `STORAGE_KEY` 后未校验 `saved.notes` 是否为数组、字段是否完整；若存储内容损坏或被非对象覆盖，`activeNote()` 调用 `this.state.notes.find(...)` 会直接抛出运行时异常导致白屏。
602. `[缺陷]` `apps/notes/src/state/store.js` `NotesStore.constructor`（L38）：冷启动时直接恢复 `CLOUD_KEY` 中的 `status` 字段（例如上次退出前残留的 `'online'`），在首轮同步尚未完成或已断网时界面仍误显示已在线，应在启动时重置为 `'local'` 或 `'connecting'`。
603. `[缺陷]` `apps/notes/src/state/store.js` `setSpace`（L83–91）与 `activeNote`（L75–81）：切换到没有任何笔记的空间（如空文库 `doc`）时，`match` 为空导致 `activeNoteId` 仍指向旧空间笔记，侧边栏过滤为空但主画布仍渲染另一空间的文档，造成空间与正文错位。
604. `[缺陷]` `apps/notes/src/state/store.js` `setSpace`（L83）：未校验入参 `space` 属于 `'record' | 'doc'`，传入非法值会污染 `state.space` 并持久化到 `STORAGE_KEY`，导致两个 Tab 均失活。
605. `[性能]` `apps/notes/src/state/store.js` `emit`（L64–73）：任意微小变更（甚至仅改一项排版偏好或更新云端状态）都会同步序列化并写入全部 3 个 `localStorage` 键（`STORAGE_KEY`、`PREFS_KEY`、`CLOUD_KEY`），其中 `STORAGE_KEY` 包含全量历史快照与 base64 媒体，造成严重冗余序列化开销。
606. `[缺陷]` `apps/notes/src/state/store.js` `emit`（L68–71）：当 `safeWriteJson(STORAGE_KEY, this.state)` 触发配额溢出返回 `false` 时，直接赋值 `this.ui.toast` 而未走 `flash()`，导致提示条永久滞留无法自动消失；且若当时恰好存在其他 toast，存储失败提示会被静默吞掉。
607. `[缺陷]` `apps/notes/src/state/store.js` `flash`（L126–137）：未保存并清理上一次 `setTimeout` 句柄，仅凭 `this.ui.toast === message` 判断关闭；2.8 秒内连续两次触发相同文案（如「语音已保存」）时，旧定时器会提前把新提示清掉。
608. `[缺陷]` `apps/notes/src/state/store.js` `emitUi` / `emitToast`（L56–62）：遍历 `_listeners` / `_toastListeners` 时缺少 `try/catch` 隔离，单个订阅回调抛错会中断后续所有订阅者（如 Toast 宿主或同步协调器）的执行。
609. `[体验]` `apps/notes/src/state/store.js` `openNote`（L99–110）：切笔记时只清除了 `ui.modal` 与 `resetNoteUi()`，未重置 `ui.fullscreenBlockId` 与 `ui.rawBlockIds`，从全屏画板或源码态切换到其他文档后可能遗留旧状态。
610. `[缺陷]` `apps/notes/src/state/store.js` `NotesStore`：缺少 `window.addEventListener('storage', ...)` 跨标签页同步与 `dispose()` 机制，用户在两个浏览器标签页同时打开 Pocket Notes 时，后写入的标签页会无提示覆盖另一标签页的 `notes` 与 `offlineQueue`。

### 7.2 本地提交、块增删改、提炼与回滚逻辑（611–620）
611. `[性能]` `apps/notes/src/state/store.js` `commitActive`（L148–160）与 `collab-ops.js` `withAppendedCommit`（L223–234）：每次提交都对整篇文档 `note.blocks` 执行 `structuredClone` 并保留最多 `MAX_LOCAL_COMMITS = 30` 份全量副本；一旦文档含 base64 图片或录音，单篇笔记会被放大 30 倍，迅速撑爆内存与本地存储。
612. `[缺陷]` `apps/notes/src/state/store.js` `appendBlock` / `updateBlock` / `deleteBlock`（L170–217）：原地修改 `note.blocks` 后再通过 `commitActive` 浅替换 `notes[idx]`，不仅破坏不可变引用对比，也在写入失败时无法回滚原块数组。
613. `[缺陷]` `apps/notes/src/state/store.js` `updateBlock`（L186–203）：当 `commitMsg` 为空（L193–196）时仅调用 `this.emit()` 而完全不入队 `queueIfCloud`，任何免提交的局部编辑（如未来接入实时草稿或白板静默更新）在下次云端拉取时都会被静默覆盖丢失。
614. `[缺陷]` `apps/notes/src/state/store.js` `appendBlock` / `updateBlock` / `deleteBlock`（L178–216）：入队 `note.append` 与 `note.patch` 时均未携带 `base_commit_id`，完全绕过了后端 `commit_note_blocks` 的 409 `COMMIT_CONFLICT` 乐观并发检测，多端或与 Agent 并发编辑时会静默互相覆盖。
615. `[缺陷]` `apps/notes/src/state/store.js` `deleteBlock`（L205–217）：删除正在编辑、正在批注或处于全屏/源码态的块时，未清理 `ui.editingBlockId`、`ui.commentBlockId`、`ui.fullscreenBlockId` 与 `ui.rawBlockIds`，且缺少撤回（Undo）能力。
616. `[缺陷]` `apps/notes/src/state/store.js` `revertToCommit`（L236–252）：L245 存在 `target._remote ? 'note.revert' : 'note.patch'` 分支，但 `cloud-client.js` `hydrateNote`（L99）拉取的远端 `note.history` 条目不含 `blocks` 字段，L239 的 `!Array.isArray(target.blocks)` 永远直接返回 `false`，导致远端回滚逻辑变成死代码（全靠 `actions.js` 兜底调用 `revertNoteViaCloud`）。
617. `[缺陷]` `apps/notes/src/state/store.js` `revertToCommit`（L248）：本地提交回滚时向 `note.patch` 发送整块替换 `{ ref, blocks: note.blocks }` 而未带 `base_commit_id`，若云端已存在其他设备的新提交会直接整篇覆写。
618. `[缺陷]` `apps/notes/src/state/store.js` `extractBlockToDoc`（L318–331）：先调用 `createDoc` 生成本地临时 ID（如 `doc_xxx`），随后向原笔记追加指向该临时 ID 的 `pocket_ref` 块（`buildExtractedRef`）；联网回放 `note.create` 时服务端会分配新的 `note_id`，而 `cloud-client.js` `remapParamsRef` 仅重映射顶层 `params.ref`，导致原笔记内的 `pocket_ref.props.entity_id` 永久成为死链。
619. `[缺陷]` `apps/notes/src/state/store.js` `extractBlockToDoc`（L324）与 `collab-ops.js` `buildExtractedDocPlan`（L215–221）：提炼任意块到新文档时硬编码 `kind: 'paragraph'` 且仅复制 `blk.text`，导致提炼 `code`、`math`、`diagram`、`html_canvas`、`whiteboard` 或 `media` 块时丢失 `content`、`props`、`caption` 与块类型。
620. `[缺陷]` `apps/notes/src/state/store.js` `renameActiveTitle`（L305–316）：重命名标题时调用了 `commitActive` 在本地伪造一条 commit 记录，但云端 `note.update_meta` 并不生成 `note_commits` 行，导致本地 Git 历史与云端历史计数和 `head_commit_id` 持续分叉。

### 7.3 提案、批注与离线变更入队契约（621–630）
621. `[缺陷]` `apps/notes/src/state/store.js` `addComment`（L279–288）与 `cloud-client.js` `recordCreatedMapping`（L39–45）：离线新增批注会生成本地 `comment_id = uid('cmt')`，但 `flushQueue` 仅记录 `note.create` 的 ID 映射而不记录 `comment.add` 返回的真实 `comment_id`；若用户离线时接着对该批注执行 `replyComment` 或 `resolveComment`，回放时必然因本地假 ID 报 404 `COMMENT_NOT_FOUND` 被永久丢弃。
622. `[缺陷]` `apps/notes/src/state/store.js` `replyComment`（L290–303）：空白回复或目标批注不存在时静默无返回且无提示，同时未将 `author` 参数透传给 `queueIfCloud('comment.reply', ...)`。
623. `[缺陷]` `apps/notes/src/state/store.js` `resolveComment`（L338–354）：先于目标批注存在性检查调用 `this.mergeProposal(mergeProposalId, { queue: false })`（L339–341）；若 `commentId` 不存在，本地提案会被静默合并且既不入队 `proposal.merge` 也不入队 `comment.resolve`，造成前后端状态永久不一致。
624. `[缺陷]` `apps/notes/src/state/store.js` `resolveComment`（L339–351）：未判断 `mergeProposal` 返回的布尔值；即使提案已被废弃或合并失败，仍照常将批注标记为 `'resolved'` 并向云端发送携带该 `merge_proposal_id` 的 `comment.resolve`（最终在云端 404 失败）。
625. `[体验]` `apps/notes/src/state/store.js` `mergeProposal`（L254–265）与 `collab-ops.js` `applyProposalToState`（L247–248）：合并非当前浏览笔记的提案时强制改写 `activeNoteId` 与 `space`，突然跳走当前阅读位置，建议保留当前视角或通过 Toast 提供「前往查看」按钮。
626. `[缺陷]` `apps/notes/src/state/store.js` `discardProposal`（L267–277）：未校验 `prop.status === 'open'`，对已合并或已忽略的提案重复触发会覆写本地状态为 `'discarded'` 并向云端入队必败的 `proposal.discard`。
627. `[缺陷]` `apps/notes/src/state/store.js` `queueIfCloud`（L139–146）：直接调用 `safeWriteJson(STORAGE_KEY, this.state)` 却忽略其返回的 `false`（配额满时离线变更未落盘也无任何告警），且未触发 `emitUi()`，界面无法实时反映待同步队列计数。
628. `[缺陷]` `apps/notes/src/state/store.js` `queueIfCloud`（L140–142）：在未配置 `cloud.baseUrl` 时完全不记录变更；后续用户在云端弹窗首次绑定服务并执行 `syncCloudWorkspace` 时，本地对种子文档或已有记录的修改不会上传，且会被远端数据直接覆盖。
629. `[性能]` `apps/notes/src/state/store.js` `enqueueMutation`（L333–336）：离线队列既无最大条数上限也无同块合并（coalescing）策略，离线连续编辑同一段落 50 次会堆积 50 条完整 `replace` 载荷，既撑爆 `localStorage` 又导致联网后串行重放耗时过长。
630. `[缺陷]` `apps/notes/src/state/collab-ops.js` `buildCommentAddPayload`（L206–213）：仅发送 `ref`、`block_id`、`quote`、`body`，遗漏了 `anchor_kind`、`quote_prefix`、`quote_suffix` 与 `parent_comment_id`，导致本地选区上下文信息无法同步给后端的 `resolve_comment_anchor`。

### 7.4 本地持久化、存储配额与凭证安全（631–640）
631. `[安全]` `apps/notes/src/state/persistence.js` `CLOUD_KEY`（L3）与 `store.js` `emit`（L67）：将明文个人 Bearer `token` 直接持久化在 `localStorage` 中；同源下任何 XSS 漏洞或恶意扩展均可直接读取 `localStorage.getItem('pocket.notes.cloud.v1')` 窃取全权限令牌。
632. `[缺陷]` `apps/notes/src/state/persistence.js` `safeReadJson`（L16–23）：`JSON.parse` 失败时直接吞掉异常并返回 `fallback`，`NotesStore` 随即以 `createSeedState()` 初始化并在下次 `emit()` 时把用户损坏但可能部分可恢复的原始 JSON 彻底覆写，缺少损坏备份键（如 `.corrupt.backup`）。
633. `[缺陷]` `apps/notes/src/state/persistence.js` `safeReadJson`（L19）与 `store.js`（L37–38）：若 `localStorage` 中意外存有合法 JSON 原始值（如 `"\"abc\""` 或 `"123"`），`safeReadJson` 会返回字符串/数字而非 `fallback` 对象，导致 `createInitialCloudState` 展开字符串产生 `'0','1','2'` 脏键。
634. `[性能]` `apps/notes/src/state/persistence.js` `STORAGE_KEY`（L1）：将全部笔记正文、每篇 30 份历史快照、批注、提案、离线队列及内联 base64 音视频/截图全部塞进单一 5MB 上限的 `localStorage` 键，粘贴 2–3 张高清截图或录一段 30 秒语音即触发 `QuotaExceededError`。
635. `[性能]` `apps/notes/src/state/persistence.js` `safeWriteJson`（L25–32）：每次状态更新都在主线程同步执行整棵状态树的 `JSON.stringify`，当文档含数 MB 媒体数据时，单次失焦或点击即可阻塞主线程数十至数百毫秒导致掉帧。
636. `[缺陷]` `apps/notes/src/state/persistence.js` `safeWriteJson`（L29–31）：捕获所有异常统一返回 `false`，未区分 `QuotaExceededError`（空间满）与 `SecurityError`（无痕模式或 iframe 禁存），导致上层统一误报「本地存储空间不足」。
637. `[体验]` `apps/notes/src/state/persistence.js`（L1–3）：键名虽带有 `.v1` 后缀，但持久化数据体内缺少 `schemaVersion` 字段与版本迁移钩子，后续演进块结构或云端配置字段时难以无损升级。
638. `[缺陷]` `apps/notes/src/state/persistence.js` `DEFAULT_PREFS`（L5–14）与 `collab-ops.js` `PRESET_DEFAULTS`（L131–135）：默认偏好声明 `preset: 'paper'` 同时却写了 `font: 'sans'`、`measure: 'balanced'`，与 `PRESET_DEFAULTS.paper` 定义的 `font: 'serif'`、`measure: 'paper'` 自相矛盾，首次进入和重新点击「纸质预设」视觉跳变。
639. `[缺陷]` `apps/notes/src/state/persistence.js` 与 `store.js`（L36, L65）：`offlineQueue` 与大体积远端缓存 `notes` 共用同一个 `STORAGE_KEY`；一旦缓存笔记触发配额溢出，用户尚未同步的 `offlineQueue` 也一并落盘失败，刷新页面即永久丢稿，应将 `offlineQueue` 拆分为独立持久化键。
640. `[假设]` 可将大体积块内容、历史快照与离线媒体 Blob 迁至 `IndexedDB` 异步存储，`localStorage` 仅保留轻量 `prefs`、活跃视图指针与小体量索引，从根本上消除 5MB 配额限制与主线程序列化阻塞。

### 7.5 `PocketNotesCloudClient` RPC 传输、超时与错误分类（641–650）
641. `[缺陷]` `apps/notes/src/state/cloud-client.js` `PocketNotesCloudClient.rpc`（L73–91）：`fetch` 未配置 `AbortController` 超时；在移动端弱网或死链环境下，单个挂起请求会让 `store._syncing` 永久停留在 `true`，彻底锁死后续所有同步操作直至刷新页面。
642. `[缺陷]` `apps/notes/src/state/cloud-client.js` `rpc`（L86–90）：当服务端/代理返回 HTTP 200 但响应体非 JSON 或缺少 `data` 字段时，`!resp.ok || !json` 会用 `buildRpcError` 抛出令人困惑的 `"200: OK"`，且未对 `json.data === undefined` 做防御校验。
643. `[安全]` `apps/notes/src/state/cloud-client.js` `PocketNotesCloudClient.constructor`（L56–60）：未校验 `baseUrl` 协议必须为 `http:`/`https:`，也未在向非本地（非 `localhost`/`127.0.0.1`）明文 `http://` 地址发送 Bearer `token` 时阻断或告警，存在凭证中间人明文泄露风险。
644. `[缺陷]` `apps/notes/src/state/cloud-client.js` `constructor`（L58）：仅对 `namespace` 做 `trim().toLowerCase()`，未按后端规则 `^[a-z0-9][a-z0-9_-]{0,31}$` 校验合法性，用户输入含空格或中文的命名空间后只会在后续 RPC 与 WS 握手阶段收到晦涩报错。
645. `[缺陷]` `apps/notes/src/state/cloud-client.js` `buildRpcError`（L24–32）：仅将 HTTP 状态码挂在 `out.status`，丢弃了后端返回的机器可读 `err.code`（如 `COMMIT_CONFLICT`、`DOC_LOCKED`、`NOTE_ACL_DENIED`），导致调用方无法按业务错误码精细化处理。
646. `[缺陷]` `apps/notes/src/state/cloud-client.js` `isPermanentClientError`（L34–37）：将 **401（令牌过期/吊销）**、**403（文档锁定/无权限）**、**409（版本冲突/Slug 冲突）** 全部划为「永久客户端错误」并在 `flushQueue`（L150–153）直接加入 `doneIds` **静默丢弃**！用户因令牌失效或临时锁文档产生的所有离线编辑会被无提示彻底销毁。
647. `[缺陷]` `apps/notes/src/state/cloud-client.js` `buildCalendarDeepLink`（L11–14）：未校验 `entityKind` 合法性，且 `entityId` 为空时会生成无效链接 `pocket-calendar://event/`；在未安装自定义协议处理器的桌面浏览器中点击会弹出错误页而非降级到 Web 日历地址。
648. `[性能]` `apps/notes/src/state/cloud-client.js` `hydrateStubNote` / `revertNoteViaCloud` / `syncCloudWorkspace`（L191, L212, L233）：每次操作均重新 `new PocketNotesCloudClient`，缺乏共享实例与在途请求（in-flight）去重/取消能力。
649. `[体验]` `apps/notes/src/state/cloud-client.js` `rpc`（L77）：写死 `source: 'web'`，未区分桌面浏览器与 Capacitor/移动端原生容器的 `local` 来源语义。
650. `[缺陷]` `apps/notes/src/state/cloud-client.js` `hydrateNote`（L93–108）：用 `Promise.all` 强绑定 `note.get`、`note.history`、`proposal.list` 三个请求；若其中任意辅助接口（如 `proposal.list`）短暂失败，整篇笔记水合及整次 `pullWorkspace()` 全部失败回退，应改为 `Promise.allSettled` 对历史/提案降级容错。

### 7.6 离线队列回放与跨请求 ID 重映射（651–660）
651. `[缺陷]` `apps/notes/src/state/cloud-client.js` `flushQueue`（L136–158）：若队首 `note.create` 因 4xx 被判定为永久错误并跳过，后续队列中依赖该 `localNoteId` 的 `note.append` / `note.patch` / `comment.add` 仍会继续带着无效本地 ID 发往云端，引发连锁 404 错误与静默丢弃。
652. `[缺陷]` `apps/notes/src/state/cloud-client.js` `flushQueue`（L136–158）与 `applyFlushResult`（L170–184）：若 `note.create` 成功记入 `idMap` 后，队列中后续某条请求遇到 5xx/断网返回 `blocked: true`，`applyFlushResult` 既**未把 `store.state.notes` 里该笔记的 `note_id` 改为远端 ID**，也**未把 `store.state.offlineQueue` 中剩余条目的 `params.ref` 改写为远端 ID**；下一次重试时 `idMap` 已丢失，所有挂在旧本地 ID 上的离线变更永久 404！
653. `[缺陷]` `apps/notes/src/state/cloud-client.js` `remapParamsRef`（L47–53）：只替换了顶层 `params.ref`，未处理 `comment.reply`/`comment.resolve` 中的 `comment_id`、`note.link` 中的 `src_id`/`dst_id`，也未处理 `extractBlockToDoc` 写入 `blocks[].props.entity_id` 中的本地文档引用。
654. `[缺陷]` `apps/notes/src/state/cloud-client.js` `applyFlushResult`（L174–183）：只删除了 `note._localOnly` 并把 `store.state.activeNoteId` 改成了 `remoteId`，却忘了同步更新 `note.note_id = idMap.get(note.note_id)`！当后续 `pullWorkspace()` 未执行（如 `blocked: true`）或失败时，`activeNoteId` 指向一个在 `store.state.notes` 中找不到的 ID，界面会突然跳回 `notes[0]`。
655. `[缺陷]` `apps/notes/src/state/cloud-client.js` `flushQueue`（L149–155）：存在严格队头阻塞（Head-of-Line Blocking），单篇笔记上的某条请求持续 500 会把其他完全独立笔记的所有离线变更全部卡死。
656. `[体验]` `apps/notes/src/state/cloud-client.js` `flushQueue`（L150–153）与 `syncCloudWorkspace`（L234–242）：丢弃 4xx 失败变更时未收集失败摘要也未向用户弹出告警，用户在文档处于 `locked` 或遭遇冲突时看到「已同步」，却不知自己的改动已被默默扔掉。
657. `[缺陷]` `apps/notes/src/state/cloud-client.js` `syncCloudWorkspace`（L234–242）：在 `await client.flushQueue(...)` 期间若用户又新增了本地编辑，`applyFlushResult` 后 `store.state.offlineQueue.length > 0` 为真，L236 会将其误判为同步失败并把 `cloud.status` 置为 `'error'` 且弹出错误 Toast。
658. `[缺陷]` `apps/notes/src/state/cloud-client.js` `syncCloudWorkspace`（L228–231）：当 `store._syncing === true` 时新触发的同步调用（例如编辑入队或 WS 推送到达）直接 `return false` 被彻底丢弃，缺少 `pendingResync` 脏标记在 `finally` 中自动补跑一次，导致新变更或远端推送被滞留。
659. `[缺陷]` `apps/notes/src/state/cloud-client.js` `flushQueue`（L141–146）：若某条依赖新文档的变更在 `idMap` 尚未建立时意外发过一次（使用旧 `ref`）并被服务端记入幂等表，或重试时参数发生重映射但仍沿用同一个 `requestId`，服务端 `replay_response` 会直接抛出 `409 REQUEST_ID_CONFLICT`。
660. `[体验]` `apps/notes/src/state/cloud-client.js` 与云端弹窗：未暴露待同步离线队列的查看、单项重试与手动丢弃接口，一旦出现顽固失败条目，普通用户无从排查也无法解锁同步。

### 7.7 工作区拉取、存根水合与状态合并（661–670）
661. `[性能]` `apps/notes/src/state/cloud-client.js` `pullWorkspace`（L110–134）与 `main.js`（L257）：每次同步固定并发发出 `3 + 12×3 = 39` 个 HTTP RPC 请求；且 WebSocket 每收到一条 `SYNC_PUSH` 就触发整次 `syncCloudWorkspace`，相当于云端每改动一次就引发一轮 39 次 RPC 风暴！
662. `[性能]` `apps/notes/src/state/cloud-client.js` `pullWorkspace`（L113, L117–125）：`note.list` 写死 `limit: 60` 且无分页加载，超过 60 篇的文档彻底不可见；同时第 13–60 篇仅保存空 `blocks: []` 的 `_stub` 存根，导致前端全局搜索（`renderSearchResults`）搜不到这些文档的正文内容。
663. `[缺陷]` `apps/notes/src/state/cloud-client.js` `pullWorkspace`（L132）与 `syncCloudWorkspace`（L255）：仅拉取前 12 篇笔记的 `proposal.list`，并在同步结束时用 `mergeProposalsById([], synced.proposals)` 全量覆写 `store.state.proposals`，导致用户先前水合的第 13 篇以后笔记的开放提案被直接清空。
664. `[缺陷]` `apps/notes/src/state/cloud-client.js` `syncCloudWorkspace`（L244–252）：用 `if (synced.notes.length > 0)` 包裹合并逻辑；当远端工作区所有笔记被清空或切换到一个全新的空命名空间时，本地旧笔记/种子数据不会被清空而继续残留显示。
665. `[缺陷]` `apps/notes/src/state/cloud-client.js` `syncCloudWorkspace`（L243–256）：在 `await client.pullWorkspace()` 耗时期间若用户在编辑器做了新改动，`pullWorkspace` 返回后未复查 `offlineQueue.length` 就直接用远端旧快照覆写 `store.state.notes`，导致用户刚刚打完的字瞬间闪回消失。
666. `[缺陷]` `apps/notes/src/state/cloud-client.js` `hydrateStubNote`（L186–203）：缺少按 `note_id` 的去重锁与加载态标记；快速双击存根文档会并发发两次 3-RPC 水合，且 `Object.assign(note, fresh.note)` 直接修改旧对象引用——若期间发生了 `syncCloudWorkspace` 替换数组，更新会写入孤立对象导致界面毫无变化。
667. `[缺陷]` `apps/notes/src/state/cloud-client.js` `revertNoteViaCloud`（L205–225）：执行远端回滚前未检查该笔记是否有未同步的 `offlineQueue` 变更，且 `Object.assign(note, fresh.note)` 同样存在并发同步替换 `store.state.notes` 后的悬空引用问题。
668. `[缺陷]` `apps/notes/src/state/cloud-client.js` `syncCloudWorkspace`（L254）与 `collab-ops.js` `groupFlatComments`（L48–77）：`groupFlatComments` 仅支持一级父子挂载，若服务端存在嵌套回复（回复某条回复）或返回顺序中子回复先于父批注出现，子回复会被错判为孤儿并平铺提升为顶层根批注。
669. `[缺陷]` `apps/notes/src/state/cloud-client.js` `syncCloudWorkspace`（L227–260）与 `main.js`（L244）：`syncCloudWorkspace` 内部只有 `try...finally` 没有 `catch`，而后台调度 `main.js:244` 用 `.catch(() => {})` 吞掉了所有异常，导致后台同步发生断网或 401 时 `store.cloud.status` 永远不会更新为 `'error'`。
670. `[缺陷]` `apps/notes/src/state/cloud-client.js` 与 `ui/actions.js` `handleCloudSubmit`（L271–295）：用户在云端设置弹窗修改 `namespace` 或 `baseUrl` 时，既未清空原命名空间缓存的 `notes`/`comments`/`proposals`，也未隔离原命名空间的 `offlineQueue`，会导致 A 命名空间的离线修改被直接提交到 B 命名空间造成跨空间数据污染。

### 7.8 WebSocket 实时同步协议、心跳与重连（671–680）
671. `[缺陷]` `apps/notes/src/state/sync-socket.js` `NotesSyncSocket.handleMessage`（L59）：仅过滤 `frame.entity_type === 'note'`，完全忽略 `note_proposal`、`note_comment`、`event` 与 `todo` 类型的 `SYNC_PUSH`（尽管 `0007_notes_system.sql:188-190` 已扩展支持且 Notes 侧边栏展示日历事件），导致批注、提案和日程更新无法实时推送。
672. `[缺陷]` `apps/notes/src/state/sync-socket.js` `handleOpen` / `handleMessage`（L38–65）：每 25 秒发送 `PING` 却从未处理服务端返回的 `PONG` 帧或设置心跳超时阈值，也未处理 `type === 'ERROR'` 帧；在移动端 NAT 静默断链（「僵尸连接」）下 `ws.readyState` 仍为 1，连接会永久假死不重连。
673. `[缺陷]` `apps/notes/src/state/sync-socket.js` `handleClose`（L67–78）：未检查 `CloseEvent.code`，即便服务端以终态错误码关闭（`sync_ws.py` 中的 `4401 Unauthorized`、`4403 Personal token required`、`4422 Invalid request`），客户端仍会无限死循环重连且不通知界面令牌已失效。
674. `[缺陷]` `apps/notes/src/state/sync-socket.js` `handleOpen`（L31–32）：TCP 建连 `open` 触发时即刻将 `this.backoffMs` 重置为 `1500`，而不是等到收到 `HELLO_ACK` 再重置；若服务端在 `HELLO` 认证阶段立即踢断连接，指数退避彻底失效，每 1.5 秒持续高频重连冲击服务端。
675. `[缺陷]` `apps/notes/src/state/sync-socket.js` `connect`（L19–29）：重复调用 `connect()` 时既未取消已有的 `retryTimer`，也未关闭旧 `this.ws`（容易泄露多条并行 WS 连接）；同时未对 `new WebSocket(url)` 做 `try/catch` 保护，也未绑定 `error` 事件监听器。
676. `[性能]` `apps/notes/src/state/sync-socket.js` `NotesSyncSocket` 与 `main.js`（L257）：`this.lastSeq` 未持久化且 `openSyncSocket(scheduleSync)` 每次都以默认 `lastSeq = 0` 建立握手，导致每次刷新或重连云端弹窗都强迫后端 `fetch_sync_catchup` 从序号 0 重放整个命名空间的全部历史 `sync_log`。
677. `[性能]` `apps/notes/src/state/sync-socket.js` `handleClose`（L75–77）：指数退避缺少随机抖动（Jitter），服务端重启时所有客户端会在同一毫秒齐刷刷重连；且未监听浏览器的 `online`/`offline` 与 `visibilitychange` 事件，网络恢复后仍需傻等最长 30 秒退避，后台标签页则持续空耗电发 `PING`。
678. `[缺陷]` `apps/notes/src/state/sync-socket.js` `handleMessage`（L52–64）：后端 `send_catchup_replay`（`sync_ws.py:231-236`）会先发送全部补发 `SYNC_PUSH` 帧再发 `HELLO_ACK(replayed > 0)`，前端每条 `SYNC_PUSH` 已调用一次 `onPush`，收到 `HELLO_ACK` 又再调用一次 `onPush`，造成多余重复同步。
679. `[安全]` `apps/notes/src/state/sync-socket.js` `buildWsUrl`（L1–5）：仅用 `clean.replace(/^http/i, 'ws')` 做前缀替换而未解析 `URL`；若用户填了无协议域名（如 `cloud.example.com`）或非法协议，会拼出畸形 WS 地址导致 `new WebSocket` 抛同步异常。
680. `[体验]` `apps/notes/src/state/sync-socket.js` `NotesSyncSocket`：未向外部暴露连接生命周期回调（`onStateChange` / `onAuthError`），UI 层无法感知 WebSocket 正在重连或被 `1013 Slow consumer` 踢断。

### 7.9 语音录制生命周期、轨道释放与容错（681–690）
681. `[缺陷]` `apps/notes/src/ui/media-capture.js` `VoiceRecorderController.attachRecorder`（L38–54）：`rec.onstop` 在录音结束时才调用 `this.store.appendBlock(...)`，写入的是**停止瞬间**的 `activeNote()` 而非开始录音时的目标笔记！用户录音中途切笔记或切空间会导致录音落入错误文档。
682. `[缺陷]` `apps/notes/src/ui/media-capture.js` `attachRecorder`（L30–58）：未绑定 `rec.onerror` 处理函数且 `rec.start()` 未传 `timeslice`；若录音途中麦克风被系统回收或编码器报错，`stream.getTracks()` 永远不会被 `stop()`（系统麦克风红点常亮泄露），且 `_recorder` 滞留非空导致按钮卡死。
683. `[缺陷]` `apps/notes/src/ui/media-capture.js` `attachRecorder`（L38–54）：未设置最大录音时长（如 180 秒）或字节大小上限；录一段 2–3 分钟语音即可生成数 MB 的 base64 Data URL，直接撑爆 `localStorage` 并触发后端请求体过大失败。
684. `[性能]` `apps/notes/src/ui/media-capture.js` `attachRecorder`（L43, L49）：即使已连接云端，仍把整段音频转成内联 `data:audio/...;base64,...` 塞进块 `props.src`，而不走后端现成的 `asset.upload`（`/v1/assets/{asset_id}`），导致 `note_commits.blocks_tree` JSONB 与每次 `note.get` 响应体积急剧膨胀。
685. `[缺陷]` `apps/notes/src/ui/media-capture.js` `toggle`（L74–81）：未通过 `MediaRecorder.isTypeSupported(...)` 探测兼容编码格式（Safari/iOS 与 Chrome 默认容器不同）；且若 `getUserMedia` 成功但 `new MediaRecorder(stream)` 抛异常，`catch` 直接走 `recordFallback()` 而**泄露未停止的 `stream` 麦克风轨道**！
686. `[缺陷]` `apps/notes/src/ui/media-capture.js` `toggle`（L77–78）与 `recordFallback`（L84–94）：将所有失败原因（权限拒绝 `NotAllowedError`、无设备 `NotFoundError`、设备被占用、非 HTTPS 环境禁麦）混为一谈，静默插入伪造 `duration: '0:06'` 的占位块，误导用户以为录上了 6 秒语音。
687. `[缺陷]` `apps/notes/src/ui/media-capture.js` `attachRecorder`（L42–53）：未校验 `this._chunks.length > 0`、`blob.size > 0` 与 `dataUrl !== ''`；极短点击或 `FileReader` 出错时仍插入 `src: ''` 的不可播放音频块，却提示「语音已保存」。
688. `[缺陷]` `apps/notes/src/ui/media-capture.js` `VoiceRecorderController`：缺少 `cancel()`（放弃本次录音）与页面卸载/隐藏（`beforeunload`/`pagehide`）时的 `dispose()` 清理，无法在不保存的前提下中止误触录音。
689. `[体验]` `apps/notes/src/ui/media-capture.js` `VoiceRecorderController`（L26–28, L55–57）：录音状态 `_recorder` 仅存在控制器私有字段而未同步到 `store.ui`，前端无法给 `#voice-capture-btn` 展示红色录制态呼吸灯或实时跳秒计时器。
690. `[体验]` `apps/notes/src/ui/media-capture.js` `attachRecorder`（L48）：无论是否已联网均写死提示语「联网后可由 Agent 自动转写润色」，且未关联 `asset.upload` 的 `transcript_status='pending'`，Agent 端无法自动发现并转写前端录制的音频。

### 7.10 图片粘贴、媒体安全与云端资产衔接（691–700）
691. `[缺陷]` `apps/notes/src/ui/media-capture.js` `handleImagePaste`（L97–123）与 `main.js`（L271–273）：识别到剪贴板图片后未调用 `ev.preventDefault()`，在焦点位于 `contenteditable` 标题或文本输入框内粘贴图文混合内容时会产生重复粘贴副作用。
692. `[缺陷]` `apps/notes/src/ui/media-capture.js` `handleImagePaste`（L97–123）：未判断 `ev.target` 所在上下文，在全局搜索弹窗（`#global-search-input`）、云端配置表单或批注输入框里按 Ctrl/Cmd+V 粘贴截图时，会意外往背后的正文文档里插入图片块。
693. `[缺陷]` `apps/notes/src/ui/media-capture.js` `handleImagePaste`（L99）与 `ui/editor.js` `SAFE_MEDIA_SRC`（L13–17, L70–85）：粘贴过滤仅判断 `it.type.startsWith('image/')`（放行 `image/svg+xml`、`image/avif`、`image/bmp`、`image/heic`），而渲染端 `SAFE_MEDIA_SRC` 仅允许 `png|jpeg|webp|gif`；粘贴其他图片格式会导致 `src` 被清空，且 `editor.js:73-84` 随即把 `src` 为空的图片块降级渲染成**「语音记录 · 0:08」**的错位音频块！
694. `[缺陷]` `apps/notes/src/ui/media-capture.js` `handleImagePaste`（L103–110）：缺少图片文件大小上限校验与客户端压缩缩放（如 `OffscreenCanvas`/`canvas` 限制长边与体积），粘贴 5–12MB 高清 4K PNG 截图会直接写入 7–16MB base64 导致 `localStorage` 溢出和云端同步卡死。
695. `[性能]` `apps/notes/src/ui/media-capture.js` `handleImagePaste`（L107, L117）与 `ui/editor.js` `SAFE_MEDIA_SRC`（L13–17）：粘贴图片未对接云端 `asset.upload`，且 `SAFE_MEDIA_SRC` 正则仅放行 `data:` 和 `https://`，直接拒绝了后端 `upload_asset` 返回的相对路径 `/v1/assets/{asset_id}`（导致通过 CLI/Agent 上传的云端图片资产在 Web 端完全无法显示！）。
696. `[缺陷]` `apps/notes/src/ui/media-capture.js` `handleImagePaste`（L98–103）：只取 `items.find(...)` 第一张图片，一次复制多张图片粘贴时其余图片被静默丢弃；且未回退读取 `ev.clipboardData.files`，在部分浏览器/移动设备上粘贴文件会失效。
697. `[缺陷]` `apps/notes/src/ui/media-capture.js` `handleImagePaste`（L107–120）：在 `await blobToDataUrl(file)` 异步读取期间未锁定初始目标 `note_id`，若大图读取期间用户切换了笔记，图片会被插入到新切换的笔记中。
698. `[安全]` `apps/notes/src/ui/media-capture.js` `handleImagePaste`（L107）：直接将剪贴板/相册原图转为 Data URL 保存与上传，未清除图片中携带的 EXIF 敏感元数据（如拍摄 GPS 经纬度、设备型号、拍摄时间）。
699. `[体验]` `apps/notes/src/ui/media-capture.js` 与 `main.js`：仅支持剪贴板 `paste` 插图，缺少拖拽放图（`dragover`/`drop`）与 `<input type="file" accept="image/*">` 相册选图按钮，移动端触屏用户几乎无法插入图片。
700. `[假设]` 可抽象统一前端 `MediaAssetService`：在线时先压缩去 EXIF 再走 `asset.upload` 获取 `/v1/assets/{asset_id}` 引用（同步扩展 `SAFE_MEDIA_SRC` 与带鉴权拉取/Blob URL 缓存），离线时落 IndexedDB 并在 `flushQueue` 前自动完成资产补传与 `src` 替换。

---

## 八、后端存储、并发锁、ACL 权限、资产安全与日历联动（701–800）
锚点：`cloud/migrations/0007_notes_system.sql`、`cloud/src/pocket_cloud/notes_store.py`、`notes_svc.py`、`notes_read_svc.py`、`notes_git_svc.py`、`notes_auth.py`、`notes_assets.py`、`deliveries.py`（联动 `notes_http.py`、`notes_blocks.py`、`notes_diff.py`、`notes_proposals.py`、`notes_comments.py`、`sync_log.py`）

### 8.1 数据库 Schema、外键约束与索引覆盖（701–710）
701. `[缺陷]` `cloud/migrations/0007_notes_system.sql` `notes`（L16）：`head_commit_id` 未建立指向 `note_commits(namespace, commit_id)` 的外键约束（可设为 `DEFERRABLE INITIALLY DEFERRED`），无法在数据库层防止 `head_commit_id` 悬空或误指其他笔记的提交。
702. `[缺陷]` `cloud/migrations/0007_notes_system.sql` `note_commits`（L57–73）：`parent_commit_id` 缺少自引用外键，且未约束 `(namespace, note_id, parent_commit_id)` 属于同一篇笔记，提交链完整性完全依赖应用层保证。
703. `[缺陷]` `cloud/migrations/0007_notes_system.sql` `note_proposals`（L89）与 `note_comments`（L105, L117）：`note_proposals.comment_id`、`note_comments.proposal_id` 与 `note_comments.parent_comment_id` 均缺少外键约束，且 `note_comments` 缺少 `CHECK (parent_comment_id <> comment_id)`，允许自引用环或悬空关联。
704. `[缺陷]` `cloud/migrations/0007_notes_system.sql` `note_proposals.base_commit_id`（L82）与 `note_comments.commit_id`（L109）：缺少指向 `note_commits(namespace, commit_id)` 的外键约束，版本锚点缺少参照完整性保护。
705. `[性能]` `cloud/migrations/0007_notes_system.sql` `note_assets`（L149–164）：缺少 `(namespace, sha256)` 索引与 `(namespace, transcript_status)` 部分索引（`WHERE transcript_status = 'pending'`），导致资产去重查询和 Agent 轮询待转写语音时只能全表扫描。
706. `[性能]` `cloud/migrations/0007_notes_system.sql` `notes`（L20, L41–43）：`search_text` 未建 `pg_trgm` GIN 或全文检索 `tsvector` 索引，导致 `notes_read_svc.py` `list_notes` 的 `search_text ILIKE '%q%'` 每次搜索都触发全表顺序扫描。
707. `[性能]` `cloud/migrations/0007_notes_system.sql` `notes`（L13–14）：`tags TEXT[]` 缺少 GIN 索引、`collection` 缺少组合索引，导致 `list_notes` 按 `tag`（`%s = ANY(tags)`）或 `collection` 过滤时无法高效命中 `idx_notes_ns_list`。
708. `[性能]` `cloud/migrations/0007_notes_system.sql` `note_comments`（L128–129）：仅有 `(namespace, note_id, status, created_at ASC)` 索引，无法覆盖 `notes_git_svc.py` `_fetch_open_context_comments`（按 `(namespace, status, created_at DESC)` 跨笔记查询）、`comment.list` 的 `mentions`（缺 GIN 索引）以及 `resolve_comment` 的 `parent_comment_id = %s` 更新。
709. `[缺陷]` `cloud/migrations/0007_notes_system.sql` `entity_links`（L166–181）：缺少禁止自环的 `CHECK (NOT (src_kind = dst_kind AND src_id = dst_id))`、缺少 `relation` 长度上限检查，且未处理关联实体被删除后的清理策略。
710. `[缺陷]` `cloud/migrations/0007_notes_system.sql` `note_blobs`（L45–55）与 `note_assets`（L149–164）：无引用计数或垃圾回收元字段（如 `last_referenced_at`），笔记软删除或旧历史清理后，孤儿 Blob 与磁盘资产文件会永久堆积无法安全 GC。

### 8.2 `notes_store.py` 块脱水/水合、并发锁与提交引擎（711–720）
711. `[安全]` `cloud/src/pocket_cloud/notes_store.py` `dehydrate_blocks`（L66–82）：先无条件 `blk.pop("content", None)` 丢弃非 Blob 块的 `content`；更重要的是当客户端提交一个不带 `content` 但自带 `props.blob_hash` 的块时，未校验该 `blob_hash` 是否真实存在于当前 `namespace` 的 `note_blobs` 表，允许伪造悬空哈希或跨笔记引用未授权 Blob。
712. `[缺陷]` `cloud/src/pocket_cloud/notes_store.py` `hydrate_blocks`（L102–120）：当传入 `block_id` 仅需水合单个块时，若另一块碰巧共享相同 `blob_hash`，L117 的 `if blob_hash and blob_hash in blobs` 会把内容也注入到非目标块上；且若某 `blob_hash` 在数据库中缺失，`load_blobs_map` 会静默省略 `content` 而不告警。
713. `[缺陷]` `cloud/src/pocket_cloud/notes_store.py` `ensure_daily_record`（L201–245）：并发调用命中 `ON CONFLICT DO NOTHING` 后回查 `fetch_note_by_ref`（L228）；若恰逢另一事务软删除该日记录，`fetch_note_by_ref` 返回 `None`，违反 `-> dict` 契约并导致调用方 `_create_record_note` / `append_note` 抛出未捕获 `TypeError`。
714. `[缺陷]` `cloud/src/pocket_cloud/notes_store.py` `ensure_daily_record`（L209–240）：初始化每日记录的 `note_id` 仅用 4 位十六进制随机后缀（`uuid4().hex[:4]`，仅 65,536 种可能），同日反复删建有主键碰撞风险且未捕获重试；且初始提交硬编码 `author='me', source='local'`，丢失真实触发者（如 `@agent` 或 `web`）。
715. `[缺陷]` `cloud/src/pocket_cloud/notes_store.py` `commit_note_blocks`（L286–298）：`conflict = req.base_commit_id and req.base_commit_id != head` 在客户端传入空字符串 `""` 时被当成 falsy 绕过冲突检测；且所有调用方在进入前都已 `lock_note_for_update`，函数内再次执行 `SELECT ... FOR UPDATE` 产生冗余 SQL 往返。
716. `[缺陷]` `cloud/src/pocket_cloud/notes_store.py` `fetch_note_by_ref`（L172–180）：`WHERE ... (note_id = %s OR slug = %s) LIMIT 1` 缺少确定性排序；由于 `SLUG_RE` 允许形如 `doc_1234567890` 的 slug，若某篇文档的 `slug` 撞上另一篇的 `note_id`，查询会返回不确定行，应优先精确匹配 `note_id` 并在 `parse_slug` 禁用 `doc_`/`rec_` 前缀。
717. `[缺陷]` `cloud/src/pocket_cloud/notes_store.py` `parse_semantic_date`（L143–154）与 `fetch_note_by_ref`（L160–170）：语义日期解析优先于 `slug` 查询，但 `parse_slug` 并未禁止创建名为 `today`、`yesterday` 或 `2026-12-07` 的文档 slug，导致这类文档创建成功却永远无法通过 slug 访问。
718. `[缺陷]` `cloud/src/pocket_cloud/notes_store.py` `commit_note_blocks`（L335）：`serialize_note_row(await cur.fetchone())` 未对 `fetchone() is None` 做防御校验；同时 `log_upsert` 仅写入笔记元数据快照，客户端收到 WS 推送后不得不额外拉取整篇块树与历史。
719. `[性能]` `cloud/src/pocket_cloud/notes_store.py` `dehydrate_blocks`（L70–81）与 `store_blob`（L50–63）：循环内逐块 `await store_blob` 串行执行 SQL `INSERT`，当一次提交包含多个图表/画板/白板块时产生 N 次数据库往返，应改为批量 `executemany` 或 `UNNEST` 插入。
720. `[缺陷]` `cloud/src/pocket_cloud/notes_store.py` `ensure_daily_record`（L213–240）：先插入带 `head_commit_id` 的 `notes` 行再插入 `note_commits` 行（顺序依赖无外键约束）；一旦给 `notes.head_commit_id` 补齐外键，此处需改为事务延迟约束或先置 NULL 再回填。

### 8.3 `notes_svc.py` 文档 CRUD、锁序与输入校验（721–730）
721. `[安全]` `cloud/src/pocket_cloud/notes_svc.py` `_create_doc_note`（L78–106）：先向 `notes` 表执行 `INSERT` 后才调用 `check_note_acl(tx, identity, note, "write")`（L106）！无 `write` 权限的 Agent 可借 `409 SLUG_CONFLICT` 探测私有文档 slug 是否存在（枚举预言机），且允许非 Owner Agent 直接创建 `write_policy='locked'` 的文档。
722. `[缺陷]` `cloud/src/pocket_cloud/notes_svc.py` `_create_record_note`（L44–68）：先执行 `ensure_daily_record`（可能插入新记录、初始提交与 `sync_log`）再校验 `check_note_acl`，且当 `incoming` 为空时直接返回而跳过 `enforce_write_policy`。
723. `[缺陷]` `cloud/src/pocket_cloud/notes_svc.py` `append_note`（L145–196）：`_resolve_append_target` 在未做 ACL 校验前就可能执行 `ensure_daily_record`；更严重的是 L189 写死 `allow_rebase=True`，即使用户显式传入 `base_commit_id` 想防并发覆盖/防重追加，也会被 `commit_note_blocks` 无条件忽略。
724. `[安全]` `cloud/src/pocket_cloud/notes_svc.py` `delete_note`（L296–322）：未先调用 `lock_note_for_update` 就直接检查 `check_note_acl` 和 `enforce_write_policy` 再执行 `UPDATE`；在并发场景下（Owner 刚把文档设为 `locked`），TOCTOU 竞态会让 Agent 成功删掉已被锁定的文档。
725. `[缺陷]` `cloud/src/pocket_cloud/notes_svc.py` `delete_note`（L302–322）：软删除笔记时未级联关闭该笔记的开放提案（`note_proposals`）、开放批注（`note_comments`）、`entity_links` 及 `note_acl` 记录，导致孤儿提案和链接持续滞留数据库。
726. `[安全]` `cloud/src/pocket_cloud/notes_svc.py` `patch_note`（L210–214）、`append_note`、`create_note` 与 `notes_blocks.py` `normalize_blocks`（L78–117）：`validate_html_canvas` **仅在 `notes_read_svc.py:_make_html_block`（L65，即传 `params["html"]`）中被调用**！通过 `params["blocks"]`、`params["ops"]`、`proposal.create` 甚至 `markdown` 的 ```` ```html:canvas ```` 围栏传入 `html_canvas` 块时，**完全绕过了 HTML 画板安全校验（`validate_html_canvas`）**！
727. `[缺陷]` `cloud/src/pocket_cloud/notes_svc.py` `_create_doc_note`（L96）与 `_build_meta_fields`（L234–243）：使用 Python `bool(params.get("pinned", ...))`，当调用方传入字符串 `"false"` 或 `"0"` 时会被错误转为 `True`；且 `update_note_meta` 允许将 `title` 改为空字符串 `""`（与创建时强制非空矛盾）。
728. `[安全]` `cloud/src/pocket_cloud/notes_svc.py` `update_note_meta`（L246–293）：拥有局部 `collection`/`tag` 范围 `write` ACL 的 Agent 可通过 `note.update_meta` 擅自修改笔记的 `collection`、`tags`、`slug`、`pinned`，既可把笔记移出原集合或篡改 slug 劫持基于 slug 的 ACL 规则，又不会在 `note_commits` 中留下任何审计版本记录。
729. `[缺陷]` `cloud/src/pocket_cloud/notes_svc.py` `_create_doc_note`（L116–123）：传入 `link_event_id` 时直接写入 `entity_links`，既不校验目标 `event_id` 在当前命名空间是否存在且未删除，也不校验调用者是否拥有 `event.read` 权限。
730. `[缺陷]` `cloud/src/pocket_cloud/notes_svc.py` `append_note`（L173–196）：返回值 `appended_ids=[blk["id"] for blk in incoming]` 取自 `normalize_blocks(existing + incoming)` 之前的 ID 列表；若传入块 ID 与已有块冲突，`normalize_blocks` 会自动重生成新 ID，导致接口返回的 `appended_ids` 与实际落库块 ID 不符。

### 8.4 `notes_read_svc.py` 查询、视图渲染与搜索边界（731–740）
731. `[安全]` `cloud/src/pocket_cloud/notes_read_svc.py` `list_notes`（L161–163）：构造 `search_text ILIKE %s` 时直接拼接 `f"%{q}%"` 而未转义 PostgreSQL `LIKE` 通配符 `%`、`_`、`\`，传入 `%` 或大量 `_` 可绕过预期过滤并诱发高开销模糊匹配。
732. `[性能]` `cloud/src/pocket_cloud/notes_read_svc.py` `list_notes`（L171–180）：当 Agent 命中 ACL 规则（`if rules:`）时，SQL 查询直接移除了 `LIMIT`，把命名空间下**全部未删除笔记**全量拉入 Python 内存后再过滤切片 `notes[:limit]`；在万级笔记规模下极易造成内存暴涨与超时。
733. `[安全]` `cloud/src/pocket_cloud/notes_read_svc.py` `get_note`（L227–237）：当 `ref` 为语义日期（如 `today` 或 `YYYY-MM-DD`）且该日尚无记录时，直接返回 `_empty_daily_record_view` 而**跳过 `check_note_acl`**；受 ACL 限制的 Agent 可借 200 vs 403 差异探测任意日期是否已创建每日记录（存在性预言机）。
734. `[缺陷]` `cloud/src/pocket_cloud/notes_read_svc.py` `_empty_daily_record_view`（L200–215）：捏造了不带随机后缀的虚拟 `note_id`（`rec_YYYYMMDD`），且缺少 `created_at`/`updated_at` 字段；客户端若拿该虚拟 `note_id` 去调 `note.patch`、`comment.add` 或 `note.history` 会全部 404 失败。
735. `[缺陷]` `cloud/src/pocket_cloud/notes_read_svc.py` `get_note`（L220–222, L246–254）：允许 `view="blocks"` 但错误提示文案漏写了 `blocks`；更隐蔽的是当同时传 `view="blocks"` 和 `block_id` 时，`hydrate_blocks` 仅水合了该 `block_id` 而 `_format_note_view` 却返回了全部块，导致同一次响应里其他 Blob 块缺失 `content`。
736. `[安全]` `cloud/src/pocket_cloud/notes_read_svc.py` `resolve_author`（L35–42）：无条件信任 `params.get("author")`；任意受限 `@agent-a` 只要在请求参数里传入 `author: "me"` 或 `author: "@agent-b"`，即可在提交历史、提案和批注中**伪造人类主人或其他 Agent 身份**！
737. `[缺陷]` `cloud/src/pocket_cloud/notes_read_svc.py` `parse_slug`（L53–60）与 `notes_blocks.py` `SLUG_RE`（L33）：未禁止连续斜杠（`a//b`）、末尾斜杠（`a/`）、语义日期（`today`/`yesterday`/`YYYY-MM-DD`）或系统 ID 前缀（`doc_`/`rec_`），容易与 HTTP 路径路由或语义日期查找冲突。
738. `[缺陷]` `cloud/src/pocket_cloud/notes_read_svc.py` `build_incoming_blocks`（L95–103）：同时传入多个内容字段（如同时传 `blocks` 和 `markdown`，或 `html` 和 `text`）时静默忽略低优先级字段而非返回 422 明确报错，且 `markdown` 内嵌 ```` ```html:canvas ```` 未经 `validate_html_canvas` 校验。
739. `[缺陷]` `cloud/src/pocket_cloud/notes_read_svc.py` `list_notes`（L149–181）：缺少游标/偏移分页（`cursor`/`offset`）、增量拉取（`updated_after`）及日期范围过滤（`anchor_from`/`anchor_to`），无法支撑大工作区高效分页和增量同步。
740. `[性能]` `cloud/src/pocket_cloud/notes_read_svc.py` `get_note`（L247–254）：在 `view="raw"` 且未指定 `block_id` 时一次性水合并返回整篇文档所有大型 HTML 画板与白板 Blob，缺少单响应体大小限制或按需分页。

### 8.5 `notes_git_svc.py` 历史、Diff、回滚与跨实体链接（741–750）
741. `[缺陷]` `cloud/src/pocket_cloud/notes_git_svc.py` `revert_note`（L130–153）：未接收并传递 `base_commit_id` 给 `CommitRequest`，若用户预览旧版本准备回滚期间另一端刚提交了新内容，回滚会直接无提示覆盖最新提交而非触发 409 冲突确认。
742. `[缺陷]` `cloud/src/pocket_cloud/notes_git_svc.py` `diff_note_commits`（L93–127）：对比的是脱水后的 `blocks_tree`（不含 `note_blobs.content`），对 `html_canvas`/`whiteboard`/`diagram` 只能看出 `blob_hash` 变化而无法提供源码级变更详情；且在 `to_commit_id` 与 `from_commit_id` 均为 `None` 时不做提示直接返回空。
743. `[缺陷]` `cloud/src/pocket_cloud/notes_git_svc.py` `list_note_history`（L45–74）：仅支持 `limit`（上限 100）而无游标分页（`before_commit_id` / `offset`），提交数超过 100 次的活跃笔记或年度每日记录无法查看或回滚到更早期版本。
744. `[安全]` `cloud/src/pocket_cloud/notes_git_svc.py` `link_entities`（L204–219）与 `list_entity_links`（L222–239）：**完全未做 ACL 权限校验、scope 校验与实体存在性校验**！任何仅有 `note.read` 权限的受限 Agent 均可调用 `note.links` 窥探任意私有笔记/日程/待办/投递的关联关系，拥有 `note.write` 的 Agent 还可向被锁定或无权访问的笔记强行注入虚假关联。
745. `[缺陷]` `cloud/src/pocket_cloud/notes_git_svc.py` `list_entity_links`（L222–239）：未校验 `kind in ENTITY_KINDS` 且 SQL 查询缺少 `LIMIT` 上限，关联数增长后存在无界响应风险。
746. `[缺陷]` `cloud/src/pocket_cloud/notes_git_svc.py` `link_entities`：全系统只有建链接口 `note.link`，缺少删链接口 `note.unlink`，用户或 Agent 误建的跨实体链接永久无法解除。
747. `[缺陷]` `cloud/src/pocket_cloud/notes_git_svc.py` `get_today_context`（L284–317）：L308 直接调用 `get_note(ref=today_iso, view="outline")` 而未捕获 `NOTE_ACL_DENIED`；当受限 Agent 只有某单个文库集合的读权限而无权读今日记录时，整个 `context.today` 会直接 403 崩溃，连其有权查看的日程、待办和开放批注一并无法获取。
748. `[缺陷]` `cloud/src/pocket_cloud/notes_git_svc.py` `_fetch_open_context_comments`（L252–281）：SQL 先全局 `LIMIT 40` 再在 Python 中按 `note_allowed_by_rules` 过滤！若最新 40 条开放批注都落在某受限 Agent 无权访问的笔记上，即使第 41 条批注明确 `@` 了该 Agent，也会返回空数组 `[]`。
749. `[性能]` `cloud/src/pocket_cloud/notes_git_svc.py` `get_today_context`（L303–314）：调用 `list_todos` 拉回命名空间下全部待办（含历史已完成项）后再在 Python 中过滤 `not t.get("done")`，应支持 SQL 层 `done = FALSE` 过滤。
750. `[缺陷]` `cloud/src/pocket_cloud/notes_git_svc.py` `set_note_acl`（L156–185）：缺少删除/撤销 ACL 的 `note.acl.delete` 接口（一旦授权永远只能改等级不能撤回）；且当 `scope_kind == 'all'` 时未强制 `scope_value = ''`（可写入多条冲突规则），当 `scope_kind in ('note', 'collection', 'tag')` 时也未禁止空 `scope_value`！

### 8.6 `notes_auth.py` ACL 权限模型与写策略防线（751–760）
751. `[安全]` `cloud/src/pocket_cloud/notes_auth.py` `note_allowed_by_rules`（L80–90）：**空 ACL 默认全放行（Default-Allow）**——`if rules is None or not rules: return True`！新创建的 Agent 只要还没配任何 `note_acl` 行，就能读写整个命名空间的全部笔记；而 Owner 一旦为其添加第一条精确授权，其余所有笔记会瞬间全部变成 403，安全模型反直觉且存在新 Agent 默认越权高危风险。
752. `[安全]` `cloud/src/pocket_cloud/notes_auth.py` `is_agent_caller`（L17–23）与 `require_owner_auth`（L26–33）：在无鉴权命名空间模式（`notes_routes.py` 中除个别接口外默认 `auth="namespace"`，赋予 `scopes=["*"]`）下，判断是否为 Agent 仅依赖客户端自报的 `source="agent"` 或 `author` 以 `@` 开头！任意 Agent 只需传 `source="web"` 且不带 `@` 即可完全冒充 Owner 绕过 `require_owner_auth`（随意改 ACL、合并提案、解锁文档）。
753. `[安全]` `cloud/src/pocket_cloud/notes_auth.py` `PERM_RANK`（L5–7）：用线性等级 `read(1) < append(2) < propose(3) < write(4)` 表达权限，导致仅授予 `propose`（只许提变更提案）的 Agent 自动继承了 `append`（直接向 `direct` 笔记/每日记录追加正文）的写能力，违反最小权限原则！
754. `[安全]` `cloud/src/pocket_cloud/notes_auth.py` `load_agent_acl_rules`（L62–77）与 `normalize_agent_id`（L10–14）：ACL 按令牌的 `identity.label` 匹配而非不可变 `token_id`，且 `normalize_agent_id` 未统一转小写（`.lower()`），导致 `@Research` 与 `@research` 无法命中规则，进而回退到空规则「默认全放行」！
755. `[安全]` `cloud/src/pocket_cloud/notes_auth.py` `_acl_matches_note`（L53–54）：`scope == "note"` 允许同时匹配 `note_id` 或可变字段 `slug`；若某篇笔记修改了 `slug` 或被软删除后另一篇笔记复用了同一 `slug`，基于 `slug` 的 ACL 会静默失效或错授到另一篇笔记上。
756. `[缺陷]` `cloud/src/pocket_cloud/notes_auth.py` `enforce_write_policy`（L107–129）与 `notes_svc.py` `update_note_meta`（L253–256）：`update_note_meta` 只要检测到 `"write_policy" in params` 就跳过 `enforce_write_policy`，导致在 `write_policy='locked'` 状态下传入 `{"write_policy": "locked", "title": "..."}` 仍能绕过锁定直接修改元数据。
757. `[安全]` `cloud/src/pocket_cloud/notes_comments.py`（L148, L222, L280）与 `notes_auth.py`：`add_comment`、`reply_comment`、`resolve_comment` 仅检查 `check_note_acl(..., "read")`，导致仅有只读权限的 Agent 可以把人类主人或其他人的批注线程直接标记为 `resolved`。
758. `[缺陷]` `cloud/src/pocket_cloud/notes_auth.py` `parse_limit`（L36–45）：对负数/零/超大数静默截断（`max(1, min(maximum, val))`）而不报 422，且未拒绝 Python `bool`（`isinstance(True, int)` 为真导致 `limit=true` 被当成 `1`）。
759. `[安全]` `cloud/src/pocket_cloud/notes_auth.py` `load_agent_acl_rules`（L62–64）：只要 `"*" in identity.scopes` 即直接返回 `None` 跳过全部 `note_acl` 校验，哪怕 `identity.kind == "agent"` 或 `identity.source == "agent"`；在命名空间模式或宽权限令牌下，所有精细化 `note_acl` 规则形同虚设。
760. `[缺陷]` `cloud/src/pocket_cloud/notes_git_svc.py` `attach_delivery_note`（L324–331）与 `notes_auth.py`：投递回调构造的合成身份 `Identity(kind="agent", label=agent_id, scopes=["note.write"])` 在遇到该 Agent 存在窄范围 `note_acl` 时，写入今日记录或新报告文档会触发 `403 NOTE_ACL_DENIED`，从而连带令整次任务投递结果上报失败。

### 8.7 `notes_assets.py` 资产上传、路径安全与存储可靠性（761–770）
761. `[安全]` `cloud/src/pocket_cloud/notes_assets.py` `assets_base_dir`（L40–41）：未配置 `assets_dir` 时默认回退到 `"/tmp/pocket-assets"`！`/tmp` 不仅在重启后会被系统清空造成所有图片和语音资产永久丢失，在多用户主机上还面临全局可写目录的符号链接劫持风险。
762. `[安全]` `cloud/src/pocket_cloud/notes_assets.py` `upload_asset`（L81–129）：仅校验 `mime_type` 字符串格式，既不检测二进制魔数（Magic Bytes），也不校验 `kind` 与 `mime_type` 的一致性（允许上传 `kind="image", mime_type="text/html"` 或将任意可执行文件伪装为 `image/png`）。
763. `[安全]` `cloud/src/pocket_cloud/notes_assets.py` `safe_download_mime`（L27–31）与 `notes_http.py` `http_get_asset`（L253–258）：`UNSAFE_MIME_TOKENS` 仅黑名单屏蔽 `html/svg/xml/javascript/ecmascript`，遗漏了 `application/pdf`、`text/css`、`multipart/related` 等风险类型；同时 `FileResponse(..., filename=...)` 默认带 `Content-Disposition: attachment`，虽降低 XSS 但会导致部分浏览器/WebView 无法直接内联加载 `<img>` / `<audio>`，应改为白名单媒体类型 + 严格区分内联预览与附件下载。
764. `[缺陷]` `cloud/src/pocket_cloud/notes_assets.py` `upload_asset`（L92–120）：先落盘写文件再执行 SQL `INSERT`，仅捕获函数内部 `PgError`/`OSError` 删除文件；若 `upload_asset` 成功返回后外层 `dispatch_write`（如 `store_idempotency` 或事务提交阶段）发生回滚，已写入磁盘的资产文件永远不会被清理（永久磁盘泄露）。
765. `[性能]` `cloud/src/pocket_cloud/notes_assets.py` `_decode_and_store_asset`（L56–72）：在 FastAPI 异步事件循环线程中同步执行高达 10MB 的 `base64.b64decode`、`sha256` 计算与 `file_path.write_bytes` 阻塞 I/O，并发上传时会卡死全服 WebSocket 与 RPC；且非原子写入（未使用临时文件 + `os.replace`）在进程崩溃时会留下截断脏文件。
766. `[性能]` `cloud/src/pocket_cloud/notes_assets.py` `upload_asset`（L13–14, L59–72）：通过 JSON RPC 传输最大 10MB Base64 资产，单请求峰值内存占用达 40–50MB，且没有任何命名空间级磁盘总配额或速率限制，极易被单个调用方刷满服务器磁盘（存储 DoS）。
767. `[性能]` `cloud/src/pocket_cloud/notes_assets.py` `_decode_and_store_asset`（L67–71）：虽然计算了内容 `sha256`，但落盘路径包含随机 `asset_id`（`f"{asset_id}_{digest[:8]}"`），同一文件重复上传多次会重复占用多份磁盘空间，未实现内容寻址去重。
768. `[缺陷]` `cloud/src/pocket_cloud/notes_assets.py` `upload_asset`（L95–96）与 `transcribe_asset`（L132–151）：`upload_asset` 未校验 `params.get("transcript")` 为字符串类型及长度上限；`transcribe_asset` 未校验目标资产 `kind == 'audio'`（可把图片/普通文件改写为转写完成），且不支持标记 `transcript_status = 'failed'`。
769. `[安全]` `cloud/src/pocket_cloud/notes_http.py` `http_get_asset`（L226–258）与 `notes_assets.py` `transcribe_asset`（L132–151）：资产下载与转写均**只验命名空间和泛范围 `note.read`/`asset.write` scope，不校验任何 `note_acl`**；受限 Agent 只要拿到或猜到 `asset_id` 即可下载任意私有笔记的附件或篡改任意音频的转写文案。
770. `[缺陷]` `cloud/src/pocket_cloud/notes_assets.py` `upload_asset`（L113）与 `resolve_safe_asset_path`（L44–53）：数据库 `note_assets.storage_path` 存入的是**绝对路径** `str(file_path)`；一旦服务迁移挂载卷或修改 `assets_dir` 配置路径，历史所有资产都会在 `candidate.relative_to(ns_root)` 校验失败并全部变成 404！应仅存相对路径。

### 8.8 `deliveries.py` Webhook 投递、回调安全与日历联动（771–780）
771. `[安全]` `cloud/src/pocket_cloud/deliveries.py` `post_webhook`（L66–80）：向 `claim.endpoint_url` 发起携带 `Authorization: Bearer {agent_secret}` 的 POST 请求时，未在建连前做 SSRF 防护（拦截内网回环 `127.0.0.0/8`、云厂商元数据 `169.254.169.254`、私网 CIDR 及 DNS 重绑定），存在内网探测与凭证外泄风险。
772. `[缺陷]` `cloud/src/pocket_cloud/deliveries.py` `finalize_delivery`（L130–152）：只要 Webhook 返回 HTTP `200` 或 `202` 就立刻将 `deliveries.status` 置为 `COMPLETED` 并写入 `completed_at`！对于异步受理（`202 Accepted`），在 Agent 真正回调提交 `result_summary` 前日历/待办端就误以为任务已完成，且 `completed_at` 时间戳失真。
773. `[缺陷]` `cloud/src/pocket_cloud/deliveries.py` `apply_delivery_outcome`（L99–127）：更新语句 `WHERE delivery_id = %s` 既未限定 `namespace`，也未校验租约/尝试次数 Fencing 条件（如 `attempt_count = %s`）；若慢响应 Worker 超过 30 秒 `LEASE_SECONDS` 后才返回，其陈旧失败状态会覆盖另一 Worker 已重新认领的新一轮投递。
774. `[安全]` `cloud/src/pocket_cloud/deliveries.py` `check_callback_preconditions`（L197–203）：当 `delivery_id` 不存在返回 `404 DELIVERY_NOT_FOUND`，存在但 Token 错返回 `401 UNAUTHORIZED`，暴露了 `delivery_id` 存在性枚举面，且缺少回调失败频次限制。
775. `[安全]` `cloud/src/pocket_cloud/deliveries.py` `extract_callback_token`（L168–176）与 `build_webhook_request`（L60）：允许在 JSON Body 中传明文 `callback_token`（易落入代理/日志），且 `authorization.startswith("Bearer ")` 区分大小写（不符合 RFC 7235 对 `bearer` 大小写不敏感要求）。
776. `[缺陷]` `cloud/src/pocket_cloud/deliveries.py` `record_delivery_result`（L296–318）：在同一写事务中执行 `attach_delivery_note` 与 `_complete_delivery`；若附带的 `create_note` 或 `note_id` 因 `DOC_LOCKED` / `NOTE_ACL_DENIED` / `INVALID_BLOCK` 失败，整个事务回滚导致 Agent 已产出的 `result_summary` 与 `result_payload` 一并丢失。
777. `[缺陷]` `cloud/src/pocket_cloud/notes_git_svc.py` `attach_delivery_note`（L336–338）：当投递结果要求追加到当日记录（`target in ("today", "record")`）时，固定使用 `spec["ref"] = "today"`（基于服务端 `ctx.clock().date()`）而非关联 `todos.timezone` 对应的当地日期，在 UTC 服务器 + 东八区用户场景下凌晨 0–8 点投递报告会写错到昨天的每日记录！
778. `[安全]` `cloud/src/pocket_cloud/notes_git_svc.py` `attach_delivery_note`（L343–362）：当 Agent 回调只传已有 `note_id`（不走 `create_note`）时，仅调用 `fetch_note_by_ref` 后就直接创建 `entity_links`，**完全跳过了 `check_note_acl`**，允许受限 Agent 把自己的投递结果挂接到任意无权访问的私有笔记上。
779. `[缺陷]` `cloud/src/pocket_cloud/deliveries.py` `DeliveryCompletion`（L233–239）与 `_complete_delivery`（L241–261）：`payload_json` 类型注解错写为 `str`（实际为 `Jsonb | None`），且 `_complete_delivery` 的 `UPDATE` 语句未在 `WHERE` 子句加 `AND result_summary IS NULL` 防御性守卫。
780. `[缺陷]` `cloud/src/pocket_cloud/deliveries.py` `_merge_note_into_payload`（L264–272）与 `record_delivery_result`：关联笔记 ID 仅被塞入 `result_payload` JSONB 字段而 `deliveries` 表无独立 `note_id` 列，且 `entity_links` 写入不产生 `sync_log` 事件，导致前端日历/笔记双向跳转依赖脆弱的非结构化字段。

### 8.9 实时同步日志、幂等性与跨模块一致性（781–790）
781. `[缺陷]` `cloud/migrations/0007_notes_system.sql`（L183–190）与 `notes_proposals.py` / `notes_comments.py`：虽然迁移脚本专门放开了 `sync_log.entity_type` 对 `'note_proposal'` 和 `'note_comment'` 的约束，但提案和批注的所有写接口（`create_proposal`、`merge_proposal`、`discard_proposal`、`add_comment`、`reply_comment`、`resolve_comment`）**全部忘了调用 `append_sync_log`**，导致多端实时同步对批注与提案完全失明！
782. `[性能]` `cloud/src/pocket_cloud/sync_log.py` `append_sync_log` / `fetch_sync_catchup`（L112–196）：`sync_log` 没有任何清理/保留窗口（Retention TTL），每次笔记微调都追加整份快照 JSONB，长期运行后表体积无限膨胀，且 `last_seq=0` 的新连接会被一次性灌入数万条历史帧（超过 `MAX_WS_QUEUE = 256` 触发踢断）。
783. `[缺陷]` `cloud/src/pocket_cloud/notes_store.py` / `notes_svc.py` / `notes_read_svc.py` / `notes_git_svc.py`：全链路所有 `"today"`/`"yesterday"` 与每日记录默认 `anchor_date` 均直接取服务器时钟 `ctx.clock().date()`，未支持客户端或命名空间级 `timezone` 参数，跨时区用户（如 UTC 云主机 + 北京时间客户端）每天有 8 小时日期错位。
784. `[缺陷]` `cloud/src/pocket_cloud/rpc.py` `prepare_idempotency` / `store_idempotency`（L203–233）：`idempotency` 表缺少过期清理机制且完整缓存 `response_body`（包含大体积响应）；同时若客户端使用 `ref="today"` 跨零点重试不同 `request_id` 会落入不同日期，或同 `request_id` 重放旧日期响应。
785. `[缺陷]` `cloud/src/pocket_cloud/notes_svc.py` `create_note`（L127–142）：当 `kind='record'` 时，两次不同 `request_id` 并发调用虽不会建出两篇同日记录，但会顺序把两份 `incoming` 初始化块重复追加进同一篇每日记录中。
786. `[缺陷]` `cloud/src/pocket_cloud/notes_proposals.py` `merge_proposal`（L200–208）与 `notes_comments.py` `resolve_comment`（L276–299）：`merge_proposal` 先锁 `note_proposals` 再锁 `notes`，而其他路径先读/锁 `notes` 再操作提案或批注，锁获取顺序不一致在高并发协作场景下存在死锁风险。
787. `[缺陷]` `cloud/src/pocket_cloud/notes_proposals.py` `merge_proposal`（L228–238）：`0007_notes_system.sql:88` 定义了提案状态 `'superseded'`，但合并某条提案推进 `head_commit_id` 后，后端从未将同一笔记上基于旧 `base_commit_id` 的冲突提案标记为 `'superseded'` 或失效提示，该状态值为死枚举。
788. `[缺陷]` `cloud/src/pocket_cloud/notes_comments.py` `resolve_comment`（L301–308）：对某条**子回复**调用 `comment.resolve` 仅更新该子回复自身状态，根节点及同级回复仍为 `open`；对根节点调用仅更新一层子回复，若存在多级嵌套回复则残留未关闭节点。
789. `[缺陷]` `cloud/src/pocket_cloud/notes_store.py` `commit_note_blocks`（L321）与 `notes_svc.py` `update_note_meta`（L261）：`extract_search_text` 在**脱水后的 `stored` 块**上执行，导致 `html_canvas`、`whiteboard`（节点文字）与 `diagram`（Mermaid 节点文案）的 `content` 永远不会被索引进 `notes.search_text`，搜索完全无法命中画板与图表内文本。
790. `[缺陷]` `cloud/src/pocket_cloud/notes_svc.py` `delete_note`（L296–322）：软删除笔记后，`note_proposals` 与 `note_comments` 仍可通过 `proposal_id` 或 `comment_id` 直接读取（例如 `discard_proposal` 仍可操作已删笔记的提案，`_fetch_comment` 未过滤已删笔记），存在逻辑不一致。

### 8.10 负载边界、防 DoS 与后端架构演进（791–800）
791. `[安全]` `cloud/src/pocket_cloud/notes_blocks.py` `normalize_blocks`（L68–117）：除 `html_canvas` 有 `512KB` 上限外，对单篇笔记总块数、`paragraph`/`code`/`whiteboard`/`diagram` 的单块 `text`/`content` 体积以及 `props` 体积（如前端传来的数十 MB 内联 base64 `props.src`）**没有任何上限校验**，极易引发 OOM 与 PostgreSQL JSONB 膨胀。
792. `[安全]` `cloud/src/pocket_cloud/notes_diff.py` `apply_patch_ops`（L138–144）：未限制单次 `ops` 数组最大长度，且每条 op 都复制 `list(blocks)`（`O(ops × blocks)` 复杂度）；恶意或异常客户端单次传入数万条操作即可耗尽服务端 CPU。
793. `[体验]` `cloud/src/pocket_cloud/notes_diff.py` `word_diff_spans`（L147–162）：仅按 ASCII 空格 `" "` 切词做 `SequenceMatcher` 对比，导致中文/日文等无空格段落哪怕只改一个字，也会把整段标成全删再全增，严重影响中文提案审阅与版本 Diff 可读性。
794. `[缺陷]` `cloud/src/pocket_cloud/notes_svc.py` / `notes_read_svc.py` / `notes_comments.py`：对 `title`、`collection`、`summary`、`tags` 数量与单标签长度、`message`、`milestone_tag`、`comment.body` 均未设最大长度校验，异常超长字段可污染 UI 布局并放大索引体积。
795. `[安全]` `cloud/src/pocket_cloud/notes_http.py` `_parse_append_body`（L93–107）与 `rpc.py`：路由层直接调用 `await request.body()` / `await request.json()` 而缺少全局请求体字节上限中间件，攻击者可在触发业务大小检查前先发送数百 MB 载荷打爆进程内存。
796. `[缺陷]` `cloud/src/pocket_cloud/notes_proposals.py` `_select_merged_blocks`（L144–168）：按 `block_ids` 部分采纳提案时，提案中新增的块（`blk["id"] not in cur_ids`）被一律强行追加到文档末尾（L165–167），彻底丢失了提案原本的相对插入位置。
797. `[性能]` `cloud/src/pocket_cloud/notes_store.py` `commit_note_blocks`（L301–320）：每次微小编辑都向 `note_commits.blocks_tree` 写入全量 JSONB 快照且无历史压缩/增量存储策略，高频编辑文档的数据库存储占用呈 `O(N²)` 增长。
798. `[假设]` 可重构 `notes_auth.py` 权限模型：为命名空间引入显式 `agent_default_policy`（支持安全默认拒绝 `deny`），并将线性 `PERM_RANK` 拆分为独立能力集合（`read` / `append` / `propose` / `write` / `comment`），彻底消除空 ACL 默认全放行与 `propose` 隐含直接追加的越权隐患。
799. `[假设]` 可将 `notes_assets.py` 升级为 `multipart/form-data` 流式上传 + 线程池异步落盘 + `(namespace, sha256)` 内容去重 + 命名空间磁盘配额，并签发短期只读媒体票据 URL，彻底替代 10MB Base64 JSON RPC 上传与前端 `localStorage` 内联媒体。
800. `[假设]` 可新增增量同步接口 `notes.workspace.sync(since_seq)`，单次返回变更笔记元数据、按需块体、开放批注与开放提案，配合后端补齐 `note_proposal`/`note_comment` 的 `sync_log` 推送，把前端每次重连/推送触发的 39 次 RPC 风暴压缩为 1 次增量拉取。

---

## 九、HTTP REST 兜底 API、JSON-RPC 与 MCP Server 协议（801–900）
锚点：`cloud/src/pocket_cloud/notes_http.py`、`notes_routes.py`、`notes_blocks.py`、`notes_dsl.py`、`notes_views.py`、`mcp_server.py`（关联 `rpc.py`、`notes_svc.py`、`notes_read_svc.py`、`notes_diff.py`、`notes_proposals.py`、`notes_comments.py`、`notes_git_svc.py`）

### 9.1 HTTP REST 兜底路由、路径解析与内容协商（801–810）
801. `[缺陷]` `notes_http.py` `_prefers_markdown()`（L24–26）仅用 `"text/markdown" in accept or "text/plain" in accept` 子串判断，既忽略 `q` 权重（如 `text/plain;q=0`），又会把 Axios 等默认发送 `Accept: application/json, text/plain, */*` 的 JSON 客户端误判为偏好 Markdown，导致 `GET /v1/notes/{ref}` 与 `GET /v1/agent/context/today` 返回纯文本破坏 JSON 解析；应按 RFC 9110 解析 Accept 媒体类型及 `q` 值，仅在 `text/markdown` 显式优先或明确指定且无更高优先级 `application/json` 时返回 Markdown。
802. `[缺陷]` `notes_http.py` `http_get_note()`（L169–186）与 `http_mutate_note()`（L188–213）直接对 `{ref:path}` 原样匹配，未去除尾斜杠（trailing slash），请求 `GET /v1/notes/work/plan/` 或 `POST /v1/notes/work/plan/append/` 时分别命中 `NOTE_NOT_FOUND` 和 `ENDPOINT_NOT_FOUND`；应对 `ref` 做 `strip("/")` 归一化并拒绝空 `ref`。
803. `[缺陷]` `notes_http.py` `http_mutate_note()`（L196–207）对 `POST /v1/notes//append` 或 `POST /v1/notes/append`（`ref.removesuffix("/append")` 为空字符串）未在 HTTP 层拦截，而是透传空 `ref` 到 RPC 报 422 `INVALID_REF`；应在后缀匹配前要求 `note_ref = ref.removesuffix(suffix).strip("/")` 非空。
804. `[体验]` `notes_http.py` `_register_note_doc_routes()` 与 `_register_collab_asset_routes()` 缺少 `POST /v1/notes`（创建文档）、`PATCH/DELETE /v1/notes/{ref}`（元信息修改/删除）、`POST /v1/comments/{comment_id}/resolve` 及 `POST /v1/proposals/{proposal_id}/merge|discard` 等 REST 端点，零 CLI 的 HTTP Agent 仍被迫混用 `/v1/rpc/*`。
805. `[缺陷]` `notes_http.py` `_parse_append_body()`（L93–107）在 `Content-Type: text/html` 时硬编码 `dict(html=raw, width="wide", summary="HTML canvas")`，无法通过查询参数或请求头（如 `X-Pocket-Title`、`X-Pocket-Summary`、`X-Pocket-Width`）覆盖标题、宽度与摘要，与 `AGENT_GUIDE_MARKDOWN` 的画板规范冲突。
806. `[安全]` `notes_http.py` `_parse_append_body()`（L97, L103）在校验大小前直接 `await request.body()` 读入整包内存，恶意或误传的超大 `text/markdown`/`text/html` 请求在到达 `validate_html_canvas` 前即可引发 OOM；应先检查 `Content-Length` 并按流式上限（如 1MB/2MB）截断拒绝（413 `PAYLOAD_TOO_LARGE`）。
807. `[缺陷]` `notes_http.py` `http_get_note()`（L180–183）只转发了 `view` 和 `block` 查询参数，漏掉了 `notes_read_svc.py` `get_note()`（L238）已支持的 `commit_id` 参数，导致 REST 接口无法按历史提交读取文档快照。
808. `[缺陷]` `notes_http.py` `http_list_notes()`（L156–165）只透传 `q`、`kind`、`tag`、`collection`，遗漏了 `notes_read_svc.py` `list_notes()`（L164）支持的 `limit` 参数，导致 REST 调用方被锁死在默认 50 条上限无法分页或扩展查询。
809. `[缺陷]` `notes_http.py` `http_get_note()`（L184–186）与 `agent_context_today()`（L150–154）根据 `Accept` 动态返回 `text/markdown` 或 `application/json`，却未在响应头添加 `Vary: Accept`，经反向代理/CDN 缓存时会导致 JSON 与 Markdown 响应串 cache。
810. `[体验]` `notes_http.py` `agent_guide()`（L142–144）返回的静态 `AGENT_GUIDE_MARKDOWN` 缺少 `ETag`/`Cache-Control` 缓存头，且未动态注入当前实例的 `public_url`、支持版本及鉴权提示。

### 9.2 HTTP 认证、请求头注入、来源判定与资产安全（811–820）
811. `[安全]` `notes_http.py` `_source()`（L42–47）仅依据 `X-Pocket-Author` 或 `params["author"]` 是否以 `@` 开头决定 `source="agent"` 否则回落为 `"web"`；匿名命名空间调用方只需传入不带 `@` 的 `X-Pocket-Author: bot`（或省略该头），就会在 `notes_auth.py` `is_agent_caller()`（L17–23）中被视为人类 `"web"` 从而绕过 `write_policy="review"` 保护。
812. `[缺陷]` `notes_http.py` `_attach_headers()`（L50–58）用 `if author and "author" not in out:` 判断是否填充请求头，当 JSON body 显式传入 `{"author": ""}` 或 `{"author": null}`（同样适用于 `message`）时，`"author" in out` 为真，导致 `X-Pocket-Author` / `X-Pocket-Message` 请求头被静默丢弃；应改为 `if author and not str(out.get("author") or "").strip():`。
813. `[安全]` `notes_http.py` `_req_id()`（L29–31）直接信任客户端传入的 `X-Request-Id` 且未做长度上限与字符集校验，超长或含控制字符的值会直接写入 `idempotency.request_id` 字段并放大存储与日志风险；应限制长度（如 ≤128 字符）及合法字符集。
814. `[安全]` `notes_http.py` `http_get_asset()`（L226–258）只校验了 `note.read` token scope，完全未做 `note_acl` 校验或归属检查；即使某 Agent Token 被 ACL 严格限制为只能读单个标签下的笔记，只要知晓或枚举 `asset_id`，即可下载整个命名空间内任意私密附件。
815. `[安全]` `notes_http.py` `http_get_asset()`（L253–258）返回受 Bearer Token 保护的私有资产时未设置 `Cache-Control: private, no-store`（或 `private, max-age=3600`），且向 `FileResponse` 传入 `filename=...` 强制生成 `Content-Disposition: attachment`，既存在中间代理缓存泄露风险，又影响受安全沙箱限制的图片内联预览策略。
816. `[性能]` `notes_http.py` `http_get_asset()`（L238–258）查询 `note_assets` 时未取 `sha256` 字段，也未支持 `ETag`/`If-None-Match`（304）或 `HEAD /v1/assets/{asset_id}`，每次渲染大图/音频均重复传输完整文件（最高 10MB）。
817. `[安全]` `notes_http.py` `_format_context_markdown()`（L110–138）将日程标题、待办文本、块预览和评论正文直接拼接为 `- ...` Markdown 列表项而未折叠换行符（`\r\n`/`\n`）；评论或待办中的多行文本可伪造 `## Events`、`## Open Comments` 等二级标题注入 Agent 上下文结构（间接提示词注入风险）。
818. `[体验]` `notes_http.py` `_format_context_markdown()`（L127–131）输出 `## Daily Record ({count} blocks)` 时未包含今日记录的 `note_id`、`head_commit_id` 与 `write_policy`，导致以 `Accept: text/markdown` 读取上下文的 Agent 必须再发起一次额外请求才能获得补丁所需的 `head_commit_id`。
819. `[体验]` `notes_http.py` `_call_rpc()`（L81–82）在客户端未传 `X-Request-Id` 时为每次写请求生成随机 `http_{uuid}`，网络重试会造成 `POST /v1/notes/{ref}/append` 或 `/proposals` 重复写入，且响应头不回传 `X-Request-Id`，导致调用方难以追踪与排查幂等重放。
820. `[体验]` `app.py` `create_app()`（L213–226）配置了 `CORSMiddleware` 的 `allow_headers` 覆盖 `X-Pocket-*`，却未设置 `expose_headers`（如 `Content-Disposition`、`X-Request-Id`、`ETag`），浏览器端跨域读取资产文件名或追踪 ID 会被拦截。

### 9.3 RPC 路由表、权限粒度与事务边界（821–830）
821. `[安全]` `notes_routes.py` `build_notes_routes()`（L51–52, L61–62）将 `note.acl.set`、`note.acl.list`、`proposal.merge`、`proposal.discard` 声明为 `admin=True` 但未指定 `auth="bearer"`（默认 `auth="namespace"`），与 `rpc.py`（L61–65）的 `token.*`/`pairing.create` 不一致；任何仅携带 `X-Pocket-Namespace` 的匿名请求都会获得 `scopes=["*"]` 的 `namespace_identity` 并通过 `admin=True` 与 `require_owner_auth`，从而无凭证篡改 ACL、合并/丢弃提案甚至解锁文档。
822. `[安全]` `notes_routes.py`（L66）与 `notes_comments.py` `resolve_comment()`（L269–309）仅在携带 `merge_proposal_id` 时调用 `require_owner_auth`，持有 `note.comment` scope 的 Agent 仍可直接调用 `comment.resolve` 将人类的审阅批注强行标记为 `resolved`（或重开已关闭批注），破坏人类审阅闸门。
823. `[性能]` `notes_routes.py`（L67）将 `asset.upload` 注册为默认 `tx="write"`，在 `rpc.py` `dispatch_write()`（L238–254）持有 PostgreSQL 写事务期间，于 `notes_assets.py` `_decode_and_store_asset()`（L62, L71）同步执行最高 10MB 的 `base64.b64decode`、`sha256` 与阻塞磁盘 `write_bytes`，直接卡顿整个 asyncio 事件循环并拉长数据库锁持有时间；应改为 `tx="standalone"` 或在进入写事务前通过 `asyncio.to_thread` 完成解码与落盘。
824. `[缺陷]` `notes_routes.py`（L67）与 `rpc.py` `dispatch_write()`（L251–254）组合导致：若 `upload_asset` 落盘并执行 `INSERT INTO note_assets` 成功，但随后的 `store_idempotency` 或事务提交失败回滚，`notes_assets.py`（L118–120）的 `except` 块已退出，磁盘上会永久泄漏孤儿大文件；且 `prepare_idempotency()`（`rpc.py:213, 329`）会对 13.3MB `data_base64` 做同步 JSON 序列化和哈希。
825. `[安全]` `notes_routes.py`（L42）将 `note.append` 绑定到 `scope="note.write"`，而 `notes_auth.py`（L5–7）区分了 `"append"` 与 `"write"` 两个权限等级；由于缺少独立的 `"note.append"` Token Scope，仅需每日追加简报的 Agent 必须被授予 `"note.write"`，从而同时获得了 `note.delete`、`note.patch`、`note.revert`、`note.update_meta` 等高危写权限。
826. `[安全]` `notes_routes.py`（L53–56）的 `note.link` 与 `note.links` 在 `notes_git_svc.py` `link_entities()`/`list_entity_links()`（L204–239）中完全未校验 `check_note_acl`，也未核实 `src_id`/`dst_id` 是否真实存在；受限 ACL Agent 可跨权限探测受保护笔记的关联图谱，或伪造指向不存在实体的垃圾链接。
827. `[缺陷]` `notes_routes.py`（L45）与 `notes_svc.py` `delete_note()`（L296–322）软删除笔记时未校验是否应由 Owner 确认（Agent 持有 `note.write` 即可删掉 `direct` 文档），未清理或关闭指向该笔记的 `open` 提案与 `entity_links`，也缺少对应的 `note.restore` 恢复 RPC。
828. `[体验]` `notes_routes.py` `build_notes_routes()`（L34–69）已暴露 25 个方法，但缺少 `note.unlink`、`comment.delete`、`asset.list`、`asset.delete` 与 `note.acl.delete`（当前 ACL 规则一旦写入只能覆写 `permission`，无法撤销删除）。
829. `[缺陷]` `notes_routes.py`（L36）的 `context.today` 在 `notes_git_svc.py` `get_today_context()`（L284–317）中，对 `event.read`/`todo.read` 缺失做了降级返回 `[]`，但第 L308 行调用 `get_note(ref=today_iso, view="outline")` 时若 Agent 被 `note_acl` 拒绝读取今日 Record，整个 `context.today` 直接抛 403 `NOTE_ACL_DENIED` 崩溃，而不是将 `record_outline` 优雅降级为 `None`。
830. `[缺陷]` `notes_routes.py`（L41）对应 `notes_svc.py` `_create_doc_note()`（L77–124）先 `INSERT INTO notes` 再 `check_note_acl`（L106），依赖异常回滚而非先检权限；同时在 L116–123 写入 `link_event_id` 时未校验该 `event_id` 是否存在。

### 9.4 块模型、规范化与 Markdown 解析器（831–840）
831. `[缺陷]` `notes_blocks.py` `HEADING_RE`（L38）仅匹配 `^(#{1,3})\s+(.*)$`（H1–H3），任何 `####`、`#####`、`######` 学术子标题都会被误解析为普通 `paragraph`，破坏文档大纲与目录结构；建议放宽至 `#{1,6}` 并相应调整 `notes_views.py` `_safe_heading_level()` 与 `notes_diff.py` `_safe_heading_level()` 的上限为 6。
832. `[缺陷]` `notes_blocks.py` `FENCE_RE`（L39）与 `_consume_fenced()`（L128–137）不支持波浪号围栏（`~~~`）、四反引号嵌套围栏（```` ```` ````）及带空格/属性的信息串（如 ```` ```python title="demo.py" ````），且未闭合的围栏不会报错或回退，而是静默吞噬从该行直到文末的全部正文。
833. `[缺陷]` `notes_blocks.py` `_parse_next_block()`（L249–275）完全没有解析 Markdown 表格（`table`）、提示框（`callout`，形如 `> [!NOTE] ...`）与单行公式（`$$E = mc^2$$`），尽管 `BLOCK_KINDS` 包含 `table`/`callout` 且 `notes_views.py`（L31–33）会输出 `> [!TONE]`；导致通过 Markdown 导入或回传时 `callout` 退化为 `quote`、`table` 和单行 `$$...$$` 退化为 `paragraph`。
834. `[缺陷]` `notes_blocks.py` `_consume_math()`（L167–179）遇到未闭合的 `$$` 行时一直扫描到 EOF，将文档剩余全部内容吞并为一个 `math` 块；应对未找到闭合 `$$` 的情况回退为普通 `paragraph` 或显式告警。
835. `[缺陷]` `notes_blocks.py` `markdown_to_blocks()`（L238–245）若遇到连续两个 `<!-- blk:id1 -->\n<!-- blk:id2 -->` 或文件末尾孤立的锚点注释，前一个 `pending_id` 会被静默覆盖丢弃；且 `_consume_paragraph()`（L191）把段落中出现的锚点行作为硬切分点而忽略前后空行语义。
836. `[缺陷]` `notes_blocks.py` `normalize_blocks()`（L106–117）发现重复 `blk["id"]` 时静默调用 `new_block_id()` 重命名（且未循环检查新生成的 8 位 hex 是否与后续待处理块 ID 冲突），调用方（尤其是 `note.patch` / `note.append`）无从得知传入 ID 被悄然替换。
837. `[安全]` `notes_blocks.py` `_parse_block_content()`（L68–75）仅对 `kind == "html_canvas"` 校验 `MAX_HTML_CANVAS_BYTES`（512KB），而对 `whiteboard`、`diagram` 的 `content` 以及 `paragraph`/`code`/`table` 的 `text` 没有任何字节上限，恶意客户端可向 `note_commits.blocks_tree` JSONB 塞入数十 MB 文本撑爆数据库与内存。
838. `[缺陷]` `notes_blocks.py` `_consume_fenced()`（L138–161）只识别 `html:canvas`/`canvas:html` 与小写 `mermaid`，不识别 `whiteboard`、`diagram` 及大写 `Mermaid`，与 `notes_views.py` `_format_canvas_block()`（L10）在 `include_raw=True` 时输出的 ```` ```whiteboard ```` / ```` ```diagram ```` 标记不对称，无法双向往返；且 L145–146 混用英文 `summary="HTML canvas block"` 与中文 `title="HTML 画板"`。
839. `[缺陷]` `notes_blocks.py` `_consume_prefix_group()`（L209–225）解析列表时不支持缩进续行（非 `-`/`1.` 开头的缩进子段落会被拆成独立 `paragraph`），解析引用时 `lstrip(">")` 会剥掉所有层级 `>>`，丢失嵌套 blockquote 层级。
840. `[缺陷]` `notes_blocks.py` `SLUG_RE`（L33）为 `^[a-z0-9][a-z0-9/_-]{0,79}$`，允许连续斜杠（`work//plan`）和尾斜杠（`work/plan/`），后者会直接破坏 `notes_http.py` 的 `/v1/notes/{ref}/append` 后缀路由匹配与 URL 规范化；应改为分段正则 `^[a-z0-9][a-z0-9_-]*(?:/[a-z0-9][a-z0-9_-]*)*$` 并限制总长 ≤80。

### 9.5 HTML 画板校验、Whiteboard DSL 编译与 Agent 指南（841–850）
841. `[缺陷]` `notes_dsl.py` `validate_html_canvas()`（L51–66）返回的 `warnings` 列表在唯一调用点 `notes_read_svc.py` `_make_html_block()`（L65）中被彻底丢弃，从未透传给响应；且检查逻辑仅匹配字面量 `"window.parent.localstorage"`，漏检 `parent.localStorage`、`top.localStorage`、外链 CDN `<script src="https://...">`（破坏离线阅读）和 `<meta http-equiv="refresh">`。
842. `[缺陷]` `notes_dsl.py` `_compute_levels()`（L82–98）仅从入度为 0 的 `roots` 开始 BFS；若白板 DSL 同时包含无环子图（如 `a->b`）和独立有环连通分量（如 `c->d->c`），`roots` 非空（仅含 `a`），导致 `c`、`d` 永远不被访问而全部堆叠在 `level=0` 处重叠。
843. `[缺陷]` `notes_dsl.py` `_compute_levels()`（L88–97）对有环图（如 `a -> b -> a`）依赖 `len(queue) < len(nodes) * 4` 硬截断退出，使环上节点的 `levels` 不断递增到 4/5/6+，把画布无限向右拉长；应检测环边（记录当前路径或限制最大层级为 `len(nodes) - 1`）。
844. `[缺陷]` `notes_dsl.py` `_make_edge_element()`（L148–174）在 `LR` 模式下固定从源节点右中点连到目标节点左中点（`TD` 下底中连顶中），对同层连线、反向回边（环）或自环（`from == to`）会产生直接穿过节点矩形内部的折返箭头。
845. `[缺陷]` `notes_dsl.py` `_validate_nodes()`（L177–186）未校验 `nodes` 中的重复 `id`；当 DSL 出现同名节点时，`_build_graph` 字典键相互覆盖，`_assign_coords` 让两个节点完全重合在同一 `(x, y)` 坐标。
846. `[缺陷]` `notes_dsl.py` `_validate_dsl_inputs()`（L189–199）与 `_build_graph()`（L69–79）完全不校验 `edges` 中的 `from`/`to` 是否存在或拼写错误（例如 `test_notes_unit.py:141` 传入 `from_="cal"` 被静默丢弃），导致 Agent 传错字段名或引用不存在节点 ID 时零报错静默丢边。
847. `[缺陷]` `notes_dsl.py` `BOARD_PALETTE`（L9–16）与 `_make_edge_element()`（L172）将浅色主题十六进制颜色（`#fdfcf9`、`#1a1917`、`#59544c`）硬编码进编译结果，而前端 `apps/notes/src/domain/math-diagram.js`（L138–143）使用主题变量 `var(--card)`/`var(--ink)`/`var(--ink-2)`；后端编译出的白板在夜间炭纸（Charcoal）主题下会出现白底刺眼与对比度割裂。
848. `[体验]` `notes_dsl.py` `NODE_WIDTH = 190`、`NODE_HEIGHT = 64`（L17–18）写死固定尺寸，未根据 `label` 字符宽度与换行行数动态伸缩，长中文/英文标签会溢出节点边框。
849. `[性能]` `notes_dsl.py` `compile_whiteboard_dsl()`（L202–219）未限制最大节点数/边数（例如 ≤200 节点、≤500 边）及输出 JSON 体积上限，恶意或失控 DSL 可触发大内存占用并写入超大 blob。
850. `[缺陷]` `notes_dsl.py` `AGENT_GUIDE_MARKDOWN`（L22–48）文档与实际行为存在多处失配：未说明 `X-Request-Id` 幂等重放机制；L31 暗示 `Content-Type: text/html` 与 `{ title, width, summary }` 可同时使用但原始 HTML 请求实际无法传参；未列出 `note.create`/`note.history`/`note.diff`/`note.revert` 等只能走 `/v1/rpc/*` 的接口。

### 9.6 渐进式阅读视图、渲染保真度与搜索索引提取（851–860）
851. `[缺陷]` `notes_views.py` `_format_structured_block()`（L31–33）渲染 `callout` 为 `f"> [!{tone.upper()}] {block.get('text', '')}"`，当 `callout.text` 含多行换行符时，第 2 行起没有 `> ` 前缀，在 Markdown 阅读器中直接逸出引用块，经 `pull`/`push` 往返更会被拆成独立段落。
852. `[缺陷]` `notes_views.py` `_format_structured_block()`（L27–30）渲染 `quote` 时，若 `text` 为空字符串，`"".splitlines()` 返回 `[]` 导致渲染出空字符串而非 `"> "`，使空引用块在 `read` 视图与 `pull`/`push` 往返中直接消失。
853. `[缺陷]` `notes_views.py` `_format_structured_block()`（L34–35）将 `code` 块固定用三反引号 ```` ``` ```` 包裹，若代码内容本身包含三反引号（如 Markdown 示例或 README 片段），输出将提前截断代码块，破坏前端渲染与 `markdown_to_blocks` 回解析；应动态计算内容中最长连续反引号数 + 1 作为围栏长度。
854. `[缺陷]` `notes_views.py` `_format_canvas_block()`（L4–12）中的 `include_raw=True` 分支从未被 `render_read_markdown()` 或其他模块调用属于死代码；且 `include_raw=False` 时未清洗 `title`/`summary` 中的双引号 `"` 与换行符，含换行或引号的标题会破坏单行折叠摘要格式 `[html_canvas id: "title" | summary: ...]`。
855. `[体验]` `notes_views.py` `render_read_markdown()`（L59–76）无论首块是否已是与文档标题一致的 H1，都会无条件在顶部前置 `# {title}`，导致常见文档出现双 H1 标题；且未转义 `title` 中的换行符与 `-->`，特殊标题会破坏第 2 行的 `<!-- note_id:... -->` 元信息注释。
856. `[体验]` `notes_views.py` `render_outline()`（L79–109）在 L95 截断 `preview` 至 80 字符时未附加 `…` 省略标记，未对 `heading` 块暴露 `level`，也未对 `html_canvas`/`whiteboard`/`diagram` 块暴露 `byte_size` 或 `has_blob`，Agent 无法在大纲阶段判断章节层级或估算拉取 `view=raw` 的 token 成本。
857. `[体验]` `notes_views.py` `render_outline()`（L82–88）遇到 `media`/`pocket_ref` 块且 `summary`/`caption`/`text`/`props.title` 均为空时，`preview` 为空字符串 `""`，未能回退展示 `props.filename`、`props.asset_id` 或 `props.ref_id`；对 `code`/`math` 块做 `" ".join(split())` 则丢失了首行标识信息。
858. `[缺陷]` `notes_views.py` `extract_search_text()`（L112–126）未索引 `note.get("slug")`、`entry_stamp` 的 `props.author`、音频 `media` 的 `props.transcript` 以及白板 DSL 的节点标签（`elements[].label`），导致通过 `note.list(q=...)` 搜索 slug、语音转写文本或白板架构图关键词全部失灵。
859. `[缺陷]` `notes_read_svc.py` `list_notes()`（L161–163）构造 `search_text ILIKE %s` 时直接拼接 `f"%{str(params['q']).strip()}%"` 而未对用户输入中的 SQL LIKE 通配符 `%`、`_`、`\` 进行转义，搜索 `100%` 或 `blk_01` 会误匹配任意字符；同时缺少 PostgreSQL `pg_trgm`/全文索引与相关性排序。
860. `[体验]` `notes_views.py` `_format_block_line()`（L47–56）在 `entry_stamp` 的 `time`/`author` 为空时会输出畸形的 `**** \`\``；而 `media` 块有 `props.asset_id`/`props.filename` 时在 L55 仅输出 `[media blk_id]`，未附带文件名或 `/v1/assets/{asset_id}` 链接，降低 Markdown 导出可读性。

### 9.7 MCP Server 协议合规性与握手生命周期（861–870）
861. `[缺陷]` `mcp_server.py` `handle_mcp_request()`（L169–174）仅以 `"id" not in req` 区分通知与请求，未校验 JSON-RPC 2.0 必填字段 `"jsonrpc": "2.0"`、未校验 `"method"` 必须为非空字符串（`{"id": 1, "method": 123}` 返回 `-32601` 而非 `-32600`），且收到缺少 `"method"` 的无 `id` 非法对象时静默返回 `None` 而非 `-32600`。
862. `[缺陷]` `mcp_server.py` `handle_mcp_request()`（L166–202）未维护 MCP 会话生命周期状态机（未追踪是否已完成 `initialize` 与 `notifications/initialized`），允许客户端在未握手前直接调用 `tools/call`；同时未处理 JSON-RPC 2.0 数组批处理或返回规范错误。
863. `[缺陷]` `mcp_server.py` `handle_mcp_request()`（L12–13, L177–186）在 `initialize` 阶段完全忽略客户端传入的 `params.protocolVersion`，写死返回 `"2024-11-05"` 而未按 MCP 规范做协议版本协商（兼容 `2025-03-26` / `2025-06-18`）；且 `SERVER_INFO["version"]` 硬编码 `"0.1.0"` 与仓库版本 `0.2.8` 脱节。
864. `[性能]` `mcp_server.py` `run_stdio_mcp()`（L236–256）在单协程 `while True` 中串行 `await handle_mcp_request(...)`，任意慢 RPC 请求会完全阻塞后续 `ping` 保活与 `notifications/cancelled` 取消信号（且服务器未跟踪在途请求 ID 从而无法真正取消慢调用）。
865. `[缺陷]` `mcp_server.py` `run_stdio_mcp()`（L239）调用 `loop.run_in_executor(None, sys.stdin.readline)` 存在两处隐患：一是无单行最大长度限制，异常大行可导致 OOM；二是在进程收到 `SIGINT`/`SIGTERM` 时阻塞于 stdin 的工作线程无法被中断，导致进程退出阶段卡死在默认线程池关闭处。
866. `[体验]` `mcp_server.py` `handle_mcp_request()`（L183）仅声明了 `capabilities.tools`，未实现 MCP `resources/list` / `resources/templates/list` / `resources/read`（如 `pocket://notes/today`、`pocket://notes/{ref}`）和 `prompts/list`（如 `daily-brief`、`review-doc`），未能发挥 IDE Host 的原生资源上下文能力。
867. `[缺陷]` `mcp_server.py` `_handle_tool_call()`（L208–211）使用 `str(params.get("name", ""))` 强转，当 `params` 缺少 `name` 或 `name` 为非字符串（如 `null`/数字）时返回 `"Unknown tool: None"` 而非明确的 `"Tool name must be a non-empty string"`。
868. `[缺陷]` `mcp_server.py` `_handle_tool_call()`（L230–233）捕获 `RpcError` 时仅用 `str(exc)` 拼接错误文本，丢弃了 `exc.code`（如 `DOC_LOCKED`、`COMMIT_CONFLICT`）和 `exc.hint`（如 `"Re-run with --propose..."`），导致直连或测试注入 `RpcError` 时 LLM 无法获得可恢复引导。
869. `[缺陷]` `mcp_server.py` `_handle_tool_call()`（L230）只捕获 `(CliError, RpcError, OSError, ValueError)`，若 `rpc.call` 抛出 `TypeError`/`KeyError` 或 `json.dumps` 遇到不可序列化对象，异常会直接击穿 `run_stdio_mcp()` 主循环杀死整个 MCP Server 进程，而不是返回 JSON-RPC `-32603 Internal error`。
870. `[体验]` `mcp_server.py` `list_mcp_tools()`（L159–163）未给工具添加 MCP 规范的 `annotations`（`readOnlyHint`、`destructiveHint`、`idempotentHint`、`openWorldHint`），导致 Claude Desktop / Cursor 等客户端无法自动放行 `pocket_context_today`、`pocket_note_search`、`pocket_note_read` 等只读工具，每次读取都弹窗要求用户确认。

### 9.8 MCP 工具集覆盖、Schema 精度与作者/幂等语义（871–880）
871. `[体验]` `mcp_server.py` `TOOL_SPECS`（L15–141）仅注册了 8 个工具，缺失 `note.create`（无法创建新文档）、`note.update_meta`、`note.history`、`note.diff`、`note.revert`、`proposal.list`、`comment.list`、`note.link`/`note.links`，以及 Calendar/Todo 工具（`event.list`/`event.set`/`todo.list`/`todo.set`），MCP 能力面远窄于 CLI 与 RPC。
872. `[体验]` `mcp_server.py` `TOOL_SPECS`（L39–52）中 `pocket_note_read` 的 `inputSchema` 未给 `view` 标注 `"enum": ["outline", "read", "raw"]`，缺少 `commit_id` 属性，且未在 `block_id` 描述中说明需配合 `view="raw"` 使用。
873. `[缺陷]` `mcp_server.py` `TOOL_SPECS`（L76–107）中 `pocket_note_patch` 与 `pocket_note_propose` 的 `ops` 仅声明为 `{"type": "array"}` 没有任何 `items` 结构定义（未列出 `op` 枚举 `append|insert_after|replace|replace_all|delete|move` 及对应必填字段 `block_id`/`after_id`/`section`/`block`/`blocks`），LLM 首次调用极易因猜错字段触发 `422 INVALID_PATCH`。
874. `[体验]` `mcp_server.py` `TOOL_SPECS`（L54–74）中 `pocket_note_append` 的 `whiteboard_dsl` 仅声明为 `{"type": "object"}` 缺少 `title`/`direction`/`nodes`/`edges` 子结构，`width` 缺少 `"enum": ["body", "outset", "wide"]`，且未声明 `caption`/`isolated_theme`/`blocks`。
875. `[体验]` `mcp_server.py` `TOOL_SPECS`（L109–124）中 `pocket_comment_add` 暴露了别名 `quote` 而遗漏了 `anchor_kind`（`enum: ["doc", "block", "range"]`）、`quote_prefix`、`quote_suffix` 与 `parent_comment_id`。
876. `[体验]` `mcp_server.py` `TOOL_SPECS`（L126–140）中 `pocket_comment_reply` 的 `proposal` 仅声明为 `{"type": "object"}`，未定义 `ops` 与 `message` 属性，Agent 附带提案回复时频繁构造错误结构。
877. `[安全]` `mcp_server.py` `_handle_tool_call()`（L218–225）存在双重来源不一致：写工具若 `arguments["author"]` 以 `@` 开头就直接透传，允许任意 MCP 会话伪造其他 Agent 身份（如 `@admin-bot`）；而读工具（`route[1] == False`）不设置 `author` 也不向 `rpc.call()` 传 `source="agent"`，导致 `cli.py` `RpcClient.call()`（L73–79）发出的 MCP 读请求在服务端被记为 `"web"`/`"local"` 而非 `"agent"`！
878. `[缺陷]` `mcp_server.py` `_handle_tool_call()`（L223–225）每次调用都硬生成新的 `f"mcp_{uuid4().hex}"` 而不允许工具参数携带可选 `request_id`，当 MCP 客户端因超时自动重试 `pocket_note_append` 或 `pocket_comment_add` 时会产生重复块或重复评论。
879. `[性能]` `mcp_server.py` `_handle_tool_call()`（L226–229）无差别将 RPC 返回对象以 `indent=2` 全量 JSON 序列化返回；对 `pocket_note_read(view="read")` 而言，返回值同时包含完整 `blocks` 数组和完整 `markdown` 字符串，造成约 2 倍上下文 token 浪费，违背渐进式阅读省 token 原则。
880. `[体验]` `cli.py` `build_parser()`（L125）与 `handle_mcp()`（L265–270）中 `pocket mcp` 不支持 `--author` 和 `--timeout` 参数，长生命周期 MCP 会话复用默认 10 秒 HTTP 超时（`cli.py:255`），遇到大型画板提交或慢网络极易中途报错。

### 9.9 协议契约一致性、错误语义与幂等边界（881–890）
881. `[性能]` `notes_read_svc.py` `_format_note_view()`（L194–197）在 `view="read"` 时同时返回完整 `blocks` 与完整 `markdown`，导致 JSON REST、CLI `--json` 和 MCP 客户端每读一次文档都接收两份重复正文；应为 `view="read"` 提供精简模式或仅返回 `note` + `markdown`（需要完整块树时走 `view="blocks"`/`"raw"`）。
882. `[缺陷]` `notes_read_svc.py` `_empty_daily_record_view()`（L200–215）对尚未创建的今日 Record 返回伪造 ID `rec_{YYYYMMDD}`（无随机后缀），而 `notes_store.py` `ensure_daily_record()`（L209）真实建库时生成 `rec_{YYYYMMDD}_{uuid4().hex[:4]}`；任何在首次写入前从 `context.today` 或 `note.get("today")` 缓存 `note_id` 的客户端，后续按该 `note_id` 读写都会收到 `404 NOTE_NOT_FOUND`。
883. `[缺陷]` `notes_read_svc.py` `get_note()`（L227–236）在目标日期 Record 尚不存在时直接返回 `_empty_daily_record_view(sem_date, view)`，跳过了 `check_note_acl` 权限检查，同时忽略了 `block_id`（`get_note("today", view="raw", block_id="blk_x")` 不报 `404 BLOCK_NOT_FOUND`）与 `commit_id`（传入无效 `commit_id` 不报 `404 COMMIT_NOT_FOUND`）。
884. `[缺陷]` `notes_proposals.py` `create_proposal()`（L92–141）未校验调用方传入的 `base_commit_id` 是否等于当前 `head_commit_id`（例如 `pocket note push --propose` 基于过期目录生成整树 `replace_all` 提案时），静默以最新 `head_commit_id` 作为基线保存，后续合并将直接覆盖期间他人的并发修改。
885. `[缺陷]` `notes_proposals.py` `merge_proposal()`（L195–227）合并时若 `note.head_commit_id` 已领先于 `row["base_commit_id"]` 且提案 `ops` 包含 `replace_all`（如目录 `push --propose` 生成），直接执行 `apply_patch_ops(cur_blocks, row["ops"])` 会无声抹除基准提交之后的全部新提交；应在 `replace_all` 跨提交合并时返回 `409 PROPOSAL_STALE` 冲突。
886. `[缺陷]` `notes_diff.py` `_find_section_end()`（L36–45）采用 `needle in blk.get("text", "").lower()` 子串匹配首个标题，当文档存在 `# Rapid Prototyping` 与 `# API Reference` 时，传入 `section="API"` 会误命中前者（`"api"` 为 `"rapid"` 子串），把块追加到完全错误的章节；应优先精确匹配（去首尾空白且大小写不敏感），再回退前缀/单词边界匹配。
887. `[缺陷]` `notes_diff.py` `_op_replace()`（L85–92）用 `normalize_block({**raw_block, "id": target_id})` 整块替换目标块，若调用方仅想修改文字而未重传原有 `width`/`caption`/`summary`/`props`（含 `blob_hash`），原属性会被静默清空；同时 `notes_svc.py` `patch_note()`（L210–214）允许 `params["blocks"] = []` 一次性清空整篇文档，缺乏防误删保护。
888. `[缺陷]` `notes_diff.py` `word_diff_spans()`（L147–162）仅按 ASCII 空格 `" "` 分词，对无空格的中文/日文段落会将整段视为单个 token，输出整段删除+整段新增的无效 diff，严重削弱 Pocket Notes 中文审阅场景的字词级 Diff 体验；应改用支持 CJK 字符与标点边界的正则分词（如 `re.findall(r"[\u4e00-\u9fff]|[A-Za-z0-9_]+|\s+|[^\s]", text)`）。
889. `[缺陷]` `notes_diff.py` `resolve_comment_anchor()`（L230–254）未使用已入库的 `quote_prefix`/`quote_suffix` 来消除块内重复引文的歧义，且对 `html_canvas`/`whiteboard` 等 `text == ""` 的块添加带引文评论时会立刻退化为 `block_changed`/`orphaned`。
890. `[缺陷]` `notes_svc.py` `append_note()`（L173–196）存在两处契约缺陷：一是硬编码 `allow_rebase=True`（L189），导致调用方显式传 `base_commit_id` 期望乐观锁校验时完全失效；二是 L195 返回的 `appended_ids` 取自去重前的 `incoming`，若传入块 ID 与既有块 ID 冲突而被 `normalize_blocks` 重命名，返回的 `appended_ids` 与实际落库 ID 不一致。

### 9.10 吞吐、大负载防护与可观测性（891–900）
891. `[性能]` `notes_read_svc.py` `list_notes()`（L165–181）当 Agent 存在任何 `note_acl` 规则时，会去掉 SQL `LIMIT %s` 并用 `SELECT *`（包含大体积 `search_text`）将命名空间内全部未删笔记一次性加载进 Python 内存再切片 `notes[:limit]`，在千篇文档规模下造成严重内存与带宽浪费；应只查展示所需列并下推部分 ACL 条件或分页游标过滤。
892. `[性能]` `notes_comments.py` `list_comments()`（L65–112）SQL 查询无 `LIMIT`/`OFFSET` 上限，评论数增长后每次调用都会全表拉取并与 `notes` JOIN，再在 Python 循环中逐条执行 `resolve_comment_anchor`。
893. `[性能]` `notes_proposals.py` `list_proposals()`（L61–89）无 `LIMIT` 上限，且对包括已合并/已丢弃在内的每一条历史提案都实时调用 `diff_blocks(cur_blocks, prop["preview_tree"])` 计算字词级 `SequenceMatcher` Diff，提案增多后 CPU 与响应延迟呈线性恶化。
894. `[性能]` `notes_git_svc.py` `get_today_context()`（L284–317）在单连接上串行执行 4 轮查询，且 L304 调用 `list_todos` 拉取全量历史已完成待办后再于 Python 侧过滤 `not t.get("done")`，待办历史积累后显著拖慢高频入口 `context.today`。
895. `[安全]` `notes_blocks.py` `normalize_blocks()`（L106–117）与 `notes_svc.py` 未对单篇文档最大块数（如 ≤2,000 块）或单次提交 JSONB 总大小做上限校验，畸形大文档可导致 `dehydrate_blocks`、`diff_blocks` 与前端渲染卡死。
896. `[性能]` `notes_store.py` `dehydrate_blocks()`（L66–82）在 `for raw in blocks:` 循环中对每个 blob 块串行执行单独的 `INSERT INTO note_blobs`，多画板文档提交产生 N 次数据库往返；可改为去重后批量写入。
897. `[体验]` `notes_git_svc.py` `diff_note_commits()`（L108–127）对未水合（dehydrated）的 `blocks_tree` 执行 `diff_blocks`，虽然能通过 `blob_hash` 检测画板变更，但返回结果缺少变更前后的字节大小差（`byte_size`）或摘要变化，调用方无法评估画板改动幅度。
898. `[体验]` `notes_http.py` `_call_rpc()`（L71–90）与 `mcp_server.py` `_handle_tool_call()`（L205–233）全程没有任何结构化日志（方法名、命名空间、作者、状态码、耗时 ms），线上排查 Agent REST 或 MCP 故障缺乏可观测性。
899. `[缺陷]` `mcp_server.py` `run_stdio_mcp()`（L236–256）直接向 `sys.stdout` 写协议帧而未将进程内意外 `print()` 重定向到 `sys.stderr`（仅保留原始 stdout 文件句柄给协议写入），任意底层依赖向 stdout 打出一行调试信息即可永久破坏 MCP JSON-RPC 帧流。
900. `[体验]` `notes_http.py` `_register_note_doc_routes()`（L168–213）与 `_register_agent_read_routes()`（L141–165）未声明 FastAPI `tags`、请求/响应 Pydantic 模型或 OpenAPI 示例，导致 `/openapi.json` 与 `/docs` 中所有 Notes REST 端点入参和响应结构为空，不利于第三方 Agent 自动工具发现。

---

## 十、Pocket CLI 零依赖分发、目录拉推同步、Skill 文档与测试门禁（901–1000）
锚点：`cloud/src/pocket_cloud/cli.py`、`cli_http.py`、`cli_notes.py`、`cli_notes_collab.py`、`cli_notes_sync.py`、`cli_profile.py`、`cli_skill.py`、`scripts/build-pocket-cli.py`、`skills/pocket/SKILL.md`、`cloud/tests/test_notes_unit.py`、`cloud/tests/test_notes_pg.py`、`apps/notes/test/notes-core.test.js`

### 10.1 CLI 主入口、参数解析与全局行为（901–910）
901. `[体验]` `cli.py` `build_parser()`（L97）将 `prog` 写死为 `"pocket-cloud"`，且 `main()`（L359）报错前缀也写死为 `"pocket-cloud: %s"`，与主命令名 `pocket`（`pyproject.toml:17`）、`pocket.pyz` 以及 `cli_profile.py:128`（`Run: pocket connect ...`）和 `SKILL.md` 全篇用法冲突。
902. `[缺陷]` `cli.py` `build_parser()`（L93–126）仅把 `--json` 放入 `json_parent`，而把 `--base-url` 和 `--namespace` 仅注册在根 `parser` 上；导致 `pocket note list --namespace work` 直接报 `unrecognized arguments: --namespace`，用户被迫把全局参数写在子命令之前（`pocket --namespace work note list`），与 `--json` 的双位置行为严重割裂。
903. `[体验]` `cli.py` `build_parser()`（L93–126）缺少 `--version` / `-V`、全局 `--token` 和 `--timeout` 选项（当前 `cli.py:255` 硬编码 `timeout=10.0`），用户无法查看 `pocket.pyz` 构建版本或为慢速网络/大文档拉推调大超时。
904. `[缺陷]` `cli.py` `RpcClient.call()`（L69–80）仅当 `params["author"]` 以 `@` 开头时才自动设置 `body["source"] = "agent"`；所有读操作（`note list`、`note read`、`context today`、`comment list`、`proposal list`）的 `params` 均无 `author` 字段，即使当前 Profile 配置了 `author="@work-agent"`，发出的读请求也永远不带 `source="agent"`。
905. `[缺陷]` `cli.py` `format_http_error()`（L51–61）执行 `response.json().get("error", dict())` 后立即调用 `error.get(...)`，若反代/网关返回非对象 JSON（如 `[]`、`null`、`"error"`）或 `{"error": "bad gateway"}`，将直接抛出未捕获的 `AttributeError` 堆栈而非友好 `CliError`。
906. `[体验]` `cli.py` `_print_cli_result()`（L185–201）复用 `args.is_watch` 同时控制 `sync watch` 与 `mcp`（L125）的输出抑制，职责耦合；建议拆分为清晰的 `suppress_output=True` 标志。
907. `[缺陷]` `cli.py` `main()`（L349–355）中 `int(env.get("POCKET_PORT", "8787"))` 未捕获 `ValueError`（非法端口会打印裸 traceback），且 `host="0.0.0.0"` 硬编码无法通过 `POCKET_HOST` 绑定仅回环地址。
908. `[体验]` `cli.py` `handle_status()`（L273–282）返回的 `{health: ..., identity: ...}` 被 `format_table()` 经 `cli_commands.py:259` `format_cell()` 按 48 字符硬截断，直接砍掉 `identity.scopes` 列表，导致 `pocket status` 人类输出看不全当前权限范围。
909. `[缺陷]` `cli.py` `_resolve_target_namespace()`（L214–231）在 `uses_http=False`（如 `pocket whoami`）且环境变量 `POCKET_NAMESPACE` 含非法字符时，不报错也不提示，静默回落到 `"default"`，误导用户以为生效命名空间是 `default`。
910. `[体验]` `cli.py` `handle_mcp()`（L265–270）与 `cli_notes_collab.py` `_author()`（L23–26）均不支持 `POCKET_AUTHOR` 环境变量（而 `POCKET_URL`、`POCKET_TOKEN`、`POCKET_NAMESPACE` 均支持环境变量覆盖），在 CI/容器化 Agent 中无法免改配置文件临时切换作者身份。

### 10.2 零依赖 HTTP 客户端与终端输出格式化（911–920）
911. `[安全]` `cli_http.py` `_urllib_send()`（L33–40）直接使用 `urllib.request.urlopen()`，默认会自动跟随 301/302/307/308 重定向（将 POST 降级为 GET 并可能把 `Authorization` 凭据转发给重定向目标），而 `httpx.AsyncClient`（L67）默认 `follow_redirects=False`，零依赖与完整依赖两套运行时行为不一致且存在凭据外泄风险；应自定义禁止自动重定向的 `HTTPRedirectHandler` 或显式校验同源。
912. `[缺陷]` `cli_http.py`（L14–17, L33–40）中 `HTTP_ERRORS` 在无 `httpx` 时为 `(URLError, OSError)`，但 Python stdlib `http.client.HTTPException`（如 `RemoteDisconnected`、`IncompleteRead`、`BadStatusLine`）并不继承自 `OSError` 或 `URLError`！零依赖 `pocket.pyz` 遇到服务端断连时会直接抛出未捕获 traceback 而非 `CliError`。
913. `[体验]` `cli_http.py` `_StdlibAsyncClient`（L47–61）未设置 `User-Agent`（默认 `Python-urllib/3.x` 常被 Cloudflare/Nginx WAF 拦截），且 `_dump_json()`（L43–44）未传 `ensure_ascii=False` 导致中文内容全部转义为 `\uXXXX` 增加约 2–3 倍请求体积。
914. `[性能]` `cli_http.py` `_StdlibAsyncClient`（L47–61）每次请求调用 `urlopen()` 新建 TCP+TLS 连接，无 HTTP Keep-Alive 连接池；在零依赖 `pocket.pyz` 下运行 `pocket mcp` 长会话或连续命令时每次调用都承受完整 TLS 握手延迟。
915. `[体验]` `cli_http.py` `format_notes_output()`（L100–114）未处理 `note.list` 返回的 `{"notes": [...]}`，且 `cli_commands.py` `CURATED_COLUMNS`（L17–47）未收录 `"notes"`，导致 `pocket note list` 把全部 14 列（含 `head_commit_id`、`created_at`、`updated_at` 等）横铺超 240 字符撑爆终端；应在 `CURATED_COLUMNS` 增加 `"notes"`（精选 `note_id`、`kind`、`slug`、`write_policy`、`tags`、`title`、`updated_at`）。
916. `[体验]` `cli_http.py` `format_notes_output()`（L111–113）将含 `commits`/`changes`/`proposals`/`events` 的多键字典直接打印成冗长 JSON，即使未传 `--json`，`pocket context today`、`pocket note log`、`pocket note diff`、`pocket note proposal list` 仍输出原始 JSON 而非紧凑人类可读摘要。
917. `[体验]` `cli_http.py` `_format_outline_text()`（L85–92）仅打印 `# title` 与块列表，省略了 `note_id`、`head_commit_id`、`write_policy` 和 `tags`，用户在阅读大纲后仍不得不加 `--json` 再跑一次才能拿到 `head_commit_id`。
918. `[缺陷]` `cli_http.py` `_format_raw_block()`（L95–97）采用 `blk.get("content") or blk.get("text") or ""`，当 `html_canvas` 块的 `content` 为空字符串或未水合（`None`）时静默回退到 `text` 或空输出，无法提示用户该块缺失 blob 内容。
919. `[体验]` `cli_commands.py` `format_rows()`（L229–248）使用 `len()` 计算列宽而非东亚字符终端显示宽度（`unicodedata.east_asian_width`），包含中文标题/待办的表格列全部错位。
920. `[体验]` `cli_http.py` `parse_rpc_data()`（L73–82）在 HTTP 200 但响应非预期结构（如反代返回 HTML 登录页）时仅报 `"Server returned non-JSON response (200)"` 或 `"Malformed RPC response from server"`，缺少前 120 字符响应片段用于快速排障。

### 10.3 `pocket note` 读写、补丁与历史子命令（921–930）
921. `[体验]` `cli_notes.py` `add_notes_parsers()`（L22–128）缺失多项核心笔记子命令：`note delete`、`note meta`（修改 `title`/`slug`/`tags`/`collection`/`write_policy`/`pinned`）、`note acl list|set`、`note links`（查看实体关联）以及 `asset upload|transcribe`，导致只能走原始 RPC 或前端操作。
922. `[体验]` `cli_notes.py` `_add_write_parsers()`（L74–86）与 `handle_note_append()`（L210–243）不支持从文件（`--file`）或标准输入（`-`）读取多行 Markdown 正文，长文本只能靠 Shell 位置参数传入极易踩引号转义坑；且 `--width` 默认 `"wide"` 会对非画板请求冗余传入。
923. `[缺陷]` `cli_notes.py` `handle_note_append()`（L211–223）与 `_append_blocks_for_proposal()`（L183–207）在 `--propose` 分支与普通 `note.append` 存在多处逻辑漂移：未调用 `validate_html_canvas` 校验 512KB 上限、在客户端本地编译 `whiteboard_dsl`（若客户端与服务端 DSL 版本不同会产生分叉）、且丢失 `isolated_theme` 等默认属性。
924. `[缺陷]` `cli_notes.py` `handle_note_append()`（L235–242）用 `if/elif` 串行判断 `html_file` / `board_dsl` / `text`，当用户同时传入位置参数 `text` 与 `--html`（或 `--html` 与 `--board-dsl`）时静默忽略后一项而不报错；应显式检测互斥输入并抛 `CliError`。
925. `[体验]` `cli_notes.py` `_add_write_parsers()`（L62–72）中 `note create` 的 `--policy` 缺少 `choices=["direct", "review", "locked"]`，缺少 `--summary` 与 `--pinned` 参数，且不支持创建 `record` 或从 stdin 读取 `--from-file -`。
926. `[体验]` `cli_notes.py` `_add_read_parsers()`（L39–50）中 `note list` 缺少 `--limit` 与 `--q`，`note search` 缺少 `--collection` 与 `--limit`，且 `--kind` 均未限制 `choices=["record", "doc"]`。
927. `[缺陷]` `cli_notes.py` `_add_read_parsers()`（L52–58）与 `handle_note_read()`（L157–161）缺少 `--commit` 参数（无法读取指定提交快照）；且当用户执行 `pocket note read doc_1 --block blk_2` 忘记加 `--view raw` 时，服务端 `notes_read_svc.py:189` 会静默忽略 `block_id` 返回整篇文档——CLI 应在传了 `--block` 且未显式指定 `--view` 时自动切换 `view="raw"` 或给出明确报错。
928. `[缺陷]` `cli_notes.py` `handle_note_patch()`（L246–258）允许同时传入 `--propose` 和 `--base-commit`，但服务端 `proposal.create` 忽略 `base_commit_id`，给用户造成“已按基线做冲突保护”的虚假安全感；同时 `--ops-file` 不支持 `-`（stdin）。
929. `[缺陷]` `cli_notes.py` `handle_note_push()`（L270–279）当对尚未初始化的今日 Record（`meta["base_commit_id"] is None`）执行 `pocket note push ./dir --propose` 时，直接调用 `proposal.create`，服务端 `resolve_note_or_fail` 报 `404 NOTE_NOT_FOUND` 失败，而未给出明确提示或先初始化记录。
930. `[缺陷]` `cli_notes.py` `handle_note_push()`（L303–308）推送成功后仅调用 `update_pull_meta` 更新 `note_id`/`ref`/`base_commit_id`，完全未同步更新 `.pocket-note.json` 内的 `blocks_meta`！若本次推送新增了块或修改了块类型，下次再执行 `pocket note push` 时本地元数据与服务端脱节，造成块元数据丢失或 ID 漂移。

### 10.4 协作子命令（Proposal / Comment / Link）与 YAML/JSON 加载（931–940）
931. `[缺陷]` `cli_notes_collab.py` `_load_json_or_yaml()`（L29–48）在 JSON 解析失败后尝试 `import yaml`，但 `PyYAML` 既不在 `cloud/pyproject.toml` 依赖中也不在 `pocket.pyz` 中；而 `skills/pocket/SKILL.md:49` 与 `cli_skill.py:39` 都以 `--board-dsl ./arch.yaml` 作为标准示例，所有按文档操作的 Agent 在默认环境和零依赖 zipapp 中均会立即撞墙报错 `YAML input requires PyYAML`。
932. `[体验]` `cli_notes_collab.py` `add_collab_note_parsers()`（L60–66, L92–95）中 `proposal merge`、`proposal discard`、`comment resolve` 均不支持 `--author`，且 `proposal merge` 未暴露 `--blocks` / `--block-ids` 参数，无法使用服务端 `notes_proposals.py:144-168` 已实现的选择性块级合并功能。
933. `[缺陷]` `cli_notes_collab.py` `handle_proposal_merge()`（L113–118）、`handle_proposal_discard()`（L121–126）与 `handle_comment_resolve()`（L171–177）均无条件传递 `author=_author(rt)`；一旦用户在终端通过 `pocket connect work --author @work-agent` 绑定了默认 Agent 作者，人类在同一终端运行 `proposal merge` / `discard` / `comment resolve --merge-proposal` 会触发服务端 `is_agent_caller` 全部报 `403 FORBIDDEN`，且没有 `--author me` 选项可覆写！
934. `[体验]` `cli_notes_collab.py` `handle_comment_add()`（L77–83, L140–154）缺少 `--parent`、`--quote-prefix` 与 `--quote-suffix` 参数，无法通过 CLI 在指定引文上下文精确锚定重复短语。
935. `[体验]` `cli_notes_collab.py` `handle_comment_list()`（L71–75, L129–137）仅有 `--unresolved` 开关，缺少 `--status open|resolved`，无法在 CLI 中单独筛选已解决评论。
936. `[体验]` `cli_notes_collab.py` `handle_comment_resolve()`（L92–95, L171–177）硬编码 `status="resolved"`，缺少 `--reopen` 选项调用服务端已支持的 `status="open"` 重开能力。
937. `[体验]` `cli_notes_collab.py` `handle_comment_reply()`（L85–90, L157–168）附带 `--propose <file>` 时缺少 `--propose-message` 参数独立指定提案提交说明，且未在本地校验加载出的 `ops` 非空，错误只能等到网络往返后暴露。
938. `[体验]` `cli_notes_collab.py` `add_collab_note_parsers()`（L97–103）中 `note link` 的 `src_kind`/`dst_kind` 缺少 `choices=["note", "event", "todo", "delivery"]`，且缺少对应的 `note links <kind> <id>` 查询子命令。
939. `[体验]` `cli_notes_collab.py` `add_collab_note_parsers()`（L55–58）中 `proposal list` 的 `--status` 缺少 `choices=["open", "merged", "discarded"]`，且 `ref` 为必填无法按命名空间汇总所有待审提案。
940. `[缺陷]` `cli_notes_collab.py` `_load_json_or_yaml()`（L44–48）在 `allow_list=True` 时接受空列表 `[]` 并透传给 `note.patch`/`comment.reply`，且未支持 `-` 从 stdin 读入补丁 JSON。

### 10.5 目录 Pull / Push 同步保真度与边界安全（941–950）
941. `[缺陷]` `cli_notes_sync.py` `_restore_pulled_block()`（L138–160）仅对 `PRESERVED_KINDS` 恢复 `saved["props"]`，对 `paragraph`/`heading`/`list`/`code`/`math`/`quote` 块完全不合并原有自定义 `props`（导致附加元信息在 `push` 时被清零）；且结合 #851，多行 `callout` 经 `pull` 写出后再 `push` 会被拆裂成 1 个 `callout` + 1 个多余 `paragraph`。
942. `[缺陷]` `cli_notes_sync.py` `_restore_blob_block()`（L116–135）完全忽略用户在 `index.md` 中对 `[html_canvas blk_2: "Title" | summary: ...]` 占位行做的标题或摘要修改，强制用 `.pocket-note.json` 里的旧值覆盖，导致无法通过编辑 `index.md` 更新画板标题/摘要。
943. `[缺陷]` `cli_notes_sync.py` `_restore_blob_block()`（L126–135）在本地删除了 `canvases/<id>.html` 时不会报错而是沿用旧 `blob_hash` 静默提交；反之，若用户在 `canvases/` 目录新建一个 HTML 文件并在 `index.md` 引用，也无法被 `read_push_dir()` 自动发现与关联。
944. `[缺陷]` `cli_notes_sync.py` `write_pull_dir()`（L71–106）再次向同一目录 `pull` 时，既不清理服务端已删除块残留的旧 `canvases/*.html` / `boards/*.board.json` / `diagrams/*.mmd` 文件，又会在没有任何脏检测或 `--force` 保护的情况下直接覆盖用户未推送的本地修改，极易导致数据丢失。
945. `[缺陷]` `cli_notes_sync.py` `read_push_dir()`（L172–179）无条件剥离首行 `if lines and lines[0].startswith("# "): lines = lines[1:]`：一方面用户修改 `index.md` 顶部的 `# Title` 永远不会同步到笔记标题；另一方面若用户删掉了自动生成的 `# Title` 而正文首块是 `# Intro` H1 标题，`read_push_dir` 会把正文第一个 H1 块直接误删！
946. `[缺陷]` `cli_notes_sync.py` `_restore_pulled_block()`（L156–157）中 `STAMP_PREFIX_RE`（L19）剥离 `entry_stamp` 前缀时既不回写用户对时间/作者的修改，又会在用户改动格式（如去掉反引号）后匹配失败，把原始 `**10:00** me` 拼进 `block["text"]`，造成下次 `pull` 出现双重时间戳。
947. `[缺陷]` `cli_notes_sync.py` `CALLOUT_PREFIX_RE`（L18）为 `^\[![A-Z]+\]\s*`，仅匹配全大写 tone 且从不更新 `out["props"]["tone"]`；用户在 `index.md` 将 `[!NOTE]` 改为 `[!WARNING]` 不会生效，写成小写 `[!note]` 更会直接污染 `block["text"]`。
948. `[安全]` `cli_notes_sync.py` `_safe_asset_path()`（L30–41）先 `root = (base_dir / subdir).resolve()` 再检查 `target.relative_to(root)`，未校验 `root` 本身是否位于 `base_dir.resolve()` 之内！若恶意目录中 `canvases` 是一个指向 `/etc` 或 `$HOME` 的符号链接，则 `root` 解析到外部目录后 `target.relative_to(root)` 依然放行，可在 `push` 时读取敏感文件或 `pull` 时覆盖目录外任意文件！
949. `[缺陷]` `cli_notes_sync.py` `read_push_dir()`（L168–182）加载 `.pocket-note.json` 后未校验 `isinstance(meta, dict)`、`meta.get("note_id")` 非空及 `isinstance(meta.get("blocks_meta"), dict)`，损坏或被手改的元数据文件会导致 `KeyError`/`AttributeError` 裸崩而非 `CliError`。
950. `[缺陷]` `cli_notes_sync.py` `write_pull_dir()`（L77, L103）与 `update_pull_meta()`（L185–202）使用非原子 `write_text()` 直接截断写入，进程中断易损坏 `.pocket-note.json`；且 `push` 成功后不刷新 `index.md` 顶部的 `<!-- note_id:... commit:... -->` 与新块的 `<!-- blk:... -->` 锚点，导致本地文件与远端状态长期漂移。

### 10.6 Profile 配置存储、凭据安全与多环境切换（951–960）
951. `[缺陷]` `cli_profile.py` `save_profiles()`（L40–48）以 `os.O_TRUNC` 原地截断覆盖 `config.json` 而非先写同目录 `0o600` 临时文件再 `os.replace()`；多终端并发执行 `pocket connect`/`use` 或运行 `pocket mcp` 期间读取可能读到半截 JSON，随后触发 `load_profiles` 清空所有已存配置。
952. `[缺陷]` `cli_profile.py` `load_profiles()`（L25–37）静默吞掉 `OSError` 与 `ValueError` 并返回空字典；若用户的 `config.json` 因手工编辑出现语法错误或暂时不可读，再次执行 `pocket connect work` 会静默覆写整个文件，永久销毁其他所有已保存的命名空间与 Token！
953. `[体验]` `cli_profile.py` `add_profile_parsers()`（L140–154）仅有 `connect`/`use`/`whoami`，缺少 `pocket profile list`（列出全部已配置环境）、`pocket profile remove <ns>`（清理废弃环境）和 `pocket connect --clear-token`（当前无法用干净参数清除已保存的旧 Token）。
954. `[安全]` `cli_profile.py` `add_profile_parsers()`（L144）仅支持通过命令行参数 `--token pck_...` 传入凭据，明文 Token 会留在 Shell 历史文件与 `ps` 进程列表中；应补充 `--token-stdin`（或无参数交互式 `getpass` 输入）选项。
955. `[体验]` `cli_profile.py` `connect_profile()`（L109–110）以 `namespace` 作为 `profiles` 字典唯一主键，导致用户无法为不同服务器（如 staging vs prod）的同名 `default` 命名空间，或同一命名空间下的不同 Agent 身份保存独立 Profile（需支持 `--profile <alias>` 命名）。
956. `[安全]` `cli_profile.py` `validate_base_url()`（L50–55）允许非回环地址使用明文 `http://` 且配置了 Bearer Token 时无任何告警（如 `pocket connect work --url http://remote.example.com --token pck_...`），存在凭据明文传输风险；应对非 loopback `http://` 给出明显安全告警或要求显式确认。
957. `[体验]` `cli_profile.py` `handle_connect()`（L146, L156–163）设 `uses_http=False` 离线写入配置，拼错 URL 或传入失效 Token 时仍报 `connected: True`，缺少 `--verify` 选项在连接时顺手探测 `/healthz` 与 `auth.status`。
958. `[缺陷]` `cli_profile.py` `handle_whoami()`（L170–179）中 `namespace` 和 `base_url` 取自 `rt.target`（受 `--namespace`/`POCKET_NAMESPACE` 覆盖），但 `author` 却从 `active_profile(rt.env)` 读取，导致 `pocket --namespace personal whoami` 张冠李戴地显示 `work` Profile 的 `author`；同时输出缺少 `config_path` 和 `active_profile`。
959. `[体验]` `cli_profile.py` `resolve_config_path()`（L16–22）硬编码 `HOME / .config / pocket / config.json`，未遵循 `XDG_CONFIG_HOME` 规范，且在 Windows 未设 `HOME` 时行为不一致。
960. `[安全]` `cli_profile.py` `save_profiles()`（L41–47）对配置文件设了 `0o600` 权限，但父目录 `~/.config/pocket` 按默认 umask 创建（通常 `0o755`）；且 `connect_profile()` 未校验 `author` 非法空白/换行字符，也不提示传入 `--token ""` 会静默清空既有 Token。

### 10.7 零依赖 Zipapp 构建与分发链路（961–970）
961. `[缺陷]` `scripts/build-pocket-cli.py` `build_zipapp()`（L68–74）生成 `dist/pocket.pyz` 后未调用 `output.chmod(0o755)` 设置可执行权限，用户下载后无法直接 `./pocket.pyz` 运行。
962. `[缺陷]` `scripts/build-pocket-cli.py` `CLI_MODULES`（L12–33）手工维护 20 个模块白名单且构建时无导入闭包自检；只要任一 CLI 模块新增本地依赖文件而忘记同步更新 `CLI_MODULES`，构建依然“成功”但产出的 `pocket.pyz` 在运行时报 `ModuleNotFoundError`。
963. `[缺陷]` `scripts/build-pocket-cli.py` `bake_defaults()`（L36–40）与 `cli_profile.py` `validate_base_url()` 仅检查 `parsed.scheme` 与 `parsed.netloc`，放行带 `?query` 或 `#fragment` 的 URL（如 `https://host?x=1`），烘焙后拼出非法请求路径 `https://host?x=1/v1/rpc/...`；应拒绝含 `query`/`fragment` 或凭证 `user:pass@` 的 URL。
964. `[体验]` `scripts/build-pocket-cli.py` `build_zipapp()`（L68–73）未开启 `compressed=True`（增大产物体积），未生成可验证的 `pocket.pyz.sha256` 校验和文件，且未固定 ZIP 时间戳实现可复现构建（reproducible build）。
965. `[缺陷]` `scripts/build-pocket-cli.py` `main()`（L85–87）将相对 `--out` 强制解析为 `root / args.out`，若用户从其他工作目录运行 `python3 /path/to/build-pocket-cli.py --url ... --out ./pocket.pyz`，产物不会落到当前目录而会意外写回源码仓库目录。
966. `[体验]` `scripts/build-pocket-cli.py`（L23）将 `cli_sync.py` 打包进零依赖 `pocket.pyz`，导致 `pocket.pyz --help` 列出 `sync watch`/`sync ack`，但运行必报 `sync commands require the 'websockets' package`；应在帮助文案注明依赖或在零依赖构建时提供清晰的降级说明。
967. `[缺陷]` `scripts/build-pocket-cli.py` + `cli.py` `main()`（L344–360）：`pocket.pyz` 的 `--help` 暴露 `serve` 子命令，但运行 `pocket.pyz serve` 会因 `import uvicorn` 抛出未被捕获的 `ModuleNotFoundError` traceback（`cli.py:358` 只捕获 `(CliError, RpcError)`），应捕获 `ImportError` 转为友好 `CliError`。
968. `[缺陷]` `scripts/build-pocket-cli.py` 缺少构建后隔离冒烟校验（例如使用 `python3 -I -S` 或隔离环境运行产出 `pocket.pyz --help`、`whoami`、`skill print`），无法在构建阶段发现缺失模块、资源读取异常或语法回归。
969. `[体验]` `scripts/build-pocket-cli.py` 与 `cli_defaults.py` 未支持烘焙版本/Git SHA（如 `BAKED_VERSION`），部署到多台 Agent 机器的 `pocket.pyz` 无法通过 `pocket --version` 追踪来源版本。
970. `[缺陷]` `scripts/build-pocket-cli.py` `CLI_MODULES`（L28）打包了 CLI 侧从未导入的死模块 `notes_diff.py`；且 `bake_defaults()`（L42）对 `cli_defaults.py` 的字面量替换 `marker = 'BAKED_SERVER_URL = ""'` 极度脆弱（格式工具若改为单引号即构建失败），建议改用正则匹配赋值语句。

### 10.8 Skill 安装机制与 `SKILL.md` 文档漂移（971–980）
971. `[缺陷]` `cli_skill.py` `BUNDLED_SKILL_FALLBACK`（L16–54）与 `skills/pocket/SKILL.md`（L1–89）维护了两份独立副本且已明显漂移：fallback 副本缺少 5 套阅读主题名、缺少 `tabular-nums` 规范、缺少 `X-Pocket-Message` 说明，且章节结构与权威 `SKILL.md` 不一致；应由单一权威源生成或测试强制校验核心段落一致。
972. `[缺陷]` `skills/pocket/SKILL.md`（L49）与 `cli_skill.py`（L39）均示例 `pocket note append <ref> --board-dsl ./arch.yaml`，但默认环境与 `pocket.pyz` 均无 `PyYAML`（见 #931），应改为优先示例零依赖 `.json` 并明确标注 YAML 需额外安装 `PyYAML`（或内置轻量 YAML 子集解析器）。
973. `[体验]` `skills/pocket/SKILL.md`（L61）示例 `pocket note comment add <ref> --block blk_04 --quote "..." "Review note..."` 与 `cli_skill.py`（L41）示例 `pocket note comment add <ref> "..." [--block <id>]` 参数顺序不一致，且未提示正文以 `-` 开头时需加 `--`。
974. `[体验]` `skills/pocket/SKILL.md`（L1–89）在 YAML frontmatter 宣称覆盖 `events, and todos`，正文中却只字未提 `pocket event ...`、`pocket todo ...` 命令，同时也遗漏了 `pocket note create`、`list`、`search`、`log`、`diff`、`revert`、`proposal list/merge/discard`、`comment list/resolve` 与 `note link` 的使用说明。
975. `[体验]` `skills/pocket/SKILL.md`（L83–85）的 Zero-CLI HTTP Fallback 章节未说明 `Content-Type: text/html` 无法携带 `title`/`summary`/`width`（须使用 JSON），也未给出 `POST /v1/notes/{ref}/comments` 与 `POST /v1/notes/{ref}/patch` 的最小 JSON 请求体样例和 `GET /v1/assets/{asset_id}`。
976. `[缺陷]` `cli_skill.py` `install_skill()`（L93）返回的 `bytes=len(text)` 是 Unicode 字符数而非 UTF-8 字节数（`len(text.encode("utf-8"))`），对含中文/`·`/`—` 的 `SKILL.md` 统计不准确。
977. `[体验]` `cli_skill.py` `install_skill()`（L79–93）每次运行都会静默覆盖既有 `SKILL.md`，缺少 `--dry-run`/变更检测（未变化时提示 unchanged）、缺少 `--all` 一次性安装到所有已存在的 Agent 目录，也缺少 `--project` 安装到当前仓库的 `.agents/skills/pocket/SKILL.md`。
978. `[缺陷]` `cli_skill.py` `install_skill()`（L82–93）当用户传入 `--path /custom/SKILL.md` 时忽略了 `target`，却仍在返回 JSON 中输出默认 `target="agents"`（应为 `target="custom"` 或 `None`）。
979. `[体验]` `cli_skill.py` `load_skill_text()`（L67–76）用 `parents[3]` 猜测仓库路径并静默回落到过期的 `BUNDLED_SKILL_FALLBACK`，调用方运行 `pocket skill print --json` 时无从得知当前加载的是 `bundled`、`repo` 还是 `fallback` 源。
980. `[体验]` `skills/pocket/SKILL.md`（L51–56）的 `pull`/`push` 工作流未提醒 Agent 保留 `<!-- blk:... -->` 锚点、勿手工破坏 `.pocket-note.json`，也未说明遇到 `409 COMMIT_CONFLICT` 时的标准恢复步骤（重新 `pull` 或改用 `patch`）。

### 10.9 后端单元测试与 PostgreSQL 集成测试覆盖缺口（981–990）
981. `[缺陷]` `cloud/tests/test_notes_unit.py`（L94）残留死三元表达式 `block_id="blk_missing" if False else "p2"`；且 L141 刻意传入错误键名 `dict(from_="cal", to="cloud")` 并断言 `len(arrows) == 2`，把 #846 静默丢边缺陷固化为了“预期行为”。
982. `[缺陷]` `cloud/tests/test_notes_unit.py` 对零依赖链路零覆盖：没有测试 `cli_http.py` 的 `_StdlibAsyncClient`/`_urllib_send`/`format_notes_output`，没有测试 `scripts/build-pocket-cli.py` 构建并运行 `pocket.pyz`，也没有测试 `cli_notes.py` 与 `cli_notes_collab.py` 的绝大多数子命令（`create`/`list`/`search`/`read`/`patch`/`pull`/`push`/`log`/`diff`/`revert`/`proposal *`/`comment *`/`link`）。
983. `[缺陷]` `cloud/tests/test_notes_unit.py` 对 `cli_notes_sync.py` 仅测了单个 `heading + html_canvas` 往返，未覆盖 `callout`、`entry_stamp`、`quote`、`list`、`code`、`math`、`table`、`media`、`pocket_ref`、`whiteboard`、`diagram` 的拉推往返、未测 `update_pull_meta()`，也未测 `_safe_asset_path()` 的目录/文件符号链接穿越防护。
984. `[缺陷]` `cloud/tests/test_notes_unit.py` 缺少关键负面与边界测试：`markdown_to_blocks` 的未闭合围栏/公式、H4–H6、重复块 ID、超 512KB 画板；`compile_whiteboard_dsl` 的环图、重复节点 ID、非连通环组件、`TD` 布局；`mcp_server.py` 的异常 `params`、未知工具、`RpcError`/`CliError` 错误包装与 `run_stdio_mcp()` 完整 stdio 循环。
985. `[缺陷]` `cloud/tests/test_notes_pg.py` 仅有 3 个测试函数（211 行），完全未测试 `note.list`（含 `q`/`kind`/`tag`/`collection`/`limit`）、`note.patch`（含 `409 COMMIT_CONFLICT`）、`note.delete`、`note.diff`、`note.revert` 成功路径、`note.link`/`note.links`、`proposal.list`/`proposal.discard`/选择性 `block_ids` 合并、`asset.transcribe` 及 `attach_delivery_note`。
986. `[安全]` `cloud/tests/test_notes_pg.py` 所有测试均使用匿名 `X-Pocket-Namespace`，零覆盖受限 Bearer Token 鉴权与 `note_acl`（`all`/`collection`/`tag`/`note` 四种范围与 `read`/`append`/`propose`/`write` 四级权限、以及 `list_notes` / `context.today` / `list_comments` 的 ACL 过滤）——这也是 #821 与 #829 等权限漏洞未被发现的直接原因。
987. `[安全]` `cloud/tests/test_notes_pg.py` 缺少跨命名空间隔离测试，从未验证命名空间 A 无法读取、补丁、回滚、评论、合并提案或通过 `/v1/assets/{asset_id}` 下载命名空间 B 的任何 Notes 数据。
988. `[缺陷]` `cloud/tests/test_notes_pg.py` 对 `notes_http.py` 缺少端到端用例覆盖：`GET /v1/notes?q=...`、`GET /v1/notes/{ref}/comments`、`POST /v1/notes/{ref}/patch`、`POST /v1/notes/{ref}/proposals`、`Content-Type: text/html` 追加、`Accept: application/json, text/plain, */*` 内容协商、`400 INVALID_ENCODING`、`404 ENDPOINT_NOT_FOUND` 及 `X-Request-Id` 幂等重放与 `409 REQUEST_ID_CONFLICT`。
989. `[缺陷]` `cloud/tests/test_notes_pg.py` 缺少并发竞争测试：未测试并发向 `today` 追加触发 `ensure_daily_record` 唯一约束竞争、并发 `note.patch` 同 `base_commit_id` 触发 `409 COMMIT_CONFLICT`，以及并发 `proposal.merge` 仅允许一次成功。
990. `[缺陷]` `cloud/tests/test_notes_unit.py` 与 `test_notes_pg.py` 未测试 Notes 变更写入 `sync_log` 后的 `sync.bootstrap` 快照与 WebSocket `SYNC_PUSH` 实时推送闭环。

### 10.10 前端核心测试、脚本门禁与 CI 闭环（991–1000）
991. `[缺陷]` `apps/notes/test/notes-core.test.js` 仅有 5 个测试块（181 行），未覆盖 UI 渲染模块（`apps/notes/src/ui/*`）、`cloud-client.js` RPC/WS 通信与断线重连、`whiteboard.js` 移动节点后箭头联动更新与删除，以及 `canvas-html.js` 在 5 套主题与 `isolated_theme=true` 下的 CSS 注入与高度 `postMessage` 边界。
992. `[安全]` `apps/notes/test/notes-core.test.js`（L125–148）的 XSS 回归测试仅测了 Mermaid `<svg onload>` 和基础内联 Markdown，遗漏了对 `[x](javascript:alert(1))` / `data:text/html` 链接协议注入、`renderLatexHtml` 的 HTML 注入、`buildSandboxedSrcdoc` 中 `blk_id` / HTML 闭合 `</script>` 逃逸以及 `whiteboard.js` SVG 节点标签 XSS 的测试。
993. `[体验]` `apps/notes/test/notes-core.test.js`（L105–116）已引入 `fast-check` 于仓库 `devDependencies`（`package.json:24`），但 Notes 测试未编写任何属性测试（property-based test）验证 `exportNoteMarkdown`、`parseQuickInput`、`diffBlockLists` 在随机 Unicode/特殊字符下的不变量。
994. `[缺陷]` `scripts/check-apps.js` `checkDesignStandard()`（L68–90）仅扫描 `apps/calendar/src/ui` 的 `FORBIDDEN_EN_LABELS` 与 Calendar 的 `.toast` 样式，对 `apps/notes/src/` 零设计规范门禁（未校验禁止紫/靛蓝配色、Notes 中文文案规范或主题变量完整性）。
995. `[缺陷]` `scripts/verify.sh`（L91–158）Gate 4 黑盒 E2E 仅检查 `apps/calendar/dist/index.html` 与 Calendar 评测脚本，完全没有针对 `apps/notes/dist/index.html`、Notes REST/MCP/CLI 端到端链路以及 `scripts/build-pocket-cli.py` 产出 `pocket.pyz` 的验证门禁。
996. `[体验]` `package.json`（L10–19）的 `npm test` 仅执行 Node 测试而不含 `pytest cloud/tests/test_notes_unit.py`，且缺少构建并冒烟测试 `pocket.pyz` 的标准脚本入口（如 `npm run build:cli`）。
997. `[缺陷]` `apps/notes/test/notes-core.test.js`（L56–70）断言 `movedA.x === 76`（源自前端 `math-diagram.js:171` 的 `x=36, nw=176, nh=58` 线性布局），与后端 `notes_dsl.py:17-20, 108`（`x=48, nw=190, nh=64` 拓扑分层布局 + 硬编码浅色 hex）严重分叉；缺乏前后端跨语言契约一致性测试（覆盖 Whiteboard DSL、Block Diff、Anchored Markdown 导出格式）。
998. `[缺陷]` `apps/notes/test/notes-core.test.js`（L150–161）测试 `groupFlatComments` 仅覆盖 2 层评论，未测试多层嵌套回复（回复指向子评论）、乱序时间戳以及父评论缺失时的孤儿回复处理。
999. `[缺陷]` `apps/notes/test/notes-core.test.js`（L166–180）仅验证了 `NotesStore` 向 `offlineQueue` 入队，未测试离线队列回放（flush）、幂等去重、409 冲突恢复及刷新页面后的本地持久化反序列化。
1000. `[体验]` 仓库测试套件缺少“文档-代码契约一致性门禁”，未自动校验 `skills/pocket/SKILL.md`、`cli_skill.py:BUNDLED_SKILL_FALLBACK`、`notes_dsl.py:AGENT_GUIDE_MARKDOWN`、`mcp_server.py:TOOL_SPECS` 与 `cli_notes.py` 之间的命令名、参数、工具清单与端点一致性，导致文档漂移反复出现。
