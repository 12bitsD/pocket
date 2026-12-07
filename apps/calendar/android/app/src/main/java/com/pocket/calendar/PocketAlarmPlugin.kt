package com.pocket.calendar

import android.content.Intent
import android.net.Uri
import android.view.HapticFeedbackConstants
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.net.SocketException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLException
import org.json.JSONObject

@CapacitorPlugin(name = "PocketAlarm")
class PocketAlarmPlugin : Plugin() {
    private val syncExecutor = Executors.newSingleThreadExecutor()
    private val updateExecutor = ThreadPoolExecutor(
        0,
        1,
        30L,
        TimeUnit.SECONDS,
        LinkedBlockingQueue()
    ).apply { allowCoreThreadTimeOut(true) }

    @PluginMethod
    fun syncAlarms(call: PluginCall) {
        val rawAlarms = call.getArray("alarms") ?: JSArray()
        syncExecutor.execute {
            runSyncAlarms(call, rawAlarms)
        }
    }

    private fun runSyncAlarms(call: PluginCall, rawAlarms: JSArray) {
        val store = DirectBootAlarmStore.getInstance(context)
        val existingByKey = store.listAllAlarms().associateBy { it.alarmKey }
        val nowMs = System.currentTimeMillis()
        val incomingKeys = mutableSetOf<String>()
        val results = JSArray()

        for (i in 0 until rawAlarms.length()) {
            val item = rawAlarms.optJSONObject(i) ?: continue
            val parsed = parseIncomingRecord(item, existingByKey, nowMs)
                ?: continue
            incomingKeys.add(parsed.alarmKey)
            val (status, storedTrigger) = ExactAlarmScheduler.reconcileAlarm(
                context,
                store,
                parsed,
                nowMs
            )
            results.put(buildSyncResultJson(parsed, status, storedTrigger))
        }

        val obsoleteKeys = existingByKey.keys - incomingKeys
        for (obsoleteKey in obsoleteKeys) {
            ExactAlarmScheduler.cancelAlarm(context, obsoleteKey)
        }
        store.deleteAlarmsByKeys(obsoleteKeys)
        FluidAlertService.syncWithStore(context)
        PocketWidgetProvider.refresh(context)
        call.resolve(JSObject().apply { put("results", results) })
    }

    @PluginMethod
    fun consumeLaunchAction(call: PluginCall) {
        val host = activity as? MainActivity
        val action = host?.consumePendingCreateAction().orEmpty()
        call.resolve(JSObject().apply { put("action", action) })
    }

    @PluginMethod
    fun consumeLaunchExtras(call: PluginCall) {
        val host = activity as? MainActivity
        val shared = host?.consumePendingSharedText().orEmpty()
        val target = host?.consumePendingOpenItem()
        call.resolve(
            JSObject().apply {
                put("sharedText", shared)
                put("kind", target?.first.orEmpty())
                put("id", target?.second.orEmpty())
            }
        )
    }

    @PluginMethod
    fun tickHaptic(call: PluginCall) {
        val view = bridge?.webView
        if (view == null) {
            call.resolve(JSObject().apply { put("ticked", false) })
            return
        }
        activity?.runOnUiThread {
            val ticked = view.performHapticFeedback(
                HapticFeedbackConstants.CLOCK_TICK
            )
            call.resolve(JSObject().apply { put("ticked", ticked) })
        } ?: call.resolve(JSObject().apply { put("ticked", false) })
    }

    @PluginMethod
    fun drainRingingEvents(call: PluginCall) {
        val store = DirectBootAlarmStore.getInstance(context)
        val events = JSArray()
        for (record in store.drainRingingEvents()) {
            events.put(
                JSObject().apply {
                    put("id", record.id)
                    put("entityType", record.entityType)
                    put("entityId", record.entityId)
                    put("eventKind", record.eventKind)
                    put("occurredAtMs", record.occurredAtMs)
                }
            )
        }
        call.resolve(JSObject().apply { put("events", events) })
    }

