/// <reference path="../pb_data/types.d.ts" />
// Weather & Sky R1 (SA-2026-011, PRD in aquilAAurum/weather §8). App-owned `weather_*` collections
// carry the synced-collection conventions (version / deleted / owner / origin_device), so the phone
// mirrors them and the subapp reads them offline. Rules are null: the phone writes only
// `weather_places` and `weather_settings`, through POST /api/sa/ops; every other collection is
// written by the weather hooks on the mini PC (lib/weather-core.js).
//
// core_forecast (PRD §3.5, SA-2026-010 W-9): the forecast for today and tomorrow in 15-min slots with
// outdoor / drive verdicts, so Today can match calendar events to it without running Weather code.
// A core collection, written only by the weather hooks; no subapp declares it, so none can write it.
//
// Coordinates are stored rounded to 0.01° (~1 km); that is all that ever leaves the mini PC (WX-7).
migrate(
  (app) => {
    const OWNER = "@request.auth.id != '' && owner = @request.auth.id";
    const users = app.findCollectionByNameOrId("users");
    const devices = app.findCollectionByNameOrId("core_devices");
    const DATE = "^\\d{4}-\\d{2}-\\d{2}$";
    const HHMM = "^([01]\\d|2[0-3]):[0-5]\\d$";
    const MB = 1024 * 1024;

    const synced = (name, fields, indexes) =>
      new Collection({
        type: "base",
        name,
        listRule: OWNER,
        viewRule: OWNER,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          ...fields,
          { name: "version", type: "number", required: true, onlyInt: true, min: 1 },
          { name: "deleted", type: "bool" },
          { name: "owner", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: false },
          { name: "origin_device", type: "relation", collectionId: devices.id, maxSelect: 1, cascadeDelete: false },
          { name: "created", type: "autodate", onCreate: true, onUpdate: false },
          { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
        ],
        indexes: [`CREATE INDEX idx_${name}_owner_updated ON ${name} (owner, updated)`, ...(indexes || [])],
      });

    // Written by the phone (§3.3): the `current` place follows the phone's GPS (rounded), or the
    // Milford, MA fallback when location is denied or unavailable. Saved places come later.
    app.save(
      synced("weather_places", [
        { name: "name", type: "text", required: true, max: 80 },
        { name: "lat", type: "number", required: true, min: -90, max: 90 },
        { name: "lon", type: "number", required: true, min: -180, max: 180 },
        { name: "current", type: "bool" },
        { name: "source", type: "select", required: true, maxSelect: 1, values: ["gps", "fallback", "saved"] },
        { name: "located_at", type: "text", max: 40 },
      ]),
    );

    // Written by the phone: one live record per owner.
    app.save(
      synced("weather_settings", [
        { name: "timezone", type: "text", max: 64 },
        { name: "brief_enabled", type: "bool" },
        { name: "brief_time", type: "text", max: 5, pattern: "^$|" + HHMM.slice(1) },
        { name: "quiet_start", type: "text", max: 5, pattern: "^$|" + HHMM.slice(1) },
        { name: "quiet_end", type: "text", max: 5, pattern: "^$|" + HHMM.slice(1) },
        { name: "notify_warnings", type: "bool" },
        { name: "notify_watches", type: "bool" },
        { name: "notify_outlook", type: "bool" },
      ]),
    );

    // Written by the server: one live snapshot per owner and place (overwritten every 15 min). The
    // week's baseline for change detection (§6.3) lives in `baseline`; briefs keep their own copy.
    app.save(
      synced("weather_snapshots", [
        { name: "place", type: "text", max: 15 },
        { name: "place_name", type: "text", max: 80 },
        { name: "fallback", type: "bool" },
        { name: "fetched_at", type: "text", max: 40 },
        { name: "issued_at", type: "text", max: 40 },
        { name: "grid", type: "json", maxSize: 4096 },
        { name: "now", type: "json", maxSize: 16384 },
        { name: "changes", type: "json", maxSize: 16384 },
        { name: "hourly", type: "json", maxSize: MB },
        { name: "daily", type: "json", maxSize: 65536 },
        { name: "baseline", type: "json", maxSize: 65536 },
        { name: "error", type: "text", max: 200 },
      ]),
    );

    // Written by the server: NWS alerts (CAP) for the current place; kept 30 days after they end.
    app.save(
      synced(
        "weather_alerts",
        [
          { name: "cap_id", type: "text", required: true, max: 200 },
          { name: "event", type: "text", required: true, max: 120 },
          { name: "kind", type: "select", required: true, maxSelect: 1, values: ["warning", "watch", "advisory", "statement"] },
          { name: "severity", type: "text", max: 20 },
          { name: "urgency", type: "text", max: 20 },
          { name: "certainty", type: "text", max: 20 },
          { name: "headline", type: "text", max: 400 },
          { name: "description", type: "text", max: 4000 },
          { name: "instruction", type: "text", max: 2000 },
          { name: "onset", type: "text", max: 40 },
          { name: "ends", type: "text", max: 40 },
          { name: "sent", type: "text", max: 40 },
          { name: "active", type: "bool" },
          { name: "notified_at", type: "text", max: 40 },
          { name: "refs", type: "json", maxSize: 4096 },
        ],
        ["CREATE INDEX idx_weather_alerts_owner_active ON weather_alerts (owner, active)"],
      ),
    );

    // Written by the server: the 7 pm brief, one per owner and local date (§5), kept 90 days.
    app.save(
      synced(
        "weather_briefs",
        [
          { name: "date", type: "text", required: true, max: 10, pattern: DATE },
          { name: "title", type: "text", required: true, max: 120 },
          { name: "body", type: "text", max: 300 },
          { name: "content", type: "json", maxSize: 262144 },
          { name: "sent_at", type: "text", max: 40 },
        ],
        ["CREATE UNIQUE INDEX idx_weather_briefs_owner_date ON weather_briefs (owner, date)"],
      ),
    );

    // Core: 15-min forecast slots for Today (§3.5). One record per owner and local date.
    app.save(
      synced(
        "core_forecast",
        [
          { name: "app_id", type: "text", required: true, max: 32, pattern: "^[a-z][a-z0-9]{1,31}$" },
          { name: "date", type: "text", required: true, max: 10, pattern: DATE },
          { name: "place_name", type: "text", max: 80 },
          { name: "issued_at", type: "text", max: 40 },
          { name: "slots", type: "json", maxSize: 131072 },
        ],
        ["CREATE UNIQUE INDEX idx_core_forecast_owner_date ON core_forecast (owner, date)"],
      ),
    );
  },
  (app) => {
    for (const n of ["core_forecast", "weather_briefs", "weather_alerts", "weather_snapshots", "weather_settings", "weather_places"]) {
      app.delete(app.findCollectionByNameOrId(n));
    }
  },
);
