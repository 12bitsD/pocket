import { getNotesNativePlugin } from '../state/app-update.js';
import { PaperAudioEngine } from './paper-audio.js';

const PAGE_SEL =
  '[data-set-space], [data-papers-home], [data-open-note], [data-extract-block]';
const CARD_SEL = '.paper-card-open, .ev-note-link, .ref-jump, .blk-pocket-ref';
const COMMIT_SEL =
  '[data-new-doc], [data-merge-proposal], [data-copy-code], [data-undo-toast]';
const PICK_SEL =
  '[data-pop-index], [data-install-app-update], [data-resolve-comment]';
const OPEN_SEL =
  '[data-open-modal], [data-open-drawer], [data-add-tag], [data-toggle-full]';
const CLOSE_SEL =
  '[data-close-overlay], [data-close-backdrop], [data-dismiss-app-update]';
const VIEW_SEL =
  '[data-event-range], [data-set-pref], [data-cycle-width], [data-toggle-raw]';
const SIDE_SEL =
  '[data-toggle-sidebar-collapse], [data-toggle-sidebar], [data-proposal-filter]';

export const FEEDBACK_RULES = Object.freeze([
  ['[data-toggle-task]', 'complete'],
  [PAGE_SEL, 'page'],
  [CARD_SEL, 'page'],
  [COMMIT_SEL, 'commit'],
  [PICK_SEL, 'commit'],
  [OPEN_SEL, 'open'],
  [CLOSE_SEL, 'close'],
  ['[data-delete-block], [data-discard-proposal]', 'delete'],
  ['#voice-capture-btn', 'record'],
  ['[data-paper-tag], [data-paper-collection], [data-paper-view]', 'toggle'],
  [VIEW_SEL, 'toggle'],
  [SIDE_SEL, 'toggle'],
  ['[data-clear-paper-filter], [data-clear-paper-query]', 'toggle'],
  ['button, .chip-opt, .commit-row', 'tap']
]);

const ERROR_WORDS = /失败|无法|不足|拒绝|超过|未同步|错误|不支持|暂无可用|缺少/;
const SINKS = new WeakMap();

export function playTactileCue(store, cue) {
  if (store && typeof store === 'object') {
    SINKS.get(store)?.(cue);
  }
}

export function resolveFeedbackCue(target) {
  const el = target?.closest?.('button, [role="button"], a, input, .chip-opt');
  if (!el) {
    return null;
  }
  for (const [selector, cue] of FEEDBACK_RULES) {
    if (el.matches(selector)) {
      return cue;
    }
  }
  return 'tap';
}

function sendNativeHaptic(cue) {
  const plugin = getNotesNativePlugin();
  if (typeof plugin?.haptic === 'function') {
    plugin.haptic({ cue }).catch(() => {});
  }
}

function flashCopiedState(btn) {
  if (!btn || btn.dataset.copied === '1') {
    return;
  }
  const prev = btn.textContent;
  btn.dataset.copied = '1';
  btn.textContent = '已复制 ✓';
  setTimeout(() => {
    btn.dataset.copied = '0';
    btn.textContent = prev;
  }, 1400);
}

function bindSheetPullToClose(root, store, trigger) {
  let startY = null;
  let panel = null;
  root.addEventListener('pointerdown', (ev) => {
    if (!ev.target.closest?.('.sheet-handle, .drawer-head')) {
      return;
    }
    if (ev.target.closest('button')) {
      return;
    }
    panel = ev.target.closest('.drawer-panel');
    if (panel) {
      panel.style.animation = 'none';
    }
    startY = ev.clientY;
  });
  root.addEventListener('pointermove', (ev) => {
    if (startY === null || !panel) {
      return;
    }
    const dy = Math.max(0, ev.clientY - startY);
    panel.style.transform = `translateY(${dy}px)`;
  });
  const release = (ev) => {
    if (startY === null || !panel) {
      return;
    }
    const dy = Math.max(0, ev.clientY - startY);
    panel.style.transform = '';
    startY = null;
    panel = null;
    if (dy > 72) {
      trigger('close');
      store.closeOverlays();
    }
  };
  root.addEventListener('pointerup', release);
  root.addEventListener('pointercancel', release);
}

function isRecordForm(id) {
  return id === 'quick-record-form' || id === 'new-comment-form';
}

export function bindTactileFeedback(
  root,
  store,
  engine = new PaperAudioEngine()
) {
  const trigger = (cue) => {
    if (!cue || store.prefs.sound === false) {
      return;
    }
    engine.play(cue);
    sendNativeHaptic(cue);
  };
  SINKS.set(store, trigger);
  const unlock = () => engine.unlock();
  root.addEventListener('pointerdown', unlock, { passive: true });
  root.addEventListener('keydown', unlock);
  root.addEventListener('click', (ev) => {
    trigger(resolveFeedbackCue(ev.target));
    const copyBtn = ev.target.closest?.('[data-copy-code]');
    if (copyBtn) {
      flashCopiedState(copyBtn);
    }
  });
  root.addEventListener('submit', (ev) => {
    if (isRecordForm(ev.target.id)) {
      trigger('commit');
    }
  });
  store.subscribeToast((toast) => {
    const text = typeof toast === 'string' ? toast : toast?.text || '';
    if (text && ERROR_WORDS.test(text)) {
      trigger('error');
    }
  });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        engine.suspend();
      }
    });
  }
  bindSheetPullToClose(root, store, trigger);
  return { trigger, engine };
}
