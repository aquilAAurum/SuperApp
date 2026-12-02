/// <reference path="../pb_data/types.d.ts" />
// Contacts R1 (PRD SA-2026-007 §2.2): networks and contexts, and which contexts each person belongs to.
// - contacts_contexts: Work › USCD, Professional › Baypath, Personal…; `guidance` is the notice the
//   card shows ("Email from USCD · calls and texts with Google Voice"); `identity` is the sending
//   account to name in it (contacts_identities id); `orgs` are the organization entity ids whose
//   people the app suggests for this context. Nothing is chosen automatically (ADR-007 §2.1).
// - contacts_memberships: person entity ↔ context, one `primary` per person.
// Both synced: written only through /api/sa/ops, owner-only.
migrate(
  (app) => {
    const OWNER = "@request.auth.id != '' && owner = @request.auth.id";
    const users = app.findCollectionByNameOrId("users");
    const devices = app.findCollectionByNameOrId("core_devices");
    const entities = app.findCollectionByNameOrId("contacts_entities");
    const sync = [
      { name: "version", type: "number", required: true, onlyInt: true, min: 1 },
      { name: "deleted", type: "bool" },
      { name: "owner", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: false },
      { name: "origin_device", type: "relation", collectionId: devices.id, maxSelect: 1, cascadeDelete: false },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ];
    const base = (name, fields, indexes) =>
      new Collection({ type: "base", name, listRule: OWNER, viewRule: OWNER, createRule: null, updateRule: null, deleteRule: null, fields: [...fields, ...sync], indexes: [`CREATE INDEX idx_${name}_owner_updated ON ${name} (owner, updated)`, ...(indexes || [])] });
    const contexts = base("contacts_contexts", [
      { name: "name", type: "text", required: true, max: 100 },
      { name: "network", type: "select", required: true, maxSelect: 1, values: ["work", "professional", "personal"] },
      { name: "guidance", type: "text", max: 300 },
      { name: "identity", type: "text", max: 15 },
      { name: "orgs", type: "json", maxSize: 20000 },
      { name: "sort", type: "number", onlyInt: true },
    ]);
    app.save(contexts);
    app.save(
      base("contacts_memberships", [
        { name: "person", type: "relation", required: true, collectionId: entities.id, maxSelect: 1, cascadeDelete: false },
        { name: "context", type: "relation", required: true, collectionId: contexts.id, maxSelect: 1, cascadeDelete: false },
        { name: "primary", type: "bool" },
      ], ["CREATE INDEX idx_contacts_memberships_person ON contacts_memberships (owner, person)"]),
    );
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId("contacts_memberships"));
    app.delete(app.findCollectionByNameOrId("contacts_contexts"));
  },
);
