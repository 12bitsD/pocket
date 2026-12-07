package com.pocket.calendar

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import java.time.ZoneId

private data class WidgetViewIds(
    val time: Int,
    val mark: Int,
    val title: Int,
    val countdown: Int
)

class PocketWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        val nowMs = System.currentTimeMillis()
        val next = findNext(context, nowMs)
        val state = WidgetPresenter.present(next, nowMs, ZoneId.systemDefault())
        val triggerMs = next?.triggerMs ?: 0L
        for (id in appWidgetIds) {
            val options = appWidgetManager.getAppWidgetOptions(id)
            val views = buildViews(context, options, state, triggerMs, nowMs)
            appWidgetManager.updateAppWidget(id, views)
        }
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle
    ) {
        val nowMs = System.currentTimeMillis()
        val next = findNext(context, nowMs)
        val state = WidgetPresenter.present(next, nowMs, ZoneId.systemDefault())
        val views = buildViews(
            context,
            newOptions,
            state,
            next?.triggerMs ?: 0L,
            nowMs
        )
        appWidgetManager.updateAppWidget(appWidgetId, views)
    }

    companion object {
        private const val PI_FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or
            PendingIntent.FLAG_IMMUTABLE

        fun refresh(context: Context) {
            val mgr = AppWidgetManager.getInstance(context) ?: return
            val name = ComponentName(context, PocketWidgetProvider::class.java)
            val ids = mgr.getAppWidgetIds(name)
            if (ids.isNotEmpty()) {
                PocketWidgetProvider().onUpdate(context, mgr, ids)
            }
        }

        private fun resolveMode(options: Bundle?): WidgetLayoutMode {
            val width = options?.getInt(
                AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH,
                250
            ) ?: 250
            val height = options?.getInt(
                AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT,
                130
            ) ?: 130
            return WidgetPresenter.resolveLayoutMode(width, height)
        }

        private fun findNext(context: Context, nowMs: Long): NextAlarmInput? {
            return DirectBootAlarmStore.getInstance(context)
                .listEnabledAlarms()
                .mapNotNull { rec -> rec.nextTriggerMs?.let { rec to it } }
                .filter { (_, ms) -> ms > nowMs }
                .minByOrNull { (_, ms) -> ms }
                ?.let { (rec, ms) ->
                    NextAlarmInput(
                        title = rec.title,
                        triggerMs = ms,
                        isSnoozed = rec.snoozeUntilMs == ms
                    )
                }
        }

        private fun buildViews(
            context: Context,
            options: Bundle?,
            state: WidgetViewState,
            triggerMs: Long,
            nowMs: Long
        ): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.pocket_widget)
            val mode = resolveMode(options)
            applyLayoutMode(views, mode)
            bindActions(views, context)
            bindState(views, state, mode, triggerMs, nowMs)
            return views
        }

        private fun applyLayoutMode(
            views: RemoteViews,
            mode: WidgetLayoutMode
        ) {
            val wide = mode != WidgetLayoutMode.NARROW
            views.setViewVisibility(
                R.id.widget_hero_wide,
                if (wide) View.VISIBLE else View.GONE
            )
            views.setViewVisibility(
                R.id.widget_hero_narrow,
                if (wide) View.GONE else View.VISIBLE
            )
            val footerVisible = mode == WidgetLayoutMode.WIDE
            views.setViewVisibility(
                R.id.widget_rule,
                if (footerVisible) View.VISIBLE else View.GONE
            )
            views.setViewVisibility(
                R.id.widget_footer,
                if (footerVisible) View.VISIBLE else View.GONE
            )
            val shortMode = mode == WidgetLayoutMode.SHORT
            views.setViewVisibility(
                R.id.widget_header,
                if (shortMode) View.GONE else View.VISIBLE
            )
            views.setTextViewTextSize(
                R.id.widget_time,
                TypedValue.COMPLEX_UNIT_SP,
                if (shortMode) 24f else 30f
            )
        }

        private fun bindActions(views: RemoteViews, context: Context) {
            views.setOnClickPendingIntent(
                R.id.widget_root,
                launchPending(context, 0, "pocket://today")
            )
            views.setOnClickPendingIntent(
                R.id.widget_new_alarm,
                launchPending(context, 1, "pocket://create/alarm")
            )
            views.setOnClickPendingIntent(
                R.id.widget_new_event,
                launchPending(context, 2, "pocket://create/event")
            )
            views.setOnClickPendingIntent(
                R.id.widget_new_todo,
                launchPending(context, 3, "pocket://create/todo")
            )
        }

        private fun bindState(
            views: RemoteViews,
            state: WidgetViewState,
            mode: WidgetLayoutMode,
            triggerMs: Long,
            nowMs: Long
        ) {
            views.setTextViewText(R.id.widget_eyebrow, state.eyebrow)
            views.setTextViewText(R.id.widget_day_tag, state.dayTag)
            val dotRes = if (state.hasAlarm) {
                R.drawable.widget_dot_active
            } else {
                R.drawable.widget_dot_muted
            }
            views.setInt(R.id.widget_dot, "setBackgroundResource", dotRes)

            val ids = viewIdsFor(mode)
            val empty = !state.hasAlarm
            views.setViewVisibility(
                ids.time,
                if (empty) View.GONE else View.VISIBLE
            )
            views.setViewVisibility(
                ids.mark,
                if (empty) View.VISIBLE else View.GONE
            )
            views.setTextViewText(ids.time, state.timeText)
            views.setTextViewText(ids.title, state.title)
            bindCountdown(views, ids.countdown, state, triggerMs, nowMs)
        }

        private fun viewIdsFor(mode: WidgetLayoutMode): WidgetViewIds {
            if (mode == WidgetLayoutMode.NARROW) {
                return WidgetViewIds(
                    time = R.id.widget_time_compact,
                    mark = R.id.widget_empty_mark_compact,
                    title = R.id.widget_title_compact,
                    countdown = R.id.widget_countdown_compact
                )
            }
            return WidgetViewIds(
                time = R.id.widget_time,
                mark = R.id.widget_empty_mark,
                title = R.id.widget_title,
                countdown = R.id.widget_countdown
            )
        }

        private fun bindCountdown(
            views: RemoteViews,
            viewId: Int,
            state: WidgetViewState,
            triggerMs: Long,
            nowMs: Long
        ) {
            if (state.liveCountdown) {
                val base = SystemClock.elapsedRealtime() + (triggerMs - nowMs)
                views.setChronometerCountDown(viewId, true)
                views.setChronometer(viewId, base, "%s 后", true)
                return
            }
            views.setChronometerCountDown(viewId, false)
            views.setChronometer(viewId, 0L, null, false)
            views.setTextViewText(viewId, state.subtitle)
        }

        private fun launchPending(
            context: Context,
            reqCode: Int,
            uri: String
        ): PendingIntent {
            val launch = Intent(context, MainActivity::class.java).apply {
                data = Uri.parse(uri)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            return PendingIntent.getActivity(context, reqCode, launch, PI_FLAGS)
        }
    }
}
