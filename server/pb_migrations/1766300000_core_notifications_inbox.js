/// <reference path="../pb_data/types.d.ts" />
// SA-2026-005 §5.4 (M5-24, M5-25): the notification inbox. Additive: the delivery time after quiet
// hours (`at`, the inbox hides rows until then and the 30-day purge counts from it) and the ADR-015
// channel. No schema version bump; no backfill (nothing wrote core_notifications before).
migrate(
  (app) => {
    const c = app.findCollectionByNameOrId("core_notifications");
    c.fields.add(new DateField({ name: "at" }));
    c.fields.add(new TextField({ name: "channel", max: 16, pattern: "^$|^(alerts|nudges|briefs|status)$" }));
    c.addIndex("idx_core_notifications_at", false, "at", "");
    app.save(c);
  },
  (app) => {
    const c = app.findCollectionByNameOrId("core_notifications");
    c.removeIndex("idx_core_notifications_at");
    for (const name of ["at", "channel"]) c.fields.removeByName(name);
    app.save(c);
  },
);
