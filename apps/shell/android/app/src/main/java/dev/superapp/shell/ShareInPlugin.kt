package dev.superapp.shell

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.util.Base64
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * "Share to Supra" (SA-2026-004 S4, T-49). MainActivity hands every ACTION_SEND / ACTION_SEND_MULTIPLE
 * intent to [capture]; the shell calls take() on start and resume, shows "Share to…", and passes the
 * content to the app the owner picks. At most 10 files of 25 MB each; nothing is written to disk.
 */
@CapacitorPlugin(name = "ShareIn")
class ShareInPlugin : Plugin() {
    companion object {
        private const val MAX_FILES = 10
        private const val MAX_BYTES = 25L * 1024 * 1024

        @Volatile
        private var pending: JSObject? = null

        fun capture(context: Context, intent: Intent?) {
            if (intent == null) return
            if (intent.action != Intent.ACTION_SEND && intent.action != Intent.ACTION_SEND_MULTIPLE) return
            val share = JSObject()
            intent.getStringExtra(Intent.EXTRA_TEXT)?.let { share.put("text", it.take(10_000)) }
            intent.getStringExtra(Intent.EXTRA_SUBJECT)?.let { share.put("subject", it.take(200)) }
            val files = JSArray()
            for (uri in streams(intent).take(MAX_FILES)) {
                readFile(context, uri)?.let { files.put(it) }
            }
            share.put("files", files)
            pending = share
        }

        @Suppress("DEPRECATION")
        private fun streams(intent: Intent): List<Uri> {
            return if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
                if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java) ?: emptyList()
                else intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM) ?: emptyList()
            } else {
                val one = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
                else intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
                if (one != null) listOf(one) else emptyList()
            }
        }

        private fun readFile(context: Context, uri: Uri): JSObject? {
            return try {
                val resolver = context.contentResolver
                var name = "shared"
                var size = -1L
                resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                    if (c.moveToFirst()) {
                        val n = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                        val s = c.getColumnIndex(OpenableColumns.SIZE)
                        if (n >= 0 && !c.isNull(n)) name = c.getString(n)
                        if (s >= 0 && !c.isNull(s)) size = c.getLong(s)
                    }
                }
                if (size > MAX_BYTES) return null
                val bytes = resolver.openInputStream(uri)?.use { input ->
                    val out = java.io.ByteArrayOutputStream()
                    val buf = ByteArray(64 * 1024)
                    var total = 0L
                    while (true) {
                        val r = input.read(buf)
                        if (r < 0) break
                        total += r
                        if (total > MAX_BYTES) return null
                        out.write(buf, 0, r)
                    }
                    out.toByteArray()
                } ?: return null
                val f = JSObject()
                f.put("name", name.take(200))
                f.put("mime", resolver.getType(uri) ?: "application/octet-stream")
                f.put("dataBase64", Base64.encodeToString(bytes, Base64.NO_WRAP))
                f
            } catch (e: Exception) {
                null
            }
        }
    }

    @PluginMethod
    fun take(call: PluginCall) {
        val p = pending
        pending = null
        val ret = JSObject()
        if (p != null) ret.put("share", p) else ret.put("share", org.json.JSONObject.NULL)
        call.resolve(ret)
    }
}
