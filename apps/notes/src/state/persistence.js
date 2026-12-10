export const STORAGE_KEY = 'pocket.notes.state.v1';
export const QUEUE_KEY = 'pocket.notes.queue.v1';
export const PREFS_KEY = 'pocket.notes.prefs.v1';
export const CLOUD_KEY = 'pocket.notes.cloud.v1';

export const DEFAULT_PREFS = Object.freeze({
  theme: 'linen',
  preset: 'paper',
  font: 'serif',
  size: 'md',
  measure: 'paper',
  numbered: true,
  showComments: true,
  sound: true,
  pdfTemplate: 'paper'
});

export const PRESET_DEFAULTS = Object.freeze({
  paper: { font: 'serif', size: 'md', measure: 'paper' },
  editorial: { font: 'sans', size: 'lg', measure: 'balanced' },
  compact: { font: 'sans', size: 'sm', measure: 'wide' }
});

export function createInitialUiState() {
  return {
    view: 'home',
    paperFilter: {
      query: '',
      tag: '',
      collection: '',
      sort: 'recent',
      view: 'grid'
    },
    caretTarget: null,
    tagEditNoteId: null,
    sidebarCollapsed: false,
    editingBlockId: null,
    commentBlockId: null,
    commentQuote: '',
    drawer: null,
    modal: null,
    sidebarOpen: false,
    isRecording: false,
    searchQuery: '',
    searchIndex: 0,
    diffCommitId: null,
    pendingRevertId: null,
    proposalFilter: 'open',
    cloudDiffCache: new Map(),
    rawBlockIds: new Set(),
    fullscreenBlockId: null,
    installedApp: null,
    appUpdate: null,
    appUpdateDismissed: false,
    toast: null,
    lastUndo: null
  };
}

export function createInitialCloudState(saved = {}) {
  return {
    baseUrl: '',
    namespace: 'default',
    token: '',
    status: 'local',
    ...saved
  };
}

export function safeReadJson(key, fallback) {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) {
      return fallback;
    }
    return JSON.parse(raw);
  } catch {
    try {
      const broken = globalThis.localStorage?.getItem(key);
      if (broken) {
        globalThis.localStorage?.setItem(
          `${key}.corrupt`,
          broken.slice(0, 65536)
        );
      }
    } catch {
      return fallback;
    }
    return fallback;
  }
}

export function safeWriteJson(key, value) {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function isValidSavedState(candidate) {
  if (!candidate || typeof candidate !== 'object') {
    return false;
  }
  return Array.isArray(candidate.notes) && candidate.notes.length > 0;
}

const SNAPSHOT_COMMITS_KEPT = 3;
const COMMIT_META_KEPT = 12;

function slimNoteForStorage(note, keepSnapshots = SNAPSHOT_COMMITS_KEPT) {
  const commits = note.commits || [];
  if (commits.length <= keepSnapshots) {
    return note;
  }
  const tail = commits.slice(-COMMIT_META_KEPT);
  const keepFrom = tail.length - keepSnapshots;
  const slimmed = tail.map((cmt, idx) => {
    if ((idx >= keepFrom && !cmt._remote) || !Array.isArray(cmt.blocks)) {
      return cmt;
    }
    const { blocks, ...meta } = cmt;
    return meta;
  });
  return { ...note, commits: slimmed };
}

export function persistWorkspaceState(state) {
  const queue = Array.isArray(state.offlineQueue) ? state.offlineQueue : [];
  const notes = (state.notes || []).map((n) => slimNoteForStorage(n));
  const body = { ...state, notes, offlineQueue: [] };
  let ok = safeWriteJson(STORAGE_KEY, body);
  if (!ok) {
    const lean = (state.notes || []).map((n) => slimNoteForStorage(n, 1));
    const leanBody = { ...state, notes: lean, offlineQueue: [] };
    ok = safeWriteJson(STORAGE_KEY, leanBody);
  }
  safeWriteJson(QUEUE_KEY, queue);
  return ok;
}
