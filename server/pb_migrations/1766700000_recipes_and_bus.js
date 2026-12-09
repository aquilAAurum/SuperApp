/// <reference path="../pb_data/types.d.ts" />
// Sprint P2-6 S2 (ADR-024, SA-2026-016): Recipe Book data, the durable M5 bus and the shared dietary profile.
//
// Written by the phone through /api/sa/ops (owner-only, standard synced metadata, createRule/updateRule/
// deleteRule null like every synced collection): core_events (durable bus, 30-day purge, T-100/T-101),
// core_dietary_profile (shared avoid list, RB-Q6), recipes_recipes, recipes_events, recipes_event_items,
// recipes_event_guests.
//
// Server-derived and read-only to every client: core_recipes, projected from recipes_recipes by
// pb_hooks/recipes.pb.js (T-102). lib/ops.js also refuses it (SERVER_DERIVED).
migrate(
  (app) => {
    const OWNER = "@request.auth.id != '' && owner = @request.auth.id";
    const users = app.findCollectionByNameOrId("users");
    const devices = app.findCollectionByNameOrId("core_devices");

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

    // Durable M5 bus (ADR-024 #7-#11). The payload carries transfer data only: never guests, dietary data or notes.
    app.save(
      synced(
        "core_events",
        [
          { name: "topic", type: "text", required: true, max: 64, pattern: "^[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)+$" },
          { name: "source_app", type: "text", required: true, max: 40, pattern: "^[a-z][a-z0-9-]*$" },
          { name: "target_app", type: "text", max: 40, pattern: "^$|^[a-z][a-z0-9-]*$" },
          { name: "transfer_id", type: "text", required: true, max: 64 },
          { name: "payload_json", type: "json", maxSize: 16384 },
          { name: "acked_at", type: "text", max: 40 },
          { name: "created_at", type: "text", max: 40 },
          { name: "expires_at", type: "text", max: 40 },
        ],
        ["CREATE UNIQUE INDEX idx_core_events_owner_transfer ON core_events (owner, source_app, topic, transfer_id)"],
      ),
    );

    // The one shared avoid list (RB-Q6): readable and writable by eatwell and recipes through scopes.
    app.save(
      synced("core_dietary_profile", [
        { name: "avoid_ids", type: "json", maxSize: 4096 },
        { name: "fodmap_sensitivity", type: "select", maxSelect: 1, values: ["none", "low", "medium", "high"] },
        { name: "updated_by", type: "text", max: 40 },
      ]),
    );

    app.save(
      synced("recipes_recipes", [
        { name: "title", type: "text", required: true, max: 200 },
        { name: "yield_servings", type: "number", min: 0, max: 1000 },
        { name: "prep_min", type: "number", onlyInt: true, min: 0, max: 100000 },
        { name: "cook_min", type: "number", onlyInt: true, min: 0, max: 100000 },
        { name: "course", type: "text", max: 40 },
        { name: "tags", type: "json", maxSize: 2048 },
        { name: "ingredients", type: "json", maxSize: 32768 },
        { name: "steps", type: "json", maxSize: 65536 },
        { name: "nutrition", type: "json", maxSize: 2048 },
        { name: "fodmap", type: "select", maxSelect: 1, values: ["low", "caution", "high"] },
        { name: "allergen_ids", type: "json", maxSize: 1024 },
        { name: "flare_safe", type: "bool" },
        { name: "source_kind", type: "select", maxSelect: 1, values: ["web", "youtube", "paste", "manual"] },
        { name: "source_url", type: "text", max: 2048, pattern: "^$|^https://" },
        { name: "source_author", type: "text", max: 120 },
        { name: "notes", type: "text", max: 8000 },
        { name: "dietary_notes", type: "text", max: 2000 },
        { name: "favorite", type: "bool" },
      ]),
    );

    app.save(
      synced("recipes_events", [
        { name: "title", type: "text", required: true, max: 200 },
        { name: "date", type: "text", max: 10, pattern: "^$|^\\d{4}-\\d{2}-\\d{2}$" },
        { name: "headcount", type: "number", onlyInt: true, min: 0, max: 1000 },
        { name: "notes", type: "text", max: 4000 },
        { name: "agenda_id", type: "text", max: 15 },
        { name: "status", type: "select", maxSelect: 1, values: ["planning", "finalized", "archived"] },
      ]),
    );

    app.save(
      synced(
        "recipes_event_items",
        [
          { name: "event_id", type: "text", required: true, max: 15 },
          { name: "status", type: "select", maxSelect: 1, values: ["confirmed", "maybe"] },
          { name: "course", type: "text", max: 40 },
          { name: "recipe_id", type: "text", max: 15 },
          { name: "title", type: "text", required: true, max: 200 },
          { name: "servings", type: "number", min: 0, max: 1000 },
          { name: "bringing", type: "text", max: 120 },
          { name: "manual_triggers", type: "json", maxSize: 1024 },
          { name: "notes", type: "text", max: 2000 },
          { name: "sort_order", type: "number", onlyInt: true, min: 0 },
        ],
        ["CREATE INDEX idx_recipes_event_items_event ON recipes_event_items (owner, event_id)"],
      ),
    );

    app.save(
      synced(
        "recipes_event_guests",
        [
          { name: "event_id", type: "text", required: true, max: 15 },
          { name: "name", type: "text", required: true, max: 120 },
          { name: "person_id", type: "text", max: 15 },
          { name: "avoid_ids", type: "json", maxSize: 1024 },
        ],
        ["CREATE INDEX idx_recipes_event_guests_event ON recipes_event_guests (owner, event_id)"],
      ),
    );

    // Server-derived (T-102): owner-only reads, no client writes at all.
    app.save(
      synced(
        "core_recipes",
        [
          { name: "recipe_id", type: "text", required: true, max: 15 },
          { name: "title", type: "text", required: true, max: 200 },
          { name: "yield_servings", type: "number", min: 0, max: 1000 },
          { name: "ingredients", type: "json", maxSize: 32768 },
          { name: "nutrition", type: "json", maxSize: 2048 },
          { name: "fodmap", type: "select", maxSelect: 1, values: ["low", "caution", "high"] },
          { name: "allergen_ids", type: "json", maxSize: 1024 },
          { name: "flare_safe", type: "bool" },
          { name: "tags", type: "json", maxSize: 2048 },
          { name: "favorite", type: "bool" },
          { name: "source_url", type: "text", max: 2048, pattern: "^$|^https://" },
        ],
        ["CREATE UNIQUE INDEX idx_core_recipes_owner_recipe ON core_recipes (owner, recipe_id)"],
      ),
    );
  },
  (app) => {
    for (const n of ["core_recipes", "recipes_event_guests", "recipes_event_items", "recipes_events", "recipes_recipes", "core_dietary_profile", "core_events"]) {
      app.delete(app.findCollectionByNameOrId(n));
    }
  },
);
