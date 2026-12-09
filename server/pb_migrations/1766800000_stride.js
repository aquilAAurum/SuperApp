/// <reference path="../pb_data/types.d.ts" />
// Stride R1 (SA-2026-012 §4.2, Sprint P2-7, T-104..T-106b): Boston Marathon 2028 training log.
// App collections are prefixed `stride_`, carry the synced-collection conventions (version / deleted /
// owner / origin_device) and are written ONLY through POST /api/sa/ops (null create/update/delete rules,
// owner-only reads: T-105). Dates are the owner's local calendar day as `YYYY-MM-DD`; amounts are metric
// (m, kg, s) and converted for display on the phone.
//
// core_nutrition_day (T-106b, ST-12) is server-derived: a PocketBase hook (nutrition-day.pb.js) projects
// numeric daily totals from eatwell_entries, eatwell_weights and eatwell_settings. Owner-only reads, null
// create/update/delete rules, and lib/ops.js refuses it (SERVER_DERIVED). It never carries meal names,
// notes or symptoms.
migrate(
  (app) => {
    const OWNER = "@request.auth.id != '' && owner = @request.auth.id";
    const users = app.findCollectionByNameOrId("users");
    const devices = app.findCollectionByNameOrId("core_devices");
    const DATE = "^\\d{4}-\\d{2}-\\d{2}$";

    const markers = () => [
      { name: "version", type: "number", required: true, onlyInt: true, min: 1 },
      { name: "deleted", type: "bool" },
      { name: "owner", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: false },
      { name: "origin_device", type: "relation", collectionId: devices.id, maxSelect: 1, cascadeDelete: false },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ];

    const synced = (name, fields, indexes) =>
      new Collection({
        type: "base",
        name,
        listRule: OWNER,
        viewRule: OWNER,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [...fields, ...markers()],
        indexes: [`CREATE INDEX idx_${name}_owner_updated ON ${name} (owner, updated)`, ...(indexes || [])],
      });

    const json = (name, maxSize) => ({ name, type: "json", maxSize: maxSize || 200000 });
    const num = (name, min, max) => ({ name, type: "number", min, max });
    const date = () => ({ name: "date", type: "text", required: true, pattern: DATE, max: 10 });

    app.save(
      synced(
        "stride_activities",
        [
          { name: "sport", type: "text", required: true, max: 40 },
          { name: "category", type: "select", required: true, maxSelect: 1, values: ["cardio", "strength", "mobility"] },
          { name: "start", type: "text", required: true, max: 40 },
          { name: "duration_s", type: "number", onlyInt: true, min: 0, max: 604800 },
          num("distance_m", 0, 1000000),
          num("hr_avg", 0, 260),
          num("hr_max", 0, 260),
          json("hr_zones", 5000),
          num("cadence_avg", 0, 300),
          num("vo2max_est", 0, 120),
          num("vdot_est", 0, 120),
          num("decoupling_pct", -100, 100),
          num("load", 0, 100000),
          num("kcal", 0, 50000),
          num("power_avg_w", 0, 3000),
          num("output_kj", 0, 20000),
          json("dynamics", 5000),
          { name: "shoe_id", type: "text", max: 40 },
          json("class_meta", 5000),
          json("onsets", 20000),
          json("sources", 5000),
          json("merged_from", 5000),
          { name: "external_id", type: "text", max: 120 },
          { name: "notes", type: "text", max: 200 },
          { name: "rpe", type: "number", min: 0, max: 10 },
        ],
        [
          "CREATE INDEX idx_stride_activities_owner_start ON stride_activities (owner, start)",
          "CREATE INDEX idx_stride_activities_owner_external ON stride_activities (owner, external_id)",
        ],
      ),
    );

    app.save(
      synced("stride_workouts", [
        { name: "kind", type: "select", required: true, maxSelect: 1, values: ["template", "log"] },
        { name: "name", type: "text", required: true, max: 120 },
        { name: "date", type: "text", max: 10, pattern: "^$|" + DATE },
        json("sets", 100000),
        json("progression", 20000),
        { name: "rtl_stage", type: "text", max: 40 },
        json("onsets", 20000),
        { name: "activity", type: "text", max: 40 },
      ]),
    );

    app.save(
      synced(
        "stride_readiness",
        [
          date(),
          { name: "sleep_q", type: "number", onlyInt: true, min: 1, max: 5 },
          { name: "fatigue", type: "number", onlyInt: true, min: 1, max: 5 },
          json("regions", 20000),
          json("adjustment", 20000),
        ],
        ["CREATE INDEX idx_stride_readiness_owner_date ON stride_readiness (owner, date)"],
      ),
    );

    app.save(
      synced(
        "stride_recovery",
        [date(), num("hrv_ms", 0, 500), num("rhr_bpm", 0, 250), num("sleep_min", 0, 1440), num("acute_load", 0, 100000), num("chronic_load", 0, 100000), num("acwr", 0, 20)],
        ["CREATE INDEX idx_stride_recovery_owner_date ON stride_recovery (owner, date)"],
      ),
    );

    app.save(
      synced(
        "stride_body_comp",
        [
          date(),
          { name: "weight_kg", type: "number", required: true, min: 1, max: 1000 },
          num("body_fat_pct", 0, 100),
          num("skeletal_muscle_kg", 0, 500),
          num("bmr_kcal", 0, 10000),
          json("extra", 5000),
          { name: "source", type: "text", max: 40 },
          { name: "image_file", type: "text", max: 120 },
        ],
        ["CREATE INDEX idx_stride_body_comp_owner_date ON stride_body_comp (owner, date)"],
      ),
    );

    app.save(
      synced(
        "stride_physiology",
        [date(), { name: "sport", type: "text", max: 40 }, num("vo2max", 0, 120), num("vdot", 0, 120), num("aerobic_eff", 0, 100), num("decoupling_pct", -100, 100)],
        ["CREATE INDEX idx_stride_physiology_owner_date ON stride_physiology (owner, date)"],
      ),
    );

    app.save(
      synced("stride_goals", [
        { name: "event_name", type: "text", max: 120 },
        { name: "event_type", type: "select", maxSelect: 1, values: ["marathon", "half", "10k", "5k", "other"] },
        { name: "event_date", type: "text", max: 10, pattern: "^$|" + DATE },
        json("target", 10000),
        json("phases", 100000),
      ]),
    );

    app.save(
      synced("stride_settings", [
        { name: "units", type: "select", maxSelect: 1, values: ["imperial", "metric"] },
        json("hr_zones", 5000),
        json("shoes", 20000),
        { name: "weather_swap", type: "bool" },
        json("checkin_prefs", 5000),
        { name: "body_view", type: "select", maxSelect: 1, values: ["list", "map"] },
      ]),
    );

    // Server-derived: numeric daily totals only (T-105, T-106b). Written by nutrition-day.pb.js.
    app.save(
      synced(
        "core_nutrition_day",
        [
          date(),
          num("intake_kcal", 0, 100000),
          num("budget_kcal", 0, 100000),
          num("protein_g", 0, 20000),
          num("carbs_g", 0, 20000),
          { name: "logged_meals", type: "number", onlyInt: true, min: 0, max: 100 },
          num("weight_kg", 0, 1000),
          num("goal_weight_kg", 0, 1000),
        ],
        ["CREATE UNIQUE INDEX idx_core_nutrition_day_owner_date ON core_nutrition_day (owner, date)"],
      ),
    );
  },
  (app) => {
    for (const name of ["core_nutrition_day", "stride_settings", "stride_goals", "stride_physiology", "stride_body_comp", "stride_recovery", "stride_readiness", "stride_workouts", "stride_activities"]) {
      app.delete(app.findCollectionByNameOrId(name));
    }
  },
);
