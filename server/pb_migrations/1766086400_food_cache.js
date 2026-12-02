/// <reference path="../pb_data/types.d.ts" />
// Packaged-food lookup cache (ADR-017). Server-only: every API rule is null, so clients reach it
// only through GET /api/sa/food/* (owner-authenticated). Keys are "b:<barcode>" or
// "q:<lowercased search>"; data is the normalised product(s) as JSON text (null = not found).
migrate(
  (app) => {
    app.save(
      new Collection({
        type: "base",
        name: "food_cache",
        listRule: null,
        viewRule: null,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: "key", type: "text", required: true, max: 120 },
          { name: "data", type: "text", max: 200000 },
          { name: "fetched", type: "date", required: true },
        ],
        indexes: ["CREATE UNIQUE INDEX idx_food_cache_key ON food_cache (key)"],
      }),
    );
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId("food_cache"));
  },
);
