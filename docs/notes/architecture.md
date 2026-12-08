# Pocket Notes 系统架构、AI 友好协议与实施路线

状态：**已定稿 · 2026-12-06**

本文档定义 **Pocket Notes** 的后端数据模型、Git 风格版本引擎、与 Pocket Calendar 的双向联动、**Agent 友好双层接口（轻量 CLI + 官方 Skill + 零 CLI 兜底 HTTP 层）**，以及分阶段实施计划。产品体验规格见 [Pocket Notes 设计规格](design.md)。

---

## 1. 总体系统架构

Pocket Notes 与 Pocket Calendar 保持 **双独立客户端应用（Web + Android APK）**，共用同一个 `pocket-cloud`（FastAPI + PostgreSQL）服务进程、身份配对体系、多 `namespace` 隔离与 `/v1/link` 实时同步通道：

```text
           ┌───────────────────────────────────────────────────┐
           │              External / Personal Agents           │
           │   1) pocket CLI + Skill (主力：内置域名/namespace) │
           │   2) Agent-Friendly HTTP (兜底：curl/fetch 零依赖) │
           │   3) MCP Server (薄封装 RPC，按需接入 IDE/桌面端)  │
           └──────────────▲───────────────────────┬────────────┘
         Webhook Delivery │                       │ /v1/rpc/*  &  /v1/notes/*
      (@agent 定时/批注)   │                       ▼
┌─────────────────────────┴───────────────────────┴─────────────────────────┐
│                    Pocket Cloud (cloud/ · FastAPI + PG)                   │
│  Identity / Namespace / Sync WS / Scheduler / Notes Git Engine / Assets   │
└──────────────────▲──────────────────────────────────────▲─────────────────┘
                   │ Deep Link & 统一 entity_links        │
       ┌───────────┴───────────┐              ┌───────────┴───────────┐
       │    Pocket Calendar    │◀────────────▶│     Pocket Notes      │
       │ 今日日程 / 月历 / Todo │              │ Record / Docs / 画板   │
       │  calendar-v* (Web/APK)│              │   notes-v* (Web/APK)  │
       └───────────────────────┘              └───────────────────────┘
```

---

## 2. PostgreSQL 数据模型（全量 `namespace` 隔离）

在现有 `cloud/migrations/` 基础上新增迁移，所有业务表遵循 `0006_namespaces.sql` 约定以 `namespace` 作为隔离键与复合主键前导列：

| 表名 | 核心字段 | 职责 |
| --- | --- | --- |
| `notes` | `(namespace, note_id)`, `kind` (`record` \| `doc`), `slug`, `title`, `anchor_date` (`DATE NULL`, Record 唯一锚定), `collection`, `tags TEXT[]`, `summary`, `head_commit_id`, `write_policy` (`direct` \| `review` \| `locked`), `pinned`, `revision`, `deleted_at`, `updated_at` | 文档元信息、Record 日期锚定、写保护策略与当前 HEAD 指针 |
| `note_blobs` | `(namespace, blob_hash)`, `kind` (`html` \| `whiteboard` \| `diagram` \| `block_payload`), `content TEXT`, `byte_size`, `created_at` | SHA-256 内容寻址大块存储，去重 HTML 画板与白板 JSON，让高频 Commit 极省空间 |
| `note_commits` | `(namespace, commit_id)`, `note_id`, `parent_commit_id`, `author` (`me` \| `@agent-id`), `source` (`local` \| `web` \| `agent`), `message`, `milestone_tag`, `blocks_tree JSONB`, `created_at` | Git 风格不可变 Commit 链；`blocks_tree` 保存有序块数组与大块 `blob_hash` 引用 |
| `note_proposals` | `(namespace, proposal_id)`, `note_id`, `base_commit_id`, `author`, `message`, `ops JSONB`, `preview_tree JSONB`, `status` (`open` \| `merged` \| `discarded` \| `superseded`), `comment_id NULL`, `created_at`, `resolved_at` | Agent 对 `review` / `locked` 文档或批注响应提交的待审阅分支（轻量 PR） |
| `note_comments` | `(namespace, comment_id)`, `note_id`, `parent_comment_id NULL`, `anchor_kind` (`doc` \| `block` \| `range`), `block_id NULL`, `commit_id`, `quote_exact`, `quote_prefix`, `quote_suffix`, `author`, `body`, `mentions TEXT[]`, `delivery_id NULL`, `proposal_id NULL`, `status` (`open` \| `resolved`), `created_at`, `updated_at` | 页边批注、多轮讨论串、`@agent` 投递与 Proposal 挂接、跨版本锚点快照 |
| `note_acl` | `(namespace, acl_id)`, `agent_id`, `scope_kind` (`all` \| `collection` \| `tag` \| `note`), `scope_value`, `permission` (`read` \| `append` \| `propose` \| `write`), `created_at` | 细粒度 Agent 文档权限（保留原有按篇授权，并扩展合集/标签粒度） |
| `note_assets` | `(namespace, asset_id)`, `kind` (`image` \| `audio` \| `file`), `mime_type`, `sha256`, `byte_size`, `storage_path`, `transcript TEXT NULL`, `transcript_status`, `created_at` | 私有云本地持久化卷中的图片与语音附件，及语音异步转写状态 |
| `entity_links` | `(namespace, src_kind, src_id, dst_kind, dst_id, relation)`, `created_at` | 跨应用统一双向关联：`note ↔ event`、`note ↔ todo`、`note ↔ delivery`、`note ↔ note` |

