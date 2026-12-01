/// <reference path="../pb_data/types.d.ts" />
// Refresh R2 S3, ADR-014: the owner's news sources (Settings → Digest) and a web link on glances.
// digest_sources is owner-only and server-side state (not synced to the phone mirror): the shell
// edits it through the API; the mini PC's digest cron resolves feeds and records status.
// core_glances.link: an https link a glance may carry (news headlines). Today opens it through the
// launcher allowlist (T-44); deep_link stays superapp:// only.
migrate(
  (app) => {
    const OWNER = "@request.auth.id != '' && owner = @request.auth.id";
    const users = app.findCollectionByNameOrId("users");
    app.save(
      new Collection({
        type: "base",
        name: "digest_sources",
        listRule: OWNER,
        viewRule: OWNER,
        createRule: "@request.auth.id != '' && @request.body.owner = @request.auth.id",
        updateRule: OWNER + " && (@request.body.owner:isset = false || @request.body.owner = @request.auth.id)",
        deleteRule: OWNER,
        fields: [
          { name: "owner", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
          { name: "name", type: "text", required: true, max: 100 },
          { name: "kind", type: "select", required: true, maxSelect: 1, values: ["feed", "youtube"] },
          { name: "input", type: "text", required: true, max: 500 },
          { name: "feed_url", type: "text", max: 1024, pattern: "^$|^https://" },
          { name: "status", type: "select", maxSelect: 1, values: ["pending", "working", "no_feed", "failing"] },
          { name: "last_error", type: "text", max: 200 },
          { name: "last_checked", type: "text", max: 40 },
          { name: "items", type: "number", onlyInt: true, min: 0 },
          { name: "sort", type: "number", onlyInt: true, min: 0 },
          { name: "created", type: "autodate", onCreate: true, onUpdate: false },
          { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
        ],
        indexes: ["CREATE INDEX idx_digest_sources_owner ON digest_sources (owner)"],
      }),
    );
    const g = app.findCollectionByNameOrId("core_glances");
    g.fields.add(new TextField({ name: "link", max: 1024, pattern: "^$|^https://" }));
    app.save(g);
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId("digest_sources"));
    const g = app.findCollectionByNameOrId("core_glances");
    g.fields.removeByName("link");
    app.save(g);
  },
);
