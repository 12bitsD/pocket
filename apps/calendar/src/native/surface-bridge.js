import { resolveSurfacePlugin } from './native-alarm-mapper.js';

const LIVE_UPDATE_MESSAGES = Object.freeze({
  promoted: '已投放 60 秒流体云预览，按 Home 键回桌面查看状态栏胶囊',
  fallback: '已投放 60 秒通知预览；开启「流体云实时通知」后才会显示状态栏胶囊',
  stopped: '已结束流体云预览',
  snooze_active: '贪睡倒计时正在展示中，结束贪睡后可再预览',
  notifications: '请先开启「通知与铃声」权限',
  unsupported: '当前系统未能启动实时通知预览'
});

export function describeLiveUpdateResult(res) {
  if (res?.stopped) {
    return LIVE_UPDATE_MESSAGES.stopped;
  }
  if (res?.started) {
    return res.liveUpdates
      ? LIVE_UPDATE_MESSAGES.promoted
      : LIVE_UPDATE_MESSAGES.fallback;
  }
  return LIVE_UPDATE_MESSAGES[res?.reason] ||
    LIVE_UPDATE_MESSAGES.unsupported;
}

export function describePinWidgetResult(res) {
  if (res?.requested) {
    return '已弹出系统添加卡片确认框';
  }
  if (res?.supported) {
    return '桌面暂未响应，请长按桌面空白处在卡片中心添加 Pocket';
  }
  return '当前桌面不支持一键添加，请长按桌面空白处在卡片中心添加 Pocket';
}

export function previewRemainingSeconds(endMs, nowMs) {
  const diff = Number(endMs || 0) - Number(nowMs || 0);
  return diff > 0 ? Math.ceil(diff / 1000) : 0;
}

function createPreviewTicker(ctx, onExpire) {
  let timer = null;
  const stop = () => {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  };
  const tick = () => {
    const left = previewRemainingSeconds(
      ctx.state.fluidPreviewEndMs,
      Date.now()
    );
    if (left <= 0) {
      stop();
      onExpire();
      return;
    }
    const hidden = typeof document !== 'undefined' &&
      document.visibilityState === 'hidden';
    if (ctx.state.page === 'settings' && !hidden) {
      ctx.notify();
    }
  };
  return {
    ensure: () => {
      if (!timer && previewRemainingSeconds(
        ctx.state.fluidPreviewEndMs,
        Date.now()
      ) > 0) {
        timer = setInterval(tick, 1000);
      }
    },
    stop
  };
}

function createSurfaceSession(ctx, plugin) {
  let toggling = false;
  const invoke = (method) => {
    if (typeof plugin?.[method] !== 'function') {
      return Promise.resolve(null);
    }
    return plugin[method]();
  };
  const setPreviewEnd = (endMs) => {
    const next = Number(endMs || 0);
    if ((ctx.state.fluidPreviewEndMs || 0) !== next) {
      ctx.state = { ...ctx.state, fluidPreviewEndMs: next };
      ctx.notify();
    }
  };
  const ticker = createPreviewTicker(ctx, () => setPreviewEnd(0));
  const syncState = async () => {
    const res = await invoke('getSurfaceState');
    if (res) {
      setPreviewEnd(res.previewActive ? res.previewEndMs : 0);
    }
    ticker.ensure();
    return res;
  };
  const togglePreview = async () => {
    if (toggling) {
      return null;
    }
    toggling = true;
    try {
      const endMs = ctx.state.fluidPreviewEndMs;
      if (previewRemainingSeconds(endMs, Date.now()) > 0) {
        await invoke('stopLiveUpdate');
        ticker.stop();
        setPreviewEnd(0);
        return { stopped: true };
      }
      const res = await invoke('testLiveUpdate');
      await syncState();
      return res;
    } finally {
      toggling = false;
    }
  };
  return { invoke, syncState, togglePreview, ticker };
}

export function attachSurfaceBridge(ctx, options) {
  const s = createSurfaceSession(ctx, resolveSurfacePlugin(options));
  return Object.freeze({
    syncState: s.syncState,
    togglePreview: s.togglePreview,
    requestPinWidget: () => s.invoke('requestPinWidget'),
    destroy: () => s.ticker.stop()
  });
}
