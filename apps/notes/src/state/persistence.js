export const STORAGE_KEY = 'pocket.notes.state.v1';
export const PREFS_KEY = 'pocket.notes.prefs.v1';
export const CLOUD_KEY = 'pocket.notes.cloud.v1';

export const DEFAULT_PREFS = Object.freeze({
  theme: 'linen',
  preset: 'paper',
  font: 'sans',
  size: 'md',
  measure: 'balanced',
  numbered: true,
  showComments: true,
  pdfTemplate: 'paper'
});

export function safeReadJson(key, fallback) {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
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
