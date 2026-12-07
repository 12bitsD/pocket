package com.pocket.calendar

import android.content.Context
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.LayerDrawable
import android.util.TypedValue
import android.view.GestureDetector
import android.view.Gravity
import android.view.MotionEvent
import android.widget.Button
import android.widget.LinearLayout
import kotlin.math.abs

private const val COLOR_VERMILION_WASH = 0x2AE05A3F

internal data class RingingButtonStyle(
    val textColorRes: Int,
    val textSizeSp: Float,
    val face: Typeface,
    val bg: GradientDrawable
)

internal fun Context.dp(value: Int): Int {
    return TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP,
        value.toFloat(),
        resources.displayMetrics
    ).toInt()
}

internal fun Context.linearParams(
    width: Int,
    height: Int,
    bottomDp: Int
): LinearLayout.LayoutParams {
    return LinearLayout.LayoutParams(width, height).apply {
        bottomMargin = dp(bottomDp)
    }
}

internal fun Context.roundedRectDrawable(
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

internal fun Context.buildVermilionStampBackground(): LayerDrawable {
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

internal fun Context.buildRingingActionButton(
    label: String,
    style: RingingButtonStyle,
    onClick: () -> Unit
): Button {
    return Button(this).apply {
        text = label
        isAllCaps = false
        stateListAnimator = null
        typeface = style.face
        setTextSize(TypedValue.COMPLEX_UNIT_SP, style.textSizeSp)
        setTextColor(getColor(style.textColorRes))
        background = style.bg
        setOnClickListener { onClick() }
    }
}

internal fun buildVerticalSwipeListener(
    thresholdPx: Int,
    onAction: (String) -> Unit
): GestureDetector.SimpleOnGestureListener {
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
            if (abs(dy) < thresholdPx) {
                return false
            }
            val action = if (dy < 0) {
                AlarmRingingService.ACTION_SNOOZE_RINGING
            } else {
                AlarmRingingService.ACTION_DISMISS_RINGING
            }
            onAction(action)
            return true
        }
    }
}
