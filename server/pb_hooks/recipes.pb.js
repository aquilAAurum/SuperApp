/// <reference path="../pb_data/types.d.ts" />
// Recipe Book platform enablers (SA-2026-016, ADR-024). JSVM handlers run in isolated VMs, so every
// function lives in lib/ and is required per call.
//
// - recipes_recipes changes are projected into the read-only core_recipes (RB-8, T-102).
// - core_events (the durable M5 bus) are checked on write (topic under the source app, payload cap, T-101),
//   stamped with their 30-day expiry and purged daily (ADR-024 #11).
// - POST /api/sa/recipes/import fetches a recipe page or YouTube video and returns a DRAFT (RB-1, RB-2,
//   T-98, T-99, T-102). It never writes to the database.

onRecordAfterCreateSuccess((e) => {
  e.next();
  require(`${__hooks}/lib/recipes-adapter.js`).syncCoreRecipe(e.app, e.record.id);
}, "recipes_recipes");

onRecordAfterUpdateSuccess((e) => {
  e.next();
  require(`${__hooks}/lib/recipes-adapter.js`).syncCoreRecipe(e.app, e.record.id);
}, "recipes_recipes");

onRecordCreate((e) => {
  const lib = require(`${__hooks}/lib/recipes-import-core.js`);
  const why = lib.eventError({ source_app: e.record.getString("source_app"), topic: e.record.getString("topic"), payload_json: JSON.parse(e.record.getString("payload_json") || "null") });
  if (why) throw new BadRequestError(why);
  const now = Date.now();
  e.record.set("created_at", new Date(now).toISOString());
  e.record.set("expires_at", lib.eventExpiry(now));
  e.next();
}, "core_events");

cronAdd("core_events_purge", "17 3 * * *", () => {
  try {
    const n = require(`${__hooks}/lib/recipes-adapter.js`).purgeEvents($app, Date.now());
    console.log(JSON.stringify({ level: "info", msg: "core_events.purged", purged: n }));
  } catch (err) {
    console.log(JSON.stringify({ level: "error", msg: "core_events.purge_failed", error: String(err).slice(0, 200) }));
  }
});

routerAdd(
  "POST",
  "/api/sa/recipes/import",
  (e) => {
    const lib = require(`${__hooks}/lib/recipes-import-core.js`);
    const body = e.requestInfo().body || {};
    const r = lib.importUrl(body.url, { send: (req) => $http.send(req), toText: (b) => toString(b) });
    console.log(JSON.stringify({ level: "info", msg: "recipes.import", status: r.status, tier: r.body.draft ? r.body.draft.tier : "", ingredients: r.body.draft ? r.body.draft.ingredients.length : 0, steps: r.body.draft ? r.body.draft.steps.length : 0 }));
    return e.json(r.status, r.body);
  },
  $apis.requireAuth("users"),
);
