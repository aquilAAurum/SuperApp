// core_training_day projection (SA-2026-019, Sprint P3-3 S1, T-114). Pure logic plus a thin PocketBase
// adapter. Stride owns training data; EatWell reads only the numeric daily summary below. The projection
// never carries raw pain notes, region text, activity titles or body-composition images: only numbers and
// two enums (session_kind, recovery_state).
//
// Runs in PocketBase's JSVM (goja) via require() and in Node for unit tests: plain CommonJS. json fields
// (stride_readiness.regions) are decoded with rec.getString() + JSON.parse, never publicExport().

var DATE = /^\d{4}-\d{2}-\d{2}$/;
var FIELDS = [
  "date",
  "active_kcal",
  "run_minutes",
  "run_distance_m",
  "strength_minutes",
  "session_kind",
  "recovery_state",
  "protein_g_per_kg",
  "sleep_q",
  "sleep_min",
  "fatigue",
  "tomorrow_long_run_min",
];
var LONG_RUN_MIN = 60;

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

/** YYYY-MM-DD plus n calendar days (UTC arithmetic, no time zone involved). */
function addDays(date, n) {
  var p = date.split("-");
  var d = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + n));
  return d.getUTCFullYear() + "-" + ("0" + (d.getUTCMonth() + 1)).slice(-2) + "-" + ("0" + d.getUTCDate()).slice(-2);
}

/** 1..5 integer or null. */
function scale5(v) {
  if (v === null || v === undefined || v === "") return null;
  var n = Math.round(Number(v));
  return isFinite(n) && n >= 1 && n <= 5 ? n : null;
}

function minutesOf(a) {
  if (a.duration_s !== undefined && a.duration_s !== null) return num(a.duration_s) / 60;
  return num(a.duration_min);
}

/** True when any region reports pain/severity >= 5 or a sharp flag. Region text is read for nothing else. */
function needsRepair(regions) {
  var list = [];
  if (Array.isArray(regions)) list = regions;
  else if (regions && typeof regions === "object") list = Object.keys(regions).map(function (k) { return regions[k]; });
  for (var i = 0; i < list.length; i++) {
    var r = list[i];
    if (r === null || r === undefined) continue;
    if (typeof r === "number") {
      if (r >= 5) return true;
      continue;
    }
    if (typeof r !== "object") continue;
    if (r.sharp === true) return true;
    if (num(r.pain) >= 5 || num(r.severity) >= 5) return true;
  }
  return false;
}

/**
 * One owner-day summary. activities: live-or-deleted stride_activities as
 * [{ start, sport, category, duration_s, distance_m, kcal, deleted }]; readiness: { sleep_q, fatigue, regions } | null;
 * recovery: { sleep_min } | null; tomorrowActivities: scheduled activities for date + 1 day (same shape).
 */
function summarizeTrainingDay(date, activities, readiness, recovery, tomorrowActivities) {
  if (!isDate(date)) return null;
  var kcal = 0;
  var runMin = 0;
  var runM = 0;
  var strengthMin = 0;
  var cardio = false;
  var strength = false;
  (activities || []).forEach(function (a) {
    if (!a || a.deleted === true || typeof a.start !== "string" || a.start.slice(0, 10) !== date) return;
    var min = minutesOf(a);
    kcal += num(a.kcal);
    if (a.category === "cardio") cardio = true;
    if (a.category === "strength") {
      strength = true;
      strengthMin += min;
    }
    if (a.sport === "run") {
      runMin += min;
      runM += num(a.distance_m);
    }
  });
  var kind = cardio && strength ? "mixed" : cardio ? "cardio" : strength ? "strength" : "rest";
  var sleepQ = readiness ? scale5(readiness.sleep_q) : null;
  var fatigue = readiness ? scale5(readiness.fatigue) : null;
  var state = "normal";
  var protein = 1.6;
  if (readiness && needsRepair(readiness.regions)) {
    state = "repair";
    protein = 2.0;
  } else if (strengthMin >= 20 || runMin >= 60) {
    state = "elevated_protein";
    protein = 1.9;
  } else if ((fatigue !== null && fatigue >= 4) || (sleepQ !== null && sleepQ <= 2)) {
    state = "maintenance";
    protein = 1.7;
  }
  var sleepMin = recovery && recovery.sleep_min !== null && recovery.sleep_min !== undefined && recovery.sleep_min !== "" && num(recovery.sleep_min) > 0 ? Math.round(num(recovery.sleep_min)) : null;
  var tomorrow = 0;
  (tomorrowActivities || []).forEach(function (a) {
    if (!a || a.deleted === true || a.category !== "cardio") return;
    var min = minutesOf(a);
    if (min >= LONG_RUN_MIN && min > tomorrow) tomorrow = min;
  });
  return {
    date: date,
    active_kcal: Math.round(kcal),
    run_minutes: Math.round(runMin),
    run_distance_m: Math.round(runM),
    strength_minutes: Math.round(strengthMin),
    session_kind: kind,
    recovery_state: state,
    protein_g_per_kg: round1(protein),
    sleep_q: sleepQ,
    sleep_min: sleepMin,
    fatigue: fatigue,
    tomorrow_long_run_min: Math.round(tomorrow),
  };
}

