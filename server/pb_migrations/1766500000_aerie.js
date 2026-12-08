/// <reference path="../pb_data/types.d.ts" />
// The Aerie R1 S3 (SA-2026-014 §8, ADR-023): one fetch pipeline for the Digest and The Aerie.
//
// digest_sources (server-side, owner-only, never synced) gains the polling state and Aerie fields of
// §8.1. Existing rows keep `use: digest`. The shell's Settings → Digest may not set the Aerie fields
// (T-80: no owner-added Aerie feeds in R1), so create and update refuse them.
//
// aerie_items and aerie_feeds are server-derived and synced read-only to the phone mirror: owner-only
// list and view, `null` create/update/delete rules (hooks only, AE-06, T-86). lib/ops.js also refuses
// them (SERVER_DERIVED). aerie_settings is the one collection the phone writes, through /api/sa/ops.
migrate(
  (app) => {
    const OWNER = "@request.auth.id != '' && owner = @request.auth.id";
    const users = app.findCollectionByNameOrId("users");
    const devices = app.findCollectionByNameOrId("core_devices");
    const HHMM = "^$|^([01]\\d|2[0-3]):[0-5]\\d$";
    const SECTIONS = ["town", "alerts", "meetings", "events", "news", "community", "library", "schools", "jobs"];

    // --- digest_sources ------------------------------------------------------------------------
    const ds = app.findCollectionByNameOrId("digest_sources");
    ds.fields.getByName("kind").values = ["feed", "youtube", "page"];
    ds.fields.add(new SelectField({ name: "use", maxSelect: 2, values: ["digest", "aerie"] }));
    ds.fields.add(new SelectField({ name: "section", maxSelect: 1, values: SECTIONS }));
    ds.fields.add(new SelectField({ name: "trust", maxSelect: 1, values: ["official", "press", "aggregator", "community"] }));
    ds.fields.add(new NumberField({ name: "interval_min", onlyInt: true, min: 10, max: 1440 }));
    ds.fields.add(new TextField({ name: "window", max: 5, pattern: "^$|^\\d{2}-\\d{2}$" }));
    ds.fields.add(new TextField({ name: "etag", max: 200 }));
    ds.fields.add(new TextField({ name: "last_modified", max: 64 }));
    ds.fields.add(new TextField({ name: "body_hash", max: 64 }));
    ds.fields.add(new TextField({ name: "next_fetch_at", max: 40 }));
    ds.fields.add(new NumberField({ name: "fail_count", onlyInt: true, min: 0 }));
    ds.fields.add(new SelectField({ name: "origin", maxSelect: 1, values: ["owner", "starter", "aerie_starter"] }));
    const SERVER_ONLY = ["use", "section", "trust", "interval_min", "window", "etag", "last_modified", "body_hash", "next_fetch_at", "fail_count", "origin"];
    const unset = SERVER_ONLY.map((f) => ` && @request.body.${f}:isset = false`).join("");
    // The Aerie's own catalogue rows (origin aerie_starter) are not part of Settings → Digest: the
    // shell neither lists nor edits them; their health reaches the phone through aerie_feeds.
    const VISIBLE = OWNER + " && origin != 'aerie_starter'";
    ds.listRule = VISIBLE;
    ds.viewRule = VISIBLE;
    ds.deleteRule = VISIBLE;
    ds.createRule = "@request.auth.id != '' && @request.body.owner = @request.auth.id" + unset;
    ds.updateRule = VISIBLE + " && (@request.body.owner:isset = false || @request.body.owner = @request.auth.id)" + unset;
    app.save(ds);
    // Existing rows (owner-listed and the five digest starters) stay digest-only.
    app.db().newQuery("UPDATE digest_sources SET \"use\" = '[\"digest\"]' WHERE \"use\" IS NULL OR \"use\" = '' OR \"use\" = '[]'").execute();

    // --- synced collections ----------------------------------------------------------------------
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

    // Server-derived: the archive (§8.2). `title_key` and `alert_pushed_at` are server bookkeeping
    // (cross-feed dedupe; "", "held", "skipped" or the ISO time of the push) and carry no content.
    app.save(
      synced(
        "aerie_items",
        [
          { name: "source", type: "text", required: true, max: 15 },
          { name: "source_name", type: "text", max: 60 },
          { name: "section", type: "select", maxSelect: 1, values: SECTIONS },
          { name: "kind", type: "select", maxSelect: 1, values: ["news", "alert", "meeting", "agenda", "event", "job", "bid", "video"] },
          { name: "title", type: "text", required: true, max: 300 },
          { name: "excerpt", type: "text", max: 280 },
          { name: "link", type: "text", max: 2048, pattern: "^$|^https://" },
          { name: "link_host", type: "text", max: 253 },
          { name: "via", type: "text", max: 60 },
          { name: "published_at", type: "text", max: 40 },
          { name: "fetched_at", type: "text", max: 40 },
          { name: "starts_at", type: "text", max: 40 },
          { name: "ends_at", type: "text", max: 40 },
          { name: "location", type: "text", max: 120 },
          { name: "body", type: "text", max: 60 },
          { name: "alert_level", type: "select", maxSelect: 1, values: ["none", "notice", "urgent"] },
          { name: "dedupe_key", type: "text", required: true, max: 64 },
          { name: "title_key", type: "text", max: 64 },
          { name: "also_in", type: "json", maxSize: 1024 },
          { name: "expires_at", type: "text", max: 40 },
          { name: "alert_pushed_at", type: "text", max: 40 },
        ],
        ["CREATE INDEX idx_aerie_items_owner_source ON aerie_items (owner, source, deleted)"],
      ),
    );

    // Server-derived: source health (§8.3), one row per Aerie source.
    app.save(
      synced(
        "aerie_feeds",
        [
          { name: "source", type: "text", required: true, max: 15 },
          { name: "name", type: "text", required: true, max: 60 },
          { name: "section", type: "select", maxSelect: 1, values: SECTIONS },
          { name: "trust", type: "select", maxSelect: 1, values: ["official", "press", "aggregator", "community"] },
          { name: "status", type: "select", maxSelect: 1, values: ["pending", "working", "no_feed", "failing"] },
          { name: "last_checked", type: "text", max: 40 },
          { name: "last_ok", type: "text", max: 40 },
          { name: "items", type: "number", onlyInt: true, min: 0 },
          { name: "polls", type: "number", onlyInt: true, min: 0 },
          { name: "not_modified", type: "number", onlyInt: true, min: 0 },
          { name: "unchanged", type: "number", onlyInt: true, min: 0 },
          { name: "last_error", type: "text", max: 80 },
        ],
        ["CREATE UNIQUE INDEX idx_aerie_feeds_owner_source ON aerie_feeds (owner, source)"],
      ),
    );

    // Written by the phone through ops (§8.4): the owner's section, source and push choices.
    app.save(
      synced("aerie_settings", [
        { name: "sections", type: "json", maxSize: 2048 },
        { name: "hidden_sources", type: "json", maxSize: 2048 },
        { name: "alert_push", type: "select", maxSelect: 1, values: ["off", "nudge"] },
        { name: "quiet_start", type: "text", max: 5, pattern: HHMM },
        { name: "quiet_end", type: "text", max: 5, pattern: HHMM },
        { name: "followed_bodies", type: "json", maxSize: 4096 },
        { name: "town", type: "text", max: 80 },
      ]),
    );
  },
  (app) => {
    for (const n of ["aerie_settings", "aerie_feeds", "aerie_items"]) app.delete(app.findCollectionByNameOrId(n));
    const ds = app.findCollectionByNameOrId("digest_sources");
    for (const f of ["use", "section", "trust", "interval_min", "window", "etag", "last_modified", "body_hash", "next_fetch_at", "fail_count", "origin"]) ds.fields.removeByName(f);
    ds.fields.getByName("kind").values = ["feed", "youtube"];
    const OWNER = "@request.auth.id != '' && owner = @request.auth.id";
    ds.listRule = OWNER;
    ds.viewRule = OWNER;
    ds.deleteRule = OWNER;
    ds.createRule = "@request.auth.id != '' && @request.body.owner = @request.auth.id";
    ds.updateRule = OWNER + " && (@request.body.owner:isset = false || @request.body.owner = @request.auth.id)";
    app.save(ds);
  },
);
