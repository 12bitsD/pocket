export const UI_COPY = Object.freeze({
  pages: Object.freeze({
    agenda: '今日',
    month: '月历',
    todo: '待办',
    settings: '设置',
    search: '搜索',
    components: '组件画板'
  }),
  actions: Object.freeze({
    save: '保存',
    cancel: '取消',
    edit: '编辑',
    delete: '删除',
    undo: '撤销',
    updateNow: '立即更新',
    findSlot: '查找当日空档'
  }),
  status: Object.freeze({
    online: '已连接',
    offline: '离线',
    reconnecting: '重连中',
    syncing: '同步中',
    alarmQueued: '等待手机确认',
    alarmExecuted: '手机已设好',
    locked: '本机已锁定'
  }),
  errors: Object.freeze({
    network: '网络连接中断，请检查网络或稍后重试',
    timeout: '请求超时，请检查服务器是否可达',
    conflict: '部分离线修改与云端冲突，已恢复为最新数据',
    pastTime: '该时间已过，请选择稍晚时间或明天',
    lockedRemote: '本机锁条目仅可在手机本机修改'
  })
});
