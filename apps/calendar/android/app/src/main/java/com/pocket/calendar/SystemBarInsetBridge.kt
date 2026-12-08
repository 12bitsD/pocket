package com.pocket.calendar

import android.app.Activity
import android.view.View
import android.webkit.WebView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.getcapacitor.Bridge
import com.getcapacitor.WebViewListener
import kotlin.math.ceil

internal data class SafeAreaInsets(
    val top: Int,
    val right: Int,
    val bottom: Int,
    val left: Int
)

internal object SystemBarInsetBridge {
    @Volatile
    private var cached = SafeAreaInsets(0, 0, 0, 0)

    fun currentInsets(): SafeAreaInsets = cached

    fun attach(activity: Activity, webView: WebView, bridge: Bridge?) {
        val root = activity.findViewById<View>(android.R.id.content) ?: webView
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout()
            )
            val density = view.resources.displayMetrics.density
            cached = SafeAreaInsets(
                top = toDp(bars.top, density),
                right = toDp(bars.right, density),
                bottom = toDp(bars.bottom, density),
                left = toDp(bars.left, density)
            )
            pushCssInsets(webView, cached)
            insets
        }
        bridge?.addWebViewListener(pageReloadListener(webView))
        root.post { ViewCompat.requestApplyInsets(root) }
    }

    internal fun pageReloadListener(webView: WebView): WebViewListener {
        return object : WebViewListener() {
            override fun onPageStarted(view: WebView) {
                pushCssInsets(view, cached)
            }

            override fun onPageLoaded(view: WebView) {
                pushCssInsets(view, cached)
            }
        }
    }

    private fun toDp(px: Int, density: Float): Int {
        if (px <= 0 || density <= 0f) {
            return 0
        }
        return ceil(px / density).toInt()
    }

    private fun pushCssInsets(webView: WebView, insets: SafeAreaInsets) {
        val js = "(()=>{const s=document.documentElement&&" +
            "document.documentElement.style;if(!s)return;" +
            "const i=${insets.toJson()};" +
            "for(const k of['top','right','bottom','left'])" +
            "s.setProperty('--native-inset-'+k,i[k]+'px');" +
            "window.dispatchEvent(new CustomEvent(" +
            "'pocket-insets-changed',{detail:i}));})()"
        webView.post { webView.evaluateJavascript(js, null) }
    }

    private fun SafeAreaInsets.toJson(): String {
        return "{\"top\":$top,\"right\":$right," +
            "\"bottom\":$bottom,\"left\":$left}"
    }
}
