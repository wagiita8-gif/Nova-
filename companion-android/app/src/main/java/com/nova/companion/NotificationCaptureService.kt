package com.nova.companion

import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

class NotificationCaptureService : NotificationListenerService() {
    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val extras = sbn.notification.extras
        val title = extras.getCharSequence("android.title")?.toString()?.take(160).orEmpty()
        val body = (extras.getCharSequence("android.text")
            ?: extras.getCharSequence("android.bigText"))?.toString()?.take(1200).orEmpty()
        if (title.isBlank() && body.isBlank()) return

        // User-authorized, local-only notification preview. No message content is sent to NOVA's server.
        getSharedPreferences(MainActivity.PREFS, MODE_PRIVATE).edit()
            .putString("latest_app", sbn.packageName)
            .putString("latest_title", title)
            .putString("latest_body", body)
            .putLong("latest_time", System.currentTimeMillis())
            .apply()
    }
}
