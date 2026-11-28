/// <reference path="../pb_data/types.d.ts" />
// ADR-013 #1 (phase 1, self-tagged): whose commitment an agenda item is, and whether it is a hard
// commitment or a passive FYI item. Both optional; empty reads as `you` / `hard`, so existing items
// and projections need no backfill.
migrate(
  (app) => {
    const c = app.findCollectionByNameOrId("core_agenda");
    c.fields.add(new SelectField({ name: "category", maxSelect: 1, values: ["you", "partner", "kid1", "kid2", "family", "fyi"] }));
    c.fields.add(new SelectField({ name: "commitment", maxSelect: 1, values: ["hard", "fyi"] }));
    app.save(c);
  },
  (app) => {
    const c = app.findCollectionByNameOrId("core_agenda");
    c.fields.removeByName("category");
    c.fields.removeByName("commitment");
    app.save(c);
  },
);
