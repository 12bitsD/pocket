import { exportNoteMarkdown } from '../domain/blocks.js';
import { printCurrentDocument } from './native-print.js';
import { localIsoDate, resolveEventWindow } from '../domain/events-view.js';
import {
  checkNotesAppUpdate,
  installNotesAppUpdate
} from '../state/app-update.js';
import {
  switchCloudTarget,
  syncCloudWorkspace
} from '../state/cloud-sync.js';
import {
  ensureNoteHistory,
  fetchCommitDiff,
  fetchEventsWindow,
  revertNoteViaCloud
} from '../state/notes-live.js';
import { openImagePicker } from './media-capture.js';
import {
  CANVAS_ACTION_KEYS,
  cleanGitExportNote,
  dispatchCanvasClick,
  downloadText,
  safeFileSlug,
  toggleTaskLine
} from './block-presets.js';

const ALLOWED_PREF_KEYS = new Set([
  'theme', 'preset', 'font', 'size', 'measure', 'pdfTemplate'
]);

function toDataAttr(camelKey) {
  return `[data-${camelKey.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}]`;
}

function copyBlockCode(blockId, store) {
  const blk = (store.activeNote()?.blocks || []).find((b) => b.id === blockId);
  if (!blk) {
    return;
  }
  const done = () => store.flash('已复制代码');
  if (globalThis.navigator?.clipboard?.writeText) {
    globalThis.navigator.clipboard.writeText(blk.text || '').then(done, () => {
      store.flash('复制失败，请手动选择代码');
    });
    return;
  }
  store.flash('当前环境不支持一键复制');
}

function captureSelectionQuote() {
  const sel = globalThis.getSelection?.();
  const raw = sel ? String(sel.toString() || '').trim() : '';
  return raw.length >= 2 && raw.length <= 240 ? raw : '';
}

function switchSidebar(_, s) {
  if (globalThis.innerWidth <= 780) {
    s.ui.sidebarOpen = !s.ui.sidebarOpen;
  } else {
    s.ui.sidebarCollapsed = !s.ui.sidebarCollapsed;
  }
  s.emitUi();
}

function changeEventRange(d, s) {
  const range = String(d.eventRange || 'today');
  const bid = String(d.eventBlock || '');
  const note = s.activeNote();
  const blk = (note?.blocks || []).find((b) => b.id === bid);
  if (!blk) {
    return;
  }
  s.updateBlock(
    bid,
    { props: { ...(blk.props || {}), range, event_id: undefined } },
    `切换日程视图 · ${range}`
  );
  const win = resolveEventWindow({ range }, localIsoDate());
  fetchEventsWindow(s, win.start, win.end);
}

