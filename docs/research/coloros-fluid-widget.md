# ColorOS 兼容专项调研：流体云（灵动岛）与桌面卡片

状态：**已落地精简专项 · 2026-12-07**（分支 `feat/coloros-fluid-widget`）

## 1. 通道选型结论

| 能力 | 官方专有通道 | 系统标准通道（本仓库采用） | 准入差异 |
| --- | --- | --- | --- |
| 灵动岛 / 流体云 | OPPO 潘塔纳尔 Pantanal / Seedling SDK + UPK（OML 模板） | Android 16 Live Updates（ColorOS 16+ 原生兼容） | Seedling 需 OPPO 企业认证、商务定邀分配 serviceId / intent / eventCode 并审核上架；标准 Live Updates 独立 APK 即可使用 |
| 桌面 / 负一屏卡片 | OPPO 速览（负一屏）插件卡 / 快应用卡 | 标准 `AppWidgetProvider` + `requestPinAppWidget` | 负一屏需与 OPPO 负一屏团队商务合作；标准 AppWidget 直接出现在 ColorOS 桌面卡片中心 |

本专项不集成无法在个人自托管 APK 上点亮的专有 SDK 死代码，统一走系统标准通道：

- **流体云**：覆盖「正在响铃」与「10 分钟贪睡倒计时」两个阶段，以及设置页 60 秒「预览流体云 / 结束预览」闭环。旧系统（ColorOS 14/15、Android 15 及以下）自动回退为普通通知，设置页不显示永远点不亮的待开启项。
- **桌面卡片**：升级现有「下个提醒」卡片，补齐卡片中心 `previewLayout` 预览与描述、12 小时内系统 `Chronometer` 零唤醒倒计时、2×2 / 4×2 自适应快捷新建，并支持应用内一键弹出系统添加卡片确认框。

## 2. ColorOS 16 流体云准入条件（实机复盘要点）

1. **Manifest**：声明 `android.permission.POST_PROMOTED_NOTIFICATIONS`。
2. **编译底座**：`compileSdk = 36` + `androidx.core:core-ktx:1.17.0` + AGP `8.9.1`。
   - 注意 API 36 分为 36.0 与 36.1（`SDK_INT` 均为 36）：`setRequestPromotedOngoing`、`setShortCriticalText` 属于 36.1，必须通过 `NotificationCompat` 1.17 的兼容层调用，不能直接调平台 `Notification.Builder`。
   - `NotificationManager.canPostPromotedNotifications()` 在部分 36.0 预发布固件上运行期缺失，`PermissionInspector` 使用 `runCatching` 兜底。
3. **通知构建缺一不可**：
   - `setOngoing(true)`、`setRequestPromotedOngoing(true)`、非空 `contentTitle`；
   - 富样式使用 `NotificationCompat.ProgressStyle`；
   - 禁止自定义 `RemoteViews`、禁止 `setColorized(true)`、禁止作为 `setGroupSummary(true)`；
   - 通知渠道重要性不能为 `IMPORTANCE_MIN`。
4. **胶囊只认 `shortCriticalText`**：状态栏胶囊宽度约 `96dp`（扣除图标与留白仅约 `60dp` 文本宽），宽中文字在 OPPO Sans 下极易截断。Pocket 遵循「胶囊只放核心读数」：响铃 `响铃中`，贪睡/预览仅 `9分` / `45秒` / `即将响铃`（≤4 字符）；状态与目标时刻放到展开卡的标题（`贪睡 · 标题`）与副行（`08:40 再次响铃`），避免三处重复倒计时。响铃使用 5 分钟确定性进度条（每 15 秒推进），贪睡使用确定性倒计时进度条。
5. **不要用 `setAlarmClock` 刷倒计时**：每分钟注册用户可见闹钟会触发 ColorOS「三方应用异常行为」告警。贪睡倒计时使用 `specialUse` 前台服务在分钟/秒边界更新同一通知（ID `4202`），到点由真正的 `setAlarmClock` 响铃接管；桌面卡片仅在最后 60 分钟使用系统 `Chronometer` 走秒，远期显示静态剩余时长与「今天 / 明天 / 周几」日期签，零后台唤醒。
6. **尊重用户划掉**：用户划掉流体云通知后（`setDeleteIntent`），本次会话不再强行重发，但贪睡闹钟仍按原计划准点触发。

## 3. 真机验收步骤（ColorOS 16 / 17）

1. 安装构建产物后进入「设置 → 设备闹钟权限」：
   - 确认出现第 5 项「流体云实时通知」，未开启时点「去开启」可跳转系统实时通知设置页。
   - 点「测试流体云」后按 Home 键回桌面：状态栏应出现 `2分` 胶囊，下拉通知栏与锁屏可见带 Pocket 图标的进度卡。
2. 点「测试响铃」→ 点「10 分钟后再响」：
   - 响铃停止，状态栏出现 `贪睡 10分` 胶囊；在胶囊展开卡上点「立即响铃」或「关闭本次」应立即生效并退出胶囊。
   - 在 App 内关闭该闹钟，贪睡胶囊应随之消失。
3. ADB 检查通知是否被系统提升（出现 `PROMOTED_ONGOING`）：

```bash
adb shell dumpsys notification | grep -A 12 "com.pocket.calendar"
```

4. 桌面卡片验收：
   - 「设置 → 数据与桌面 → 添加卡片」应弹出 ColorOS 固定卡片确认框；
   - 桌面长按 → 卡片中心 → Pocket Calendar，应显示暖纸风预览而非空白占位；
   - 响铃、贪睡、关闭或重启手机后，卡片上的下个提醒时刻应同步更新，后台点卡片 `+ 闹钟` / `+ 日程` 应直接弹出对应新建卡。

## 参考资料

- [Android 官方 Live Updates 指南](https://developer.android.com/develop/ui/views/notifications/live-update)
- [`NotificationCompat.ProgressStyle` API](https://developer.android.com/reference/androidx/core/app/NotificationCompat.ProgressStyle)
- [OPPO 开放平台：流体云产品介绍](https://open.oppomobile.com/documentation/page/info?id=13270) / [SeedlingSupportSDK 接入指南](https://open.oppomobile.com/documentation/page/info?id=12719)
- [OPPO 开放平台：负一屏简介](https://open.oppomobile.com/documentation/page/info?id=10214)
