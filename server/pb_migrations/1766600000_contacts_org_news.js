/// <reference path="../pb_data/types.d.ts" />
// Contacts v2 S4 (SA-2026-007 §14, Sprint P2-5, T-92..T-94): Mini PC organization enrichment and company news.
//
// contacts_organizations gains the enrichment fields (description, rss_url, enrichment timestamps and the
// `news_enabled` switch). contacts_org_news is server-derived and synced read-only to the phone mirror:
// owner-only list and view, `null` create/update/delete rules (hooks only, T-94, the aerie_items T-86
// pattern). lib/ops.js also refuses it (SERVER_DERIVED).
migrate(
  (app) => {
    const OWNER = "@request.auth.id != '' && owner = @request.auth.id";
    const users = app.findCollectionByNameOrId("users");
    const devices = app.findCollectionByNameOrId("core_devices");
    const entities = app.findCollectionByNameOrId("contacts_entities");

    const orgs = app.findCollectionByNameOrId("contacts_organizations");
    orgs.fields.add(new TextField({ name: "description", max: 2000 }));
    orgs.fields.add(new TextField({ name: "rss_url", max: 500 }));
    orgs.fields.add(new TextField({ name: "enriched_at", max: 40 }));
    orgs.fields.add(new TextField({ name: "enrich_requested_at", max: 40 }));
    orgs.fields.add(new BoolField({ name: "news_enabled" }));
    app.save(orgs);

    app.save(
      new Collection({
        type: "base",
        name: "contacts_org_news",
        listRule: OWNER,
        viewRule: OWNER,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: "org_entity", type: "relation", required: true, collectionId: entities.id, maxSelect: 1, cascadeDelete: false },
          { name: "title", type: "text", max: 300 },
          { name: "url", type: "text", max: 2048, pattern: "^$|^https://" },
          { name: "source", type: "text", max: 120 },
          { name: "via", type: "select", maxSelect: 1, values: ["rss", "google_news"] },
          { name: "published_at", type: "text", max: 40 },
          { name: "fetched_at", type: "text", max: 40 },
          { name: "body_hash", type: "text", max: 64 },
          { name: "version", type: "number", required: true, onlyInt: true, min: 1 },
          { name: "deleted", type: "bool" },
          { name: "owner", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: false },
          { name: "origin_device", type: "relation", collectionId: devices.id, maxSelect: 1, cascadeDelete: false },
          { name: "created", type: "autodate", onCreate: true, onUpdate: false },
          { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
        ],
        indexes: [
          "CREATE INDEX idx_contacts_org_news_owner_org ON contacts_org_news (owner, org_entity, published_at)",
          "CREATE INDEX idx_contacts_org_news_owner_updated ON contacts_org_news (owner, updated)",
        ],
      }),
    );
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId("contacts_org_news"));
    const orgs = app.findCollectionByNameOrId("contacts_organizations");
    for (const f of ["description", "rss_url", "enriched_at", "enrich_requested_at", "news_enabled"]) orgs.fields.removeByName(f);
    app.save(orgs);
  },
);
