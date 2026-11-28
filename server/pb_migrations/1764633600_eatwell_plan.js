/// <reference path="../pb_data/types.d.ts" />
// EatWell meal plan and groceries (SA-2026-008 R3, built inside the eatwell subapp): recipes,
// planned meals and the shopping list. Same synced-collection conventions as 1764460800_eatwell.js:
// owner-only reads, writes only through POST /api/sa/ops.
migrate(
  (app) => {
    const OWNER = "@request.auth.id != '' && owner = @request.auth.id";
    const users = app.findCollectionByNameOrId("users");
    const devices = app.findCollectionByNameOrId("core_devices");
    const DATE = "^\\d{4}-\\d{2}-\\d{2}$";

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

    const nutrients = [
      { name: "kcal", type: "number", min: 0, max: 20000 },
      { name: "protein_g", type: "number", min: 0, max: 2000 },
      { name: "carbs_g", type: "number", min: 0, max: 2000 },
      { name: "fat_g", type: "number", min: 0, max: 2000 },
      { name: "fiber_g", type: "number", min: 0, max: 1000 },
      { name: "sugar_g", type: "number", min: 0, max: 2000 },
      { name: "sodium_mg", type: "number", min: 0, max: 100000 },
    ];

    app.save(
      synced("eatwell_recipes", [
        { name: "name", type: "text", required: true, max: 120 },
        { name: "yield_servings", type: "number", min: 1, max: 100 },
        // [{ qty?, unit?, name }], at most 100 lines.
        { name: "ingredients", type: "json", maxSize: 50000 },
        { name: "notes", type: "text", max: 5000 },
        { name: "favorite", type: "bool" },
        ...nutrients, // per serving
      ]),
    );

    app.save(
      synced(
        "eatwell_plan",
        [
          { name: "date", type: "text", required: true, pattern: DATE, max: 10 },
          { name: "meal", type: "select", required: true, maxSelect: 1, values: ["breakfast", "lunch", "dinner", "snack"] },
          { name: "name", type: "text", required: true, max: 120 },
          { name: "recipe_id", type: "text", max: 15 },
          { name: "food_ref", type: "text", max: 40 },
          { name: "servings", type: "number", min: 0, max: 100 },
          { name: "serving_label", type: "text", max: 60 },
          { name: "logged_entry", type: "text", max: 15 },
          ...nutrients, // per serving, copied when planned
        ],
        ["CREATE INDEX idx_eatwell_plan_owner_date ON eatwell_plan (owner, date)"],
      ),
    );

    app.save(
      synced("eatwell_groceries", [
        { name: "name", type: "text", required: true, max: 80 },
        { name: "qty", type: "number", min: 0, max: 100000 },
        { name: "unit", type: "text", max: 20 },
        { name: "aisle", type: "select", maxSelect: 1, values: ["Produce", "Meat & fish", "Dairy & eggs", "Bakery", "Pantry", "Frozen", "Drinks", "Other"] },
        { name: "checked", type: "bool" },
        { name: "source", type: "text", max: 40 },
      ]),
    );
  },
  (app) => {
    for (const name of ["eatwell_groceries", "eatwell_plan", "eatwell_recipes"]) app.delete(app.findCollectionByNameOrId(name));
  },
);
