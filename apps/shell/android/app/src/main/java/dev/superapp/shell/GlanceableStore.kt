package dev.superapp.shell

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat

/**
 * The minimal plaintext snapshot for the home-screen widget and status chip (ADR-021, T-96, T-97).
 * One app-private SharedPreferences file (excluded from backup: allowBackup=false), four displayed
 * fields plus the start instant. Never logged. No network anywhere in this file (E-4).
 */
object GlanceableStore {
    private const val FILE = "supra_glanceable"
    private const val K_TITLE = "nextTitle"
    private const val K_TIME = "timeLabel"
    private const val K_LEAVE = "leaveBy"
    private const val K_UPDATED = "updatedAt"
    private const val K_START = "startMs"
    private const val K_CHIP = "chipEnabled"
    const val CHIP_ID = 9601
    private const val CHANNEL_ID = "status"

    class Snap(val title: String, val time: String, val leaveBy: String?, val startMs: Long)

    private fun prefs(c: Context) = c.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    fun write(c: Context, title: String, time: String, leaveBy: String?, updatedAt: String, startMs: Long) {
        prefs(c).edit()
            .putString(K_TITLE, title.take(60))
            .putString(K_TIME, time.take(12))
            .putString(K_UPDATED, updatedAt.take(20))
            .putLong(K_START, startMs)
            .apply { if (leaveBy.isNullOrEmpty()) remove(K_LEAVE) else putString(K_LEAVE, leaveBy.take(12)) }
            .apply()
    }

    /** Removes the snapshot only; the chip preference is the owner's setting and survives. */
    fun clear(c: Context) {
        prefs(c).edit().remove(K_TITLE).remove(K_TIME).remove(K_LEAVE).remove(K_UPDATED).remove(K_START).apply()
    }

    /** The stored next block, or null when empty or already started (never show stale content). */
    fun read(c: Context, nowMs: Long = System.currentTimeMillis()): Snap? {
        val p = prefs(c)
        val title = p.getString(K_TITLE, null) ?: return null
        val time = p.getString(K_TIME, null) ?: return null
        val start = p.getLong(K_START, 0L)
        if (title.isEmpty() || start <= nowMs) return null
        return Snap(title, time, p.getString(K_LEAVE, null), start)
    }

    fun chipEnabled(c: Context) = prefs(c).getBoolean(K_CHIP, false)

    fun setChipEnabled(c: Context, on: Boolean) {
        prefs(c).edit().putBoolean(K_CHIP, on).apply()
    }

    fun refreshWidgets(c: Context) {
        val mgr = AppWidgetManager.getInstance(c)
        val ids = mgr.getAppWidgetIds(ComponentName(c, SupraNextWidgetProvider::class.java))
        if (ids.isNotEmpty()) SupraNextWidgetProvider.render(c, mgr, ids)
    }

    /** The lock-screen text: a time and nothing else (T-97). */
    fun publicText(s: Snap) = if (s.leaveBy != null) "Leave ${s.leaveBy}" else "Next at ${s.time}"

    fun cancelChip(c: Context) {
        (c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(CHIP_ID)
    }

    /** Posts (replacing, never stacking) or cancels the chip according to the opt-in and the stored block. */
    fun syncChip(c: Context) {
        val s = read(c)
        if (!chipEnabled(c) || s == null) return cancelChip(c)
        val nm = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL_ID, "Status", NotificationManager.IMPORTANCE_MIN).apply {
                description = "Silent status updates."
                lockscreenVisibility = NotificationCompat.VISIBILITY_PRIVATE
                setSound(null, null)
                enableVibration(false)
            })
        }
        val publicVersion = NotificationCompat.Builder(c, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_departure)
            .setContentTitle(publicText(s))
            .build()
        val n = NotificationCompat.Builder(c, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_departure)
            .setContentTitle(s.title)
            .setContentText(if (s.leaveBy != null) "Leave ${s.leaveBy}" else s.time)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion)
            .setTimeoutAfter((s.startMs - System.currentTimeMillis()).coerceAtLeast(1L))
            .setContentIntent(openApp(c))
            .build()
        nm.notify(CHIP_ID, n)
    }

    /** Opens Today through the app's own launch intent; carries no id or link (ADR-021 #5). */
    fun openApp(c: Context): PendingIntent {
        val launch = c.packageManager.getLaunchIntentForPackage(c.packageName) ?: Intent()
        return PendingIntent.getActivity(c, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
}
