package com.pocket.calendar

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class WidgetPinResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        PocketWidgetProvider.refresh(context)
    }
}