### 全文搜索索引
- 为 `notes` 维护派生搜索文本列 `search_text`（索引 `title` + `tags` + 正文纯文本 + 所有画板的 `summary` + 语音转写 `transcript`），保证搜索命中画板与语音内容，同时完全跳过 HTML 源码标签噪音。

---

## 3. Block Schema 与 Git Commit 引擎

### 3.1 统一 Block 结构
每篇文档的 `blocks_tree` 是有序 JSON 数组，每个块具备稳定短 ID（如 `blk_01a4`）：

```json
{
  "id": "blk_08f2",
  "kind": "html_canvas",
  "width": "wide",
  "caption": "Fig. 1 · 12 月首周效率与日程分布",
  "summary": "本周会议占比 34%，深度工作集中在上午 09:30–12:00。",
  "props": {
    "title": "周报数据看板",
    "isolated_theme": false,
    "blob_hash": "sha256:9f86d0..."
  }
}
```

- 文本类块（`heading` / `paragraph` / `quote` / `callout` / `list` / `code` / `math` / `table`）直接内联轻量 `text` / `props`；
- 大载荷块（`html_canvas`、`whiteboard`、大型 `diagram`）正文存入 `note_blobs` 按 SHA-256 去重引用，`blocks_tree` 仅保存元信息、`summary` 与 `blob_hash`。

### 3.2 Git 风格提交、Diff 与冲突规则
1. **原子提交**：所有写入（人类自动聚合并提交、Agent Append/Patch/Push、Proposal Merge）均生成新的 `note_commits` 节点并原子推进 `notes.head_commit_id`，同步写入 `sync_log` 推送 `/v1/link`。
2. **乐观锁与并发保护**：修改/Patch 可传 `base_commit_id`。若与当前 `head_commit_id` 不一致：
   - 仅末尾追加（`append`）且无冲突时可自动 rebase 到最新 HEAD；
   - 触及已修改块时返回 `409 COMMIT_CONFLICT`（附最新 `head_commit_id` 与变更块清单），不静默覆盖；
   - 移动端离线草稿重连遇到冲突时，自动保留为本地待合并分支并展示 Block 级可视 Diff。
3. **Block 级 Diff**：按 `block_id` 对齐两棵 `blocks_tree`，输出 `added / removed / moved / modified`（文本块附词级 diff，画板块附旧/新 `blob_hash` 供前端并排渲染对比）。
4. **回滚（Revert / Restore）**：回滚到历史 `commit_id` 不重写历史，而是生成一条新的 `Revert to <short_hash>` Commit，保证历史永远可审计、可再次撤销。

---

## 4. 与 Pocket Calendar 深度打通

