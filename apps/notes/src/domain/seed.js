import { compileBoardDsl } from './math-diagram.js';

const REC_TODAY = 'rec_today';
const DOC_PAPER_01 = 'doc_paper_01';
const WORK_AGENT = '@work-agent';

function localTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function buildBriefHtml(today) {
  return `<!doctype html>
<html><head><meta charset="utf-8"><style>
  body { margin: 0; padding: 18px 20px; background: var(--card); color: var(--ink); font-family: var(--sans); }
  .head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 6px; border-bottom: 1px solid var(--rule); padding-bottom: 10px; margin-bottom: 14px; }
  .kicker { font: 500 11px var(--mono); color: var(--vermilion); letter-spacing: 0.04em; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
  .kpi { border: 1px solid var(--border); border-radius: 7px; padding: 12px; background: var(--paper); }
  .val { font: 300 26px var(--mono); font-variant-numeric: tabular-nums; margin: 4px 0; }
  .lbl { font-size: 12px; color: var(--ink-2); }
  .bar { height: 4px; background: var(--subtle); border-radius: 2px; margin-top: 8px; }
  .fill { height: 100%; background: var(--pine); border-radius: 2px; }
</style></head><body>
  <div class="head"><strong>今日专注与交付简报 · @work-agent</strong><span class="kicker">${today} · LIVE CANVAS</span></div>
  <div class="grid">
    <div class="kpi"><div class="lbl">深度工作</div><div class="val">4.5h</div><div class="bar"><div class="fill" style="width:75%"></div></div></div>
    <div class="kpi"><div class="lbl">日程完成</div><div class="val">3 / 3</div><div class="bar"><div class="fill" style="width:100%"></div></div></div>
    <div class="kpi"><div class="lbl">P99 同步延迟</div><div class="val">32ms</div><div class="bar"><div class="fill" style="width:88%;background:var(--vermilion)"></div></div></div>
  </div>
</body></html>`;
}

const DEMO_BOARD_JSON = JSON.stringify(
  compileBoardDsl({
    title: 'Pocket 双端与 Agent 协作拓扑',
    direction: 'LR',
    nodes: [
      { id: 'cal', label: 'Pocket Calendar', tone: 'default' },
      { id: 'cloud', label: 'Pocket Cloud (Git)', tone: 'accent' },
      { id: 'notes', label: 'Pocket Notes', tone: 'ok' },
      { id: 'agent', label: 'CLI / HTTP Agent', tone: 'muted' }
    ],
    edges: [
      { from: 'cal', to: 'cloud', label: 'events/todos' },
      { from: 'cloud', to: 'notes', label: 'WS + links' },
      { from: 'agent', to: 'cloud', label: 'append/propose' }
    ]
  })
);

function buildRecordBlocks(today) {
  return [
    {
      id: 'blk_r1',
      kind: 'entry_stamp',
      width: 'body',
      text: '早会确认 Pocket Notes 采用论文阅读与双画板路线，保持暖纸墨审美。 #pocket',
      props: { time: '09:20', author: 'me' }
    },
    {
      id: 'blk_r2',
      kind: 'pocket_ref',
      width: 'body',
      text: '10:30 – 11:30 · Pocket Notes 架构评审',
      props: {
        entity_kind: 'event',
        entity_id: 'evt_review',
        status: 'EXECUTED',
        meta: '已关联本页纪要 · 强提醒'
      }
    },
    {
      id: 'blk_r3',
      kind: 'entry_stamp',
      width: 'body',
      text: '和 @work-agent 对齐了零 CLI 兜底 HTTP 接口，支持直接追加 Markdown。',
      props: { time: '14:40', author: 'me' }
    },
    {
      id: 'blk_r4',
      kind: 'html_canvas',
      width: 'wide',
      caption: 'Fig. 1 · @work-agent 18:00 定时交付简报',
      summary: '深度工作 4.5h，日程 3/3 完成，同步 P99 延迟 32ms。',
      content: buildBriefHtml(today),
      props: { title: '今日交付简报', isolated_theme: false }
    }
  ];
}

function buildPaperProseBlocks() {
  return [
    {
      id: 'blk_p1',
      kind: 'heading',
      width: 'body',
      text: '阅读测度与破栏排版原理',
      props: { level: 1 }
    },
    {
      id: 'blk_p2',
      kind: 'paragraph',
      width: 'body',
      text:
        '学术论文与独立博客的秘密在于 **文字收紧、视觉破栏**。' +
        '正文锁在 `64ch–68ch`，画板与白板优雅破栏展开。点击段落即地编辑。',
      props: {}
    },
    {
      id: 'blk_p3',
      kind: 'math',
      width: 'body',
      text:
        'T_{read} = \\sum_{i=1}^{n} \\frac{L_i}{v_i} + ' +
        '\\lambda \\cdot \\Delta_{context}',
      caption: 'Eq. 1 · 渐进式分级读取对 Agent 上下文成本的收敛模型',
      props: {}
    }
  ];
}

