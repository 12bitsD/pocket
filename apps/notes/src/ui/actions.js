import { exportNoteMarkdown } from '../domain/blocks.js';
import { compileBoardDsl } from '../domain/math-diagram.js';
import { PocketNotesCloudClient } from '../state/cloud-client.js';
import { addWhiteboardNode } from './whiteboard.js';

const WIDTH_CYCLE = Object.freeze(['body', 'outset', 'wide']);
const ACTION_SELECTOR = [
  '[data-set-space]',
  '[data-open-note]',
  '[data-open-modal]',
  '[data-open-drawer]',
  '[data-close-overlay]',
  '[data-new-doc]',
  '[data-focus-block]',
  '[data-insert-kind]',
  '[data-cycle-width]',
  '[data-toggle-raw]',
  '[data-toggle-full]',
  '[data-download-html]',
  '[data-wb-add]',
  '[data-wb-export]',
  '[data-delete-block]',
  '[data-extract-block]',
  '[data-set-pref]',
  '[data-toggle-numbered]',
  '[data-select-commit]',
  '[data-revert-commit]',
  '[data-merge-proposal]',
  '[data-discard-proposal]',
  '[data-resolve-comment]',
  '[data-comment-block]',
  '[data-trigger-print]',
  '[data-export-md]',
  '[data-export-git]'
].join(',');

export function downloadText(filename, text, mime) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function insertBlockPreset(store, kind) {
  const presets = {
    paragraph: {
      kind: 'paragraph',
      text: '新段落，支持 **加粗**、`行内代码` 与 `$a^2 + b^2 = c^2$`。'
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
      content: `<div style="padding:20px;background:var(--card);color:var(--ink);font-family:var(--sans)"><h3>交互画板</h3><p style="color:var(--ink-2)">直接使用 Pocket 纸墨 CSS 变量。</p></div>`,
      props: { title: '新建 HTML 画板', isolated_theme: false }
    },
    whiteboard: {
      kind: 'whiteboard',
      width: 'wide',
      summary: '自由白板',
      content: JSON.stringify(
        compileBoardDsl({
          title: '架构草图',
          nodes: [
            { id: 'n1', label: '想法输入', tone: 'default' },
            { id: 'n2', label: 'Agent 整理', tone: 'accent' }
          ],
          edges: [{ from: 'n1', to: 'n2', label: 'refine' }]
        })
      ),
      props: { title: '自由白板' }
    }
  };
  const blk = presets[kind];
  if (blk) {
    store.appendBlock(blk, `插入 ${kind}`);
  }
}

const CLICK_HANDLERS = Object.freeze({
  setSpace: (d, s) => s.setSpace(d.setSpace),
  openNote: (d, s) => s.openNote(d.openNote),
  openModal: (d, s) => {
    s.ui.modal = d.openModal;
    s.emit();
  },
  openDrawer: (d, s) => {
    s.ui.drawer = d.openDrawer;
    s.emit();
  },
  closeOverlay: (_, s) => {
    s.ui.modal = null;
    s.ui.drawer = null;
    s.emit();
  },
  newDoc: (_, s) => s.createDoc('新研究笔记', '随笔'),
  focusBlock: (d, s) => {
    s.ui.editingBlockId = d.focusBlock;
    s.emit();
  },
  insertKind: (d, s) => insertBlockPreset(s, d.insertKind),
  deleteBlock: (d, s) => s.deleteBlock(d.deleteBlock),
  extractBlock: (d, s) => s.extractBlockToDoc(d.extractBlock),
  selectCommit: (d, s) => {
    s.ui.diffCommitId = d.selectCommit;
    s.emit();
  },
  revertCommit: (d, s) => s.revertToCommit(d.revertCommit),
  mergeProposal: (d, s) => s.mergeProposal(d.mergeProposal),
  discardProposal: (d, s) => s.discardProposal(d.discardProposal),
  resolveComment: (d, s) =>
    s.resolveComment(d.resolveComment, {
      mergeProposalId: d.mergeProp || null
    }),
  commentBlock: (_, s) => {
    s.ui.drawer = 'comments';
    s.emit();
  },
  setPref: (d, s) => {
    const [k, v] = d.setPref.split(':');
    s.updatePrefs({ [k]: v });
  },
  toggleNumbered: (_, s) => s.updatePrefs({ numbered: !s.prefs.numbered }),
  triggerPrint: (_, s) => {
    s.ui.modal = null;
    s.emit();
    setTimeout(() => window.print(), 60);
  },
  exportMd: (_, s) => {
    const note = s.activeNote();
    if (note) {
      downloadText(
        `${note.note_id}.md`,
        exportNoteMarkdown(note),
        'text/markdown'
      );
    }
  },
  exportGit: (_, s) => {
    const note = s.activeNote();
    if (note) {
      downloadText(
        `${note.note_id}.git-bundle.json`,
        JSON.stringify(note, null, 2),
        'application/json'
      );
    }
  }
});

