package dev.superapp.shell

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.widget.RemoteViews

/**
 * "Next up" home-screen widget (ADR-021 #3, #5). Re-reads the local snapshot on Android's 30-minute tick
 * and on the shell's explicit refresh; makes no network call (E-4) and shows the empty state once the
 * stored block has started. A tap opens the shell through its own launch intent.
 */
class SupraNextWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        render(context, appWidgetManager, appWidgetIds)
    }

    companion object {
        fun render(context: Context, mgr: AppWidgetManager, ids: IntArray) {
            val s = GlanceableStore.read(context)
            val views = RemoteViews(context.packageName, R.layout.widget_supra_next)
            if (s == null) {
                views.setTextViewText(R.id.widget_title, "Nothing next")
                views.setTextViewText(R.id.widget_time, "")
                views.setContentDescription(R.id.widget_root, "Supra: nothing next")
            } else {
                val line2 = if (s.leaveBy != null) "Leave ${s.leaveBy}" else s.time
                views.setTextViewText(R.id.widget_title, s.title)
                views.setTextViewText(R.id.widget_time, line2)
                views.setContentDescription(R.id.widget_root, "Supra next: ${s.title}, $line2")
            }
            views.setOnClickPendingIntent(R.id.widget_root, GlanceableStore.openApp(context))
            for (id in ids) mgr.updateAppWidget(id, views)
        }
    }
}