/** A day with nothing to show (rest, no check-in, no sleep, no long run tomorrow) is not projected. */
function hasSignal(row) {
  return !!row && (row.session_kind !== "rest" || row.sleep_q !== null || row.fatigue !== null || row.sleep_min !== null || row.tomorrow_long_run_min > 0);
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
    // Counts and ids only (T-114): never health values.
    console.log(JSON.stringify({ level: "error", msg: "training_day.projection_failed", projection: name, error: String(err).slice(0, 200) }));
  }
}

function upsert(app, id, owner, want) {
  var rec;
  try {
    rec = app.findRecordById("core_training_day", id);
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
    rec = new Record(app.findCollectionByNameOrId("core_training_day"));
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

function activitiesOn(app, owner, date) {
  var p = { o: owner, a: date, b: addDays(date, 1) };
  return app.findRecordsByFilter("stride_activities", "owner = {:o} && deleted = false && start >= {:a} && start < {:b}", "", 200, 0, p).map(function (r) {
    return { start: r.getString("start"), sport: r.getString("sport"), category: r.getString("category"), duration_s: r.getFloat("duration_s"), distance_m: r.getFloat("distance_m"), kcal: r.getFloat("kcal"), deleted: false };
  });
}

/** Decodes a json field the JSVM way: getString + JSON.parse (never publicExport). */
function jsonField(rec, name) {
  var raw = rec.getString(name);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

/** Re-projects one owner-day from the Stride source collections. */
function syncDay(app, hash, owner, date) {
  if (!isDate(date)) return;
  var q = "owner = {:o} && date = {:d} && deleted = false";
  var p = { o: owner, d: date };
  var readiness = null;
  var rr = app.findRecordsByFilter("stride_readiness", q, "-updated", 1, 0, p);
  if (rr.length) readiness = { sleep_q: rr[0].getFloat("sleep_q") || null, fatigue: rr[0].getFloat("fatigue") || null, regions: jsonField(rr[0], "regions") };
  var recovery = null;
  var rc = app.findRecordsByFilter("stride_recovery", q, "-updated", 1, 0, p);
  if (rc.length) recovery = { sleep_min: rc[0].getFloat("sleep_min") };
  var row = summarizeTrainingDay(date, activitiesOn(app, owner, date), readiness, recovery, activitiesOn(app, owner, addDays(date, 1)));
  upsert(app, projectedId(hash, owner, "training:" + date), owner, hasSignal(row) ? row : null);
}

/** A Stride write → re-project its day and the day before (that day's tomorrow_long_run_min depends on it). */
function onWrite(app, hash, rec) {
  var isActivity = rec.collection().name === "stride_activities";
  var day = String(isActivity ? rec.getString("start") : rec.getString("date")).slice(0, 10);
  if (!isDate(day)) return;
  var owner = rec.getString("owner");
  guarded("syncDay", function () {
    syncDay(app, hash, owner, day);
  });
  guarded("syncDay", function () {
    syncDay(app, hash, owner, addDays(day, -1));
  });
}

module.exports = {
  onWrite: onWrite,
  summarizeTrainingDay: summarizeTrainingDay,
  hasSignal: hasSignal,
  addDays: addDays,
  projectedId: projectedId,
  syncDay: syncDay,
  guarded: guarded,
  FIELDS: FIELDS,
};
