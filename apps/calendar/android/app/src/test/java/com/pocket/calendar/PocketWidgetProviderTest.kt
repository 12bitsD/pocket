package com.pocket.calendar

import android.appwidget.AppWidgetManager
import android.os.Bundle
import android.view.ContextThemeWrapper
import android.view.View
import android.widget.FrameLayout
import android.widget.RemoteViews
import android.widget.TextView
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class PocketWidgetProviderTest {
    @Test
    fun initialLayoutInflatesUnderRemoteViewsFilter() {
        val context = RuntimeEnvironment.getApplication()
        val views = RemoteViews(context.packageName, R.layout.pocket_widget)
        val inflated = views.apply(context, FrameLayout(context))
        assertEquals(R.id.widget_root, inflated.id)
    }

    @Test
    fun widgetInflatesUnderBareHostThemeWithoutAppThemeAttrs() {
        val app = RuntimeEnvironment.getApplication()
        val host = ContextThemeWrapper(app, 0)
        val views = RemoteViews(app.packageName, R.layout.pocket_widget)
        val inflated = views.apply(host, FrameLayout(host))
        assertEquals(R.id.widget_root, inflated.id)
    }

    @Test
    fun emptyAndUpcomingStatesRenderAcrossLauncherCellSizes() {
        val context = RuntimeEnvironment.getApplication()
        val mgr = AppWidgetManager.getInstance(context)
        val shadow = shadowOf(mgr)
        shadow.setAlwaysRecreateViewsDuringUpdate(true)
        val emptyId = shadow.createWidget(
            PocketWidgetProvider::class.java,
            R.layout.pocket_widget
        )
        val emptyView = shadow.getViewFor(emptyId)
        val emptyTitle = emptyView.findViewById<TextView>(R.id.widget_title)
        assertEquals("暂无待响提醒", emptyTitle.text.toString())
        assertEquals(
            View.GONE,
            emptyView.findViewById<View>(R.id.widget_time).visibility
        )

        DirectBootAlarmStore.getInstance(context).upsertAlarm(
            AlarmRecord(
                alarmKey = "todo:widget",
                entityType = "todo",
                entityId = "widget",
                title = "ColorOS 站会",
                subtitle = "daily",
                scheduleKind = "daily",
                timeHhmm = "09:30",
                nextTriggerMs = System.currentTimeMillis() + 10 * 60_000L
            )
        )
        val sizes = listOf(250 to 130, 146 to 146, 250 to 72)
        for ((w, h) in sizes) {
            val id = shadow.createWidget(
                PocketWidgetProvider::class.java,
                R.layout.pocket_widget
            )
            val options = Bundle().apply {
                putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, w)
                putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, h)
            }
            PocketWidgetProvider().onAppWidgetOptionsChanged(
                context, mgr, id, options
            )
            val rendered = shadow.getViewFor(id)
            val narrow = w < 210 || (h in 96..117)
            val titleId = if (narrow) {
                R.id.widget_title_compact
            } else {
                R.id.widget_title
            }
            assertEquals(
                "ColorOS 站会",
                rendered.findViewById<TextView>(titleId).text.toString()
            )
        }
    }
}
