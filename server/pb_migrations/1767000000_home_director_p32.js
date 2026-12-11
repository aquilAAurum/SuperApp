/// <reference path="../pb_data/types.d.ts" />
// Home Director P3-2 (SA-2026-018, HD-7 / HD-9, T-112): additive changes only.
//
// core_forecast gains `daily` (the 7-day numeric outlook) and `alerts` (sanitized minimal alert objects:
// cap_id, event, kind, severity, onset, ends, active; never raw NWS description / instruction / headline),
// so the tasks subapp can run weather maintenance rules locally over synced data.
// tasks_items.status gains "pending_check" (Kids' Chores "Parent checks off").
// tasks_weather_state.status gains "enabled" (per-rule Eye-Icon toggles and `chores:parent_check`).
migrate(
  (app) => {
    const forecast = app.findCollectionByNameOrId("core_forecast");
    forecast.fields.add(new JSONField({ name: "daily", maxSize: 16384 }));
    forecast.fields.add(new JSONField({ name: "alerts", maxSize: 16384 }));
    app.save(forecast);

    const items = app.findCollectionByNameOrId("tasks_items");
    items.fields.getByName("status").values = ["open", "scheduled", "pending_check", "done", "skipped"];
    app.save(items);

    const state = app.findCollectionByNameOrId("tasks_weather_state");
    state.fields.getByName("status").values = ["suppressed", "dismissed", "enabled"];
    app.save(state);
  },
  (app) => {
    const forecast = app.findCollectionByNameOrId("core_forecast");
    forecast.fields.removeByName("daily");
    forecast.fields.removeByName("alerts");
    app.save(forecast);

    const items = app.findCollectionByNameOrId("tasks_items");
    items.fields.getByName("status").values = ["open", "scheduled", "done", "skipped"];
    app.save(items);

    const state = app.findCollectionByNameOrId("tasks_weather_state");
    state.fields.getByName("status").values = ["suppressed", "dismissed"];
    app.save(state);
  },
);
