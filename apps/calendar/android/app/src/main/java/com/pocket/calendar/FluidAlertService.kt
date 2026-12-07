package com.pocket.calendar

import android.app.Notification
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

class FluidAlertService : Service() {
    private val handler = Handler(Looper.getMainLooper())
    private var session: FluidSessionSpec? = null
    private var hiddenToken: String? = null
    private var lastCopyKey: String? = null
    private val tickRunnable = object : Runnable {
        override fun run() {
            refreshTick()
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(
        intent: Intent?,
        flags: Int,
        startId: Int
    ): Int {
        when (intent?.action) {
            ACTION_START -> handleStart(parseSpec(intent))
            ACTION_HIDE -> handleHide()
            ACTION_RING_NOW -> handleRingNow()
            ACTION_DISMISS -> handleDismiss()
            else -> if (session == null) stopSelf()
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        handler.removeCallbacks(tickRunnable)
        session = null
        activeSpec = null
        super.onDestroy()
    }

    private fun handleStart(spec: FluidSessionSpec?) {
        if (spec == null || spec.endMs <= System.currentTimeMillis()) {
            finishSession()
            return
        }
        if (hiddenToken == sessionToken(spec)) {
            finishSession()
            return
        }
        AlertNotificationFactory.ensureLiveChannel(this)
        val notification = AlertNotificationFactory.buildFluid(
            this,
            spec,
            System.currentTimeMillis()
        )
        if (!enterForeground(notification)) {
            finishSession()
            return
        }
        session = spec
        activeSpec = spec
        lastCopyKey = copyKeyOf(spec, System.currentTimeMillis())
        handler.removeCallbacks(tickRunnable)
        scheduleNextTick(spec.endMs)
        PocketWidgetProvider.refresh(this)
    }

    private fun enterForeground(notification: Notification): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
            true
        } catch (err: Exception) {
            Log.w(TAG, "Unable to enter fluid foreground", err)
            false
        }
    }

    private fun refreshTick() {
        val cur = session ?: return
        val nowMs = System.currentTimeMillis()
        if (nowMs >= cur.endMs || !isSessionStillValid(cur)) {
            finishSession()
            return
        }
        val copyKey = copyKeyOf(cur, nowMs)
        if (copyKey != lastCopyKey) {
            lastCopyKey = copyKey
            val notification = AlertNotificationFactory.buildFluid(
                this,
                cur,
                nowMs
            )
            runCatching {
                NotificationManagerCompat.from(this)
                    .notify(NOTIFICATION_ID, notification)
            }
            PocketWidgetProvider.refresh(this)
        }
        scheduleNextTick(cur.endMs)
    }

    private fun isSessionStillValid(cur: FluidSessionSpec): Boolean {
        if (cur.phase != FluidAlertPhase.SNOOZE) {
            return true
        }
        return isSnoozeActive(this, cur.alarmKey, cur.endMs)
    }

    private fun copyKeyOf(spec: FluidSessionSpec, nowMs: Long): String {
        val copy = FluidAlertPresenter.countdownCopy(
            spec.phase,
            spec.title,
            spec.startMs,
            spec.endMs,
            nowMs
        )
        return "${copy.chipText}|${copy.detail}"
    }

    private fun scheduleNextTick(endMs: Long) {
        val nowMs = System.currentTimeMillis()
        val remaining = (endMs - nowMs).coerceAtLeast(50L)
        val unit = if (remaining > 60_000L) 60_000L else 1_000L
        val delayMs = (unit - (nowMs % unit) + 20L).coerceAtMost(remaining)
        handler.postDelayed(tickRunnable, delayMs)
    }

    private fun handleHide() {
        hiddenToken = session?.let { sessionToken(it) }
        finishSession()
    }

    private fun handleDismiss() {
        val cur = session
        if (cur?.phase == FluidAlertPhase.SNOOZE) {
            AlarmRingingService.recordOutcome(
                this,
                cur.alarmKey,
                AlarmRingingService.EVENT_DISMISSED
            )
        }
        finishSession()
    }

    private fun handleRingNow() {
        val cur = session ?: return
        val store = DirectBootAlarmStore.getInstance(this)
        val record = store.getAlarm(cur.alarmKey) ?: run {
            finishSession()
            return
        }
        val svcIntent = AlarmRingingService.buildServiceIntent(
            this,
            AlarmRingingService.ACTION_START_RINGING,
            cur.alarmKey,
            record
        )
        val started = try {
            ContextCompat.startForegroundService(this, svcIntent)
            true
        } catch (err: Exception) {
            Log.w(TAG, "Unable to hand off to ringing service", err)
            false
        }
        if (started) {
            finishSession()
        }
    }

    private fun finishSession() {
        handler.removeCallbacks(tickRunnable)
        session = null
        activeSpec = null
        stopForeground(STOP_FOREGROUND_REMOVE)
        getSystemService(NotificationManager::class.java)
            ?.cancel(NOTIFICATION_ID)
        PocketWidgetProvider.refresh(this)
        stopSelf()
    }

    companion object {
        private const val TAG = "PocketFluidSvc"
        const val CHANNEL_ID = "pocket_fluid_live"
        const val ACTION_START = "com.pocket.calendar.FLUID_START"
        const val ACTION_HIDE = "com.pocket.calendar.FLUID_HIDE"
        const val ACTION_RING_NOW = "com.pocket.calendar.FLUID_RING_NOW"
        const val ACTION_DISMISS = "com.pocket.calendar.FLUID_DISMISS"
        const val PREVIEW_DURATION_MS = 60_000L
        private const val NOTIFICATION_ID = 4202
        private const val EXTRA_PHASE = "fluid_phase"
        private const val EXTRA_START_MS = "fluid_start_ms"
        private const val EXTRA_END_MS = "fluid_end_ms"

        @Volatile
        private var activeSpec: FluidSessionSpec? = null

        fun activeSession(): FluidSessionSpec? {
            val cur = activeSpec ?: return null
            return cur.takeIf { it.endMs > System.currentTimeMillis() }
        }

        private fun sessionToken(spec: FluidSessionSpec): String {
            return "${spec.alarmKey}@${spec.endMs}"
        }

        fun startSession(context: Context, spec: FluidSessionSpec): Boolean {
            if (!PermissionInspector.inspect(context).notifications) {
                return false
            }
            val intent = Intent(context, FluidAlertService::class.java).apply {
                action = ACTION_START
                putExtra(ExactAlarmScheduler.EXTRA_ALARM_KEY, spec.alarmKey)
                putExtra(EXTRA_PHASE, spec.phase.name)
                putExtra(AlarmRingingService.EXTRA_TITLE, spec.title)
                putExtra(EXTRA_START_MS, spec.startMs)
                putExtra(EXTRA_END_MS, spec.endMs)
            }
            return try {
                ContextCompat.startForegroundService(context, intent)
                true
            } catch (err: Exception) {
                Log.w(TAG, "Unable to start fluid session", err)
                false
            }
        }

        fun syncWithStore(context: Context) {
            val cur = activeSession() ?: return
            if (cur.phase != FluidAlertPhase.SNOOZE) {
                return
            }
            if (!isSnoozeActive(context, cur.alarmKey, cur.endMs)) {
                stop(context)
            }
        }

        private fun isSnoozeActive(
            context: Context,
            alarmKey: String,
            endMs: Long
        ): Boolean {
            val record = DirectBootAlarmStore.getInstance(context)
                .getAlarm(alarmKey)
            return record?.enabled == true && record.snoozeUntilMs == endMs
        }

        fun stop(context: Context) {
            val intent = Intent(context, FluidAlertService::class.java)
            if (!context.stopService(intent)) {
                return
            }
            activeSpec = null
            context.getSystemService(NotificationManager::class.java)
                ?.cancel(NOTIFICATION_ID)
            PocketWidgetProvider.refresh(context)
        }

        private fun parseSpec(intent: Intent): FluidSessionSpec? {
            val key = intent.getStringExtra(ExactAlarmScheduler.EXTRA_ALARM_KEY)
                ?: return null
            val phase = runCatching {
                FluidAlertPhase.valueOf(
                    intent.getStringExtra(EXTRA_PHASE).orEmpty()
                )
            }.getOrNull() ?: return null
            return FluidSessionSpec(
                alarmKey = key,
                phase = phase,
                title = intent.getStringExtra(AlarmRingingService.EXTRA_TITLE)
                    ?: "Pocket 提醒",
                startMs = intent.getLongExtra(EXTRA_START_MS, 0L),
                endMs = intent.getLongExtra(EXTRA_END_MS, 0L)
            )
        }
    }
}
