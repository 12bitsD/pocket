package com.pocket.calendar

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

enum class FluidAlertPhase {
    RINGING,
    SNOOZE,
    PREVIEW
}

data class FluidAlertCopy(
    val title: String,
    val detail: String,
    val chipText: String,
    val progressPermille: Int
)

object FluidAlertPresenter {
    const val PER_MILLE = 1000
    private const val MAX_CHIP_CHARS = 4
    private val TIME_FMT: DateTimeFormatter =
        DateTimeFormatter.ofPattern("HH:mm")

    fun ringingCopy(
        title: String,
        subtitle: String,
        startMs: Long,
        endMs: Long,
        nowMs: Long
    ): FluidAlertCopy {
        return FluidAlertCopy(
            title = title,
            detail = subtitle.ifBlank { "正在响铃" },
            chipText = "响铃中",
            progressPermille = progressPermille(startMs, endMs, nowMs)
        )
    }

    fun countdownCopy(
        phase: FluidAlertPhase,
        title: String,
        startMs: Long,
        endMs: Long,
        nowMs: Long,
        zone: ZoneId = ZoneId.systemDefault()
    ): FluidAlertCopy {
        val remainingMs = (endMs - nowMs).coerceAtLeast(0L)
        val (heading, detail) = countdownText(phase, title, endMs, zone)
        return FluidAlertCopy(
            title = heading,
            detail = detail,
            chipText = countdownChip(remainingMs),
            progressPermille = progressPermille(startMs, endMs, nowMs)
        )
    }

    private fun countdownText(
        phase: FluidAlertPhase,
        title: String,
        endMs: Long,
        zone: ZoneId
    ): Pair<String, String> {
        if (phase == FluidAlertPhase.SNOOZE) {
            val zoned = Instant.ofEpochMilli(endMs).atZone(zone)
            return "贪睡 · $title" to "${zoned.format(TIME_FMT)} 再次响铃"
        }
        return title to "回到桌面查看状态栏胶囊与进度卡"
    }

    fun countdownChip(remainingMs: Long): String {
        return buildRawChip(remainingMs).take(MAX_CHIP_CHARS)
    }

    private fun buildRawChip(remainingMs: Long): String {
        if (remainingMs <= 0L) {
            return "即将响铃"
        }
        val seconds = (remainingMs + 999L) / 1_000L
        if (seconds < 60L) {
            return "${seconds}秒"
        }
        val minutes = (remainingMs + 59_999L) / 60_000L
        return "${minutes}分"
    }

    fun progressPermille(startMs: Long, endMs: Long, nowMs: Long): Int {
        val span = endMs - startMs
        if (span <= 0L) {
            return PER_MILLE
        }
        val elapsed = (nowMs - startMs).coerceIn(0L, span)
        return ((elapsed * PER_MILLE) / span).toInt()
    }
}
