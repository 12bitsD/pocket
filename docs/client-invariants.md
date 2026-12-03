# Pocket Calendar 客户端隐式不变量与机器校验清单

状态：**生效中 · 2026-12-04**（配套 `apps/calendar/test/properties/*.test.js` 与 `AlarmTimeCalculatorTest.kt`）

本文档把客户端在历史迭代中依赖的隐式约定显式化为可执行谓词。每条不变量均通过**有限域穷举（Bounded Exhaustive Proof）**或**带自动收缩的属性测试（`fast-check`）**持续校验；曾发现的真实反例如实记录并附回归覆盖。

## 1. 历法与重复日程展开（`domain/date-time.js`、`domain/recurrence.js`）

| ID | 不变量（形式化谓词） | 校验策略与边界 |
| --- | --- | --- |
| `INV-DATE-1` | $\forall d \in \mathbb{Z}:\ \text{dayNumberFromIso}(\text{isoFromDayNumber}(d)) = d$，且 $\text{isoFromDayNumber}(d+1) = \text{addDaysIso}(\text{iso}, 1)$ | **穷举证明**：`1900-01-01..2100-12-31` 全部 73,414 天 + `1999-12..2032-03` 跨年/闰日逐日比对 |
| `INV-REC-1` | 对任意主日程集合 $M$ 与区间 $[s,e]$，`expandMasterEvents(M,s,e)` 产生的实例集合与逐日扫描参考实现完全相等，且输出按 `(instance_date, start_hhmm, end_hhmm, event_id)` 全序排列 | **属性测试**：随机主日程（含闰年/月末/锚点在区间外）× 0–90 天窗口与参考实现比对 |
| `INV-REC-2` | 展开复杂度为 $O(\text{命中实例数} + \text{区间天数})$，不随区间长度产生逐日 `Date` 分配 | 基准门禁：`scripts/eval/eval_perf.mjs` |
| `INV-OCC-1`（历史修复 `c3f0950`） | 重复日程在第 $d$ 天的实例仅能通过 `event:{id}@{d}` 展开/操作，不影响其他日期实例 | 单测 `mobile-ux.test.js` + 实例键唯一性属性 |

## 2. 日程冲突与时间窗口（`domain/calendar-model.js`、`ui/quick-card-time.js`、`ui/inline-time-editor.js`）

| ID | 不变量（形式化谓词） | 校验策略与边界 |
| --- | --- | --- |
| `INV-CNF-1` | $\forall x \in I:\ x.\text{has\_conflict} \iff \exists y \neq x:\ y.\text{date}=x.\text{date} \land x.s < y.e \land y.s < x.e$；与输入排列无关 | **属性测试**：扫描线算法对比 $O(N^2)$ 两两相交预言机，并反转输入验证排列不变性 |
| `INV-TIME-1` | 对任意 `start, end, pick` $\in [00{:}00, 23{:}59]$ 与 `target` $\in \{\text{start}, \text{end}\}$，经鼓轮直选/微调后恒有 $0 \le \text{start} < \text{end} \le 23{:}45$，且 $\text{end}-\text{start} \ge 15\text{m}$ | **穷举证明**：$1440 \times 1440 \times 2 = 4{,}147{,}200$ 组输入全部通过 |
| `INV-TIME-2` | 改开始保持原时长平移，若 $\text{start}+\text{dur} > 23{:}45$ 则回推 `start`；快捷时长（`30m..3h`）与步进同样满足 `INV-TIME-1` | **穷举证明**：全天 `start`（0..1425）× 时长（15..240m）× 步进（±1m/±15m/±60m） |
| `INV-REM-1`（历史修复 `d3de212`） | 显式选择提醒偏移 $k$ 时，`reminder_offset_minutes` 恒等于 $\text{clamp}(\lfloor k \rfloor, 0, 1440)$；策略未变时保留原自定义偏移 | **属性测试**：越界负数、超 1440、字符串数字与全部提醒策略组合 |

## 3. 统一 Todo 与 `@` 路由（`domain/todo-model.js`、`ui/item-detail.js`）

