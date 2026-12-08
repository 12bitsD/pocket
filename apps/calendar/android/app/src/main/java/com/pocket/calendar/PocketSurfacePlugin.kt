package com.pocket.calendar

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "PocketSurface")
class PocketSurfacePlugin : Plugin() {
    @PluginMethod
    fun testLiveUpdate(call: PluginCall) {
        val active = FluidAlertService.activeSession()
        if (active?.phase == FluidAlertPhase.SNOOZE) {
            call.resolve(
                JSObject().apply {
                    put("started", false)
                    put("reason", "snooze_active")
                }
            )
            return
        }
        val nowMs = System.currentTimeMillis()
        val spec = FluidSessionSpec(
            alarmKey = "preview:fluid",
            phase = FluidAlertPhase.PREVIEW,
            title = "Pocket 流体云预览",
            startMs = nowMs,
            endMs = nowMs + FluidAlertService.PREVIEW_DURATION_MS
        )
        val started = FluidAlertService.startSession(context, spec)
        val perms = PermissionInspector.inspect(context)
        val reason = when {
            started -> null
            !perms.notifications -> "notifications"
            else -> "unsupported"
        }
        call.resolve(
            JSObject().apply {
                put("started", started)
                put("liveUpdates", perms.liveUpdates)
                put("reason", reason ?: JSObject.NULL)
            }
        )
    }

    @PluginMethod
    fun getSafeAreaInsets(call: PluginCall) {
        val insets = SystemBarInsetBridge.currentInsets()
        call.resolve(
            JSObject().apply {
                put("top", insets.top)
                put("right", insets.right)
                put("bottom", insets.bottom)
                put("left", insets.left)
            }
        )
    }

    @PluginMethod
    fun stopLiveUpdate(call: PluginCall) {
        FluidAlertService.stop(context)
        call.resolve(JSObject().apply { put("stopped", true) })
    }

    @PluginMethod
    fun getSurfaceState(call: PluginCall) {
        val preview = FluidAlertService.activeSession()
            ?.takeIf { it.phase == FluidAlertPhase.PREVIEW }
        val perms = PermissionInspector.inspect(context)
        call.resolve(
            JSObject().apply {
                put("previewActive", preview != null)
                put("previewEndMs", preview?.endMs ?: 0L)
                put("previewDurationMs", FluidAlertService.PREVIEW_DURATION_MS)
                put("liveUpdates", perms.liveUpdates)
                put("liveUpdatesSupported", perms.liveUpdatesSupported)
            }
        )
    }

    @PluginMethod
    fun requestPinWidget(call: PluginCall) {
        val host = activity ?: run {
            call.resolve(JSObject().apply { put("supported", false) })
            return
        }
        host.runOnUiThread {
            val mgr = AppWidgetManager.getInstance(context)
            if (mgr == null || !mgr.isRequestPinAppWidgetSupported) {
                call.resolve(JSObject().apply { put("supported", false) })
                return@runOnUiThread
            }
            val provider = ComponentName(
                context,
                PocketWidgetProvider::class.java
            )
            val callback = PendingIntent.getBroadcast(
                context,
                1201,
                Intent(context, WidgetPinResultReceiver::class.java),
                PendingIntent.FLAG_UPDATE_CURRENT or
                    PendingIntent.FLAG_IMMUTABLE
            )
            val requested = mgr.requestPinAppWidget(provider, null, callback)
            call.resolve(
                JSObject().apply {
                    put("supported", true)
                    put("requested", requested)
                }
            )
        }
    }
}
