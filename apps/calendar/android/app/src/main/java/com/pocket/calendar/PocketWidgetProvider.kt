package com.pocket.calendar

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

class PocketWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        for (id in appWidgetIds) {
            appWidgetManager.updateAppWidget(id, buildViews(context))
        }
    }

    companion object {
        private val TIME_FMT: DateTimeFormatter =
            DateTimeFormatter.ofPattern("HH:mm")

        fun refresh(context: Context) {
            val mgr = AppWidgetManager.getInstance(context) ?: return
            val name = ComponentName(context, PocketWidgetProvider::class.java)
            val ids = mgr.getAppWidgetIds(name)
            if (ids.isNotEmpty()) {
                PocketWidgetProvider().onUpdate(context, mgr, ids)
            }
        }

        private fun buildViews(context: Context): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.pocket_widget)
            val launch = Intent(context, MainActivity::class.java)
            val pi = PendingIntent.getActivity(
                context,
                0,
                launch,
                PendingIntent.FLAG_UPDATE_CURRENT or
                    PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_root, pi)
            val now = System.currentTimeMillis()
            val next = DirectBootAlarmStore.getInstance(context)
                .listEnabledAlarms()
                .mapNotNull { rec -> rec.nextTriggerMs?.let { rec to it } }
                .filter { (_, ms) -> ms > now }
                .minByOrNull { (_, ms) -> ms }
            if (next == null) {
                views.setTextViewText(R.id.widget_time, "--:--")
                views.setTextViewText(R.id.widget_title, "暂无待响闹钟")
                views.setTextViewText(R.id.widget_subtitle, "轻触打开 Pocket 新建")
                return views
            }
            val (rec, ms) = next
            val local = Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault())
            val minsLeft = ((ms - now) / 60_000L).coerceAtLeast(0L)
            val countdown = if (minsLeft >= 60) {
                "${minsLeft / 60} 小时 ${minsLeft % 60} 分后"
            } else {
                "$minsLeft 分钟后"
            }
            views.setTextViewText(R.id.widget_time, local.format(TIME_FMT))
            views.setTextViewText(R.id.widget_title, rec.title)
            views.setTextViewText(R.id.widget_subtitle, "$countdown · 轻触查看")
            return views
        }
    }
}