1. **日程 / Todo ↔ 笔记双向链接**
   - `entity_links` 统一记录 `note ↔ event` 与 `note ↔ todo`；
   - Calendar 详情展开区直接展示挂靠笔记标题，点击通过 Deep Link（Android：`pocket-notes://doc/{note_id}`；Web：同域 `/notes/doc/{note_id}`）直达阅读；
   - Notes 的 `pocket_ref` 块实时读取并反映 Calendar 侧的时间、完成态与 `@agent` 执行状态；笔记内待办块支持一键调用 `todo.set` 派生为 `@me` 手机响铃或 `@agent` 定时任务并自动建立关联。
2. **`@agent` 定时交付直落 Note（扩展现有 Callback）**
   - 扩展现有 `POST /v1/deliveries/{delivery_id}/result` 请求体，除 `result_summary` 外新增可选：
     - `note_id`：直接挂接 Agent 已创建好的 Note；
     - `create_note`：内联传入 `{ target: "today" | "doc", title, markdown | html, width, summary }`，服务端在回调事务内自动落盘为当日 Record 追加块或独立报告文档，并将生成的 `note_id` 写回 `deliveries.result_payload` 与 `entity_links`。
   - Calendar Todo 底下即可直接点击查看排版精美的 HTML 日报/周报。
3. **Comment `@agent` 投递复用 Scheduler**
   - 在文档页边批注中提及 `@agent` 时，直接创建一条关联 `comment_id` 的 `delivery` 记录并复用现有重试/一次性回调密钥机制；Agent 回调可同时写入评论回复与挂接 `proposal_id`。

---

## 5. Agent 友好双层接口设计（CLI + Skill 为主力，HTTP 为零依赖兜底）

为了让不同运行环境的 Agent（本地 Coding Agent、远端自动化脚本、无 Shell 的云端工作流）都能极其丝滑地操作 Pocket Notes，我们统一采用 **「同一套业务内核 → 三种访问形态」**，且全部遵循 **语义寻址 + 分级渐进读取 + 自愈错误提示**。

### 5.1 共同核心原则（让 Agent 省 Token、少出错、会自愈）

1. **语义文档引用（`{ref}`）**
   - 所有接口/命令的文档定位符统一支持：`today`、`yesterday`、`YYYY-MM-DD`（自动定位或懒创建当日 Record）、短 `note_id`（如 `doc_7f3a`）或 `slug`（如 `work/q4-review`）。
2. **分级渐进读取（防止 HTML/白板撑爆上下文）**
   - `view=outline`：极简目录骨架（元信息、`head_commit`、标题层级、每块 `id + kind + 前 60 字/summary`）；
   - `view=read`（**Agent 默认视图**）：带 `[blk_xx]` 锚点的干净 Markdown；`html_canvas` 与 `whiteboard` 自动折叠为单行占位（含 `block_id + title + summary`），绝不倾倒大段源码；
   - `view=raw&block=blk_08`：仅当需要修改特定画板或白板时，精准按块拉取完整 HTML/JSON 源码。
3. **三档写入原语**
   - **追加（Append）**：往 `today` 或任意文档末尾追加 Markdown / HTML 画板 / 白板；
   - **精准块级 Patch**：按 `block_id` 或 `--section "<标题>"` 原子批量执行 `insert_after / replace / delete`，支持 `base_commit_id` 乐观锁；
   - **提议（Propose）**：写入 `review` / `locked` 文档时自动或显式创建 Proposal 待人审阅。
4. **结构化自愈错误（Error + Hint）**
   - 所有 4xx/409 错误统一返回机器可读 `code` + 人类可读 `message` + **下一步操作提示 `hint`**：
     ```json
     {
       "error": {
         "code": "DOC_LOCKED",
         "message": "Document write_policy is 'review'; direct commits are disabled.",
         "hint": "Retry with --propose or POST /v1/notes/{ref}/proposals to submit a reviewable proposal."
       }
     }
     ```

---

### 5.2 兜底下限：Agent-Friendly HTTP 便捷层（零 CLI 也能优雅使用）

保留现有 `POST /v1/rpc/{method}` 作为全量标准 RPC（新增 `note.*`, `comment.*`, `proposal.*`, `asset.*`, `context.today`），**同时暴露一组极简 REST/Markdown-friendly HTTP 端点**作为无需安装 CLI 时的兜底能力（与 RPC 共用同一鉴权、Namespace 隔离、ACL 与业务服务）：

