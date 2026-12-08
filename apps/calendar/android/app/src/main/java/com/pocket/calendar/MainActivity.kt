package com.pocket.calendar

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import androidx.activity.OnBackPressedCallback
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    private val uiHandler = Handler(Looper.getMainLooper())
    private var pendingCreateAction: String? = null
    private var pendingSharedText: String? = null
    private var pendingOpenItem: Pair<String, String>? = null

    private val backCallback = object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
            val webView = bridge?.webView
            if (webView == null) {
                dispatchSystemBack()
                return
            }
            var settled = false
            val fallback = Runnable {
                if (!settled) {
                    settled = true
                    if (!isFinishing && !isDestroyed) {
                        moveTaskToBack(true)
                    }
                }
            }
            uiHandler.postDelayed(fallback, BACK_EVAL_TIMEOUT_MS)
            webView.evaluateJavascript(JS_HANDLE_BACK) { rawResult ->
                if (!settled) {
                    settled = true
                    uiHandler.removeCallbacks(fallback)
                    if (rawResult != "\"1\"") {
                        dispatchSystemBack()
                    }
                }
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        registerPlugin(PocketAlarmPlugin::class.java)
        registerPlugin(PocketSurfacePlugin::class.java)
        super.onCreate(savedInstanceState)
        bridge?.webView?.importantForAccessibility =
            View.IMPORTANT_FOR_ACCESSIBILITY_YES
        bridge?.webView?.let { web ->
            SystemBarInsetBridge.attach(this, web, bridge)
        }
        captureCreateAction(intent)
        applySystemBars(dark = isSystemNightMode())
        onBackPressedDispatcher.addCallback(this, backCallback)
    }

    private fun isSystemNightMode(): Boolean {
        val mask = resources.configuration.uiMode and
            Configuration.UI_MODE_NIGHT_MASK
        return mask == Configuration.UI_MODE_NIGHT_YES
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_NOTIF_PERMISSION) {
            bridge?.webView?.post {
                bridge?.webView?.evaluateJavascript(
                    "window.dispatchEvent(new Event('focus'))",
                    null
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        captureCreateAction(intent)
        notifyWebIntentArrived()
    }

    override fun onResume() {
        super.onResume()
        if (pendingSharedText != null || pendingOpenItem != null) {
            notifyWebIntentArrived()
        }
    }

    private fun notifyWebIntentArrived() {
        bridge?.webView?.post {
            bridge?.webView?.evaluateJavascript(
                "window.dispatchEvent(new Event('pocket-native-intent'))",
                null
            )
        }
    }

    private fun captureCreateAction(source: Intent?) {
        val isTextShare = source?.action == Intent.ACTION_SEND &&
            source.type == "text/plain"
        if (isTextShare) {
            pendingSharedText = source.getStringExtra(Intent.EXTRA_TEXT)?.trim()
            return
        }
        val uri = source?.data ?: return
        if (uri.scheme == "pocket" && uri.host == "open") {
            val kind = uri.getQueryParameter("kind").orEmpty()
            val id = uri.getQueryParameter("id").orEmpty()
            if (kind.isNotEmpty() && id.isNotEmpty()) {
                pendingOpenItem = kind to id
            }
            return
        }
        if (uri.scheme == "pocket" && uri.host == "create") {
            pendingCreateAction = when (uri.pathSegments.firstOrNull()) {
                "alarm" -> "alarm"
                "todo" -> "todo"
                else -> "event"
            }
        }
    }

    fun consumePendingCreateAction(): String? {
        val action = pendingCreateAction
        pendingCreateAction = null
        return action
    }

    fun consumePendingSharedText(): String? {
        val text = pendingSharedText
        pendingSharedText = null
        return text
    }

    fun consumePendingOpenItem(): Pair<String, String>? {
        val target = pendingOpenItem
        pendingOpenItem = null
        return target
    }

    fun applySystemBars(dark: Boolean) {
        if (isFinishing || isDestroyed) {
            return
        }
        val ctrl = WindowCompat.getInsetsController(window, window.decorView)
        ctrl.isAppearanceLightStatusBars = !dark
        ctrl.isAppearanceLightNavigationBars = !dark
    }

    override fun onDestroy() {
        uiHandler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    fun requestNotificationPermissionIfNeeded(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return false
        }
        val granted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
        if (granted) {
            return false
        }
        ActivityCompat.requestPermissions(
            this,
            arrayOf(Manifest.permission.POST_NOTIFICATIONS),
            REQ_NOTIF_PERMISSION
        )
        return true
    }

    private fun dispatchSystemBack() {
        if (isFinishing || isDestroyed) {
            return
        }
        backCallback.isEnabled = false
        onBackPressedDispatcher.onBackPressed()
        if (!isFinishing && !isDestroyed) {
            backCallback.isEnabled = true
        }
    }

    companion object {
        private const val REQ_NOTIF_PERMISSION = 4210
        private const val BACK_EVAL_TIMEOUT_MS = 600L
        private const val JS_HANDLE_BACK =
            "(typeof window.__pocketHandleBack==='function'&&" +
                "window.__pocketHandleBack())?'1':'0'"
    }
}
