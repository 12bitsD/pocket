package com.pocket.notes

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
        bridge?.webView?.importantForAccessibility =
            View.IMPORTANT_FOR_ACCESSIBILITY_YES
        applySystemBars(dark = false)
        onBackPressedDispatcher.addCallback(this, backCallback)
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