| 端点 | 内容协商 / 请求体 | 作用 |
| --- | --- | --- |
| `GET /v1/agent/guide` | 返回 `text/markdown` | **零猜测自描述指南**：返回极简端点清单、认证头说明、HTML 纸墨 CSS 变量速查表与操作准则；任意裸 HTTP Agent 调一次即可上手 |
| `GET /v1/agent/context/today` | 返回 `application/json` 或 `text/markdown` | 一次拉齐今日日程 + 待办/周期任务 + 今日 Record 大纲 + 未解决 `@agent` 批注 |
| `GET /v1/notes` | Query: `q`, `kind`, `tag`, `collection`, `from`, `to` | 搜索与列表（返回 `note_id`, `slug`, `title`, `summary`, `head_commit`） |
| `GET /v1/notes/{ref}` | Query: `view=outline\|read\|raw`, `block=...`<br>Header: `Accept: text/markdown` 或 `application/json` | 渐进式读文档；带 `Accept: text/markdown` 直接返回干净 Markdown 文本，免去 Agent 解析嵌套 JSON |
| `POST /v1/notes/{ref}/append` | 支持 `Content-Type: text/markdown`、`text/html` 直接传正文，或 `application/json` 传 `{ markdown \| html \| whiteboard_dsl, title, width, summary, message }` | 单个 `curl -X POST` 即可往 `today` 追加记录或投递精美 HTML 简报 |
| `POST /v1/notes/{ref}/patch` | JSON 原子操作数组 + 可选 `base_commit_id` + `message` | 局部增删改块，生成一次 Git Commit |
| `POST /v1/notes/{ref}/proposals` | 同 `patch`（或含 `comment_id`） | 提交待人审阅的 Proposal（适用于 `review/locked` 文档或响应批注） |
| `GET /v1/notes/{ref}/comments` | Query: `status=open\|all`, `mention=@agent` | 查看文档或指派给自己的未解决批注 |
| `POST /v1/notes/{ref}/comments` | JSON: `{ anchor_kind, block_id, quote, body, mentions }` | 发表审稿批注或评论 |
| `POST /v1/comments/{id}/reply` | JSON: `{ body, proposal? }` | 回复批注，并可顺带挂载 Proposal 卡片 |

**统一请求头约定**：
- `X-Pocket-Namespace: <namespace>`（必选或默认 `default`）
- `Authorization: Bearer <pck_token>`（可选；带受限 Agent Token 时严格执行 Scope 与 `note_acl`）
- `X-Pocket-Author: @work-agent`（可选，记录进 Git Commit / Comment 作者）
- `X-Pocket-Message: <commit message>`（配合 `text/markdown` / `text/html` 直写时传提交说明）
- `X-Request-Id: <uuid>`（可选幂等键；传入时严格幂等去重）

---

### 5.3 主力体验：轻量独立 `pocket` CLI + 内置域名 + 官方 Skill

将客户端 CLI 从后端服务解耦为极轻量独立包（零服务端依赖，冷启动毫秒级）：

1. **构建期内置服务域名 + 一行 `namespace` 连接**
   - 发布打包时通过构建变量 `POCKET_DEFAULT_URL` 将个人私有云域名写死进 CLI 默认目标（仍可用 `--url` 或 `POCKET_URL` 覆写）。
   - 持久化连接配置至 `~/.config/pocket/config.json`（支持多 Profile）：
     ```sh
     pocket connect <namespace>                         # 直接用内置域名连通
     pocket connect <namespace> --token pck_... --author @work-agent
     pocket use <namespace>                             # 快速切换 profile
     pocket whoami                                      # 查看当前域名、namespace、身份与权限
     ```
