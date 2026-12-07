import { exportNoteMarkdown } from '../domain/blocks.js';
import {
  fetchCommitDiff,
  hydrateStubNote,
  revertNoteViaCloud,
  syncCloudWorkspace
} from '../state/cloud-client.js';
import {
  buildPresetBlock,
  cleanGitExportNote,
  dispatchCanvasClick,
  downloadText,
  safeFileSlug,
  toggleTaskLine
} from './block-presets.js';

export { downloadText };

const ALLOWED_PREF_KEYS = new Set([
  'theme', 'preset', 'font', 'size', 'measure', 'pdfTemplate'
]);
const ACTION_SELECTOR = [
  '[data-set-space]', '[data-open-note]', '[data-new-event-note]',
  '[data-open-modal]', '[data-open-drawer]', '[data-close-overlay]',
  '[data-close-backdrop]', '[data-toggle-sidebar]', '[data-new-doc]',
  '[data-focus-block]', '[data-insert-kind]', '[data-cycle-width]',
  '[data-toggle-raw]', '[data-toggle-full]', '[data-toggle-isolated]',
  '[data-download-html]', '[data-wb-add]', '[data-wb-del]',
  '[data-wb-cancel-rename]', '[data-wb-export]', '[data-delete-block]',
  '[data-extract-block]', '[data-set-pref]', '[data-toggle-numbered]',
  '[data-toggle-comments]', '[data-select-commit]', '[data-revert-commit]',
  '[data-merge-proposal]', '[data-discard-proposal]', '[data-proposal-filter]',
  '[data-resolve-comment]', '[data-reopen-comment]', '[data-comment-block]',
  '[data-trigger-print]', '[data-export-md]', '[data-export-git]',
  '[data-toggle-task]', '[data-jump-block]'
].join(',');

function captureSelectionQuote() {
  const sel = globalThis.getSelection?.();
  const raw = sel ? String(sel.toString() || '').trim() : '';
  return raw.length >= 2 && raw.length <= 240 ? raw : '';
}

const CLICK_HANDLERS = Object.freeze({
  setSpace: (d, s) => s.setSpace(d.setSpace),
  toggleSidebar: (_, s) => {
    s.ui.sidebarOpen = !s.ui.sidebarOpen;
    s.emitUi();
  },
  openNote: (d, s) => {
    const opened = s.openNote(d.openNote);
    if (opened?._stub) {
      hydrateStubNote(opened, s);
    }
  },
  newEventNote: (d, s) => {
    const [evtId, ...rest] = String(d.newEventNote || '').split(':');
    const title = rest.join(':') || evtId || '会议纪要';
    const created = s.createDoc(`${title} · 纪要`, '会议');
    const ev = (s.state.calendarEvents || []).find((e) => e.event_id === evtId);
    if (ev && created) {
      ev.note_id = created.note_id;
      s.emit();
    }
  },
  openModal: (d, s) => {
    s.ui.fullscreenBlockId = null;
    s.ui.drawer = null;
    s.ui.sidebarOpen = false;
    s.ui.searchIndex = 0;
    s.ui.modal = d.openModal;
    s.emitUi();
  },
  openDrawer: (d, s) => {
    s.ui.fullscreenBlockId = null;
    s.ui.modal = null;
    s.ui.sidebarOpen = false;
    s.ui.pendingRevertId = null;
    s.ui.drawer = d.openDrawer;
    s.emitUi();
    if (d.openDrawer === 'history') {
      const note = s.activeNote();
      const first = (note?.commits || [])[0];
      if (note && first && !Array.isArray(first.blocks)) {
        fetchCommitDiff(note.note_id, first.commit_id, s);
      }
    }
  },
  closeOverlay: (_, s) => {
    s.ui.modal = null;
    s.ui.drawer = null;
    s.ui.sidebarOpen = false;
    s.ui.commentBlockId = null;
    s.ui.commentQuote = '';
    s.ui.pendingRevertId = null;
    s.emitUi();
  },
  newDoc: (_, s) => s.createDoc('新研究笔记', '随笔'),
  focusBlock: (d, s) => {
    if (s.activeNote()?.write_policy === 'locked') {
      return;
    }
    s.ui.editingBlockId = d.focusBlock;
    s.emitUi();
  },
  insertKind: (d, s) => {
    const blk = buildPresetBlock(d.insertKind);
    if (blk) {
      s.appendBlock(blk, `插入 ${d.insertKind}`);
    }
  },
  deleteBlock: (d, s) => s.deleteBlock(d.deleteBlock),
  extractBlock: (d, s) => s.extractBlockToDoc(d.extractBlock),
  toggleTask: (d, s) => toggleTaskLine(d.toggleTask, s),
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
  commentBlock: (d, s) => {
    s.ui.commentBlockId = d.commentBlock || null;
    s.ui.commentQuote = captureSelectionQuote();
    s.ui.modal = null;
    s.ui.drawer = 'comments';
    s.emitUi();
  },
  wbCancelRename: (_, s) => {
    s.ui.wbRenameTarget = null;
    s.emitUi();
  },
  setPref: (d, s) => {
    const [k, v] = String(d.setPref || '').split(':');
    if (ALLOWED_PREF_KEYS.has(k) && v) {
      s.updatePrefs({ [k]: v });
    }
  },
  toggleNumbered: (_, s) => s.updatePrefs({ numbered: !s.prefs.numbered }),
  toggleComments: (_, s) =>
    s.updatePrefs({ showComments: !s.prefs.showComments }),
  triggerPrint: (_, s) => {
    const note = s.activeNote();
    const prevTitle = document.title;
    if (note?.title) {
      document.title = note.title;
    }
    s.ui.modal = null;
    s.emitUi();
    setTimeout(() => {
      window.print();
      document.title = prevTitle;
    }, 60);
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
  }
});

export function handleActionClick(target, store) {
  if (target.closest('a.inline-link, audio, video')) {
    return;
  }
  const el = target.closest(ACTION_SELECTOR);
  if (!el) {
    return;
  }
  const d = el.dataset;
  if ('closeBackdrop' in d) {
    if (target === el) {
      CLICK_HANDLERS.closeOverlay(d, store);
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

export async function handleCloudSubmit(form, store, onSynced = null) {
  const fd = new FormData(form);
  const cfg = {
    baseUrl: String(fd.get('baseUrl') || '').trim(),
    namespace: String(fd.get('namespace') || 'default').trim().toLowerCase(),
    token: String(fd.get('token') || '').trim()
  };
  const switched =
    cfg.baseUrl !== store.cloud.baseUrl ||
    cfg.namespace !== store.cloud.namespace;
  if (switched) {
    store.resetLocalForCloudSwitch();
  }
  store.updateCloud(cfg);
  if (!cfg.baseUrl) {
    store.updateCloud({ status: 'local' });
    store.ui.modal = null;
    store.emitUi();
    return;
  }
  try {
    const synced = await syncCloudWorkspace(store, cfg);
    if (synced) {
      store.flash(`已同步 ${cfg.namespace} (${synced.notes.length} 篇)`);
      onSynced?.();
      store.ui.modal = null;
      store.emitUi();
    }
  } catch (err) {
    store.updateCloud({ status: 'error' });
    store.flash(`连接失败: ${err.message}`);
  }
}
