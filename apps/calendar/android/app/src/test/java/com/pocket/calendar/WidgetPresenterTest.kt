package com.pocket.calendar

import java.time.LocalDateTime
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WidgetPresenterTest {
    private val zone: ZoneId = ZoneId.of("Asia/Shanghai")

    private fun msAt(isoLocal: String): Long {
        return LocalDateTime.parse(isoLocal).atZone(zone).toInstant()
            .toEpochMilli()
    }

    @Test
    fun layoutModesAdaptToLauncherCellBounds() {
        assertEquals(
            WidgetLayoutMode.WIDE,
            WidgetPresenter.resolveLayoutMode(250, 130)
        )
        assertEquals(
            WidgetLayoutMode.NARROW,
            WidgetPresenter.resolveLayoutMode(146, 146)
        )
        assertEquals(
            WidgetLayoutMode.NARROW,
            WidgetPresenter.resolveLayoutMode(250, 105)
        )
        assertEquals(
            WidgetLayoutMode.SHORT,
            WidgetPresenter.resolveLayoutMode(250, 72)
        )
    }

    @Test
    fun emptyStateUsesBrandMarkWithoutFakeClockDigits() {
        val nowMs = msAt("2026-12-07T09:00")
        val state = WidgetPresenter.present(null, nowMs, zone)
        assertFalse(state.hasAlarm)
        assertEquals("", state.timeText)
        assertEquals("POCKET", state.eyebrow)
        assertFalse(state.liveCountdown)
    }

    @Test
    fun dayTagsAndCountdownThresholdsStayCalmAndAccurate() {
        val nowMs = msAt("2026-12-07T08:00")
        val todaySoon = WidgetPresenter.present(
            NextAlarmInput("站会", msAt("2026-12-07T08:30"), false),
            nowMs,
            zone
        )
        assertEquals("今天", todaySoon.dayTag)
        assertTrue(todaySoon.liveCountdown)

        val tomorrow = WidgetPresenter.present(
            NextAlarmInput("高铁", msAt("2026-12-08T07:30"), false),
            nowMs,
            zone
        )
        assertEquals("明天", tomorrow.dayTag)
        assertFalse(tomorrow.liveCountdown)
        assertEquals("23 小时 30 分后", tomorrow.subtitle)

        val exactHour = WidgetPresenter.present(
            NextAlarmInput("午休", msAt("2026-12-07T11:00"), false),
            nowMs,
            zone
        )
        assertEquals("3 小时后", exactHour.subtitle)
        assertFalse(exactHour.liveCountdown)

        val snoozed = WidgetPresenter.present(
            NextAlarmInput("站会", msAt("2026-12-07T08:10"), true),
            nowMs,
            zone
        )
        assertEquals("贪睡中", snoozed.eyebrow)
        assertTrue(snoozed.hasAlarm)

        val nextWeek = WidgetPresenter.present(
            NextAlarmInput("复诊", msAt("2026-12-15T10:00"), false),
            nowMs,
            zone
        )
        assertEquals("12月15日", nextWeek.dayTag)
        assertEquals("8 天 2 小时后", nextWeek.subtitle)
    }
}
