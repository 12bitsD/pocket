package com.pocket.notes

import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import androidx.activity.OnBackPressedCallback
import androidx.core.view.WindowCompat
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    private val uiHandler = Handler(Looper.getMainLooper())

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
                    dispatchSystemBack()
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
        registerPlugin(PocketNotesPlugin::class.java)
        super.onCreate(savedInstanceState)
        bridge?.webView?.let { web ->
            web.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
            web.settings.setSupportZoom(false)
            web.settings.builtInZoomControls = false
            web.settings.mediaPlaybackRequiresUserGesture = false
            web.setBackgroundColor(paperColor())
            SystemBarInsetBridge.attach(this, web, bridge)
        }
        captureShareIntent(intent)
        applySystemBars(isNightMode())
        onBackPressedDispatcher.addCallback(this, backCallback)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        captureShareIntent(intent)
        bridge?.webView?.let { SystemBarInsetBridge.flushShareText(it) }
    }

    private fun captureShareIntent(intent: Intent?) {
        if (intent?.action != Intent.ACTION_SEND) {
            return
        }
        val text = intent.getStringExtra(Intent.EXTRA_TEXT)?.trim()
        if (!text.isNullOrEmpty()) {
            SystemBarInsetBridge.pendingShareText = text
        }
    }

    private fun isNightMode(): Boolean {
        val mask = resources.configuration.uiMode and
            Configuration.UI_MODE_NIGHT_MASK
        return mask == Configuration.UI_MODE_NIGHT_YES
    }

    private fun paperColor(): Int {
        return Color.parseColor(if (isNightMode()) "#191816" else "#F6F3EC")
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
        private const val BACK_EVAL_TIMEOUT_MS = 600L
        private const val JS_HANDLE_BACK =
            "(typeof window.__pocketNotesHandleBack==='function'&&" +
                "window.__pocketNotesHandleBack())?'1':'0'"
    }
}
