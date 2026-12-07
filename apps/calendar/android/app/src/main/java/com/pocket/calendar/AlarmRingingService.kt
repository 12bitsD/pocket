package com.pocket.calendar

import android.app.Notification
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationManagerCompat

class AlarmRingingService : Service() {
    private val mainHandler = Handler(Looper.getMainLooper())
    private lateinit var hardware: AlarmHardwareController
    private var activeAlarmKey: String? = null
    private var ringStartMs: Long = 0L
    private var ringTitle: String = ""
    private var ringSubtitle: String = ""
    private data class QueuedAlarm(
        val key: String,
        val title: String,
        val subtitle: String
    )
    private val queuedAlarms = ArrayDeque<QueuedAlarm>()
    private val snoozeCounts = mutableMapOf<String, Int>()
    private val timeoutRunnable = Runnable { handleUnansweredTimeout() }
    private val progressRunnable = object : Runnable {
        override fun run() {
            updateRingingProgress()
        }
    }

    override fun onCreate() {
        super.onCreate()
        hardware = AlarmHardwareController(this)
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(
        intent: Intent?,
        flags: Int,
        startId: Int
    ): Int {
        val key = intent?.getStringExtra(ExactAlarmScheduler.EXTRA_ALARM_KEY)
        when (intent?.action) {
            ACTION_START_RINGING -> handleStartCommand(intent, key)
            ACTION_DISMISS_RINGING -> {
                (key ?: activeAlarmKey)?.let { snoozeCounts.remove(it) }
                finishAlarmCommand(
                    key ?: activeAlarmKey
                ) { persistRingOutcome(it, EVENT_DISMISSED) }
            }
            ACTION_SNOOZE_RINGING -> finishAlarmCommand(
                key ?: activeAlarmKey
            ) { persistSnooze(it) }
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        stopAlertSession()
        super.onDestroy()
    }

    private fun handleStartCommand(intent: Intent, key: String?) {
        if (key == null) {
            ExactAlarmScheduler.releaseHandoffWakeLock()
            stopSelf()
            return
        }
        val title = intent.getStringExtra(EXTRA_TITLE) ?: "Pocket 闹钟"
        val subtitle = intent.getStringExtra(EXTRA_SUBTITLE) ?: ""
        val prevKey = activeAlarmKey
        if (prevKey != null && prevKey != key) {
            if (queuedAlarms.none { it.key == key }) {
                queuedAlarms.addLast(QueuedAlarm(key, title, subtitle))
            }
            ExactAlarmScheduler.releaseHandoffWakeLock()
            return
        }
        startRingingSession(key, title, subtitle)
    }

    private fun finishAlarmCommand(
        key: String?,
        persist: (String) -> Unit
    ) {
        if (key == null) {
            stopRingingAndFinish(null)
            return
        }
        queuedAlarms.removeAll { it.key == key }
        persist(key)
        if (activeAlarmKey == null || activeAlarmKey == key) {
            stopRingingAndFinish(key)
        }
    }

    private fun startRingingSession(
        alarmKey: String,
        title: String,
        subtitle: String
    ) {
        stopAlertSession()
        FluidAlertService.stop(this)
        activeAlarmKey = alarmKey
        ringStartMs = System.currentTimeMillis()
        val snoozedTimes = snoozeCounts[alarmKey] ?: 0
        val snoozeTag = if (snoozedTimes > 0) {
            " · 已贪睡 $snoozedTimes 次"
        } else {
            ""
        }
        ringTitle = title
        ringSubtitle = subtitle + snoozeTag
        hardware.acquireSessionWakeLock(RING_TIMEOUT_MS + 30_000L)
        ExactAlarmScheduler.releaseHandoffWakeLock()
        AlertNotificationFactory.ensureRingingChannel(this)
        startAlarmForeground(buildCurrentRingingNotification())
        clearSnoozeState(this, alarmKey)
        scheduleNextIfRecurring(alarmKey)
        PocketWidgetProvider.refresh(this)
        hardware.startAudioAndVibration()
        mainHandler.postDelayed(timeoutRunnable, RING_TIMEOUT_MS)
        mainHandler.postDelayed(progressRunnable, PROGRESS_TICK_MS)
        launchLockscreenActivity(alarmKey, ringTitle, ringSubtitle)
    }

    private fun buildCurrentRingingNotification(): Notification {
        return AlertNotificationFactory.buildRinging(
            this,
            activeAlarmKey.orEmpty(),
            ringTitle,
            ringSubtitle,
            ringStartMs,
            System.currentTimeMillis()
        )
    }

    private fun updateRingingProgress() {
        if (activeAlarmKey == null) {
            return
        }
        runCatching {
            NotificationManagerCompat.from(this)
                .notify(NOTIFICATION_ID, buildCurrentRingingNotification())
        }
        mainHandler.postDelayed(progressRunnable, PROGRESS_TICK_MS)
    }

    private fun startAlarmForeground(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            val started = tryStartForeground(
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED
            ) || tryStartForeground(
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            )
            if (!started) {
                Log.e(TAG, "Unable to enter foreground on API 34+")
            }
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            tryStartForeground(
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            )
            return
        }
        try {
            startForeground(NOTIFICATION_ID, notification)
        } catch (err: Exception) {
            Log.e(TAG, "Unable to enter foreground", err)
        }
    }

    private fun tryStartForeground(
        notification: Notification,
        serviceType: Int
    ): Boolean {
        return try {
            startForeground(NOTIFICATION_ID, notification, serviceType)
            true
        } catch (err: Exception) {
            Log.w(TAG, "startForeground failed for type=$serviceType", err)
            false
        }
    }

    private fun scheduleNextIfRecurring(alarmKey: String) {
        val store = DirectBootAlarmStore.getInstance(this)
        val record = store.getAlarm(alarmKey) ?: return
        if (!AlarmTimeCalculator.isOneShot(record)) {
            ExactAlarmScheduler.advanceAfterRing(
                this,
                store,
                record,
                System.currentTimeMillis()
            )
        }
    }

    private fun persistRingOutcome(alarmKey: String, eventKind: String) {
        recordOutcome(this, alarmKey, eventKind)
    }

    private fun persistSnooze(alarmKey: String) {
        snoozeCounts[alarmKey] = (snoozeCounts[alarmKey] ?: 0) + 1
        val nowMs = System.currentTimeMillis()
        val snoozeMs = AlarmTimeCalculator.computeSnoozeTriggerMillis(nowMs)
        val store = DirectBootAlarmStore.getInstance(this)
        val record = store.getAlarm(alarmKey) ?: return
        val snoozed = record.copy(enabled = true, snoozeUntilMs = snoozeMs)
        val status = ExactAlarmScheduler.scheduleAlarm(this, snoozed, snoozeMs)
        val storedMs = if (status == ArmedStatus.EXECUTED) snoozeMs else null
        store.updateScheduleState(
            alarmKey,
            ScheduleStatePatch(
                activeState = AlarmActiveState.ENABLED,
                snoozeUntilMs = storedMs,
                nextTriggerMs = storedMs
            )
        )
        store.appendRingingEvent(
            entityType = record.entityType,
            entityId = record.entityId,
            eventKind = EVENT_SNOOZED,
            occurredAtMs = nowMs
        )
        if (storedMs != null) {
            FluidAlertService.startSession(
                this,
                FluidSessionSpec(
                    alarmKey = alarmKey,
                    phase = FluidAlertPhase.SNOOZE,
                    title = record.title,
                    startMs = nowMs,
                    endMs = storedMs
                )
            )
        }
    }

    private fun handleUnansweredTimeout() {
        activeAlarmKey?.let { snoozeCounts.remove(it) }
        finishAlarmCommand(activeAlarmKey) {
            persistRingOutcome(it, EVENT_MISSED)
        }
    }

    private fun stopRingingAndFinish(finishedKey: String?) {
        activeAlarmKey = null
        stopAlertSession()
        if (queuedAlarms.isNotEmpty()) {
            val next = queuedAlarms.removeFirst()
            startRingingSession(next.key, next.title, next.subtitle)
            return
        }
        RingingActivity.requestFinish(this, finishedKey)
        stopForeground(STOP_FOREGROUND_REMOVE)
        PocketWidgetProvider.refresh(this)
        stopSelf()
    }

    private fun stopAlertSession() {
        mainHandler.removeCallbacks(timeoutRunnable)
        mainHandler.removeCallbacks(progressRunnable)
        if (::hardware.isInitialized) {
            hardware.stopAll()
        }
    }

    private fun launchLockscreenActivity(
        alarmKey: String,
        title: String,
        subtitle: String
    ) {
        val intent = AlertNotificationFactory.buildRingingActivityIntent(
            this,
            alarmKey,
            title,
            subtitle
        )
        try {
            startActivity(intent)
        } catch (err: Exception) {
            Log.w(TAG, "FullScreenIntent handles lockscreen presentation", err)
        }
    }

    companion object {
        private const val TAG = "PocketAlarmSvc"
        const val CHANNEL_ID = "pocket_alarm_ringing"
        const val ACTION_START_RINGING =
            "com.pocket.calendar.ACTION_START_RINGING"
        const val ACTION_DISMISS_RINGING =
            "com.pocket.calendar.ACTION_DISMISS_RINGING"
        const val ACTION_SNOOZE_RINGING =
            "com.pocket.calendar.ACTION_SNOOZE_RINGING"
        const val EXTRA_TITLE = "alarm_title"
        const val EXTRA_SUBTITLE = "alarm_subtitle"
        const val EVENT_DISMISSED = "DISMISSED"
        const val EVENT_SNOOZED = "SNOOZED"
        const val EVENT_MISSED = "MISSED"
        private const val NOTIFICATION_ID = 4201
        const val RING_TIMEOUT_MS = 5 * 60_000L
        private const val PROGRESS_TICK_MS = 15_000L

        fun recordOutcome(
            context: Context,
            alarmKey: String,
            eventKind: String
        ) {
            val nowMs = System.currentTimeMillis()
            val store = DirectBootAlarmStore.getInstance(context)
            val record = store.getAlarm(alarmKey) ?: return
            store.appendRingingEvent(
                entityType = record.entityType,
                entityId = record.entityId,
                eventKind = eventKind,
                occurredAtMs = nowMs
            )
            ExactAlarmScheduler.advanceAfterRing(context, store, record, nowMs)
        }

        fun clearSnoozeState(context: Context, alarmKey: String) {
            val store = DirectBootAlarmStore.getInstance(context)
            val record = store.getAlarm(alarmKey) ?: return
            if (record.snoozeUntilMs == null) {
                return
            }
            ExactAlarmScheduler.cancelAlarm(context, alarmKey)
            store.updateScheduleState(
                alarmKey,
                ScheduleStatePatch(
                    activeState = AlarmActiveState.ENABLED,
                    snoozeUntilMs = null,
                    nextTriggerMs = null
                )
            )
        }

        fun buildServiceIntent(
            context: Context,
            action: String,
            alarmKey: String,
            record: AlarmRecord?
        ): Intent {
            return Intent(context, AlarmRingingService::class.java).apply {
                this.action = action
                data = Uri.parse("pocket://ring-svc/$alarmKey")
                putExtra(ExactAlarmScheduler.EXTRA_ALARM_KEY, alarmKey)
                if (record != null) {
                    putExtra(EXTRA_TITLE, record.title)
                    putExtra(EXTRA_SUBTITLE, record.subtitle)
                }
            }
        }
    }
}