    @PluginMethod
    override fun checkPermissions(call: PluginCall) {
        val perms = PermissionInspector.inspect(context)
        call.resolve(
            JSObject().apply {
                put("exactAlarm", perms.exactAlarm)
                put("notifications", perms.notifications)
                put("fullScreenIntent", perms.fullScreenIntent)
                put("batteryOptimization", perms.batteryOptimization)
                put("liveUpdatesSupported", perms.liveUpdatesSupported)
                put("liveUpdates", perms.liveUpdates)
            }
        )
    }

    @PluginMethod
    fun openPermissionSettings(call: PluginCall) {
        val target = call.getString("target") ?: ""
        val host = activity as? MainActivity
        if (target == "notifications" &&
            host?.requestNotificationPermissionIfNeeded() == true
        ) {
            call.resolve(
                JSObject().apply {
                    put("opened", true)
                    put("target", target)
                }
            )
            return
        }
        val opened = PermissionInspector.openSettings(context, target)
        call.resolve(
            JSObject().apply {
                put("opened", opened)
                put("target", target)
            }
        )
    }

    @PluginMethod
    fun setSystemTheme(call: PluginCall) {
        val dark = call.getString("theme") == "black"
        val host = activity as? MainActivity
        if (host == null) {
            call.resolve(JSObject().apply { put("applied", false) })
            return
        }
        host.runOnUiThread {
            host.applySystemBars(dark)
            call.resolve(JSObject().apply { put("applied", true) })
        }
    }

    @PluginMethod
    fun getAppInfo(call: PluginCall) {
        val info = AppUpdateInstaller.getInstalledInfo(context)
        call.resolve(
            JSObject().apply {
                put("versionName", info.versionName)
                put("versionCode", info.versionCode)
                put("canInstallUpdates", info.canInstallUpdates)
            }
        )
    }

    @PluginMethod
    fun installAppUpdate(call: PluginCall) {
        val url = call.getString("url")?.trim().orEmpty()
        if (url.isEmpty()) {
            call.reject("Missing update download URL")
            return
        }
        val spec = UpdateInstallSpec(
            downloadUrl = url,
            namespace = call.getString("namespace")?.trim().orEmpty(),
            expectedSha256 = call.getString("sha256")?.trim().orEmpty(),
            versionName = call.getString("versionName")?.trim().orEmpty()
        )
        updateExecutor.execute {
            try {
                val res = AppUpdateInstaller.downloadAndInstall(
                    context,
                    spec
                ) { pct ->
                    notifyListeners(
                        "updateProgress",
                        JSObject().apply { put("percent", pct) }
                    )
                }
                call.resolve(
                    JSObject().apply {
                        put("status", res.status)
                        put("sha256", res.sha256)
                    }
                )
            } catch (err: Exception) {
                call.reject(describeUpdateError(err), err)
            }
        }
    }

    private fun describeUpdateError(err: Exception): String {
        return when (err) {
            is UnknownHostException -> "无法连接服务器，请检查网络或域名"
            is SocketTimeoutException -> "下载超时，请检查网络后重试"
            is SocketException -> "网络连接中断，请切换网络或稍后重试"
            is SSLException -> "安全连接失败，请检查证书或系统时间"
            else -> err.message ?: "应用更新失败，请稍后重试"
        }
    }

    @PluginMethod
    fun testRing(call: PluginCall) {
        val delaySeconds = (call.getInt("delaySeconds") ?: 0)
            .coerceIn(0, 120)
        val testRec = AlarmRecord(
            alarmKey = "test:preview",
            entityType = "todo",
            entityId = "test_preview",
            title = "Pocket 闹钟测试",
            subtitle = "验证声音、震动与锁屏弹窗",
            scheduleKind = "once",
            timeHhmm = "00:00",
            timezone = "Asia/Shanghai"
        )
        if (delaySeconds > 0) {
            val triggerMs = System.currentTimeMillis() + delaySeconds * 1_000L
            DirectBootAlarmStore.getInstance(context).upsertAlarm(testRec)
            val armed = ExactAlarmScheduler.scheduleAlarm(
                context, testRec, triggerMs
            )
            if (armed == ArmedStatus.FAILED) {
                call.reject("缺少精确闹钟权限，无法预约锁屏测试")
                return
            }
            call.resolve(
                JSObject().apply {
                    put("started", true)
                    put("scheduled", true)
                }
            )
            return
        }
        val svcIntent = AlarmRingingService.buildServiceIntent(
            context,
            AlarmRingingService.ACTION_START_RINGING,
            testRec.alarmKey,
            testRec
        )
        try {
            ContextCompat.startForegroundService(context, svcIntent)
            call.resolve(JSObject().apply { put("started", true) })
        } catch (err: Exception) {
            call.reject("Failed to trigger test alarm", err)
        }
    }

