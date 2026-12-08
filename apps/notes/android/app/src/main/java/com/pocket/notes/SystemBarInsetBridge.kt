package com.pocket.notes

import android.app.Activity
import android.view.View
import android.webkit.WebView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.getcapacitor.Bridge
import com.getcapacitor.WebViewListener
import kotlin.math.ceil
import kotlin.math.max

internal data class SafeAreaInsets(
    val top: Int,
    val right: Int,
    val bottom: Int,
    val left: Int,
    val keyboard: Int
)

internal object SystemBarInsetBridge {
    @Volatile
    private var cached = SafeAreaInsets(0, 0, 0, 0, 0)

    @Volatile
    var pendingShareText: String? = null

    fun currentInsets(): SafeAreaInsets = cached

    fun attach(activity: Activity, webView: WebView, bridge: Bridge?) {
        val root = activity.findViewById<View>(android.R.id.content) ?: webView
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout()
            )
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            val density = view.resources.displayMetrics.density
            cached = SafeAreaInsets(
                top = toDp(bars.top, density),
                right = toDp(bars.right, density),
                bottom = toDp(bars.bottom, density),
                left = toDp(bars.left, density),
                keyboard = toDp(max(0, ime.bottom - bars.bottom), density)
            )
            pushCssInsets(webView)
            insets
        }
        bridge?.addWebViewListener(object : WebViewListener() {
            override fun onPageStarted(view: WebView) {
                pushCssInsets(view)
            }

            override fun onPageLoaded(view: WebView) {
                pushCssInsets(view)
                flushShareText(view)
            }
        })
        root.post { ViewCompat.requestApplyInsets(root) }
    }

    fun flushShareText(webView: WebView) {
        val text = pendingShareText ?: return
        pendingShareText = null
        val quoted = org.json.JSONObject.quote(text)
        val js = "window.__pocketNotesSharedText=$quoted;" +
            "window.dispatchEvent(new CustomEvent('pocket-share-text'));"
        webView.post { webView.evaluateJavascript(js, null) }
    }

    private fun toDp(px: Int, density: Float): Int {
        if (px <= 0 || density <= 0f) {
            return 0
        }
        return ceil(px / density).toInt()
    }

    private fun pushCssInsets(webView: WebView) {
        val i = cached
        val js = "(()=>{const s=document.documentElement&&" +
            "document.documentElement.style;if(!s)return;" +
            "const i={top:${i.top},right:${i.right},bottom:${i.bottom}," +
            "left:${i.left},keyboard:${i.keyboard}};" +
            "for(const k in i)s.setProperty('--safe-'+k,i[k]+'px');" +
            "window.dispatchEvent(new CustomEvent(" +
            "'pocket-insets-changed',{detail:i}));})()"
        webView.post { webView.evaluateJavascript(js, null) }
    }
}
