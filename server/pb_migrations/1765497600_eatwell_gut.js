/// <reference path="../pb_data/types.d.ts" />
// EatWell R2 slice 3 (SA-2026-008): gut check-ins and the owner's avoid list. Check-ins are
// health-adjacent personal data: owner-only rules, written only through POST /api/sa/ops.
migrate(
  (app) => {
    const OWNER = "@request.auth.id != '' && owner = @request.auth.id";
    const users = app.findCollectionByNameOrId("users");
    const devices = app.findCollectionByNameOrId("core_devices");
    app.save(
      new Collection({
        type: "base",
        name: "eatwell_symptoms",
        listRule: OWNER,
        viewRule: OWNER,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: "date", type: "text", required: true, pattern: "^\\d{4}-\\d{2}-\\d{2}$", max: 10 },
          { name: "at", type: "text", required: true, max: 40 },
          // 0 (great) – 10 (worst); not "required" because PocketBase treats 0 as empty.
          { name: "overall", type: "number", onlyInt: true, min: 0, max: 10 },
          // { pain?, bloating?, gas?, urgency?, fatigue?, nausea? }: 0–10 each.
          { name: "scores", type: "json", maxSize: 2000 },
          { name: "bristol", type: "number", onlyInt: true, min: 1, max: 7 },
          { name: "notes", type: "text", max: 500 },
          { name: "version", type: "number", required: true, onlyInt: true, min: 1 },
          { name: "deleted", type: "bool" },
          { name: "owner", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: false },
          { name: "origin_device", type: "relation", collectionId: devices.id, maxSelect: 1, cascadeDelete: false },
          { name: "created", type: "autodate", onCreate: true, onUpdate: false },
          { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
        ],
        indexes: ["CREATE INDEX idx_eatwell_symptoms_owner_updated ON eatwell_symptoms (owner, updated)", "CREATE INDEX idx_eatwell_symptoms_owner_date ON eatwell_symptoms (owner, date)"],
      }),
    );
    const s = app.findCollectionByNameOrId("eatwell_settings");
    // Trigger ids the owner avoids (dairy, onion, fructans…), see subapps/eatwell/src/triggers.ts.
    s.fields.add(new JSONField({ name: "avoid", maxSize: 2000 }));
    app.save(s);
  },
  (app) => {
    const s = app.findCollectionByNameOrId("eatwell_settings");
    s.fields.removeByName("avoid");
    app.save(s);
    app.delete(app.findCollectionByNameOrId("eatwell_symptoms"));
  },
);
