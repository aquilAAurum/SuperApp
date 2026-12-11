package dev.superapp.shell

import android.Manifest
import android.content.ContentUris
import android.content.Intent
import android.provider.CalendarContract
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

/**
 * Read-only device calendars (ADR-013 #2, Refresh R3 S1). Lists the calendars Android already syncs
 * (Google, and Outlook through Google Calendar) and reads event instances, recurrences expanded by
 * CalendarProvider, for a bounded range. Nothing is written; nothing leaves the phone. READ_CALENDAR
 * is asked only when the owner turns phone calendars on in Settings.
 */
@CapacitorPlugin(
    name = "DeviceCalendar",
    permissions = [Permission(alias = "calendar", strings = [Manifest.permission.READ_CALENDAR])],
)
class DeviceCalendarPlugin : Plugin() {
    companion object {
        private const val MAX_RANGE_MS = 62L * 24 * 3600 * 1000
        private const val MAX_EVENTS = 1500
    }

    private fun granted() = getPermissionState("calendar") == PermissionState.GRANTED

    @PluginMethod
    fun status(call: PluginCall) {
        call.resolve(JSObject().put("granted", granted()))
    }

    @PluginMethod
    fun request(call: PluginCall) {
        if (granted()) call.resolve(JSObject().put("granted", true))
        else requestPermissionForAlias("calendar", call, "onPermission")
    }

    @PermissionCallback
    private fun onPermission(call: PluginCall) {
        call.resolve(JSObject().put("granted", granted()))
    }

    @PluginMethod
    fun calendars(call: PluginCall) {
        if (!granted()) return call.reject("Calendar permission not granted", "PERMISSION_DENIED")
        val out = JSArray()
        val projection = arrayOf(
            CalendarContract.Calendars._ID,
            CalendarContract.Calendars.CALENDAR_DISPLAY_NAME,
            CalendarContract.Calendars.ACCOUNT_NAME,
            CalendarContract.Calendars.CALENDAR_COLOR,
            CalendarContract.Calendars.VISIBLE,
        )
        context.contentResolver.query(CalendarContract.Calendars.CONTENT_URI, projection, null, null, null)?.use { c ->
            while (c.moveToNext() && out.length() < 100) {
                out.put(
                    JSObject()
                        .put("id", c.getLong(0).toString())
                        .put("name", (c.getString(1) ?: "Calendar").take(100))
                        .put("account", (c.getString(2) ?: "").take(200))
                        .put("color", c.getInt(3))
                        .put("visible", c.getInt(4) == 1),
                )
            }
        }
        call.resolve(JSObject().put("calendars", out))
    }

    @PluginMethod
    fun events(call: PluginCall) {
        if (!granted()) return call.reject("Calendar permission not granted", "PERMISSION_DENIED")
        val from = call.data.optLong("from", 0L)
        val to = call.data.optLong("to", 0L)
        if (from <= 0 || to <= from || to - from > MAX_RANGE_MS) return call.reject("Range must be 1 ms to 62 days", "INVALID_PARAMS")
        val ids = call.getArray("calendarIds")?.toList<String>()?.filter { it.matches(Regex("^\\d{1,12}$")) }.orEmpty()
        if (ids.isEmpty()) return call.resolve(JSObject().put("events", JSArray()))

        val uri = CalendarContract.Instances.CONTENT_URI.buildUpon().also {
            ContentUris.appendId(it, from)
            ContentUris.appendId(it, to)
        }.build()
        val projection = arrayOf(
            CalendarContract.Instances.EVENT_ID,
            CalendarContract.Instances.TITLE,
            CalendarContract.Instances.BEGIN,
            CalendarContract.Instances.END,
            CalendarContract.Instances.ALL_DAY,
            CalendarContract.Instances.CALENDAR_ID,
            CalendarContract.Instances.SELF_ATTENDEE_STATUS,
            CalendarContract.Instances.STATUS,
            CalendarContract.Instances.DISPLAY_COLOR,
            CalendarContract.Instances.EVENT_LOCATION,
        )
        val selection = "${CalendarContract.Instances.CALENDAR_ID} IN (${ids.joinToString(",") { "?" }})"
        val out = JSArray()
        context.contentResolver.query(uri, projection, selection, ids.toTypedArray(), "${CalendarContract.Instances.BEGIN} ASC")?.use { c ->
            while (c.moveToNext() && out.length() < MAX_EVENTS) {
                out.put(
                    JSObject()
                        .put("eventId", c.getLong(0).toString())
                        .put("title", (c.getString(1) ?: "(no title)").take(200))
                        .put("begin", c.getLong(2))
                        .put("end", c.getLong(3))
                        .put("allDay", c.getInt(4) == 1)
                        .put("calendarId", c.getLong(5).toString())
                        .put("selfStatus", c.getInt(6))
                        .put("status", c.getInt(7))
                        // The event's own colour when it has one, else its calendar's (how shared calendars are colour-coded).
                        .put("color", c.getInt(8))
                        // Held in memory for the Navigate button only (ADR-020 #10); never stored, synced or put in a notification.
                        .put("location", (c.getString(9) ?: "").take(500)),
                )
            }
        }
        call.resolve(JSObject().put("events", out))
    }

    /**
     * Who is invited to one event: name, email, response and whether they organise it. Read when the
     * owner opens the event on Today; never stored by the shell.
     */
    @PluginMethod
    fun attendees(call: PluginCall) {
        if (!granted()) return call.reject("Calendar permission not granted", "PERMISSION_DENIED")
        val id = call.getString("eventId")?.toLongOrNull() ?: return call.reject("eventId required", "INVALID_PARAMS")
        val projection = arrayOf(
            CalendarContract.Attendees.ATTENDEE_NAME,
            CalendarContract.Attendees.ATTENDEE_EMAIL,
            CalendarContract.Attendees.ATTENDEE_STATUS,
            CalendarContract.Attendees.ATTENDEE_RELATIONSHIP,
        )
        val out = JSArray()
        context.contentResolver.query(
            CalendarContract.Attendees.CONTENT_URI,
            projection,
            "${CalendarContract.Attendees.EVENT_ID} = ?",
            arrayOf(id.toString()),
            null,
        )?.use { c ->
            while (c.moveToNext() && out.length() < 100) {
                out.put(
                    JSObject()
                        .put("name", (c.getString(0) ?: "").take(200))
                        .put("email", (c.getString(1) ?: "").take(254))
                        .put("status", c.getInt(2))
                        .put("organizer", c.getInt(3) == CalendarContract.Attendees.RELATIONSHIP_ORGANIZER),
                )
            }
        }
        call.resolve(JSObject().put("attendees", out))
    }

    /** Opens one event in the phone's calendar app (read-only hand-off; no data comes back). */
    @PluginMethod
    fun open(call: PluginCall) {
        val id = call.getString("eventId")?.toLongOrNull() ?: return call.reject("eventId required", "INVALID_PARAMS")
        val begin = call.data.optLong("begin", 0L)
        val intent = Intent(Intent.ACTION_VIEW, ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, id)).apply {
            if (begin > 0) putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, begin)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            activity.startActivity(intent)
            call.resolve(JSObject().put("opened", true))
        } catch (e: Exception) {
            call.resolve(JSObject().put("opened", false))
        }
    }
}