const CANVAS_HANDLERS = Object.freeze({
  cycleWidth(bid, blk, _, store) {
    const cur = WIDTH_CYCLE.indexOf(blk.width || 'wide');
    const next = WIDTH_CYCLE[(cur + 1) % WIDTH_CYCLE.length];
    store.updateBlock(bid, { width: next }, `切换画幅 ${next}`);
  },
  toggleRaw(bid, _, __, store) {
    if (store.ui.rawBlockIds.has(bid)) {
      store.ui.rawBlockIds.delete(bid);
    } else {
      store.ui.rawBlockIds.add(bid);
    }
    store.emit();
  },
  toggleFull(bid, _, __, store) {
    store.ui.fullscreenBlockId =
      store.ui.fullscreenBlockId === bid ? null : bid;
    store.emit();
  },
  downloadHtml(bid, blk) {
    downloadText(`${bid}.html`, blk.content || '', 'text/html');
  },
  wbAdd(bid, blk, d, store) {
    const next = addWhiteboardNode(blk.content, d.shape);
    store.updateBlock(bid, { content: next }, '白板新增节点');
  },
  wbExport(bid, blk) {
    downloadText(`${bid}.board.json`, blk.content || '{}', 'application/json');
  }
});

export function handleActionClick(target, store) {
  const el = target.closest(ACTION_SELECTOR);
  if (!el) {
    return;
  }
  const d = el.dataset;
  for (const [key, fn] of Object.entries(CLICK_HANDLERS)) {
    if (key in d) {
      fn(d, store);
      return;
    }
  }
  const note = store.activeNote();
  if (!note) {
    return;
  }
  for (const [key, fn] of Object.entries(CANVAS_HANDLERS)) {
    if (key in d) {
      const bid = d[key];
      const blk = (note.blocks || []).find((b) => b.id === bid);
      if (blk) {
        fn(bid, blk, d, store);
      }
      return;
    }
  }
}

export async function handleCloudSubmit(form, store) {
  const fd = new FormData(form);
  const cfg = {
    baseUrl: String(fd.get('baseUrl') || '').trim(),
    namespace: String(fd.get('namespace') || 'default').trim(),
    token: String(fd.get('token') || '').trim()
  };
  store.updateCloud(cfg);
  if (cfg.baseUrl) {
    try {
      const client = new PocketNotesCloudClient(cfg);
      const pending = await client.flushQueue(store.state.offlineQueue);
      store.state.offlineQueue = pending;
      const synced = await client.pullWorkspace();
      if (synced.notes.length > 0) {
        store.state.notes = synced.notes;
        store.state.activeNoteId = synced.notes[0].note_id;
      }
      if (synced.events.length > 0) {
        store.state.calendarEvents = synced.events;
      }
      store.updateCloud({ status: 'online' });
      store.flash(`已同步 ${cfg.namespace} (${synced.notes.length} 篇)`);
    } catch (err) {
      store.flash(`连接失败: ${err.message}`);
    }
  }
  store.ui.modal = null;
  store.emit();
}