2. **面向 Agent 优化的高频命令面**
   ```sh
   # 全上下文与搜索
   pocket context today --json
   pocket note search "缓存方案" --json

   # 渐进读取
   pocket note read today --view outline
   pocket note read doc_7f3a                          # 默认 read 视图（折叠大画板）
   pocket note read doc_7f3a --view raw --block blk_08

   # 追加与 HTML/白板投递
   pocket note append today "完成压测，P99 降至 32ms" -m "记录压测结果"
   pocket note append today --html ./brief.html --title "今日简报" --width wide \
     --summary "含 3 条动态与 2 项行动项" -m "投递每日简报"
   pocket note append doc_7f3a --board-dsl ./arch.yaml --title "系统拓扑" -m "新增架构白板"

   # Coding Agent 杀手级工作流：本地带锚点 pull / push
   pocket note pull doc_7f3a -o ./draft/              # 生成 index.md + canvases/*.html + boards/*.json
   pocket note push ./draft/ -m "重写第 2 节并更新对比看板" --propose

   # 批注与审稿
   pocket note comment list --mention @work-agent --unresolved --json
   pocket note comment add doc_7f3a --block blk_04 --quote "32ms" "建议补 QPS 与机器规格"
   pocket note comment reply cmt_19 "已补齐对比看板，请审阅" --propose ./patch.json

   # 版本历史与 Calendar 联动
   pocket note log doc_7f3a
   pocket note diff doc_7f3a <commit_a> <commit_b>
   pocket note create --title "评审纪要" --link-event evt_9a2c --from-file ./note.md -m "建会议纪要"
   ```
   - 所有命令支持 `--json`、`--dry-run` 与幂等 `--request-id`。
   - **白板语义 DSL**：支持 Agent 写简明 YAML/JSON 框图（节点、分组、有向边、`direction: LR|TD`），CLI/后端自动计算无重叠坐标并转成 Pocket 纸墨配色的标准 Excalidraw JSON，人类打开直接无缝二次手调。
   - **HTML 画板校验**：推送 HTML 时自动校验结构完整性，缺少 `--summary` 给出明确提示。

3. **随 CLI 分发的官方 Agent Skill（`SKILL.md`）**
   - 仓库内置标准 Skill 文件并通过 CLI 随包携带：
     ```sh
     pocket skill print
     pocket skill install --target codex   # 支持 claude / codex / cursor / agents
     ```
   - Skill 重点包含：
     1. 决策树（何时追加 `today` Record vs 创建/修改 Docs vs 留审稿 Comment）；
     2. 省 Token 读写铁律（先 `outline`，再 `read`，改画板才拉 `raw`，改长文优先 `patch` 或 `pull/push`）；
     3. 安全与礼仪（必填 `-m` 提交说明、遇 `DOC_LOCKED` 自动改 `--propose`、不覆盖人类核心文档）；
     4. **Pocket 纸墨 HTML 画板速查表**（可直接复用的 CSS 变量与极简版式规范，禁紫蓝）；
     5. 无 CLI 环境下的 HTTP 兜底指引（`GET /v1/agent/guide` + `curl` 范例）。

4. **可选 MCP Server 与数据主权导出**
   - 在 RPC 之上可薄封一层 MCP Server（复用同一套 Tool 语义），便于桌面 IDE/客户端零配置接入；
   - 支持单篇/全库导出标准 Markdown + 独立 HTML + SVG，以及一键导出标准 Git 仓库备份（还原完整 `note_commits` 历史）。

---

## 6. 权限与安全模型

- **Token Scope 扩展**：在 `cloud/src/pocket_cloud/tokens.py` 现有 `event.* / todo.*` 基础上新增：`note.read`、`note.write`、`note.propose`、`note.comment`、`asset.write`。
- **双层访问控制**：Token 决定“能力边界（能不能写/提议/评论）”，`note_acl` 决定“可见范围（全部 / 指定合集 / 指定标签 / 指定单篇）”，默认最小权限。
- **HTML 画板防注入**：前端始终通过 `<iframe sandbox="allow-scripts">`（禁止 `allow-same-origin`、`allow-top-navigation`、`allow-forms` 外泄）+ 严格 CSP 渲染，杜绝脚本窃取主站 Token 或操作父窗口。
- **无公开分享**：所有接口均需有效 `namespace`（及按需 Bearer Token），不存在匿名公开 URL。

### 6.1 线上 Web 挂载（`/notes/`）

