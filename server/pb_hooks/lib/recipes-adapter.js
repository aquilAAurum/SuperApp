// The thin PocketBase side of Recipe Book (ADR-024): projects recipes_recipes into the read-only
// core_recipes and purges old core_events. Rules live in recipes-import-core.js (pure, unit-tested).
// Logs carry counts only, never titles, notes or dietary data (D18).

function core() {
  return require(`${__hooks}/lib/recipes-import-core.js`);
}

/** Rewrites the core_recipes row for one recipe (create, update or tombstone). Server-written, so clients never can (T-102). */
function syncCoreRecipe(app, id) {
  let rec;
  try {
    rec = app.findRecordById("recipes_recipes", id);
  } catch (_) {
    return;
  }
  const plain = JSON.parse(JSON.stringify(rec.publicExport()));
  plain.id = id;
  plain.deleted = rec.getBool("deleted");
  const want = core().projectRecipe(plain);

  let row;
  try {
    row = app.findFirstRecordByFilter("core_recipes", "owner = {:o} && recipe_id = {:r}", { o: rec.getString("owner"), r: id });
  } catch (_) {
    row = null;
  }
  if (!row && want.deleted) return;
  const current = row ? JSON.parse(JSON.stringify(row.publicExport())) : null;
  if (current) {
    const have = core().projectRecipe(Object.assign({}, current, { id: current.recipe_id }));
    if (core().sameProjection(have, want)) return;
  }
  if (!row) {
    row = new Record(app.findCollectionByNameOrId("core_recipes"));
    row.set("owner", rec.getString("owner"));
    row.set("recipe_id", id);
    row.set("version", 1);
  }
  const FIELDS = ["title", "yield_servings", "ingredients", "nutrition", "fodmap", "allergen_ids", "flare_safe", "tags", "favorite", "source_url", "deleted"];
  for (const f of FIELDS) row.set(f, want[f]);
  app.save(row);
}

/** Hard-deletes events older than 30 days (they are not user-restorable, ADR-024 #11). */
function purgeEvents(app, nowMs) {
  const rows = app.findRecordsByFilter("core_events", "created < {:c}", "", 500, 0, { c: core().purgeCutoff(nowMs) });
  for (const r of rows) app.delete(r);
  return rows.length;
}

module.exports = { syncCoreRecipe, purgeEvents };
