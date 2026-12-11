package dev.superapp.shell

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.app.NotificationCompat

/**
 * Posts one departure alert (ADR-020 #4-#6, T-89). Private on the lock screen with a public version
 * that says only "Time to leave"; removes itself at the event's start; never posted at or after it.
 * Not exported: only the app's own PendingIntent (set by [DepartureAlarmPlugin]) reaches it.
 */
class DepartureAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val nid = intent.getIntExtra(EXTRA_NID, 0)
        val startMs = intent.getLongExtra(EXTRA_START_MS, 0L)
        val open = intent.getStringExtra(EXTRA_OPEN)
        val navigate = intent.getStringExtra(EXTRA_NAVIGATE)
        val remaining = startMs - System.currentTimeMillis()
        // Late delivery, a clock change or an event moved earlier: "leave now" for an event under way is noise.
        if (nid == 0 || open == null || !open.startsWith(LINK_PREFIX) || remaining <= 0) return

        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        ensureChannel(nm)

        val publicVersion = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_departure)
            .setContentTitle(PUBLIC_TITLE)
            .build()

        val builder = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_departure)
            .setContentTitle((intent.getStringExtra(EXTRA_TITLE) ?: "Event").take(80))
            .setContentText(intent.getStringExtra(EXTRA_BODY) ?: "")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion)
            .setAutoCancel(true)
            .setTimeoutAfter(remaining)
            .setContentIntent(viewIntent(context, nid, open))
        // Distinct request codes: PendingIntents that differ only in their data URI must not collide on one request code.
        if (navigate != null && navigate.startsWith(LINK_PREFIX)) builder.addAction(0, "Navigate", viewIntent(context, nid xor 0x40000000, navigate))
        builder.addAction(0, "Open", viewIntent(context, nid xor 0x20000000, open))

        nm.notify(nid, builder.build())
    }

    private fun viewIntent(context: Context, requestCode: Int, link: String): PendingIntent {
        val view = Intent(Intent.ACTION_VIEW, Uri.parse(link)).setPackage(context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return PendingIntent.getActivity(context, requestCode, view, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    /** The shell normally creates `alerts` first (ADR-015); create it here too when the alarm fires before that. */
    private fun ensureChannel(nm: NotificationManager) {
        if (nm.getNotificationChannel(CHANNEL_ID) != null) return
        val ch = NotificationChannel(CHANNEL_ID, "Urgent alerts", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Time-critical: departures, severe weather warnings."
            lockscreenVisibility = NotificationCompat.VISIBILITY_PRIVATE
            enableVibration(true)
        }
        nm.createNotificationChannel(ch)
    }

    companion object {
        const val CHANNEL_ID = "alerts"
        const val PUBLIC_TITLE = "Time to leave"
        const val EXTRA_NID = "nid"
        const val EXTRA_START_MS = "startMs"
        const val EXTRA_TITLE = "title"
        const val EXTRA_BODY = "body"
        const val EXTRA_OPEN = "open"
        const val EXTRA_NAVIGATE = "navigate"
        private const val ACTION = "dev.superapp.shell.DEPARTURE_ALARM"
        private const val LINK_PREFIX = "superapp://today/leave/"

        /** One distinct intent per event key (the data URI makes PendingIntents unique), so cancel finds the same alarm. */
        fun alarmIntent(context: Context, key: String): Intent =
            Intent(context, DepartureAlarmReceiver::class.java).setAction(ACTION).setData(Uri.parse("superapp-alarm://departure/$key"))
    }
}