| ID | 不变量（形式化谓词） | 校验策略与边界 |
| --- | --- | --- |
| `INV-ALM-1`（历史修复 `d3de212`） | 任意普通/已完成/停用 Todo 执行「定闹钟」确认后，恒满足 `assignee='@me' ∧ done=false ∧ enabled=true ∧ skip_next=false`，且 `todo_id` 不变 | **属性测试**：随机 `done/enabled/assignee/tags` 组合 |
| `INV-ALM-2` | 单次闹钟触发时刻必须严格晚于当前时刻（`fireMs > nowMs`）；过去时间提交一律拒绝；默认草稿取 $\ge \text{now}+15\text{m}$ 的 10 分钟刻度，`23:36` 起自动顺延次日 `07:30` | **穷举 + 属性**：全天 1,440 分钟默认草稿逐分钟验证 + 过去时刻全量拒绝 |
| `INV-ALM-3` | 单次步进跨午夜（`total >= 1440`）自动将 `once_date` 顺延对应天数，且回退不得早于 `todayIso` | **属性测试**：任意起始分钟 × `[-90, +90]` 分钟步进 |
| `INV-PARSE-1` | `ops@meta.com` 等邮箱不误判为 `@me`；`@meeting` 不抢占 `@meeting-agent`；标签归一化幂等（`normalize(normalize(x)) = normalize(x)`）、无 `#` 前缀、无首尾空白、去重且最多 8 个 | **属性测试**：任意 Unicode 前缀 + 随机标签数组 |

## 4. 同步归并、离线重放与本机锁（`state/sync-reducer.js`、`state/offline-*.js`）

| ID | 不变量（形式化谓词） | 校验策略与边界 |
| --- | --- | --- |
| `INV-SYNC-1` | `lastSeq` 单调不减；同一帧重复应用幂等（`f(f(s, x), x) = f(s, x)`） | **属性测试**：随机帧序列 |
| `INV-SYNC-2` | 低 `revision` 的写入或删除绝不覆盖更高 `revision` 的实体状态；同 `revision` 删除作为墓碑生效 | **属性测试**：严格递增版本对 |
| `INV-LOCK-1`（历史修复 `1e69cb2`） | 本机 `LOCKED` 条目离线修改入队后，无论重连前收到多少远端高版本同步帧，`reapplyOfflineOverlay` 后本机快照恒为最终生效值（`LOCK_OVERRIDE`） | **属性测试**：随机远端帧序列 + 强制 `rev=99` 远端覆盖帧 |
| `INV-QUEUE-1` | 同一实体离线队列最多保留 1 条合并后变更；离线新建后又删除的实体自动从队列与本地列表中清除，不产生幽灵 RPC | **属性测试**：随机文本新建-删除闭环 |
| `INV-KT-1` | Android 原生 `AlarmTimeCalculator`：启用且合法的周期闹钟恒有 `triggerAtMs > nowMillis`，触发时刻本地时分与星期对齐，`skipNext` 仅跳过钉住的目标槽位不滑动 | **确定性随机属性（2,000 组）**：`AlarmTimeCalculatorTest.kt`（`./gradlew testReleaseUnitTest`） |

## 5. 本次形式化校验发现并已修复的反例

1. **`INV-TIME-1` 反例 `[pick=0, start="23:45", end="00:00", target="end"]`**：异常/历史草稿在 `23:45` 时修改结束时间会产出 `23:45–23:45` 零时长日程。修复：`applyQuickCardTimePick` 与 `applyInlineTimePick` 先将异常 `start` 归一化至 `[00:00, 23:30]`。
2. **`INV-TIME-2` 反例 `start="23:45", dur=15m`**：`applyQuickCardDuration` 原实现只截断 `end` 不回推 `start`，同样可能生成零时长日程。修复：超出 `23:45` 时回推 `start = 23:45 - dur`，与开始鼓轮行为对称。
3. **`INV-PARSE-1` 反例 `["# !"]`**：`normalizeTodoTags` 先 `trim()` 再剥离 `#`，暴露出前导空格 `' !'`，导致二次归一化结果不一致（非幂等）。修复：剥离 `#` 后再次 `trim()`。
4. **UI 样式契约反例（原位改提醒无高亮）**：`inline-editors.js` 使用 `button.tray-btn[aria-pressed]`，而样式表仅匹配已废弃的 `.choice input:checked + span`。修复：清理死规则并改为 `.seg-choices .tray-btn[aria-pressed="true"]`。
