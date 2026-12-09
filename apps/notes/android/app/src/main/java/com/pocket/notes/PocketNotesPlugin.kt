package com.pocket.notes

import android.content.Context
import android.os.Build
import android.print.PrintAttributes
import android.print.PrintManager
import android.view.HapticFeedbackConstants
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.util.concurrent.Executors

@CapacitorPlugin(name = "PocketNotes")
class PocketNotesPlugin : Plugin() {
    private val updateExecutor = Executors.newSingleThreadExecutor()

    @PluginMethod
    fun getAppInfo(call: PluginCall) {
        val info = AppUpdateInstaller.getInstalledInfo(context)
        call.resolve(
            JSObject().apply {
                put("versionName", info.versionName)
                put("versionCode", info.versionCode)
                put("canInstallUpdates", info.canInstallUpdates)
            }
        )
    }

    @PluginMethod
    fun getSafeAreaInsets(call: PluginCall) {
        val i = SystemBarInsetBridge.currentInsets()
        call.resolve(
            JSObject().apply {
                put("top", i.top)
                put("right", i.right)
                put("bottom", i.bottom)
                put("left", i.left)
                put("keyboard", i.keyboard)
            }
        )
    }

    @PluginMethod
    fun haptic(call: PluginCall) {
        val cue = call.getString("cue") ?: "tap"
        val webView = bridge?.webView
        activity?.runOnUiThread {
            if (webView != null) {
                webView.performHapticFeedback(hapticConstant(cue))
            }
        }
        call.resolve()
    }

    private fun hapticConstant(cue: String): Int {
        val modern = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
        return when (cue) {
            "commit", "complete" ->
                if (modern) HapticFeedbackConstants.CONFIRM
                else HapticFeedbackConstants.VIRTUAL_KEY
            "delete", "error" ->
                if (modern) HapticFeedbackConstants.REJECT
                else HapticFeedbackConstants.LONG_PRESS
            "toggle", "record" -> HapticFeedbackConstants.CLOCK_TICK
            else -> HapticFeedbackConstants.KEYBOARD_TAP
        }
    }

    @PluginMethod
    fun setSystemBars(call: PluginCall) {
        val dark = call.getBoolean("dark") ?: false
        activity?.runOnUiThread {
            (activity as? MainActivity)?.applySystemBars(dark)
        }
        call.resolve()
    }

    @PluginMethod
    fun printDocument(call: PluginCall) {
        val title = call.getString("title")?.trim().takeUnless { it.isNullOrEmpty() } ?: "Pocket Papers"
        val landscape = call.getBoolean("landscape") ?: false
        val act = activity
        val webView = bridge?.webView
        if (act == null || webView == null) {
            call.reject("WebView unavailable")
            return
        }
        act.runOnUiThread {
            try {
                val pm = context.getSystemService(Context.PRINT_SERVICE) as PrintManager
                val adapter = webView.createPrintDocumentAdapter(title)
                val mediaSize = if (landscape) {
                    PrintAttributes.MediaSize.ISO_A4.asLandscape()
                } else {
                    PrintAttributes.MediaSize.ISO_A4.asPortrait()
                }
                val attrs = PrintAttributes.Builder()
                    .setMediaSize(mediaSize)
                    .setResolution(PrintAttributes.Resolution("pdf", "pdf", 300, 300))
                    .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                    .build()
                pm.print(title, adapter, attrs)
                call.resolve(JSObject().put("status", "started"))
            } catch (err: Exception) {
                call.reject(err.message ?: "打印服务不可用", err)
            }
        }
    }

    @PluginMethod
    fun installAppUpdate(call: PluginCall) {
        val url = call.getString("url")?.trim().orEmpty()
        if (url.isEmpty()) {
            call.reject("Missing update download URL")
            return
        }
        val spec = UpdateInstallSpec(
            downloadUrl = url,
            namespace = call.getString("namespace")?.trim().orEmpty(),
            expectedSha256 = call.getString("sha256")?.trim().orEmpty(),
            versionName = call.getString("versionName")?.trim().orEmpty()
        )
        updateExecutor.execute {
            try {
                val res = AppUpdateInstaller.downloadAndInstall(
                    context,
                    spec
                ) { pct ->
                    notifyListeners(
                        "updateProgress",
                        JSObject().apply { put("percent", pct) }
                    )
                }
                call.resolve(
                    JSObject().apply {
                        put("status", res.status)
                        put("sha256", res.sha256)
                    }
                )
            } catch (err: Exception) {
                call.reject(err.message ?: "安装更新失败", err)
            }
        }
    }

    override fun handleOnDestroy() {
        updateExecutor.shutdownNow()
        super.handleOnDestroy()
    }
}
