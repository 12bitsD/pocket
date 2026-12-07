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
  pdfTemplate: 'paper'
});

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

export function persistWorkspaceState(state) {
  const queue = Array.isArray(state.offlineQueue) ? state.offlineQueue : [];
  safeWriteJson(QUEUE_KEY, queue);
  const body = { ...state, offlineQueue: [] };
  if (safeWriteJson(STORAGE_KEY, body)) {
    return true;
  }
  const trimmed = {
    ...body,
    notes: (state.notes || []).map((n) => ({
      ...n,
      commits: (n.commits || []).slice(-5)
    }))
  };
  return safeWriteJson(STORAGE_KEY, trimmed);
}
