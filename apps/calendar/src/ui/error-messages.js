const NETWORK_ERROR_RE = new RegExp(
  'failed to fetch|networkerror|load failed|econnreset|' +
    'connection reset|network request failed',
  'i'
);
const TIMEOUT_ERROR_RE = /timeout|timed out|aborted/i;
const RPC_ERROR_COPY = Object.freeze({
  CLOUD_LOCKED: '本机锁条目仅可在手机本机修改',
  INVALID_NAMESPACE: '命名空间格式不正确（小写字母/数字开头）',
  UNAUTHORIZED: '访问凭据无效或已过期，请重新连接',
  REVISION_CONFLICT: '该条目已在其他设备更新，请刷新后重试',
  NOT_FOUND: '该条目已不存在，可能已被删除'
});

export function formatUiError(err) {
  const code = String(err?.code || '');
  if (RPC_ERROR_COPY[code]) {
    return RPC_ERROR_COPY[code];
  }
  const raw = String(err?.message || err || '');
  if (NETWORK_ERROR_RE.test(raw)) {
    return '网络连接中断，请检查网络或稍后重试';
  }
  if (TIMEOUT_ERROR_RE.test(raw)) {
    return '请求超时，请检查服务器是否可达';
  }
  if (/^[ -~]+$/.test(raw) && raw.length > 3) {
    return '操作未完成，请检查网络或稍后重试';
  }
  return raw || '操作失败，请稍后重试';
}