function buildPaperCanvasBlocks() {
  return [
    {
      id: 'blk_p4',
      kind: 'heading',
      width: 'body',
      text: '人机协作与双画板拓扑',
      props: { level: 1 }
    },
    {
      id: 'blk_p5',
      kind: 'diagram',
      width: 'outset',
      caption: 'Fig. 2 · 基于 Mermaid 纸墨主题的实时矢量渲染',
      summary: 'Record -> Cloud Git Engine -> Docs Library',
      content:
        'graph LR\nRecord[日常 Record] -->|定时提炼| Agent[@work-agent]\n' +
        'Agent -->|Proposal| Cloud[Git 审阅分支]\nCloud -->|采纳| Docs[长期文库]',
      props: { format: 'mermaid', title: '知识沉淀流' }
    },
    {
      id: 'blk_p6',
      kind: 'whiteboard',
      width: 'wide',
      caption: 'Fig. 3 · 交互式纸墨自由白板（拖拽节点 / 添加形状 / 导出 JSON）',
      summary: 'Pocket Calendar、Pocket Cloud、Pocket Notes 与 Agent 拓扑',
      content: DEMO_BOARD_JSON,
      props: { title: '系统协作白板' }
    },
    {
      id: 'blk_p7',
      kind: 'callout',
      width: 'body',
      text: '本文已开启「审阅保护（review）」，Agent 改动以 Proposal 呈现。',
      props: { tone: 'accent' }
    }
  ];
}

function buildPaperBlocks() {
  return [...buildPaperProseBlocks(), ...buildPaperCanvasBlocks()];
}

function buildRecordNote(today) {
  const blocks = buildRecordBlocks(today);
  return {
    note_id: REC_TODAY,
    kind: 'record',
    slug: null,
    title: `${today} 日常记录`,
    anchor_date: today,
    collection: '',
    tags: ['daily', 'work'],
    summary: '当日时间流碎记、关联日程纪要与 Agent 定时简报。',
    write_policy: 'direct',
    pinned: true,
    head_commit_id: 'cmt_r2',
    updated_at: `${today}T18:05:00Z`,
    blocks,
    commits: [
      {
        commit_id: 'cmt_r1',
        parent_commit_id: null,
        author: 'me',
        source: 'local',
        message: '初始化今日 Record',
        created_at: `${today}T09:20:00Z`,
        blocks: []
      },
      {
        commit_id: 'cmt_r2',
        parent_commit_id: 'cmt_r1',
        author: WORK_AGENT,
        source: 'agent',
        message: '投递 18:00 今日交付 HTML 简报',
        created_at: `${today}T18:05:00Z`,
        blocks: structuredClone(blocks)
      }
    ]
  };
}

function buildPaperNote(today) {
  const blocks = buildPaperBlocks();
  return {
    note_id: DOC_PAPER_01,
    kind: 'doc',
    slug: 'architecture/pocket-notes',
    title: 'Pocket Notes：人机共编的纸墨文档与双画板系统',
    anchor_date: null,
    collection: '架构沉淀',
    tags: ['architecture', 'paper', 'ai'],
    summary:
      '融合学术论文测度、Typora 实时渲染、安全沙箱 HTML 画板与 Git 审阅。',
    write_policy: 'review',
    pinned: true,
    head_commit_id: 'cmt_p2',
    updated_at: `${today}T16:20:00Z`,
    blocks,
    commits: [
      {
        commit_id: 'cmt_p1',
        parent_commit_id: null,
        author: 'me',
        source: 'local',
        message: '起草 Pocket Notes 架构初稿',
        created_at: `${today}T11:10:00Z`,
        blocks: blocks.slice(0, 2)
      },
      {
        commit_id: 'cmt_p2',
        parent_commit_id: 'cmt_p1',
        author: 'me',
        source: 'web',
        message: '补充数学公式、Mermaid 纸墨图与自由白板',
        created_at: `${today}T16:20:00Z`,
        blocks: structuredClone(blocks)
      }
    ]
  };
}

function buildDemoCollab(today, paperNote) {
  return {
    proposals: [
      {
        proposal_id: 'prp_demo1',
        note_id: DOC_PAPER_01,
        author: WORK_AGENT,
        message: '补充零 CLI 兜底 HTTP 接口说明段落',
        status: 'open',
        created_at: `${today}T17:30:00Z`,
        preview_blocks: [
          ...structuredClone(paperNote.blocks),
          {
            id: 'blk_p8',
            kind: 'paragraph',
            width: 'body',
            text:
              '在无 Shell 环境中，Agent 可直接调用 `GET /v1/agent/guide` ' +
              '与 `POST /v1/notes/{ref}/append` 完成读写。',
            props: {}
          }
        ]
      }
    ],
    comments: [
      {
        comment_id: 'cmt_demo1',
        note_id: DOC_PAPER_01,
        anchor_kind: 'range',
        block_id: 'blk_p2',
        quote_exact: '文字收紧、视觉破栏',
        author: 'me',
        body: '@work-agent 顺便补充一下无 CLI 环境怎么调用 HTTP 兜底。',
        status: 'open',
        proposal_id: 'prp_demo1',
        replies: [
          {
            comment_id: 'cmt_demo2',
            author: WORK_AGENT,
            body: '已起草补充段落并挂载为 Proposal，可一键「采纳并解决」。',
            created_at: `${today}T17:31:00Z`
          }
        ],
        created_at: `${today}T17:20:00Z`
      }
    ]
  };
}

export function createSeedState() {
  const today = localTodayIso();
  const recordNote = buildRecordNote(today);
  const paperNote = buildPaperNote(today);
  const { proposals, comments } = buildDemoCollab(today, paperNote);
  return {
    today,
    space: 'record',
    activeNoteId: REC_TODAY,
    notes: [recordNote, paperNote],
    calendarEvents: [
      {
        event_id: 'evt_review',
        start_hhmm: '10:30',
        end_hhmm: '11:30',
        title: 'Pocket Notes 架构评审',
        note_id: REC_TODAY
      },
      {
        event_id: 'evt_sync',
        start_hhmm: '15:00',
        end_hhmm: '15:45',
        title: 'CLI & Agent Skill 对齐',
        note_id: DOC_PAPER_01
      }
    ],
    proposals,
    comments
  };
}
