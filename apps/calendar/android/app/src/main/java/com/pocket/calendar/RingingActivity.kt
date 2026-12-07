package com.pocket.calendar

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.LayerDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.util.TypedValue
import android.view.GestureDetector
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.util.Locale

class RingingActivity : Activity() {
    private val clockHandler = Handler(Looper.getMainLooper())
    private var alarmKey: String = ""
    private var active: Boolean = false
    private lateinit var clockView: TextView
    private lateinit var titleView: TextView
    private lateinit var subtitleView: TextView
    private lateinit var lockBadgeView: TextView
    private lateinit var gestureDetector: GestureDetector

    private val clockTicker = object : Runnable {
        override fun run() {
            val now = LocalTime.now()
            clockView.text = now.format(HH_MM_FMT)
            clockHandler.postDelayed(this, millisUntilNextMinute(now))
        }
    }

    private val autoDismiss = Runnable {
        dispatchServiceAction(AlarmRingingService.ACTION_DISMISS_RINGING)
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_VOLUME_UP ||
            keyCode == KeyEvent.KEYCODE_VOLUME_DOWN
        ) {
            dispatchServiceAction(AlarmRingingService.ACTION_SNOOZE_RINGING)
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (shouldFinishForIntent(intent)) {
            finish()
            return
        }
        active = true
        configureLockscreenWindow()
        setContentView(buildPaperTeletypeRoot())
        applyIntentPayload(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (shouldFinishForIntent(intent)) {
            finish()
            return
        }
        setIntent(intent)
        applyIntentPayload(intent)
    }

    override fun onStart() {
        super.onStart()
        if (active) {
            clockHandler.removeCallbacks(clockTicker)
            clockTicker.run()
            clockHandler.removeCallbacks(autoDismiss)
            clockHandler.postDelayed(autoDismiss, AUTO_DISMISS_MS)
        }
    }

    override fun onStop() {
        clockHandler.removeCallbacks(clockTicker)
        clockHandler.removeCallbacks(autoDismiss)
        super.onStop()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && ::clockView.isInitialized) {
            clockView.text = LocalTime.now().format(HH_MM_FMT)
        }
    }

    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
        val handled = ::gestureDetector.isInitialized &&
            gestureDetector.onTouchEvent(ev)
        return super.dispatchTouchEvent(ev) || handled
    }

    override fun onDestroy() {
        active = false
        clockHandler.removeCallbacks(clockTicker)
        super.onDestroy()
    }

    private fun shouldFinishForIntent(source: Intent?): Boolean {
        if (source?.action != ACTION_FINISH_RINGING) {
            return false
        }
        val target = source.getStringExtra(ExactAlarmScheduler.EXTRA_ALARM_KEY)
        return target.isNullOrEmpty() ||
            alarmKey.isEmpty() ||
            target == alarmKey
    }

    private fun configureLockscreenWindow() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            )
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val ctrl = WindowCompat.getInsetsController(window, window.decorView)
        ctrl.isAppearanceLightStatusBars = false
        ctrl.isAppearanceLightNavigationBars = false
    }

    private fun applyIntentPayload(source: Intent?) {
        alarmKey = source?.getStringExtra(
            ExactAlarmScheduler.EXTRA_ALARM_KEY
        ) ?: ""
        val rawTitle = source?.getStringExtra(AlarmRingingService.EXTRA_TITLE)
        val rawSub = source?.getStringExtra(AlarmRingingService.EXTRA_SUBTITLE)
        titleView.text = rawTitle?.takeIf { it.isNotBlank() }
            ?: "Pocket 准点闹钟"
        subtitleView.text = rawSub?.takeIf { it.isNotBlank() }
            ?: "本机准点唤醒 · 上滑贪睡 10 分钟 · 下滑关闭"
        val locked = source?.getBooleanExtra(EXTRA_LOCKED, false) == true
        lockBadgeView.visibility = if (locked) View.VISIBLE else View.GONE
    }

    private fun buildPaperTeletypeRoot(): View {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(getColor(R.color.paperCarbon))
            setPadding(dp(26), dp(24), dp(26), dp(20))
            gravity = Gravity.CENTER_VERTICAL
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(
                dp(26) + bars.left,
                dp(24) + bars.top,
                dp(26) + bars.right,
                dp(20) + bars.bottom
            )
            insets
        }
        appendHeaderAndClock(root)
        appendRuleAndMetadata(root)
        appendActionButtons(root)
        gestureDetector = GestureDetector(this, buildSwipeListener())
        return root
    }

    private fun buildSwipeListener(): GestureDetector.SimpleOnGestureListener {
        return object : GestureDetector.SimpleOnGestureListener() {
            override fun onDown(e: MotionEvent): Boolean = true

            override fun onFling(
                e1: MotionEvent?,
                e2: MotionEvent,
                velocityX: Float,
                velocityY: Float
            ): Boolean {
                val startY = e1?.y ?: return false
                val dy = e2.y - startY
                if (kotlin.math.abs(dy) < dp(72)) {
                    return false
                }
                val action = if (dy < 0) {
                    AlarmRingingService.ACTION_SNOOZE_RINGING
                } else {
                    AlarmRingingService.ACTION_DISMISS_RINGING
                }
                dispatchServiceAction(action)
                return true
            }
        }
    }

    private fun monoText(
        sizeSp: Float,
        colorRes: Int,
        initial: String = "",
        unit: Int = TypedValue.COMPLEX_UNIT_SP
    ): TextView {
        return TextView(this).apply {
            text = initial
            typeface = Typeface.MONOSPACE
            setTextSize(unit, sizeSp)
            setTextColor(getColor(colorRes))
            fontFeatureSettings = "tnum"
        }
    }

    private fun appendHeaderAndClock(root: LinearLayout) {
        val ttyHeader = monoText(
            13f,
            R.color.paperMuted,
            LocalDate.now().format(DATE_HEADER_FMT)
        )
        val stampBadge = monoText(
            11.5f,
            R.color.vermilionTextDark,
            "正在响铃"
        ).apply {
            background = buildVermilionStampBackground()
            setPadding(dp(10), dp(4), dp(10), dp(4))
        }
        clockView = monoText(
            68f,
            R.color.paperInk,
            LocalTime.now().format(HH_MM_FMT),
            TypedValue.COMPLEX_UNIT_DIP
        ).apply {
            typeface = Typeface.create("sans-serif-light", Typeface.NORMAL)
            letterSpacing = -0.04f
        }
        root.addView(ttyHeader, linearParams(WRAP, WRAP, 16))
        root.addView(stampBadge, linearParams(WRAP, WRAP, 18))
        root.addView(clockView, linearParams(MATCH, WRAP, 18))
    }

    private fun appendRuleAndMetadata(root: LinearLayout) {
        val ruleTop = View(this).apply {
            setBackgroundColor(getColor(R.color.paperRule))
        }
        titleView = TextView(this).apply {
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f)
            setTextColor(getColor(R.color.paperInk))
            setLineSpacing(0f, 1.35f)
            maxLines = 3
            ellipsize = android.text.TextUtils.TruncateAt.END
        }
        subtitleView = monoText(13f, R.color.paperMuted)
        lockBadgeView = monoText(
            11.5f, R.color.vermilionTextDark, "LOCKED · 本机锁"
        )
            .apply {
                visibility = View.GONE
                background = buildVermilionStampBackground()
                setPadding(dp(8), dp(3), dp(8), dp(3))
            }
        root.addView(ruleTop, linearParams(MATCH, dp(1), 18))
        root.addView(lockBadgeView, linearParams(WRAP, WRAP, 8))
        root.addView(titleView, linearParams(MATCH, WRAP, 6))
        root.addView(subtitleView, linearParams(MATCH, WRAP, 36))
    }

    private data class ButtonStyle(
        val textColorRes: Int,
        val textSizeSp: Float,
        val face: Typeface,
        val bg: GradientDrawable
    )

    private fun appendActionButtons(root: LinearLayout) {
        val dismissStyle = ButtonStyle(
            textColorRes = R.color.paperCarbon,
            textSizeSp = 16f,
            face = Typeface.create("sans-serif-medium", Typeface.NORMAL),
            bg = roundedRectDrawable(R.color.paperInk, strokeColor = null)
        )
        val snoozeStyle = ButtonStyle(
            textColorRes = R.color.paperInk,
            textSizeSp = 15f,
            face = Typeface.create("sans-serif-medium", Typeface.NORMAL),
            bg = roundedRectDrawable(R.color.cardDark, R.color.paperRule)
        )
        val dismissBtn = buildActionButton(
            "关闭本次",
            dismissStyle,
            AlarmRingingService.ACTION_DISMISS_RINGING
        )
        val snoozeBtn = buildActionButton(
            "10 分钟后再响",
            snoozeStyle,
            AlarmRingingService.ACTION_SNOOZE_RINGING
        ).apply { fontFeatureSettings = "tnum" }
        val detailBtn = Button(this).apply {
            text = "查看详情"
            isAllCaps = false
            stateListAnimator = null
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setTextColor(getColor(R.color.paperMuted))
            background = null
            contentDescription = "停止响铃并查看事项详情"
            setOnClickListener { openItemDetail() }
        }
        root.addView(dismissBtn, linearParams(MATCH, dp(52), 16))
        root.addView(snoozeBtn, linearParams(MATCH, dp(52), 8))
        root.addView(detailBtn, linearParams(MATCH, dp(48), 0))
    }

    private fun openItemDetail() {
        startService(
            AlarmRingingService.buildServiceIntent(
                this,
                AlarmRingingService.ACTION_DISMISS_RINGING,
                alarmKey,
                null
            )
        )
        val record = DirectBootAlarmStore.getInstance(this).getAlarm(alarmKey)
        val kind = record?.entityType ?: "todo"
        val id = record?.entityId ?: alarmKey.substringAfter(':')
        val uri = Uri.parse("pocket://open")
            .buildUpon()
            .appendQueryParameter("kind", kind)
            .appendQueryParameter("id", id)
            .build()
        val mainIntent = Intent(this, MainActivity::class.java).apply {
            action = Intent.ACTION_VIEW
            data = uri
            addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP
            )
        }
        startActivity(mainIntent)
        finish()
    }

    private fun roundedRectDrawable(
        fillRes: Int,
        strokeColor: Int?
    ): GradientDrawable {
        return GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(8).toFloat()
            setColor(getColor(fillRes))
            if (strokeColor != null) {
                setStroke(dp(1), getColor(strokeColor))
            }
        }
    }

    private fun buildActionButton(
        label: String,
        style: ButtonStyle,
        action: String
    ): Button {
        return Button(this).apply {
            text = label
            isAllCaps = false
            stateListAnimator = null
            typeface = style.face
            setTextSize(TypedValue.COMPLEX_UNIT_SP, style.textSizeSp)
            setTextColor(getColor(style.textColorRes))
            background = style.bg
            setOnClickListener { dispatchServiceAction(action) }
        }
    }

    private fun buildVermilionStampBackground(): LayerDrawable {
        val wash = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(4).toFloat()
            setColor(COLOR_VERMILION_WASH)
        }
        val leftBar = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            setColor(getColor(R.color.vermilionDark))
        }
        return LayerDrawable(arrayOf(wash, leftBar)).apply {
            setLayerWidth(1, dp(2))
            setLayerGravity(1, Gravity.START or Gravity.FILL_VERTICAL)
        }
    }

    private fun dispatchServiceAction(action: String) {
        val svcIntent = AlarmRingingService.buildServiceIntent(
            this,
            action,
            alarmKey,
            null
        )
        startService(svcIntent)
        finish()
    }

    private fun linearParams(
        width: Int,
        height: Int,
        bottomDp: Int
    ): LinearLayout.LayoutParams {
        return LinearLayout.LayoutParams(width, height).apply {
            bottomMargin = dp(bottomDp)
        }
    }

    private fun dp(value: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics
        ).toInt()
    }

    companion object {
        private const val TAG = "PocketRingingUi"
        private const val MATCH = LinearLayout.LayoutParams.MATCH_PARENT
        private const val WRAP = LinearLayout.LayoutParams.WRAP_CONTENT
        private const val ACTION_FINISH_RINGING =
            "com.pocket.calendar.ACTION_FINISH_RINGING"
        private val HH_MM_FMT: DateTimeFormatter =
            DateTimeFormatter.ofPattern("HH:mm")
        private val DATE_HEADER_FMT: DateTimeFormatter =
            DateTimeFormatter.ofPattern("M月d日 EEEE", Locale.CHINA)
        private const val COLOR_VERMILION_WASH = 0x2AE05A3F
        private const val AUTO_DISMISS_MS = 10 * 60 * 1_000L
        const val EXTRA_LOCKED = "alarm_locked"

        internal fun millisUntilNextMinute(now: LocalTime): Long {
            val elapsedMs = now.second * 1_000L + now.nano / 1_000_000L
            return (60_000L - elapsedMs).coerceIn(250L, 60_000L)
        }

        fun requestFinish(context: Context, expectedKey: String?) {
            try {
                val closeIntent = Intent(
                    context,
                    RingingActivity::class.java
                ).apply {
                    action = ACTION_FINISH_RINGING
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_SINGLE_TOP
                    if (expectedKey != null) {
                        putExtra(
                            ExactAlarmScheduler.EXTRA_ALARM_KEY,
                            expectedKey
                        )
                    }
                }
                context.startActivity(closeIntent)
            } catch (err: Exception) {
                Log.d(TAG, "RingingActivity not active on finish request", err)
            }
        }
    }
}
