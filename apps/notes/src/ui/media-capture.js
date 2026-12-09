import { encodeCompactImage, readNormalizedImage } from './image-layout.js';

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif'
]);
const MAX_PASTE_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_RECORD_MS = 120000;

function blobToDataUrl(blob) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => resolve('');
    reader.readAsDataURL(blob);
  });
}

function formatDuration(totalSeconds) {
  const sec = Math.max(1, Math.round(totalSeconds));
  const mins = Math.floor(sec / 60);
  const rem = String(sec % 60).padStart(2, '0');
  return `${mins}:${rem}`;
}

function stopStreamTracks(stream) {
  stream?.getTracks?.().forEach((t) => t.stop());
}

export class VoiceRecorderController {
  constructor(store) {
    this.store = store;
    this._recorder = null;
    this._starting = false;
    this._chunks = [];
    this._startedAt = 0;
    this._targetNoteId = null;
    this._maxTimer = null;
  }

  isRecording() {
    return this._recorder !== null && this._recorder.state === 'recording';
  }

  clearRecordingState(stream) {
    stopStreamTracks(stream);
    if (this._maxTimer) {
      globalThis.clearTimeout(this._maxTimer);
      this._maxTimer = null;
    }
    this._recorder = null;
    this.store.ui.isRecording = false;
    this.store.emitUi();
  }

  attachRecorder(rec, stream, targetNoteId) {
    this._chunks = [];
    this._startedAt = Date.now();
    this._targetNoteId = targetNoteId;
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this._chunks.push(ev.data);
      }
    };
    rec.onerror = () => {
      this.clearRecordingState(stream);
      this.store.flash('录音中断，请重试');
    };
    rec.onstop = async () => {
      const targetId = this._targetNoteId;
      const dur = formatDuration((Date.now() - this._startedAt) / 1000);
      const mime = rec.mimeType || 'audio/webm';
      const chunks = this._chunks;
      this.clearRecordingState(stream);
      const blob = new Blob(chunks, { type: mime });
      if (blob.size === 0) {
        this.store.flash('未录制到有效音频');
        return;
      }
      const dataUrl = await blobToDataUrl(blob);
      this.store.appendBlockToNote(
        targetId,
        {
          kind: 'media',
          text: '语音速记已保存（联网后可由 Agent 自动转写润色）。',
          props: { kind: 'audio', duration: dur, src: dataUrl }
        },
        `语音速记 (${dur})`
      );
      this.store.flash(`语音已保存 (${dur})`);
    };
    this._recorder = rec;
    this.store.ui.isRecording = true;
    this.store.emitUi();
    rec.start();
    this._maxTimer = globalThis.setTimeout(() => {
      if (this.isRecording()) {
        this._recorder.stop();
      }
    }, MAX_RECORD_MS);
    this.store.flash('正在录音，再次点击结束');
  }

  async toggle() {
    if (this._starting) {
      return;
    }
    if (this.isRecording()) {
      this._recorder.stop();
      return;
    }
    const targetNote = this.store.activeNote();
    if (!targetNote) {
      this.store.flash('请先打开或新建一篇笔记');
      return;
    }
    const media = globalThis.navigator?.mediaDevices;
    if (!media || typeof globalThis.MediaRecorder !== 'function') {
      this.recordFallback(targetNote.note_id, '当前浏览器不支持录音，已插入语音速记占位');
      return;
    }
    this._starting = true;
    let stream = null;
    try {
      stream = await media.getUserMedia({ audio: true });
      const rec = new globalThis.MediaRecorder(stream);
      this.attachRecorder(rec, stream, targetNote.note_id);
    } catch {
      stopStreamTracks(stream);
      this.recordFallback(targetNote.note_id, '麦克风未授权，已插入语音速记占位');
    } finally {
      this._starting = false;
    }
  }

  recordFallback(noteId, toastMsg) {
    this.store.appendBlockToNote(
      noteId,
      {
        kind: 'media',
        text: '离线语音速记占位（当前环境未开启麦克风权限，可点击直接编辑转写文字）。',
        props: { kind: 'audio', duration: '0:06', src: '' }
      },
      '语音速记'
    );
    this.store.flash(toastMsg);
  }
}

function pickPastedImageFile(ev, store) {
  if (store.ui.modal || ev.target?.closest?.('#cloud-connect-form')) {
    return null;
  }
  const items = [...(ev.clipboardData?.items || [])];
  const imgItem = items.find((it) => ALLOWED_IMAGE_MIMES.has(it.type));
  return imgItem ? imgItem.getAsFile() : null;
}

function isValidImageFile(file, store) {
  if (!file || !ALLOWED_IMAGE_MIMES.has(file.type)) {
    store.flash('请选择 PNG / JPG / WebP / GIF 图片');
    return false;
  }
  if (file.size > MAX_PASTE_IMAGE_BYTES) {
    store.flash('图片超过 4MB 限制，请压缩后再上传');
    return false;
  }
  return true;
}

function buildImageBlock(file, dataUrl, info, dpr = 1) {
  const name = String(file.name || '截图').replace(/\.[a-z0-9]+$/i, '');
  return {
    kind: 'media',
    width: 'outset',
    text: name,
    caption: name || '图片',
    props: {
      kind: 'image',
      src: dataUrl,
      width: info?.width || 0,
      height: info?.height || 0,
      dpr
    }
  };
}

export async function insertImageFile(file, store, opts = {}) {
  if (!isValidImageFile(file, store)) {
    return false;
  }
  const targetNoteId = store.activeNote()?.note_id;
  if (!targetNoteId) {
    return false;
  }
  const keepRaw = file.type === 'image/gif' && file.size <= 220 * 1024;
  const info = keepRaw
    ? null
    : await readNormalizedImage(file, 1600, true).catch(() => null);
  const dataUrl = info?.canvas
    ? encodeCompactImage(info.canvas)
    : await blobToDataUrl(file);
  if (!dataUrl) {
    return false;
  }
  const dpr = opts.fromPaste ? globalThis.devicePixelRatio || 1 : 1;
  store.appendBlockToNote(
    targetNoteId,
    buildImageBlock(file, dataUrl, info, dpr),
    '插入图片'
  );
  store.flash('已插入图片');
  return true;
}

export function openImagePicker(store) {
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.accept = [...ALLOWED_IMAGE_MIMES].join(',');
  picker.multiple = true;
  picker.style.display = 'none';
  document.body.appendChild(picker);
  picker.addEventListener('change', async () => {
    for (const file of picker.files || []) {
      await insertImageFile(file, store);
    }
    picker.remove();
  });
  picker.click();
}

export async function handleImagePaste(ev, store) {
  const file = pickPastedImageFile(ev, store);
  if (!file) {
    return false;
  }
  ev.preventDefault();
  await insertImageFile(file, store, { fromPaste: true });
  return true;
}
