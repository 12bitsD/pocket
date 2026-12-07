import { compileBoardDsl } from '../domain/math-diagram.js';
import { buildStandaloneCanvasHtml } from './canvas-html.js';
import { addWhiteboardNode, deleteWhiteboardNode } from './whiteboard.js';

const WIDTH_CYCLE = Object.freeze(['body', 'outset', 'wide']);

const PRESET_HTML_CANVAS =
  '<div style="padding:20px;background:var(--card);color:var(--ink);' +
  'font-family:var(--sans)"><h3>交互画板</h3>' +
  '<p style="color:var(--ink-2)">直接使用 Pocket 纸墨 CSS 变量。</p></div>';

const PRESET_BOARD_DSL = Object.freeze({
  title: '架构草图',
  nodes: [
    { id: 'n1', label: '想法输入', tone: 'default' },
    { id: 'n2', label: 'Agent 整理', tone: 'accent' }
  ],
  edges: [{ from: 'n1', to: 'n2', label: 'refine' }]
});

const SIMPLE_PRESETS = Object.freeze({
  heading: { kind: 'heading', text: '新章节标题', props: { level: 2 } },
  paragraph: {
    kind: 'paragraph',
    text: '新段落，支持 **加粗**、`行内代码` 与 `$a^2 + b^2 = c^2$`。'
  },
  list: { kind: 'list', text: '- [ ] 待办事项 1\n- [ ] 待办事项 2' },
  code: {
    kind: 'code',
    width: 'outset',
    text: '// 在此编写代码\nconsole.log("Pocket Notes");',
    props: { lang: 'js' }
  },
  callout: {
    kind: 'callout',
    text: '补充关键结论或审阅提示。',
    props: { tone: 'tip' }
  },
  math: {
    kind: 'math',
    text: '\\int_0^\\infty e^{-x^2} dx = \\frac{\\sqrt{\\pi}}{2}',
    caption: 'Eq. · 数学公式'
  },
  diagram: {
    kind: 'diagram',
    width: 'outset',
    content: 'graph LR\nInput[输入] --> Process[处理] --> Output[交付]',
    caption: 'Fig. · Mermaid 矢量图'
  },
  html_canvas: {
    kind: 'html_canvas',
    width: 'wide',
    summary: '自定义 HTML 交互画板',
    content: PRESET_HTML_CANVAS,
    props: { title: '新建 HTML 画板', isolated_theme: false }
  }
});

export function buildPresetBlock(kind) {
  if (SIMPLE_PRESETS[kind]) {
    return structuredClone(SIMPLE_PRESETS[kind]);
  }
  if (kind === 'whiteboard') {
    return {
      kind: 'whiteboard',
      width: 'wide',
      summary: '自由白板',
      content: JSON.stringify(compileBoardDsl(PRESET_BOARD_DSL)),
      props: { title: '自由白板' }
    };
  }
  return null;
}

export function safeFileSlug(raw, fallback) {
  const clean = String(raw || '')
    .trim()
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, '-')
    .slice(0, 48);
  return clean || fallback;
}

export function downloadText(filename, text, mime) {
  const fullMime = mime.includes('charset') ? mime : `${mime};charset=utf-8`;
  const blob = new Blob([text], { type: fullMime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function cleanGitExportNote(note) {
  const copy = structuredClone(note);
  delete copy._remote;
  delete copy._localOnly;
  delete copy._stub;
  if (Array.isArray(copy.commits)) {
    copy.commits.forEach((c) => delete c._remote);
  }
  return copy;
}

export function toggleTaskLine(bid, rawIdx, store) {
  const lineIdx = Number(rawIdx);
  const note = store.activeNote();
  const blk = (note?.blocks || []).find((b) => b.id === bid);
  if (!blk || !Number.isInteger(lineIdx)) {
    return;
  }
  const lines = String(blk.text || '').split('\n');
  if (!lines[lineIdx]) {
    return;
  }
  lines[lineIdx] = lines[lineIdx].replace(/\[([ xX])\]/, (_, mark) =>
    mark === ' ' ? '[x]' : '[ ]'
  );
  store.updateBlock(bid, { text: lines.join('\n') }, '更新任务清单');
}

const CANVAS_HANDLERS = Object.freeze({
  cycleWidth({ bid, blk, store }) {
    const cur = WIDTH_CYCLE.indexOf(blk.width || 'wide');
    const next = WIDTH_CYCLE[(cur + 1) % WIDTH_CYCLE.length];
    store.updateBlock(bid, { width: next }, `切换画幅 ${next}`);
  },
  toggleIsolated({ bid, blk, store }) {
    const next = !blk.props?.isolated_theme;
    store.updateBlock(
      bid,
      { props: { ...(blk.props || {}), isolated_theme: next } },
      next ? '画板独立配色' : '画板跟随纸墨'
    );
  },
  toggleRaw({ bid, store }) {
    if (store.ui.rawBlockIds.has(bid)) {
      store.ui.rawBlockIds.delete(bid);
    } else {
      store.ui.rawBlockIds.add(bid);
    }
    store.emitUi();
  },
  toggleFull({ bid, store }) {
    store.ui.fullscreenBlockId =
      store.ui.fullscreenBlockId === bid ? null : bid;
    store.emitUi();
  },
  downloadHtml({ bid, blk }) {
    const html = buildStandaloneCanvasHtml(blk.content || '', {
      isolatedTheme: Boolean(blk.props?.isolated_theme)
    });
    const name = `${safeFileSlug(blk.props?.title, bid)}.html`;
    downloadText(name, html, 'text/html');
  },
  wbAdd({ bid, blk, d, store }) {
    const next = addWhiteboardNode(blk.content, d.shape);
    store.updateBlock(bid, { content: next }, '白板新增节点');
  },
  wbDel({ bid, blk, d, store }) {
    const next = deleteWhiteboardNode(blk.content, d.node);
    store.ui.selectedWbNode = null;
    store.updateBlock(bid, { content: next }, '删除白板节点');
  },
  wbExport({ bid, blk }) {
    const name = `${safeFileSlug(blk.props?.title, bid)}.board.json`;
    downloadText(name, blk.content || '{}', 'application/json');
  }
});

export const CANVAS_ACTION_KEYS = Object.freeze(Object.keys(CANVAS_HANDLERS));

export function dispatchCanvasClick(d, store) {
  const note = store.activeNote();
  if (!note) {
    return;
  }
  for (const [key, fn] of Object.entries(CANVAS_HANDLERS)) {
    if (key in d) {
      const bid = d[key];
      const blk = (note.blocks || []).find((b) => b.id === bid);
      if (blk) {
        fn({ bid, blk, d, store });
      }
      return;
    }
  }
}
