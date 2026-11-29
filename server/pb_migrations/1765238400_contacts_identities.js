/// <reference path="../pb_data/types.d.ts" />
// Contacts app 0.4.0: the accounts Nick sends from (PRD SA-2026-007 §4.4 contacts_identities,
// ADR-007). Entered in the app's Settings, never in the repo. `opener` is how the app opens a
// compose for that account through launcher.open: an account-addressed Gmail link, Outlook's web
// compose link, or plain mailto (the phone's default mail app). No tokens or passwords anywhere.
// contacts_people.preferred_identity remembers which account to use for that person.
// Synced collection: written only through /api/sa/ops (version, deleted, owner, origin_device).
migrate(
  (app) => {
    const OWNER = "@request.auth.id != '' && owner = @request.auth.id";
    const users = app.findCollectionByNameOrId("users");
    const devices = app.findCollectionByNameOrId("core_devices");
    app.save(
      new Collection({
        type: "base",
        name: "contacts_identities",
        listRule: OWNER,
        viewRule: OWNER,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: "label", type: "text", required: true, max: 100 },
          { name: "kind", type: "select", required: true, maxSelect: 1, values: ["email"] },
          { name: "address", type: "text", required: true, max: 254 },
          { name: "opener", type: "select", required: true, maxSelect: 1, values: ["gmail_web", "outlook_web", "mailto"] },
          { name: "sort", type: "number", onlyInt: true },
          { name: "version", type: "number", required: true, onlyInt: true, min: 1 },
          { name: "deleted", type: "bool" },
          { name: "owner", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: false },
          { name: "origin_device", type: "relation", collectionId: devices.id, maxSelect: 1, cascadeDelete: false },
          { name: "created", type: "autodate", onCreate: true, onUpdate: false },
          { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
        ],
        indexes: ["CREATE INDEX idx_contacts_identities_owner ON contacts_identities (owner, updated)"],
      }),
    );
    const people = app.findCollectionByNameOrId("contacts_people");
    people.fields.add(new TextField({ name: "preferred_identity", max: 15 }));
    app.save(people);
  },
  (app) => {
    const people = app.findCollectionByNameOrId("contacts_people");
    people.fields.removeByName("preferred_identity");
    app.save(people);
    app.delete(app.findCollectionByNameOrId("contacts_identities"));
  },
);