    @PluginMethod
    fun openExternalUrl(call: PluginCall) {
        val url = call.getString("url")?.trim().orEmpty()
        if (url.isEmpty()) {
            call.reject("Missing external URL")
            return
        }
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        call.resolve(JSObject().apply { put("opened", true) })
    }

    private fun buildSyncResultJson(
        parsed: AlarmRecord,
        status: ArmedStatus,
        storedTrigger: Long?
    ): JSObject {
        return JSObject().apply {
            put("alarmKey", parsed.alarmKey)
            put("entityType", parsed.entityType)
            put("entityId", parsed.entityId)
            put("status", status.name)
            if (storedTrigger != null) {
                put("nextTriggerMs", storedTrigger)
            } else {
                put("nextTriggerMs", JSObject.NULL)
            }
        }
    }

    private fun parseIncomingRecord(
        obj: JSONObject,
        existingByKey: Map<String, AlarmRecord>,
        nowMs: Long
    ): AlarmRecord? {
        val entityType = obj.optString("entityType", "").trim()
        val entityId = obj.optString("entityId", "").trim()
        if (entityType.isEmpty() || entityId.isEmpty()) {
            return null
        }
        val fallbackKey = "$entityType:$entityId"
        val alarmKey = obj.optString("alarmKey", fallbackKey).trim()
        val enabled = obj.optBoolean("enabled", true)
        val skipNext = obj.optBoolean("skipNext", false)
        val existing = existingByKey[alarmKey]
        val snoozeMs = existing?.snoozeUntilMs?.takeIf { enabled && it > nowMs }
        val skipTarget = existing?.skipTargetMs?.takeIf { enabled && skipNext }
        return AlarmRecord(
            alarmKey = alarmKey,
            entityType = entityType,
            entityId = entityId,
            title = obj.optString("title", "Pocket 闹钟"),
            subtitle = obj.optString("subtitle", ""),
            scheduleKind = optCleanString(obj, "scheduleKind"),
            timeHhmm = optCleanString(obj, "timeHhmm"),
            onceDate = optCleanString(obj, "onceDate"),
            weeklyDow = optIntOrNull(obj, "weeklyDow", 5),
            repeatRule = optCleanString(obj, "repeatRule"),
            eventDate = optCleanString(obj, "eventDate"),
            startHhmm = optCleanString(obj, "startHhmm"),
            repeatUntil = optCleanString(obj, "repeatUntil"),
            excludedDates = optStringList(obj, "excludedDates"),
            reminderOffsetMinutes = obj.optInt("reminderOffsetMinutes", 0),
            timezone = optCleanString(obj, "timezone") ?: "Asia/Shanghai",
            skipNext = skipNext,
            skipTargetMs = skipTarget,
            enabled = enabled,
            snoozeUntilMs = snoozeMs,
            nextTriggerMs = null,
            locked = obj.optBoolean("locked", false)
        )
    }

    private fun optIntOrNull(
        obj: JSONObject,
        key: String,
        fallback: Int
    ): Int? {
        if (obj.isNull(key)) {
            return null
        }
        return obj.optInt(key, fallback)
    }

    private fun optStringList(obj: JSONObject, key: String): List<String> {
        val arr = obj.optJSONArray(key) ?: return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val v = arr.optString(i, "").trim()
                if (v.isNotEmpty()) add(v)
            }
        }
    }

    private fun optCleanString(obj: JSONObject, key: String): String? {
        if (obj.isNull(key)) {
            return null
        }
        val value = obj.optString(key, "").trim()
        return value.ifEmpty { null }
    }
}
