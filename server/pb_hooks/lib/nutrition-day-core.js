// core_nutrition_day projection (SA-2026-012 §3.5, ST-12, T-105, T-106b). Pure logic plus a thin
// PocketBase adapter. EatWell owns food logging; Stride reads only numeric daily totals. The projection
// never carries meal names, notes or symptom text: only the numbers below.
//
// Runs in PocketBase's JSVM (goja) via require() and in Node for unit tests: plain CommonJS. The adapter
// reads fields with rec.getString/getFloat/getBool and never publicExport()/JSON.stringify(record): in the
// JSVM json fields export as raw bytes (types.JSONRaw -> array of numbers). No json field is read here.

var DATE = /^\d{4}-\d{2}-\d{2}$/;
var DEFAULT_BUDGET = 2000;
var KCAL_PER_KG = 7700;
var ACTIVITY_FACTOR = { sedentary: 1.2, light: 1.375, moderate: 1.55, very: 1.725, extra: 1.9 };
var FIELDS = ["date", "intake_kcal", "budget_kcal", "protein_g", "carbs_g", "logged_meals", "weight_kg", "goal_weight_kg"];

function num(v) {
  var n = Number(v);
  return isFinite(n) ? n : 0;
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function isDate(s) {
  return typeof s === "string" && DATE.test(s);
}

/** Mifflin-St Jeor, as EatWell's model.ts (sex: male | female | other). */
function bmr(kg, cm, age, sex) {
  var s = sex === "male" ? 5 : sex === "female" ? -161 : -78;
  return 10 * kg + 6.25 * cm - 5 * age + s;
}

/**
 * Daily calorie budget before exercise, mirroring EatWell's budgetFor: an explicit override wins,
 * otherwise maintenance + the weekly goal adjustment (never below the safety floor), otherwise 2000.
 */
function budgetKcal(settings, kg, year) {
  var s = settings || {};
  if (num(s.budget_override) > 0) return Math.round(num(s.budget_override));
  if (kg && num(s.height_cm) > 0 && num(s.birth_year) > 0) {
    var factor = ACTIVITY_FACTOR[s.activity] || ACTIVITY_FACTOR.light;
    var rate = s.rate_kg_week === undefined || s.rate_kg_week === null || s.rate_kg_week === "" ? -0.5 : num(s.rate_kg_week);
    var maintenance = bmr(kg, num(s.height_cm), Math.max(13, year - num(s.birth_year)), s.sex) * factor;
    var floor = s.sex === "male" ? 1500 : 1200;
    return Math.max(floor, Math.round(maintenance + (rate * KCAL_PER_KG) / 7));
  }
  return DEFAULT_BUDGET;
}

/** Most recent weight on or before `date` (kg), from non-deleted rows: [{ date, kg, deleted }]. */
function weightOn(weights, date) {
  var best = null;
  for (var i = 0; i < weights.length; i++) {
    var w = weights[i];
    if (!w || w.deleted || !isDate(w.date) || w.date > date || !(num(w.kg) > 0)) continue;
    if (!best || w.date > best.date) best = w;
  }
  return best ? num(best.kg) : null;
}

/**
 * One owner-day projection. entries: [{ kcal, protein_g, carbs_g, meal, deleted }]; weights as above;
 * settings: { goal_kg, budget_override, ... } | null. Returns null when there is nothing to show for the
 * day (no live entries and no weight on that day): the projection is then removed.
 * Output carries numbers only.
 */
function projectDay(date, entries, weights, settings, year) {
  if (!isDate(date)) return null;
  var live = (entries || []).filter(function (e) {
    return e && !e.deleted;
  });
  var kcal = 0;
  var protein = 0;
  var carbs = 0;
  var meals = {};
  live.forEach(function (e) {
    kcal += num(e.kcal);
    protein += num(e.protein_g);
    carbs += num(e.carbs_g);
    if (typeof e.meal === "string" && e.meal !== "") meals[e.meal] = true;
  });
  var kg = weightOn(weights || [], date);
  var sameDay = (weights || []).some(function (w) {
    return w && !w.deleted && w.date === date && num(w.kg) > 0;
  });
  if (!live.length && !sameDay) return null;
  var goal = settings && num(settings.goal_kg) > 0 ? num(settings.goal_kg) : null;
  return {
    date: date,
    intake_kcal: Math.round(kcal),
    budget_kcal: budgetKcal(settings, kg, year),
    protein_g: round1(protein),
    carbs_g: round1(carbs),
    logged_meals: Object.keys(meals).length,
    weight_kg: kg,
    goal_weight_kg: goal,
  };
}

/** Deterministic 15-char id (a-z0-9) from owner and key, so repeated projections update one record. */
function projectedId(hash, owner, key) {
  return String(hash(owner + "|" + key)).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 15);
}