- `cloud/Dockerfile` 使用多阶段构建：先在 Node 22 阶段执行 `npm --workspace @pocket/notes run build`，再把 `apps/notes/dist` 拷入镜像的 `/app/cloud/web/notes`（仅打包 Notes，不含 Calendar）。
- `pocket-cloud` 启动时通过 `cloud/src/pocket_cloud/notes_web.py` 将该目录挂载到 `/notes/`（`/notes` 308 跳转至 `/notes/`）；`index.html` 返回 `Cache-Control: no-cache`，带 hash 的 `/notes/assets/*` 返回长缓存 `immutable`。
- 默认读取 `POCKET_NOTES_WEB_DIR`；未设置或留空时使用默认路径 `cloud/web/notes`，设为 `off` 可显式关闭挂载。目录不存在（如未构建的本地源码运行）时自动跳过挂载，不影响 API。
- 经 Caddy 同源访问 `https://<host>/notes/` 时，打开顶栏云端连接弹窗会自动预填当前 `window.location.origin`，填写 `namespace`（及可选 Token）即可直连同源 `/v1/rpc/*` 与 `wss://<host>/v1/link`。

---

## 7. 分阶段实施路线（Phased Roadmap）

### Phase 1：Cloud 底座 + Git 版本引擎 + CLI / HTTP / Skill + Calendar 联动
- [ ] 数据库迁移（`notes`, `note_blobs`, `note_commits`, `note_proposals`, `note_comments`, `note_acl`, `note_assets`, `entity_links`）与全文搜索索引；
- [ ] 实现核心服务层：语义 `{ref}` 解析、Block 树存储与内容寻址 Blob、Git Commit/Diff/Revert、Proposal 合并、Comment 锚点与 `@agent` 投递；
- [ ] 落地 `POST /v1/rpc/note.*`、扩展 `deliveries/{id}/result` 直落 Note，以及 **Agent-Friendly HTTP 便捷层**（`/v1/agent/guide`, `/v1/agent/context/today`, `/v1/notes/{ref}/*`）；
- [ ] 交付轻量独立 `pocket` CLI（构建期注入默认域名、`connect <namespace>`、渐进读取、`append/patch/pull/push`、白板 DSL、内置 `pocket skill`）；
- [ ] 全量 PostgreSQL 集成测试、权限/ACL 安全测试与幂等并发冲突测试。

### Phase 2：Web 端 MVP（极简论文阅读 + Typora 实时渲染 + HTML 画板 + Comment + History）
- [ ] 搭建 `apps/notes/` 模块化前端，接入 `packages/design-system` 并扩展多色阅读 Theme 与排版 Preset Token；
- [ ] 落地两空间界面（Record 碎记流/日文档合一 + Docs 轻量文库 + 全局 `Cmd+K`）与 Calendar 今日脉络/Deep Link 联动；
- [ ] 落地 Typora 式实时渲染（WYSIWYM）编辑器、KaTeX 公式、Mermaid 纸墨主题与图片粘贴上传；
- [ ] 落地 **HTML 交互画板**（安全沙箱、主题变量穿透、自动高度、四档破栏与全屏画廊）；
- [ ] 落地 **页边 Comment 批注系统**（划词/块级锚点、Thread、`@agent` 唤起与一键「采纳并解决」）及 **Git History / Block 可视 Diff / Proposal 审阅视图**。

### Phase 3：自由白板 + 语音/离线草稿 + 多模板 PDF 导出 + Android 端发布
- [ ] 接入按需懒加载深度定制版 **Excalidraw 自由白板**（Pocket 纸墨色板 + JSON 读写 + Diff 新旧对比）；
- [ ] 落地桌面与移动端 **语音速记**（原音 + 异步转写块）及全量 **IndexedDB 离线优先 / 草稿恢复 / Git 冲突合并**；
- [ ] 落地 **多模板 PDF 出版级导出**（Paper / Editorial / Clean / Artboard 模板 + 分页预览）；
- [ ] 封装 Android Capacitor 包（单手速记条、画板竖屏手势优化、与 Pocket Calendar 双向 Deep Link 互跳），通过 `notes-v*` 流水线发布至 GitHub Releases。
