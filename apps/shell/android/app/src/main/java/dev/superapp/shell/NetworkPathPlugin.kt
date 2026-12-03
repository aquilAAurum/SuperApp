package dev.superapp.shell

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Reachability pre-check (SA-2026-010 §9.1 rows 7.3/8.1, Sprint P2-1). Reports whether any network
 * interface is up and whether a VPN (Tailscale) is one of them, so the shell can show "Offline"
 * at once instead of waiting for a health probe that cannot succeed. Reads interface state only:
 * no addresses, names or traffic. Uses ACCESS_NETWORK_STATE, which the app already declares.
 *
 * `up` counts any non-VPN network Android lists, validated or not: a home LAN without internet
 * still reaches the mini PC, so it must not be reported as down (Capacitor's Network plugin
 * requires NET_CAPABILITY_VALIDATED for `connected`).
 */
@CapacitorPlugin(name = "NetworkPath")
class NetworkPathPlugin : Plugin() {
    @PluginMethod
    fun status(call: PluginCall) {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        if (cm == null) {
            call.reject("Connectivity service unavailable")
            return
        }
        var up = false
        var vpn = false
        // getAllNetworks is deprecated for callbacks, but a one-off snapshot is what this check needs.
        @Suppress("DEPRECATION")
        val networks = cm.allNetworks
        for (n in networks) {
            val caps = cm.getNetworkCapabilities(n) ?: continue
            if (caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) vpn = true else up = true
        }
        call.resolve(JSObject().put("up", up).put("vpn", vpn))
    }
}
