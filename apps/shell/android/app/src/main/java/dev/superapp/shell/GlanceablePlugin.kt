package dev.superapp.shell

import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Bridge for the Glanceable widget and opt-in status chip (ADR-021, T-96, T-97). Only reachable through
 * CapabilityBroker. Accepts exactly the allowlisted snapshot fields; any other key is ignored.
 */
@CapacitorPlugin(name = "Glanceable")
class GlanceablePlugin : Plugin() {
    @PluginMethod
    fun updateGlanceableSnapshot(call: PluginCall) {
        val title = call.getString("nextTitle")
        val time = call.getString("timeLabel")
        val updatedAt = call.getString("updatedAt") ?: ""
        val startMs = call.data.optLong("startMs", 0L)
        if (title.isNullOrBlank() || time.isNullOrBlank() || startMs <= 0L) return call.reject("Invalid snapshot", "INVALID_PARAMS")
        GlanceableStore.write(context, title, time, call.getString("leaveBy"), updatedAt, startMs)
        GlanceableStore.refreshWidgets(context)
        GlanceableStore.syncChip(context)
        call.resolve()
    }

    @PluginMethod
    fun clearGlanceableSnapshot(call: PluginCall) {
        GlanceableStore.clear(context)
        GlanceableStore.cancelChip(context)
        GlanceableStore.refreshWidgets(context)
        call.resolve()
    }

    @PluginMethod
    fun setStatusChipEnabled(call: PluginCall) {
        val enabled = call.getBoolean("enabled", false) ?: false
        GlanceableStore.setChipEnabled(context, enabled)
        GlanceableStore.syncChip(context)
        call.resolve()
    }
}
