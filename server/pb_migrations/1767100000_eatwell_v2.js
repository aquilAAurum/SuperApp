/// <reference path="../pb_data/types.d.ts" />
// EatWell v2 (SA-2026-019, Sprint P3-3 S1, T-113, T-114). Two server-derived, owner-read-only collections:
//   core_training_day  - numeric daily training/recovery summary projected from Stride by training-day.pb.js
//                        (never raw pain notes, region text or body-comp images: T-114);
//   core_air_quality   - numeric air quality, pollen and barometric pressure from Open-Meteo, written by
//                        weather-core.js (no feed text stored: T-113).
// Both carry null create/update/delete rules and lib/ops.js refuses them (SERVER_DERIVED).
// It also extends the EatWell collections with the v2 nutrient, hydration and spotlight fields.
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

    const derived = (name, fields) =>
      new Collection({
        type: "base",
        name,
        listRule: OWNER,
        viewRule: OWNER,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [{ name: "date", type: "text", required: true, pattern: DATE, max: 10 }, ...fields, ...markers()],
        indexes: [`CREATE INDEX idx_${name}_owner_updated ON ${name} (owner, updated)`, `CREATE UNIQUE INDEX idx_${name}_owner_date ON ${name} (owner, date)`],
      });

    const num = (name, min, max) => ({ name, type: "number", min, max });
    const int = (name, min, max) => ({ name, type: "number", onlyInt: true, min, max });

    app.save(
      derived("core_training_day", [
        num("active_kcal", 0, 100000),
        num("run_minutes", 0, 1440),
        num("run_distance_m", 0, 1000000),
        num("strength_minutes", 0, 1440),
        { name: "session_kind", type: "select", maxSelect: 1, values: ["rest", "cardio", "strength", "mixed"] },
        { name: "recovery_state", type: "select", maxSelect: 1, values: ["normal", "elevated_protein", "maintenance", "repair"] },
        num("protein_g_per_kg", 0, 5),
        int("sleep_q", 1, 5),
        num("sleep_min", 0, 1440),
        int("fatigue", 1, 5),
        num("tomorrow_long_run_min", 0, 1440),
      ]),
    );

    app.save(
      derived("core_air_quality", [
        num("us_aqi", 0, 500),
        num("pm2_5", 0, 1000),
        num("pollen_tree", 0, 10000),
        num("pollen_grass", 0, 10000),
        num("pollen_weed", 0, 10000),
        num("mold", 0, 10000),
        num("pressure_hpa", 800, 1150),
        num("pressure_delta_24h", -200, 200),
        { name: "fetched_at", type: "text", max: 40 },
      ]),
    );

    const extend = (name, fields) => {
      const c = app.findCollectionByNameOrId(name);
      for (const f of fields) c.fields.add(f);
      app.save(c);
    };

    extend("eatwell_symptoms", [new JSONField({ name: "context", maxSize: 2000 }), new JSONField({ name: "env", maxSize: 2000 })]);

    extend("eatwell_entries", [
      new NumberField({ name: "added_sugar_g", min: 0, max: 2000 }),
      new NumberField({ name: "potassium_mg", min: 0, max: 50000 }),
      new NumberField({ name: "sat_fat_g", min: 0, max: 500 }),
      new NumberField({ name: "caffeine_mg", min: 0, max: 5000 }),
      new BoolField({ name: "intra_run" }),
      new NumberField({ name: "fluid_ml", min: 0, max: 10000 }),
      new TextField({ name: "drink_kind", max: 40 }),
      new BoolField({ name: "polyol_flag" }),
    ]);

    extend("eatwell_foods", [
      new NumberField({ name: "added_sugar_g", min: 0, max: 2000 }),
      new NumberField({ name: "potassium_mg", min: 0, max: 50000 }),
      new NumberField({ name: "sat_fat_g", min: 0, max: 500 }),
      new NumberField({ name: "caffeine_mg", min: 0, max: 5000 }),
      new BoolField({ name: "polyol_flag" }),
    ]);

    extend("eatwell_water", [
      new TextField({ name: "drink_kind", max: 40 }),
      new NumberField({ name: "sodium_mg", min: 0, max: 20000 }),
      new NumberField({ name: "potassium_mg", min: 0, max: 20000 }),
      new NumberField({ name: "sugar_g", min: 0, max: 500 }),
      new NumberField({ name: "kcal", min: 0, max: 2000 }),
      new BoolField({ name: "polyol_flag" }),
    ]);

    extend("eatwell_settings", [
      new JSONField({ name: "spotlight", maxSize: 1000 }),
      new NumberField({ name: "sugar_cap_g", min: 0, max: 500 }),
      new NumberField({ name: "sodium_cap_mg", min: 0, max: 20000 }),
      new NumberField({ name: "fiber_goal_g", min: 0, max: 200 }),
      new NumberField({ name: "potassium_goal_mg", min: 0, max: 20000 }),
      new NumberField({ name: "sat_fat_cap_g", min: 0, max: 200 }),
      new NumberField({ name: "caffeine_cap_mg", min: 0, max: 2000 }),
      new TextField({ name: "caffeine_cutoff", max: 10 }),
      new SelectField({ name: "sweat_profile", maxSelect: 1, values: ["low", "average", "salty"] }),
    ]);
  },
  (app) => {
    const drop = (name, fields) => {
      const c = app.findCollectionByNameOrId(name);
      for (const f of fields) c.fields.removeByName(f);
      app.save(c);
    };
    drop("eatwell_settings", ["spotlight", "sugar_cap_g", "sodium_cap_mg", "fiber_goal_g", "potassium_goal_mg", "sat_fat_cap_g", "caffeine_cap_mg", "caffeine_cutoff", "sweat_profile"]);
    drop("eatwell_water", ["drink_kind", "sodium_mg", "potassium_mg", "sugar_g", "kcal", "polyol_flag"]);
    drop("eatwell_foods", ["added_sugar_g", "potassium_mg", "sat_fat_g", "caffeine_mg", "polyol_flag"]);
    drop("eatwell_entries", ["added_sugar_g", "potassium_mg", "sat_fat_g", "caffeine_mg", "intra_run", "fluid_ml", "drink_kind", "polyol_flag"]);
    drop("eatwell_symptoms", ["context", "env"]);
    for (const name of ["core_air_quality", "core_training_day"]) app.delete(app.findCollectionByNameOrId(name));
  },
);
