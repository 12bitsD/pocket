const PARAGRAPH = 'paragraph';
const DOC_PAPER_01 = 'doc_paper_01';

function buildReadingPaper(today) {
  return {
    note_id: 'doc_reading_01',
    kind: 'doc',
    slug: 'reading/attention-survey',
    title: '文献精读：长上下文检索与渐进式阅读笔记',
    collection: '文献精读',
    tags: ['reading', 'llm', 'ai'],
    summary: '对比主流长上下文方案的检索成本，整理可复用的论文精读模板。',
    write_policy: 'direct',
    head_commit_id: 'cmt_rd1',
    updated_at: `${today}T14:10:00Z`,
    blocks: [
      {
        id: 'blk_rd1',
        kind: 'heading',
        width: 'body',
        text: '核心论点',
        props: { level: 2 }
      },
      {
        id: 'blk_rd2',
        kind: PARAGRAPH,
        width: 'body',
        text:
          '渐进式披露让 Agent 先读摘要与大纲，再按需展开章节，' +
          '显著降低 **上下文成本**。',
        props: {}
      },
      {
        id: 'blk_rd3',
        kind: 'list',
        width: 'body',
        text: '- [ ] 补充实验对比表格\n- [x] 摘录引言关键结论',
        props: {}
      }
    ],
    commits: []
  };
}

function buildMeetingPaper(today) {
  return {
    note_id: 'doc_meeting_01',
    kind: 'doc',
    slug: 'meetings/agent-protocol',
    title: 'Agent 协议与日程联动评审纪要',
    collection: '会议纪要',
    tags: ['meeting', 'architecture'],
    summary: '对齐 Pocket Calendar 事件组件、@ 提及唤起与零 CLI HTTP 兜底。',
    write_policy: 'direct',
    head_commit_id: 'cmt_mt1',
    updated_at: `${today}T11:40:00Z`,
    blocks: [
      {
        id: 'blk_mt1',
        kind: 'events',
        width: 'outset',
        text: '关联日程',
        props: { range: 'single', event_id: 'evt_review' }
      },
      {
        id: 'blk_mt2',
        kind: PARAGRAPH,
        width: 'body',
        text:
          '会议确认通过 `/日程` 或 `@` 直接嵌入 Calendar 时间轴，' +
          '并支持一键生成会议纪要。',
        props: {}
      }
    ],
    commits: []
  };
}

export function buildSamplePapers(today) {
  return [buildReadingPaper(today), buildMeetingPaper(today)];
}

function shiftIsoDay(today, days) {
  const d = new Date(`${today}T00:00:00`);
  return new Date(d.getTime() + days * 86400000).toISOString().slice(0, 10);
}

const SEED_EVENT_TEMPLATES = Object.freeze([
  {
    day: 0,
    event_id: 'evt_review',
    start_hhmm: '10:30',
    end_hhmm: '11:30',
    title: 'Pocket Papers 架构评审',
    location: '线上会议',
    reminder_policy: 'alarm',
    note_id: 'doc_meeting_01'
  },
  {
    day: 0,
    event_id: 'evt_sync',
    start_hhmm: '15:00',
    end_hhmm: '15:45',
    title: 'CLI & Agent Skill 对齐',
    location: '书房',
    note_id: DOC_PAPER_01
  },
  {
    day: 0,
    event_id: 'evt_reading',
    start_hhmm: '09:30',
    end_hhmm: '10:30',
    title: '深度阅读 · 长上下文文献',
    note_id: 'doc_reading_01'
  },
  {
    day: 1,
    event_id: 'evt_weekly',
    all_day: true,
    title: '本周研究复盘与 Papers 整理'
  },
  {
    day: 2,
    event_id: 'evt_reading_club',
    start_hhmm: '20:00',
    end_hhmm: '21:00',
    title: '论文共读：检索增强与长上下文'
  }
]);

export function buildSeedEvents(today) {
  return SEED_EVENT_TEMPLATES.map((tpl) => {
    const { day, ...rest } = tpl;
    const date = shiftIsoDay(today, day);
    return { ...rest, event_date: date, instance_date: date };
  });
}
