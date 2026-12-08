package dev.superapp.shell;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // In-repo plugins must be registered before the bridge starts (ADR-010, SA-2026-004 S4).
        registerPlugin(HealthConnectPlugin.class);
        registerPlugin(ShareInPlugin.class);
        registerPlugin(DeviceCalendarPlugin.class);
        registerPlugin(NetworkPathPlugin.class); // reachability pre-check (P2-1)
        registerPlugin(DepartureAlarmPlugin.class); // departure alerts (ADR-020, P2-4)
        registerPlugin(GlanceablePlugin.class); // widget + opt-in status chip (ADR-021, P2-6)
        super.onCreate(savedInstanceState);
        ShareInPlugin.Companion.capture(this, getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // singleTask: a share while Supra is open arrives here; the shell takes it on resume.
        ShareInPlugin.Companion.capture(this, intent);
    }
}
