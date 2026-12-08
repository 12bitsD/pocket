package com.pocket.calendar

import android.app.Activity
import android.view.View
import android.webkit.WebView
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class SystemBarInsetBridgeTest {
    @Test
    fun mergesCutoutAndBarsAndReplaysCachedInsetsAfterPageLoad() {
        val activity = Robolectric.buildActivity(Activity::class.java)
            .setup().get()
        val webView = WebView(activity)
        activity.setContentView(webView)
        SystemBarInsetBridge.attach(activity, webView, null)
        shadowOf(activity.mainLooper).idle()

        val density = activity.resources.displayMetrics.density
        val statusPx = (28 * density).toInt()
        val cutoutPx = (42 * density).toInt() + 1
        val navPx = (20 * density).toInt()
        val insets = WindowInsetsCompat.Builder()
            .setInsets(
                WindowInsetsCompat.Type.statusBars(),
                Insets.of(0, statusPx, 0, 0)
            )
            .setInsets(
                WindowInsetsCompat.Type.displayCutout(),
                Insets.of(12, cutoutPx, 0, 0)
            )
            .setInsets(
                WindowInsetsCompat.Type.navigationBars(),
                Insets.of(0, 0, 0, navPx)
            )
            .build()
        val root = activity.findViewById<View>(android.R.id.content)
        ViewCompat.dispatchApplyWindowInsets(root, insets)
        shadowOf(activity.mainLooper).idle()

        val snapshot = SystemBarInsetBridge.currentInsets()
        assertTrue(snapshot.top >= 42)
        assertEquals(20, snapshot.bottom)
        assertEquals(12, snapshot.left)

        SystemBarInsetBridge.pageReloadListener(webView).onPageLoaded(webView)
        shadowOf(activity.mainLooper).idle()
        val js = shadowOf(webView).lastEvaluatedJavascript.orEmpty()
        assertTrue(js.contains("--native-inset-"))
        assertTrue(js.contains("\"left\":12"))
        assertTrue(js.contains("pocket-insets-changed"))
    }
}
