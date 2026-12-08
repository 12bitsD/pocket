import { SLASH_COMMANDS, SLASH_GROUPS } from './command-catalog.js';
import { compileBoardDsl } from './math-diagram.js';

export { SLASH_COMMANDS, SLASH_GROUPS };

const CANVAS_PRESET =
  '<div style="padding:20px;background:var(--card);color:var(--ink);' +
  'font-family:var(--sans)"><h3>交互画板</h3>' +
  '<p style="color:var(--ink-2)">双击或点「源码」编辑 HTML，' +
  '可直接使用 Pocket 纸墨 CSS 变量。</p></div>';

const BOARD_PRESET = Object.freeze({
  title: '架构草图',
  nodes: [
    { id: 'n1', label: '研究问题', tone: 'default' },
    { id: 'n2', label: '方法与验证', tone: 'accent' }
  ],
  edges: [{ from: 'n1', to: 'n2', label: 'refine' }]
});

function headingShortcut(level) {
  return (m) => ({ kind: 'heading', text: m[1], props: { level } });
}

const BLOCK_SHORTCUTS = Object.freeze([
  [/^###\s+(.*)$/, headingShortcut(3)],
  [/^##\s+(.*)$/, headingShortcut(2)],
  [/^#\s+(.*)$/, headingShortcut(1)],
  [/^[-*+]\s+\[([ xX])\]\s*(.*)$/, (m) => ({
    kind: 'list',
    text: `- [${m[1].toLowerCase()}] ${m[2]}`
  })],
  [/^[-*+]\s+(.*)$/, (m) => ({ kind: 'list', text: `- ${m[1]}` })],
  [/^1\.\s+(.*)$/, (m) => ({ kind: 'list', text: `1. ${m[1]}` })],
  [/^>\s+(.*)$/, (m) => ({ kind: 'quote', text: m[1] })],
  [/^(?:---|\*\*\*)$/, () => ({ kind: 'divider', text: '' })]
]);

export function matchMarkdownShortcut(raw) {
  const val = String(raw ?? '');
  for (const [re, build] of BLOCK_SHORTCUTS) {
    const m = re.exec(val);
    if (m) {
      return build(m);
    }
  }
  return null;
}

export function detectTrigger({ text, caret }) {
  const pos = Number.isInteger(caret) ? caret : String(text || '').length;
  const before = String(text || '').slice(0, pos);
  const m = /(?:^|[\s\u3000])([/@])([\w\u4e00-\u9fa5-]{0,20})$/.exec(before);
  if (!m) {
    return null;
  }
  return { trigger: m[1], start: pos - m[2].length - 1, query: m[2] };
}

function commandMatches(cmd, q) {
  if (cmd.label.toLowerCase().includes(q)) {
    return true;
  }
  return cmd.keys
    .split(' ')
    .some((tok) => tok === q || (q.length >= 2 && tok.startsWith(q)));
}

export function filterSlashCommands(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) {
    return SLASH_COMMANDS;
  }
  return SLASH_COMMANDS.filter((c) => commandMatches(c, q));
}

const COMMAND_BLOCK_BUILDERS = Object.freeze({
  paragraph: () => ({ kind: 'paragraph', text: '' }),
  h1: () => ({ kind: 'heading', text: '', props: { level: 1 } }),
  h2: () => ({ kind: 'heading', text: '', props: { level: 2 } }),
  h3: () => ({ kind: 'heading', text: '', props: { level: 3 } }),
  todo: () => ({ kind: 'list', text: '- [ ] ' }),
  bullet: () => ({ kind: 'list', text: '- ' }),
  ordered: () => ({ kind: 'list', text: '1. ' }),
  quote: () => ({ kind: 'quote', text: '' }),
  callout: () => ({ kind: 'callout', text: '', props: { tone: 'tip' } }),
  table: () => ({
    kind: 'table',
    width: 'outset',
    text: '| 维度 | 方案 A | 方案 B |\n| --- | --- | --- |\n| 结论 |  |  |'
  }),
  divider: () => ({ kind: 'divider', text: '' }),
  code: () => ({
    kind: 'code',
    width: 'outset',
    text: '',
    props: { lang: 'python' }
  }),
  math: () => ({ kind: 'math', text: '' }),
  diagram: () => ({
    kind: 'diagram',
    width: 'outset',
    content: 'graph LR\nA[问题] --> B[方法] --> C[结论]',
    caption: 'Fig. · Mermaid 图表'
  }),
  html_canvas: () => ({
    kind: 'html_canvas',
    width: 'wide',
    summary: 'HTML 交互画板',
    content: CANVAS_PRESET,
    props: { title: '交互画板', isolated_theme: false }
  }),
  whiteboard: () => ({
    kind: 'whiteboard',
    width: 'wide',
    summary: '自由白板',
    content: JSON.stringify(compileBoardDsl(BOARD_PRESET)),
    props: { title: '自由白板' }
  }),
  events: () => ({
    kind: 'events',
    width: 'outset',
    text: '今日日程',
    summary: 'Pocket Calendar 日程时间轴',
    props: { range: 'today' }
  })
});

const AUTO_FOLLOW_BLOCKS = new Set([
  'divider', 'table', 'diagram', 'html_canvas', 'whiteboard', 'events'
]);

export function buildCommandBlock(commandId) {
  const make = COMMAND_BLOCK_BUILDERS[commandId];
  if (!make) {
    return null;
  }
  return {
    block: make(),
    needsFollowUp: AUTO_FOLLOW_BLOCKS.has(commandId)
  };
}

function buildAgentMentions() {
  return [
    {
      id: '@work-agent',
      group: 'Agent 协作',
      label: '@work-agent',
      hint: '唤起工作 Agent 阅读或处理当前 Paper',
      insert: '@work-agent '
    },
    {
      id: '@me',
      group: 'Agent 协作',
      label: '@me',
      hint: '标记为自己的待跟进事项',
      insert: '@me '
    }
  ];
}

function buildMentionItems({ events = [], notes = [], activeNoteId }) {
  const eventItems = events.slice(0, 5).map((ev) => ({
    id: `evt:${ev.event_id}`,
    group: '关联日程',
    label: ev.title || '未命名日程',
    hint: `${ev.start_hhmm || '全天'} · 插入日程卡片`,
    eventId: ev.event_id
  }));
  const paperItems = notes
    .filter((n) => n.kind === 'doc' && n.note_id !== activeNoteId)
    .slice(0, 5)
    .map((n) => ({
      id: `note:${n.note_id}`,
      group: '引用 Paper',
      label: n.title || '无标题 Paper',
      hint: n.collection || 'Paper',
      noteId: n.note_id
    }));
  return [...eventItems, ...buildAgentMentions(), ...paperItems];
}

export function filterMentionItems(query, ctx) {
  const q = String(query || '').trim().toLowerCase();
  const all = buildMentionItems(ctx || {});
  if (!q) {
    return all;
  }
  return all.filter(
    (it) =>
      it.label.toLowerCase().includes(q) ||
      String(it.hint || '').toLowerCase().includes(q)
  );
}
