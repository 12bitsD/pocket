package com.pocket.calendar

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit

data class NextAlarmInput(
    val title: String,
    val triggerMs: Long,
    val isSnoozed: Boolean
)

data class WidgetViewState(
    val hasAlarm: Boolean,
    val eyebrow: String,
    val dayTag: String,
    val timeText: String,
    val title: String,
    val subtitle: String,
    val liveCountdown: Boolean
)

enum class WidgetLayoutMode {
    WIDE,
    NARROW,
    SHORT
}

object WidgetPresenter {
    const val LIVE_COUNTDOWN_WINDOW_MS = 60 * 60_000L
    private val TIME_FMT: DateTimeFormatter =
        DateTimeFormatter.ofPattern("HH:mm")
    private val MD_FMT: DateTimeFormatter =
        DateTimeFormatter.ofPattern("M月d日")
    private val WEEKDAYS = listOf(
        "周日", "周一", "周二", "周三", "周四", "周五", "周六"
    )

    fun resolveLayoutMode(minWidthDp: Int, minHeightDp: Int): WidgetLayoutMode {
        if (minHeightDp < 96) {
            return WidgetLayoutMode.SHORT
        }
        if (minWidthDp < 210 || minHeightDp < 118) {
            return WidgetLayoutMode.NARROW
        }
        return WidgetLayoutMode.WIDE
    }

    fun present(
        next: NextAlarmInput?,
        nowMs: Long,
        zone: ZoneId
    ): WidgetViewState {
        if (next == null) {
            return WidgetViewState(
                hasAlarm = false,
                eyebrow = "POCKET",
                dayTag = "",
                timeText = "",
                title = "暂无待响提醒",
                subtitle = "轻触快速新建提醒",
                liveCountdown = false
            )
        }
        val now = Instant.ofEpochMilli(nowMs).atZone(zone)
        val trigger = Instant.ofEpochMilli(next.triggerMs).atZone(zone)
        val remainingMs = (next.triggerMs - nowMs).coerceAtLeast(0L)
        val live = remainingMs in 1..LIVE_COUNTDOWN_WINDOW_MS
        return WidgetViewState(
            hasAlarm = true,
            eyebrow = if (next.isSnoozed) "贪睡中" else "下个提醒",
            dayTag = formatDayTag(trigger.toLocalDate(), now.toLocalDate()),
            timeText = trigger.format(TIME_FMT),
            title = next.title,
            subtitle = resolveSubtitle(remainingMs, live),
            liveCountdown = live
        )
    }

    private fun resolveSubtitle(remainingMs: Long, live: Boolean): String {
        if (remainingMs <= 0L) {
            return "即将响铃"
        }
        if (live) {
            return ""
        }
        return formatStaticRemaining(remainingMs)
    }

    fun formatDayTag(target: LocalDate, today: LocalDate): String {
        val days = ChronoUnit.DAYS.between(today, target)
        return when {
            days <= 0L -> "今天"
            days == 1L -> "明天"
            days == 2L -> "后天"
            days < 7L -> WEEKDAYS[target.dayOfWeek.value % 7]
            else -> target.format(MD_FMT)
        }
    }

    fun formatStaticRemaining(remainingMs: Long): String {
        val mins = (remainingMs + 59_999L) / 60_000L
        val days = mins / 1_440L
        val hours = (mins % 1_440L) / 60L
        val remMins = mins % 60L
        if (days > 0L) {
            val hPart = if (hours > 0L) " $hours 小时" else ""
            return "$days 天${hPart}后"
        }
        if (hours > 0L) {
            val mPart = if (remMins > 0L) " $remMins 分" else ""
            return "$hours 小时${mPart}后"
        }
        return "$mins 分钟后"
    }
}
