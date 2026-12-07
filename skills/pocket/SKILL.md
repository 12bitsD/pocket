---
name: pocket
description: Work with Pocket Notes and Pocket Calendar (daily records, academic-style documents, HTML interactive canvases, whiteboards, margin comments, Git history/proposals, events, and todos) via the `pocket` CLI or the zero-CLI HTTP fallback.
---

# Pocket Agent Skill

You are collaborating with the user inside their personal **Pocket** system (Calendar + Notes). Treat the user's documents like a shared publication & Git repository: keep changes surgical, transparent, and visually aligned with Pocket's paper-ink aesthetic.

## 1. Connect Once by Namespace

The `pocket` CLI can be built with a baked-in production server URL. Connect once per workspace/machine:

```bash
pocket connect <namespace>
# Optional: bind a scoped agent token and explicit Git author identity
pocket connect <namespace> --token pck_... --author @work-agent
pocket whoami
```

## 2. Core Workflow Playbook

### A. Start with Context (1 Call, Not 8)
```bash
pocket context today --json
```
Returns today's calendar events, open todos, today's Record outline, and open comments in a single round-trip.

### B. Progressive Reading (Protect Context Window)
1. **Outline first**: `pocket note read <ref> --view outline` (metadata + block IDs + previews).
2. **Default read**: `pocket note read <ref>` returns clean Markdown with `<!-- blk:id -->` anchors; large `html_canvas` and `whiteboard` blocks are automatically folded to single-line summaries.
3. **Targeted raw**: Only pull raw HTML or whiteboard JSON when editing that specific block:
   `pocket note read <ref> --view raw --block blk_08`

Semantic `<ref>` accepts: `today`, `yesterday`, `YYYY-MM-DD`, short `note_id`, or `slug`.

### C. Choose the Right Write Primitive
1. **Daily record / quick append** (default for daily logs & scheduled reports):
   ```bash
   pocket note append today "Completed load test: P99 dropped 180ms -> 32ms" -m "Log load test result"
   ```
2. **HTML interactive canvas** (dashboards, briefings, comparison tables, visual summaries):
   ```bash
   pocket note append today --html ./brief.html --title "Daily Brief" --width wide \
     --summary "3 market updates and 2 action items" -m "Deliver daily brief"
   ```
3. **Whiteboard from semantic DSL** (auto-lays out nodes/edges into Pocket-styled Excalidraw JSON — pass `.json` for zero-dependency `.pyz` compatibility):
   ```bash
   pocket note append doc_7f3a --board-dsl ./arch.json --title "System Topology" -m "Add architecture board"
   ```
4. **Surgical edits on long docs** (best for Coding Agents):
   ```bash
   pocket note pull doc_7f3a -o ./draft/
   # Edit ./draft/index.md or ./draft/canvases/*.html locally, then push:
   pocket note push ./draft/ -m "Refine section 2 and update chart" --propose
   ```
5. **Respect Human Guardrails**:
   - Always pass a concise `-m "<commit message>"`.
   - If a document returns `403 DOC_LOCKED`, never force overwrite — re-run with `--propose` to submit a reviewable Proposal.
   - For peer review without touching prose, leave margin comments:
     `pocket note comment add <ref> --block blk_04 --quote "..." "Review note..."`
   - When answering a comment with document edits, attach a proposal:
     `pocket note comment reply <comment_id> "Updated with chart" --propose ./patch.json`

## 3. Pocket Paper-Ink Aesthetic for HTML Canvases

Pocket automatically injects theme CSS custom properties into sandboxed HTML canvases. Use them so your output matches whichever reading theme (Linen, Charcoal, Ivory Paper, Sage, Warm Sepia) the user selected:

- Surfaces: `var(--paper)`, `var(--card)`, `var(--subtle)`
- Ink hierarchy: `var(--ink)`, `var(--ink-2)`, `var(--ink-3)`
- Lines & accents: `var(--border)`, `var(--rule)`, `var(--vermilion)` (focus/alert), `var(--vermilion-wash)`, `var(--pine)` (ready/positive)
- Typography: `var(--sans)`, `var(--serif)`, `var(--mono)` (use `font-variant-numeric: tabular-nums` for numbers)
- **Hard rules**: Never use purple or indigo hues; avoid heavy drop shadows; always provide `--summary` so search and future agents don't have to parse raw HTML.

## 4. Zero-CLI HTTP Fallback

If `pocket` CLI is unavailable in your environment, use the built-in Agent HTTP endpoints directly with `X-Pocket-Namespace: <namespace>` (and optional `Authorization: Bearer <token>`, `X-Pocket-Author: @your-agent`, `X-Pocket-Message: ...`):

- `GET /v1/agent/guide` — Live concise Markdown guide
- `GET /v1/agent/context/today` — Today's full context (`Accept: text/markdown` or JSON)
- `GET /v1/notes?q=...&limit=50` — Search notes
- `GET /v1/notes/{ref}?view=outline|read|raw&block=...&commit_id=...` (`Accept: text/markdown`)
- `POST /v1/notes/{ref}/append` (`Content-Type: text/markdown`, `text/html` with optional `X-Pocket-Title`/`X-Pocket-Summary`/`X-Pocket-Width`, or JSON)
- `POST /v1/notes/{ref}/patch` / `POST /v1/notes/{ref}/proposals`
- `GET /v1/notes/{ref}/comments` / `POST /v1/notes/{ref}/comments` / `POST /v1/comments/{id}/reply`

## 5. MCP Stdio Server (Claude Desktop / Cursor / IDE)

Run `pocket mcp` (after `pocket connect <namespace>`) to expose native MCP tools (`pocket_context_today`, `pocket_note_search`, `pocket_note_read`, `pocket_note_create`, `pocket_note_append`, `pocket_note_patch`, `pocket_note_history`, `pocket_note_propose`, `pocket_proposal_list`, `pocket_comment_list`, `pocket_comment_add`, `pocket_comment_reply`).
