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

export class VoiceRecorderController {
  constructor(store) {
    this.store = store;
    this._recorder = null;
    this._starting = false;
    this._chunks = [];
    this._startedAt = 0;
  }

  isRecording() {
    return this._recorder !== null && this._recorder.state === 'recording';
  }

  attachRecorder(rec, stream) {
    this._chunks = [];
    this._startedAt = Date.now();
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this._chunks.push(ev.data);
      }
    };
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      const dur = formatDuration((Date.now() - this._startedAt) / 1000);
      const mime = rec.mimeType || 'audio/webm';
      const blob = new Blob(this._chunks, { type: mime });
      const dataUrl = await blobToDataUrl(blob);
      this._recorder = null;
      this.store.appendBlock(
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
    rec.start();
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
    const media = globalThis.navigator?.mediaDevices;
    if (!media || typeof globalThis.MediaRecorder !== 'function') {
      this.recordFallback();
      return;
    }
    this._starting = true;
    try {
      const stream = await media.getUserMedia({ audio: true });
      this.attachRecorder(new globalThis.MediaRecorder(stream), stream);
    } catch {
      this.recordFallback();
    } finally {
      this._starting = false;
    }
  }

  recordFallback() {
    this.store.appendBlock(
      {
        kind: 'media',
        text: '离线语音速记占位（当前环境未开启麦克风权限，可点击直接编辑转写文字）。',
        props: { kind: 'audio', duration: '0:06', src: '' }
      },
      '语音速记'
    );
    this.store.flash('已插入语音速记块');
  }
}

export async function handleImagePaste(ev, store) {
  const items = [...(ev.clipboardData?.items || [])];
  const imgItem = items.find((it) => it.type.startsWith('image/'));
  if (!imgItem) {
    return false;
  }
  const file = imgItem.getAsFile();
  if (!file) {
    return false;
  }
  const dataUrl = await blobToDataUrl(file);
  if (!dataUrl) {
    return false;
  }
  store.appendBlock(
    {
      kind: 'media',
      width: 'outset',
      text: file.name || '粘贴截图',
      caption: `Fig. · ${file.name || '截图附件'}`,
      props: { kind: 'image', src: dataUrl }
    },
    '粘贴图片附件'
  );
  store.flash('已粘贴图片到当前文档');
  return true;
}