function differs(rec, want) {
  for (var i = 0; i < FIELDS.length; i++) {
    var f = FIELDS[i];
    var a = rec.get(f);
    var b = want[f];
    if (a === null || a === undefined) a = "";
    if (b === null || b === undefined) b = "";
    if (String(a) !== String(b)) return true;
  }
  return false;
}

// ---- PocketBase adapter (JSVM only) ----------------------------------------------------------

function guarded(name, fn) {
  try {
    fn();
  } catch (err) {
    // Counts and ids only (T-105): never health values.
    console.log(JSON.stringify({ level: "error", msg: "nutrition_day.projection_failed", projection: name, error: String(err).slice(0, 200) }));
  }
}

function upsert(app, id, owner, want) {
  var rec;
  try {
    rec = app.findRecordById("core_nutrition_day", id);
  } catch (_) {
    rec = null;
  }
  if (!want) {
    if (rec && !rec.getBool("deleted")) {
      rec.set("deleted", true);
      rec.set("version", rec.getInt("version") + 1);
      app.save(rec);
    }
    return;
  }
  if (rec && !rec.getBool("deleted") && !differs(rec, want)) return;
  if (!rec) {
    rec = new Record(app.findCollectionByNameOrId("core_nutrition_day"));
    rec.set("id", id);
    rec.set("owner", owner);
    rec.set("version", 1);
  } else {
    rec.set("version", rec.getInt("version") + 1);
  }
  for (var i = 0; i < FIELDS.length; i++) rec.set(FIELDS[i], want[FIELDS[i]] === undefined ? null : want[FIELDS[i]]);
  rec.set("deleted", false);
  app.save(rec);
}

/** Re-projects one owner-day from the EatWell source collections. */
function syncDay(app, hash, owner, date) {
  if (!isDate(date)) return;
  var q = "owner = {:o} && date = {:d} && deleted = false";
  var p = { o: owner, d: date };
  var entries = app.findRecordsByFilter("eatwell_entries", q, "", 2000, 0, p).map(function (r) {
    return { kcal: r.getFloat("kcal"), protein_g: r.getFloat("protein_g"), carbs_g: r.getFloat("carbs_g"), meal: r.getString("meal"), deleted: false };
  });
  // Weight on or before the day: the latest few rows are enough (sorted newest first).
  var weights = app.findRecordsByFilter("eatwell_weights", "owner = {:o} && date <= {:d} && deleted = false", "-date", 1, 0, p).map(function (r) {
    return { date: r.getString("date"), kg: r.getFloat("kg"), deleted: false };
  });
  var settings = null;
  var s = app.findRecordsByFilter("eatwell_settings", "owner = {:o} && deleted = false", "-updated", 1, 0, { o: owner });
  if (s.length) {
    settings = {
      goal_kg: s[0].getFloat("goal_kg"),
      budget_override: s[0].getFloat("budget_override"),
      height_cm: s[0].getFloat("height_cm"),
      birth_year: s[0].getFloat("birth_year"),
      sex: s[0].getString("sex"),
      activity: s[0].getString("activity"),
      rate_kg_week: s[0].getString("rate_kg_week") === "" ? null : s[0].getFloat("rate_kg_week"),
    };
  }
  var want = projectDay(date, entries, weights, settings, Number(date.slice(0, 4)));
  upsert(app, projectedId(hash, owner, "nutrition:" + date), owner, want);
}

/** Settings change (goal weight, budget): refresh the last 14 days that have a projection or entries. */
function syncRecent(app, hash, owner, today) {
  var d0 = new Date(today.getTime());
  for (var i = 0; i < 14; i++) {
    var d = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() - i);
    var ymd = d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
    guarded("syncDay", function () {
      syncDay(app, hash, owner, ymd);
    });
  }
}

module.exports = {
  projectDay: projectDay,
  weightOn: weightOn,
  budgetKcal: budgetKcal,
  projectedId: projectedId,
  syncDay: syncDay,
  syncRecent: syncRecent,
  guarded: guarded,
  FIELDS: FIELDS,
};
