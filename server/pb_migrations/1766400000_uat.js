/// <reference path="../pb_data/types.d.ts" />
// Test checklist subapp (SA-2026-013): UAT runs and per-item results. Synced: written only through
// POST /api/sa/ops; owner-only reads. Test notes and numbers about Supra itself.
migrate(
  (app) => {
    const OWNER = "@request.auth.id != '' && owner = @request.auth.id";
    const users = app.findCollectionByNameOrId("users");
    const devices = app.findCollectionByNameOrId("core_devices");
    const markers = () => [
      { name: "version", type: "number", required: true, onlyInt: true, min: 1 },
      { name: "deleted", type: "bool" },
      { name: "owner", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: false },
      { name: "origin_device", type: "relation", collectionId: devices.id, maxSelect: 1, cascadeDelete: false },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ];
    app.save(
      new Collection({
        type: "base",
        name: "uat_runs",
        listRule: OWNER,
        viewRule: OWNER,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          // Checklist id in the subapp bundle (p2-1, p2-2).
          { name: "checklist", type: "text", required: true, pattern: "^[a-z0-9-]{1,32}$", max: 32 },
          // What the owner typed: APK, CI run, SHA.
          { name: "build", type: "text", max: 200 },
          { name: "started_at", type: "text", max: 40 },
          ...markers(),
        ],
        indexes: ["CREATE INDEX idx_uat_runs_owner_updated ON uat_runs (owner, updated)"],
      }),
    );
    app.save(
      new Collection({
        type: "base",
        name: "uat_results",
        listRule: OWNER,
        viewRule: OWNER,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: "run", type: "text", required: true, pattern: "^[a-z0-9]{15}$", max: 15 },
          { name: "checklist", type: "text", required: true, pattern: "^[a-z0-9-]{1,32}$", max: 32 },
          { name: "item", type: "text", required: true, pattern: "^[A-Za-z0-9.-]{1,32}$", max: 32 },
          // Empty = not done.
          { name: "result", type: "text", pattern: "^(pass|fail|blocked|na)$", max: 8 },
          // { <measure key>: (number | null)[] }
          { name: "values", type: "json", maxSize: 4000 },
          { name: "note", type: "text", max: 2000 },
          // { <shot key>: { taken, label } }
          { name: "shots", type: "json", maxSize: 8000 },
          { name: "at", type: "text", max: 40 },
          ...markers(),
        ],
        indexes: ["CREATE INDEX idx_uat_results_owner_updated ON uat_results (owner, updated)", "CREATE INDEX idx_uat_results_owner_run ON uat_results (owner, run)"],
      }),
    );
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId("uat_results"));
    app.delete(app.findCollectionByNameOrId("uat_runs"));
  },
);
