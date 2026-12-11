package dev.superapp.shell

import android.app.AlarmManager
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Departure alerts (ADR-020 #5-#9, T-88, T-89). Sets an AlarmManager alarm per event that fires
 * [DepartureAlarmReceiver], which posts the notification itself (public version "Time to leave",
 * timeout at the event start). Capacitor Local Notifications cannot set either, hence this plugin.
 *
 * Exact when the owner has allowed "Alarms & reminders" (SCHEDULE_EXACT_ALARM, user-revocable),
 * otherwise inexact `setAndAllowWhileIdle` (may be up to ~10 minutes late). Nothing leaves the phone and
 * the payload carries no place, attendee or note.
 */
@CapacitorPlugin(name = "DepartureAlarm")
class DepartureAlarmPlugin : Plugin() {
    private fun alarmManager() = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager

    private fun canExact(): Boolean = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarmManager().canScheduleExactAlarms()

    @PluginMethod
    fun canScheduleExactAlarms(call: PluginCall) {
        call.resolve(JSObject().put("granted", canExact()))
    }

    /** The system "Alarms & reminders" page for Supra (API 31+); resolves either way. */
    @PluginMethod
    fun openExactAlarmSettings(call: PluginCall) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                val intent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${context.packageName}"))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(intent)
            } catch (e: Exception) {
                // No settings page to show; the alert still works inexactly.
            }
        }
        call.resolve()
    }

    @PluginMethod
    fun scheduleDeparture(call: PluginCall) {
        val key = call.getString("key")
        val fireMs = call.data.optLong("fireMs", 0L)
        val startMs = call.data.optLong("startMs", 0L)
        val nid = call.data.optInt("nid", 0)
        val title = call.getString("title") ?: ""
        val body = call.getString("body") ?: ""
        val openLink = call.getString("openLink")
        val navigateLink = call.getString("navigateLink")
        if (key == null || !KEY_RE.matches(key) || nid == 0 || fireMs <= 0 || startMs <= fireMs) {
            return call.reject("Invalid departure", "INVALID_PARAMS")
        }
        if (openLink == null || !openLink.startsWith(LINK_PREFIX) || (navigateLink != null && !navigateLink.startsWith(LINK_PREFIX))) {
            return call.reject("Invalid departure link", "INVALID_PARAMS")
        }
        val intent = DepartureAlarmReceiver.alarmIntent(context, key).apply {
            putExtra(DepartureAlarmReceiver.EXTRA_NID, nid)
            putExtra(DepartureAlarmReceiver.EXTRA_START_MS, startMs)
            putExtra(DepartureAlarmReceiver.EXTRA_TITLE, title.take(80))
            putExtra(DepartureAlarmReceiver.EXTRA_BODY, body.take(160))
            putExtra(DepartureAlarmReceiver.EXTRA_OPEN, openLink)
            if (navigateLink != null) putExtra(DepartureAlarmReceiver.EXTRA_NAVIGATE, navigateLink)
        }
        val pi = PendingIntent.getBroadcast(context, nid, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val am = alarmManager()
        var exact = canExact()
        if (exact) {
            try {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, fireMs, pi)
            } catch (e: SecurityException) {
                // Revoked between the check and the call (T-88): degrade, never crash.
                exact = false
            }
        }
        if (!exact) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, fireMs, pi)
        call.resolve(JSObject().put("exact", exact))
    }

    @PluginMethod
    fun cancelDeparture(call: PluginCall) {
        val key = call.getString("key")
        val nid = call.data.optInt("nid", 0)
        if (key == null || !KEY_RE.matches(key) || nid == 0) return call.reject("Invalid departure", "INVALID_PARAMS")
        val pi = PendingIntent.getBroadcast(
            context,
            nid,
            DepartureAlarmReceiver.alarmIntent(context, key),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        alarmManager().cancel(pi)
        pi.cancel()
        (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(nid)
        call.resolve()
    }

    companion object {
        private val KEY_RE = Regex("^[A-Za-z0-9_.:-]{1,64}$")
        private const val LINK_PREFIX = "superapp://today/leave/"
    }
}
