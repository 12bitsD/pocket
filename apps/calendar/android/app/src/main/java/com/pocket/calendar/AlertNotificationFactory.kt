package com.pocket.calendar

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationCompat.ProgressStyle.Segment
import androidx.core.graphics.drawable.IconCompat

data class FluidSessionSpec(
    val alarmKey: String,
    val phase: FluidAlertPhase,
    val title: String,
    val startMs: Long,
    val endMs: Long
)

object AlertNotificationFactory {
    private val PI_FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or
        PendingIntent.FLAG_IMMUTABLE

    fun ensureRingingChannel(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
            ?: return
        val channel = NotificationChannel(
            AlarmRingingService.CHANNEL_ID,
            context.getString(R.string.channel_ringing_name),
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = context.getString(R.string.channel_ringing_desc)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            setBypassDnd(true)
            setSound(null, null)
        }
        nm.createNotificationChannel(channel)
    }

    fun ensureLiveChannel(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
            ?: return
        val channel = NotificationChannel(
            FluidAlertService.CHANNEL_ID,
            context.getString(R.string.channel_fluid_name),
            NotificationManager.IMPORTANCE_DEFAULT
        ).apply {
            description = context.getString(R.string.channel_fluid_desc)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            setSound(null, null)
            enableVibration(false)
        }
        nm.createNotificationChannel(channel)
    }

    fun buildRinging(
        context: Context,
        alarmKey: String,
        title: String,
        subtitle: String,
        startMs: Long,
        nowMs: Long
    ): Notification {
        val endMs = startMs + AlarmRingingService.RING_TIMEOUT_MS
        val copy = FluidAlertPresenter.ringingCopy(
            title,
            subtitle,
            startMs,
            endMs,
            nowMs
        )
        val fullPending = PendingIntent.getActivity(
            context,
            1001,
            buildRingingActivityIntent(context, alarmKey, title, subtitle),
            PI_FLAGS
        )
        val dismissPending = PendingIntent.getService(
            context,
            1002,
            AlarmRingingService.buildServiceIntent(
                context,
                AlarmRingingService.ACTION_DISMISS_RINGING,
                alarmKey,
                null
            ),
            PI_FLAGS
        )
        val snoozePending = PendingIntent.getService(
            context,
            1003,
            AlarmRingingService.buildServiceIntent(
                context,
                AlarmRingingService.ACTION_SNOOZE_RINGING,
                alarmKey,
                null
            ),
            PI_FLAGS
        )
        return liveBuilder(context, AlarmRingingService.CHANNEL_ID, copy)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setFullScreenIntent(fullPending, true)
            .setContentIntent(fullPending)
            .addAction(0, "关闭本次", dismissPending)
            .addAction(0, "10 分钟后再响", snoozePending)
            .build()
    }

    fun buildFluid(
        context: Context,
        spec: FluidSessionSpec,
        nowMs: Long
    ): Notification {
        val copy = FluidAlertPresenter.countdownCopy(
            spec.phase,
            spec.title,
            spec.startMs,
            spec.endMs,
            nowMs
        )
        val openIntent = Intent(context, MainActivity::class.java).apply {
            data = Uri.parse("pocket://fluid/${spec.alarmKey}")
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPending = PendingIntent.getActivity(
            context,
            1101,
            openIntent,
            PI_FLAGS
        )
        val builder = liveBuilder(context, FluidAlertService.CHANNEL_ID, copy)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setContentIntent(openPending)
            .setDeleteIntent(
                servicePending(context, 1102, FluidAlertService.ACTION_HIDE)
            )
        if (spec.phase == FluidAlertPhase.SNOOZE) {
            builder.addAction(
                0,
                "立即响铃",
                servicePending(context, 1103, FluidAlertService.ACTION_RING_NOW)
            )
        }
        val stopLabel = if (spec.phase == FluidAlertPhase.SNOOZE) {
            "关闭本次"
        } else {
            "结束预览"
        }
        return builder.addAction(
            0,
            stopLabel,
            servicePending(context, 1104, FluidAlertService.ACTION_DISMISS)
        ).build()
    }

    private fun servicePending(
        context: Context,
        reqCode: Int,
        action: String
    ): PendingIntent {
        val intent = Intent(context, FluidAlertService::class.java).apply {
            this.action = action
        }
        return PendingIntent.getService(context, reqCode, intent, PI_FLAGS)
    }

    private fun liveBuilder(
        context: Context,
        channelId: String,
        copy: FluidAlertCopy
    ): NotificationCompat.Builder {
        return NotificationCompat.Builder(context, channelId)
            .setSmallIcon(R.drawable.ic_stat_pocket)
            .setColor(context.getColor(R.color.vermilion))
            .setContentTitle(copy.title)
            .setContentText(copy.detail)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setRequestPromotedOngoing(true)
            .setShortCriticalText(copy.chipText)
            .setStyle(buildProgressStyle(context, copy))
    }

    private fun buildProgressStyle(
        context: Context,
        copy: FluidAlertCopy
    ): NotificationCompat.ProgressStyle {
        val style = NotificationCompat.ProgressStyle()
        val active = context.getColor(R.color.vermilion)
        val elapsed = copy.progressPermille
            .coerceIn(0, FluidAlertPresenter.PER_MILLE)
        val remaining = FluidAlertPresenter.PER_MILLE - elapsed
        val track = context.getColor(R.color.widget_line)
        if (elapsed > 0) {
            style.addProgressSegment(Segment(elapsed).setColor(active))
        }
        if (remaining > 0) {
            style.addProgressSegment(Segment(remaining).setColor(track))
        }
        return style
            .setStyledByProgress(false)
            .setProgress(elapsed)
            .setProgressTrackerIcon(
                IconCompat.createWithResource(
                    context,
                    R.drawable.ic_stat_pocket
                )
            )
    }

    fun buildRingingActivityIntent(
        context: Context,
        alarmKey: String,
        title: String,
        subtitle: String
    ): Intent {
        val locked = DirectBootAlarmStore.getInstance(context)
            .getAlarm(alarmKey)?.locked == true
        return Intent(context, RingingActivity::class.java).apply {
            data = Uri.parse("pocket://ring/$alarmKey")
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(ExactAlarmScheduler.EXTRA_ALARM_KEY, alarmKey)
            putExtra(AlarmRingingService.EXTRA_TITLE, title)
            putExtra(AlarmRingingService.EXTRA_SUBTITLE, subtitle)
            putExtra(RingingActivity.EXTRA_LOCKED, locked)
        }
    }
}
