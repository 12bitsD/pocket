package com.pocket.calendar

import android.Manifest
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

data class DeviceAlarmPermissions(
    val exactAlarm: Boolean,
    val notifications: Boolean,
    val fullScreenIntent: Boolean,
    val batteryOptimization: Boolean,
    val liveUpdatesSupported: Boolean,
    val liveUpdates: Boolean
)

object PermissionInspector {
    private const val ACTION_PROMOTION_SETTINGS =
        "android.settings.APP_NOTIFICATION_PROMOTION_SETTINGS"

    fun inspect(context: Context): DeviceAlarmPermissions {
        val appCtx = context.applicationContext ?: context
        val notifReady = isNotificationReady(appCtx)
        val liveSupported = Build.VERSION.SDK_INT >= Build.VERSION_CODES.BAKLAVA
        val batteryReady = appCtx.getSystemService(PowerManager::class.java)
            ?.isIgnoringBatteryOptimizations(appCtx.packageName) == true

        return DeviceAlarmPermissions(
            exactAlarm = ExactAlarmScheduler.canScheduleExact(appCtx),
            notifications = notifReady,
            fullScreenIntent = isFullScreenReady(appCtx),
            batteryOptimization = batteryReady,
            liveUpdatesSupported = liveSupported,
            liveUpdates = liveSupported && notifReady &&
                canPostPromoted(appCtx)
        )
    }

    fun openSettings(context: Context, target: String): Boolean {
        val pkgUri = Uri.parse("package:${context.packageName}")
        for (intent in buildTargetIntents(context, target, pkgUri)) {
            if (tryStartActivity(context, intent)) {
                return true
            }
        }
        return tryStartActivity(context, appDetailsIntent(pkgUri))
    }

    private fun canPostPromoted(appCtx: Context): Boolean {
        val nm = appCtx.getSystemService(NotificationManager::class.java)
            ?: return false
        val live = nm.getNotificationChannel(FluidAlertService.CHANNEL_ID)
        if (
            live != null &&
            live.importance <= NotificationManager.IMPORTANCE_MIN
        ) {
            return false
        }
        return runCatching { nm.canPostPromotedNotifications() }
            .getOrDefault(false)
    }

    private fun isNotificationReady(appCtx: Context): Boolean {
        val appEnabled = NotificationManagerCompat.from(appCtx)
            .areNotificationsEnabled()
        val runtimeGranted =
            Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
                ContextCompat.checkSelfPermission(
                    appCtx,
                    Manifest.permission.POST_NOTIFICATIONS
                ) == PackageManager.PERMISSION_GRANTED
        val nm = appCtx.getSystemService(NotificationManager::class.java)
        val ringing = nm?.getNotificationChannel(AlarmRingingService.CHANNEL_ID)
        val channelReady = ringing == null ||
            ringing.importance != NotificationManager.IMPORTANCE_NONE
        return appEnabled && runtimeGranted && channelReady
    }

    private fun isFullScreenReady(appCtx: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            return true
        }
        return appCtx.getSystemService(NotificationManager::class.java)
            ?.canUseFullScreenIntent() == true
    }

    private fun buildTargetIntents(
        context: Context,
        target: String,
        pkgUri: Uri
    ): List<Intent> {
        return when (target) {
            "exactAlarm" -> listOf(
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, pkgUri)
                } else {
                    appDetailsIntent(pkgUri)
                }
            )
            "notifications" -> listOf(
                appNotificationIntent(context.packageName),
                channelIntent(context, AlarmRingingService.CHANNEL_ID)
            )
            "fullScreenIntent" -> listOf(
                if (
                    Build.VERSION.SDK_INT >=
                    Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                ) {
                    Intent(
                        Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
                        pkgUri
                    )
                } else {
                    appDetailsIntent(pkgUri)
                }
            )
            "batteryOptimization" -> listOf(
                Intent(
                    Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    pkgUri
                ),
                Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
            )
            "liveUpdates" -> buildLiveUpdateIntents(context, pkgUri)
            else -> listOf(appDetailsIntent(pkgUri))
        }
    }

    private fun buildLiveUpdateIntents(
        context: Context,
        pkgUri: Uri
    ): List<Intent> {
        val nm = context.getSystemService(NotificationManager::class.java)
        val appAllowed = nm != null && runCatching {
            nm.canPostPromotedNotifications()
        }.getOrDefault(false)
        val channel = channelIntent(context, FluidAlertService.CHANNEL_ID)
        if (appAllowed) {
            return listOf(
                channel,
                Intent(ACTION_PROMOTION_SETTINGS, pkgUri),
                appNotificationIntent(context.packageName)
            )
        }
        return listOf(
            Intent(ACTION_PROMOTION_SETTINGS).apply {
                putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            },
            Intent(ACTION_PROMOTION_SETTINGS, pkgUri),
            channel,
            appNotificationIntent(context.packageName)
        )
    }

    private fun channelIntent(context: Context, channelId: String): Intent {
        return Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).apply {
            putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            putExtra(Settings.EXTRA_CHANNEL_ID, channelId)
        }
    }

    private fun appNotificationIntent(packageName: String): Intent {
        return Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
            putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
        }
    }

    private fun appDetailsIntent(pkgUri: Uri): Intent {
        return Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkgUri)
    }

    private fun tryStartActivity(context: Context, intent: Intent): Boolean {
        if (intent.resolveActivity(context.packageManager) == null) {
            return false
        }
        return try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }
}
