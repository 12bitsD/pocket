package com.pocket.calendar

import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class FluidAlertPresenterTest {
    private val zone: ZoneId = ZoneId.of("Asia/Shanghai")

    @Test
    fun ringingCopyUsesDeterminateProgressWithinTimeoutWindow() {
        val startMs = 1_000_000L
        val endMs = startMs + 300_000L
        val copy = FluidAlertPresenter.ringingCopy(
            "晨间站会",
            "",
            startMs,
            endMs,
            startMs + 150_000L
        )
        assertEquals("响铃中", copy.chipText)
        assertEquals("正在响铃", copy.detail)
        assertEquals(500, copy.progressPermille)
    }

    @Test
    fun snoozeChipStaysCompactAndComplementsAbsoluteWakeTime() {
        for (secondsLeft in -5L..605L) {
            val chip = FluidAlertPresenter.countdownChip(secondsLeft * 1_000L)
            assertTrue(
                "chip too long at ${secondsLeft}s: $chip",
                chip.length <= 4
            )
        }
        assertEquals("10分", FluidAlertPresenter.countdownChip(600_000L))
        assertEquals("1分", FluidAlertPresenter.countdownChip(60_000L))
        assertEquals("59秒", FluidAlertPresenter.countdownChip(59_000L))
        assertEquals("即将响铃", FluidAlertPresenter.countdownChip(0L))

        val endMs = java.time.LocalDateTime.of(2026, 12, 7, 8, 40)
            .atZone(zone).toInstant().toEpochMilli()
        val copy = FluidAlertPresenter.countdownCopy(
            FluidAlertPhase.SNOOZE,
            "晨间站会",
            endMs - 600_000L,
            endMs,
            endMs - 540_000L,
            zone
        )
        assertEquals("贪睡 · 晨间站会", copy.title)
        assertEquals("08:40 再次响铃", copy.detail)
        assertEquals("9分", copy.chipText)
    }

    @Test
    fun countdownProgressIsClampedAndMonotonic() {
        val startMs = 1_000_000L
        val endMs = startMs + 600_000L
        assertEquals(
            0,
            FluidAlertPresenter.progressPermille(startMs, endMs, startMs - 1L)
        )
        assertEquals(
            500,
            FluidAlertPresenter.progressPermille(
                startMs,
                endMs,
                startMs + 300_000L
            )
        )
        assertEquals(
            1000,
            FluidAlertPresenter.progressPermille(startMs, endMs, endMs + 1L)
        )
        assertEquals(
            1000,
            FluidAlertPresenter.progressPermille(endMs, endMs, endMs)
        )
        val preview = FluidAlertPresenter.countdownCopy(
            FluidAlertPhase.PREVIEW,
            "预览",
            startMs,
            endMs,
            endMs - 90_000L,
            zone
        )
        assertEquals("2分", preview.chipText)
        assertEquals("预览", preview.title)
    }
}
