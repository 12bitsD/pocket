package com.pocket.calendar

import android.view.View
import android.webkit.WebView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

internal object SystemBarInsetBridge {
    fun attach(webView: WebView) {
        ViewCompat.setOnApplyWindowInsetsListener(webView) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars()
            )
            val density = view.resources.displayMetrics.density
            val top = (bars.top / density).toInt()
            val bottom = (bars.bottom / density).toInt()
            pushCssInsets(webView, top, bottom)
            insets
        }
        webView.post { ViewCompat.requestApplyInsets(webView) }
    }

    private fun pushCssInsets(webView: WebView, topPx: Int, bottomPx: Int) {
        val js = "document.documentElement.style.setProperty(" +
            "'--native-inset-top','${topPx}px');" +
            "document.documentElement.style.setProperty(" +
            "'--native-inset-bottom','${bottomPx}px');"
        webView.post { webView.evaluateJavascript(js, null) }
    }
}