const CLICK_HANDLERS = Object.freeze({
  setSpace: (d, s) => s.setSpace(d.setSpace),
  papersHome: (_, s) => s.showPapersHome(),
  paperTag: (d, s) => {
    const next = s.ui.paperFilter.tag === d.paperTag ? '' : d.paperTag;
    s.setPaperFilter({ tag: next });
  },
  paperCollection: (d, s) =>
    s.setPaperFilter({ collection: d.paperCollection }),
  clearPaperFilter: (_, s) =>
    s.setPaperFilter({ tag: '', collection: '', query: '' }),
  clearPaperQuery: (_, s) => s.setPaperFilter({ query: '' }),
  paperView: (d, s) => s.setPaperFilter({ view: d.paperView }),
  uploadImage: (_, s) => openImagePicker(s),
  eventRange: changeEventRange,
  toggleSidebarCollapse: switchSidebar,
  toggleSidebar: switchSidebar,
  addTag: (d, s) => {
    s.ui.tagEditNoteId = d.addTag;
    s.emitUi();
    const inp = document.querySelector('.inline-tag-input');
    if (inp) {
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    }
  },
  openNote: (d, s) => s.openNote(d.openNote),
  newEventNote: (d, s) => {
    const evtId = String(d.newEventNote || '');
    const title = String(d.eventTitle || '').trim() || evtId || '会议纪要';
    const created = s.createDoc(`${title} · 纪要`, '会议');
    const ev = (s.state.calendarEvents || []).find((e) => e.event_id === evtId);
    if (ev && created) {
      ev.note_id = created.note_id;
      s.emit();
    }
  },
  openModal: (d, s) => s.openModal(d.openModal),
  openDrawer: (d, s) => {
    s.openDrawer(d.openDrawer);
    if (d.openDrawer === 'history') {
      const note = s.activeNote();
      const first = (note?.commits || [])[0];
      if (note && first && !Array.isArray(first.blocks)) {
        fetchCommitDiff(note.note_id, first.commit_id, s);
      } else if (note && !first) {
        ensureNoteHistory(s, note.note_id);
      }
    }
  },
  closeOverlay: (_, s) => s.closeOverlays(),
  newDoc: (_, s) => s.createDoc('无标题 Paper', '随笔'),
  focusBlock: (d, s) => {
    if (s.activeNote()?.write_policy === 'locked') {
      return;
    }
    s.ui.editingBlockId = d.focusBlock;
    s.emitUi();
  },
  copyCode: (d, s) => copyBlockCode(d.copyCode, s),
  deleteBlock: (d, s) => s.deleteBlock(d.deleteBlock),
  extractBlock: (d, s) => s.extractBlockToDoc(d.extractBlock),
  toggleTask: (d, s) => toggleTaskLine(d.toggleTask, d.taskLine, s),
  jumpBlock: (d) => {
    const sel = `[data-block-wrap="${CSS.escape(d.jumpBlock)}"]`;
    document.querySelector(sel)?.scrollIntoView?.({
      behavior: 'smooth',
      block: 'center'
    });
  },
  selectCommit: (d, s) => {
    s.ui.diffCommitId = d.selectCommit;
    s.ui.pendingRevertId = null;
    s.emitUi();
    const note = s.activeNote();
    const cmt = (note?.commits || []).find(
      (c) => c.commit_id === d.selectCommit
    );
    if (note && cmt && !Array.isArray(cmt.blocks)) {
      fetchCommitDiff(note.note_id, cmt.commit_id, s);
    }
  },
  revertCommit: (d, s) => {
    if (s.ui.pendingRevertId !== d.revertCommit) {
      s.ui.pendingRevertId = d.revertCommit;
      s.emitUi();
      return;
    }
    s.ui.pendingRevertId = null;
    if (!s.revertToCommit(d.revertCommit)) {
      revertNoteViaCloud(d.revertCommit, s);
    }
  },
  mergeProposal: (d, s) => s.mergeProposal(d.mergeProposal),
  discardProposal: (d, s) => s.discardProposal(d.discardProposal),
  proposalFilter: (d, s) => {
    s.ui.proposalFilter = d.proposalFilter;
    s.emitUi();
  },
  resolveComment: (d, s) =>
    s.resolveComment(d.resolveComment, {
      mergeProposalId: d.mergeProp || null,
      status: 'resolved'
    }),
  reopenComment: (d, s) =>
    s.resolveComment(d.reopenComment, { status: 'open' }),
  commentBlock: (d, s) =>
    s.openDrawer('comments', {
      commentBlockId: d.commentBlock || null,
      commentQuote: captureSelectionQuote()
    }),
  setPref: (d, s) => {
    const key = String(d.setPref || '');
    const val = String(d.prefValue || '');
    if (ALLOWED_PREF_KEYS.has(key) && val) {
      s.updatePrefs({ [key]: val });
    }
  },
  toggleNumbered: (_, s) => s.updatePrefs({ numbered: !s.prefs.numbered }),
  toggleComments: (_, s) =>
    s.updatePrefs({ showComments: !s.prefs.showComments }),
  toggleSound: (_, s) => s.updatePrefs({ sound: s.prefs.sound === false }),
  triggerPrint: (_, s) => {
    const note = s.activeNote();
    const prevTitle = document.title;
    const landscape = s.prefs.pdfTemplate === 'artboard';
    s.ui.modal = null;
    s.ui.editingBlockId = null;
    s.emitUi();
    if (note?.title) {
      document.title = note.title;
    }
    setTimeout(async () => {
      try {
        await new Promise((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        });
        await printCurrentDocument({
          title: note?.title || 'Pocket Papers',
          landscape
        });
      } finally {
        document.title = prevTitle;
      }
    }, 30);
  },
  exportMd: (_, s) => {
    const note = s.activeNote();
    if (note) {
      downloadText(
        `${safeFileSlug(note.title, note.note_id)}.md`,
        exportNoteMarkdown(note),
        'text/markdown'
      );
    }
  },
  exportGit: (_, s) => {
    const note = s.activeNote();
    if (note) {
      downloadText(
        `${safeFileSlug(note.title, note.note_id)}.git-bundle.json`,
        JSON.stringify(cleanGitExportNote(note), null, 2),
        'application/json'
      );
    }
  },
  checkAppUpdate: (_, s) => {
    checkNotesAppUpdate(s).catch((err) =>
      s.flash(`检查更新失败: ${err.message}`)
    );
  },
  installAppUpdate: (_, s) => {
    installNotesAppUpdate(s).catch((err) =>
      s.flash(`更新失败: ${err.message}`)
    );
  },
  dismissAppUpdate: (_, s) => {
    s.ui.appUpdateDismissed = true;
    s.emitUi();
  }
});

const ACTION_SELECTOR = [
  ...Object.keys(CLICK_HANDLERS),
  ...CANVAS_ACTION_KEYS,
  'closeBackdrop'
]
  .map(toDataAttr)
  .join(',');

export function handleActionClick(target, store, popover = null) {
  if (target.closest('a.inline-link, audio, video')) {
    return;
  }
  if (popover && !target.closest('.cmd-popover')) {
    popover.close();
  }
  const el = target.closest(ACTION_SELECTOR);
  if (!el) {
    return;
  }
  const d = el.dataset;
  if ('closeBackdrop' in d) {
    if (target === el) {
      store.closeOverlays();
    }
    return;
  }
  for (const [key, fn] of Object.entries(CLICK_HANDLERS)) {
    if (key in d) {
      fn(d, store);
      return;
    }
  }
  dispatchCanvasClick(d, store);
}

export async function handleCloudSubmit(form, store, onReconnect = null) {
  const fd = new FormData(form);
  const cfg = {
    baseUrl: String(fd.get('baseUrl') || '').trim(),
    namespace: String(fd.get('namespace') || 'default').trim().toLowerCase(),
    token: String(fd.get('token') || '').trim()
  };
  if (!cfg.baseUrl) {
    store.updateCloud({ ...cfg, status: 'local' });
    onReconnect?.();
    store.closeOverlays();
    return;
  }
  const switched =
    cfg.baseUrl !== store.cloud.baseUrl ||
    cfg.namespace !== store.cloud.namespace;
  try {
    const synced = switched
      ? await switchCloudTarget(store, cfg)
      : await syncCloudWorkspace(store, { ...cfg });
    if (synced) {
      if (!switched) {
        store.updateCloud({ ...cfg, status: 'online' });
      }
      store.flash(`已同步 ${cfg.namespace} (${synced.notes.length} 篇)`);
      onReconnect?.();
      store.closeOverlays();
    }
  } catch (err) {
    store.flash(`连接失败: ${err.message}`);
  }
}
