// The Aerie's PocketBase adapter (SA-2026-014 §7, ADR-023): loads sources and stored items, runs
// feed-core's pure rules and writes the results. JSVM only (needs `Record`, `$http`, `$security`).
// Logs carry source ids and counts, never titles, links or bodies (HB-DATA-03, T-83).

var feed = require(__hooks + "/lib/feed-core.js");
var agenda = require(__hooks + "/lib/agenda-core.js");

var DAY = 24 * 3600 * 1000;
var SOURCE_FIELDS = ["name", "kind", "input", "feed_url", "etag", "last_modified", "body_hash", "next_fetch_at", "window", "section", "trust", "origin", "status"];

function log(msg, extra) {
  var o = { level: "info", msg: msg };
  for (var k in extra || {}) o[k] = extra[k];
  console.log(JSON.stringify(o));
}

function nowIso(ms) {
  return new Date(ms).toISOString();
}

/** A source record as the plain object feed-core takes. */
function plainSource(r) {
  var o = { id: r.id, interval_min: r.getInt("interval_min"), fail_count: r.getInt("fail_count"), use: Array.prototype.slice.call(r.getStringSlice("use")) };
  for (var i = 0; i < SOURCE_FIELDS.length; i++) o[SOURCE_FIELDS[i]] = r.getString(SOURCE_FIELDS[i]);
  return o;
}

function jsonField(r, name, fallback) {
  try {
    var t = r.getString(name);
    return t ? JSON.parse(t) : fallback;
  } catch (_) {
    return fallback;
  }
}

var ITEM_STRINGS = ["source", "source_name", "section", "kind", "title", "excerpt", "link", "link_host", "via", "published_at", "fetched_at", "starts_at", "ends_at", "location", "body", "alert_level", "dedupe_key", "title_key", "expires_at", "alert_pushed_at"];

function plainItem(r) {
  var o = { id: r.id, deleted: r.getBool("deleted"), updated: r.getString("updated"), also_in: jsonField(r, "also_in", []) };
  for (var i = 0; i < ITEM_STRINGS.length; i++) o[ITEM_STRINGS[i]] = r.getString(ITEM_STRINGS[i]);
  return o;
}

function loadItems(app, owner) {
  var rows = app.findRecordsByFilter("aerie_items", "owner = {:o}", "", 6000, 0, { o: owner });
  var out = [];
  for (var i = 0; i < rows.length; i++) out.push(plainItem(rows[i]));
  return out;
}

/**
 * Owners who use The Aerie: every active user (so starters are seeded and history fetched before settings
 * are ever saved, CA-16), plus anyone who saved its settings or holds digest sources.
 */
function owners(app) {
  var o = {};
  var users = app.findRecordsByFilter("users", "id != ''", "", 2000, 0);
  for (var u = 0; u < users.length; u++) o[users[u].id] = true;
  var rows = app.findRecordsByFilter("aerie_settings", "deleted = false", "", 2000, 0);
  for (var i = 0; i < rows.length; i++) o[rows[i].getString("owner")] = true;
  var src = app.findRecordsByFilter("digest_sources", "id != ''", "", 2000, 0);
  for (var j = 0; j < src.length; j++) o[src[j].getString("owner")] = true;
  return Object.keys(o);
}

function ownerSources(app, owner) {
  return app.findRecordsByFilter("digest_sources", "owner = {:o}", "sort,created", 200, 0, { o: owner });
}

function settingsOf(app, owner) {
  var rows = app.findRecordsByFilter("aerie_settings", "owner = {:o} && deleted = false", "-updated", 1, 0, { o: owner });
  if (!rows.length) return { push: "nudge", quietStart: "22:00", quietEnd: "07:00" };
  var r = rows[0];
  return { push: r.getString("alert_push") || "nudge", quietStart: r.getString("quiet_start") || "22:00", quietEnd: r.getString("quiet_end") || "07:00" };
}

/**
 * First run for an owner: add the R1 Milford catalogue to digest_sources. A catalogue address the owner
 * already lists is marked for The Aerie instead of duplicated. Does nothing once any source uses The Aerie.
 * Returns { added, marked }.
 */
function seedStarters(app, owner) {
  var recs = ownerSources(app, owner);
  for (var i = 0; i < recs.length; i++) if (feed.usesAerie(recs[i].getStringSlice("use"))) return { added: 0, marked: 0 };
  var existing = recs.map(function (r) {
    return { id: r.id, input: r.getString("input"), use: Array.prototype.slice.call(r.getStringSlice("use")), origin: r.getString("origin") };
  });
  var plan = feed.planStarters(existing);
  var byId = {};
  recs.forEach(function (r) {
    byId[r.id] = r;
  });
  plan.mark.forEach(function (m) {
    var r = byId[m.id];
    var use = Array.prototype.slice.call(r.getStringSlice("use"));
    if (use.indexOf("digest") < 0) use.push("digest"); // an owner row with no `use` predates The Aerie: it stays in the digest
    use.push("aerie");
    r.set("use", use);
    r.set("section", m.starter.section);
    r.set("trust", m.starter.trust);
    r.set("interval_min", m.starter.interval_min);
    r.set("window", m.starter.window);
    app.save(r);
  });
  var c = app.findCollectionByNameOrId("digest_sources");
  plan.add.forEach(function (s, i) {
    var r = new Record(c);
    r.set("owner", owner);
    r.set("name", s.name);
    r.set("kind", s.kind);
    r.set("input", s.input);
    r.set("status", "pending");
    r.set("sort", 100 + i);
    r.set("use", ["aerie"]);
    r.set("section", s.section);
    r.set("trust", s.trust);
    r.set("interval_min", s.interval_min);
    r.set("window", s.window);
    r.set("origin", "aerie_starter");
    app.save(r);
  });
  return { added: plan.add.length, marked: plan.mark.length };
}

function feedRow(app, hash, owner, srcRec) {
  var id = agenda.projectedId(hash, owner, "aerie:feed:" + srcRec.id);
  var rec;
  try {
    rec = app.findRecordById("aerie_feeds", id);
  } catch (_) {
    rec = new Record(app.findCollectionByNameOrId("aerie_feeds"));
    rec.set("id", id);
    rec.set("owner", owner);
    rec.set("source", srcRec.id);
    rec.set("polls", 0);
    rec.set("not_modified", 0);
    rec.set("unchanged", 0);
  }
  return rec;
}

function sectionOfFeed(section) {
  return section || "news";
}

/** Writes one source's poll result to digest_sources and its aerie_feeds health row. */
function recordPoll(app, hash, owner, rec, src, res, sched, nowMs, itemCount) {
  var status = res.outcome === "no_feed" ? "no_feed" : res.outcome === "error" ? (sched.failing ? "failing" : src.status === "working" ? "working" : "pending") : "working";
  if (res.outcome === "error" && sched.failing) status = "failing";
  var ok = res.outcome === "ok" || res.outcome === "unchanged" || res.outcome === "not_modified";
  rec.set("status", status);
  rec.set("last_error", ok ? "" : String(res.error || "").slice(0, 80));
  rec.set("last_checked", nowIso(nowMs));
  rec.set("next_fetch_at", sched.next_fetch_at);
  rec.set("fail_count", sched.fail_count);
  if (res.feedUrl && res.feedUrl !== src.feed_url) rec.set("feed_url", res.feedUrl);
  if (res.outcome === "ok" || res.outcome === "unchanged") {
    rec.set("etag", res.etag || "");
    rec.set("last_modified", res.lastModified || "");
    rec.set("body_hash", res.bodyHash || "");
  }
  if (itemCount !== null) rec.set("items", itemCount);
  app.save(rec);

  var f = feedRow(app, hash, owner, rec);
  f.set("name", String(src.name).slice(0, 60));
  f.set("section", sectionOfFeed(src.section));
  f.set("trust", src.trust || "press");
  f.set("status", status);
  f.set("last_checked", nowIso(nowMs));
  if (ok) f.set("last_ok", nowIso(nowMs));
  if (itemCount !== null) f.set("items", itemCount);
  f.set("polls", f.getInt("polls") + 1);
  if (res.outcome === "not_modified") f.set("not_modified", f.getInt("not_modified") + 1);
  if (res.outcome === "unchanged") f.set("unchanged", f.getInt("unchanged") + 1);
  f.set("last_error", ok ? "" : String(res.error || "").slice(0, 80));
  f.set("deleted", false);
  app.save(f);
}

function setItem(rec, it) {
  for (var i = 0; i < ITEM_STRINGS.length; i++) rec.set(ITEM_STRINGS[i], it[ITEM_STRINGS[i]] === undefined || it[ITEM_STRINGS[i]] === null ? "" : it[ITEM_STRINGS[i]]);
  rec.set("also_in", it.also_in || []);
}

function applyReconcile(app, owner, plan) {
  var col = app.findCollectionByNameOrId("aerie_items");
  plan.creates.forEach(function (it) {
    var rec = new Record(col);
    rec.set("id", it.id);
    rec.set("owner", owner);
    rec.set("deleted", false);
    setItem(rec, it);
    app.save(rec);
  });
  plan.updates.forEach(function (u) {
    var rec = app.findRecordById("aerie_items", u.id);
    for (var k in u.patch) rec.set(k, u.patch[k]);
    app.save(rec);
  });
  plan.softDeletes.forEach(function (id) {
    softDelete(app, id);
  });
}

function softDelete(app, id) {
  try {
    var rec = app.findRecordById("aerie_items", id);
    if (!rec.getBool("deleted")) {
      rec.set("deleted", true);
      app.save(rec);
    }
  } catch (_) {
    // already purged
  }
}

/** Retention and caps (§7.7): soft-delete what has expired or is over the caps. Returns the count. */
function applyRetention(app, owner, nowMs) {
  var items = loadItems(app, owner);
  var ids = feed.retention(
    items.filter(function (i) {
      return !i.deleted;
    }),
    nowMs,
  );
  ids.forEach(function (id) {
    softDelete(app, id);
  });
  return ids.length;
}

/** Hard-deletes tombstones older than 14 days (the phone has forgotten them by then, ADR-005). Returns the count. */
function purgeTombstones(app, owner, nowMs) {
  var ids = feed.purgeable(loadItems(app, owner), nowMs);
  ids.forEach(function (id) {
    try {
      app.delete(app.findRecordById("aerie_items", id));
    } catch (_) {
      // already gone
    }
  });
  return ids.length;
}

function localDay(ms) {
  var d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** The Town Alert Center push and the `aerie/alert` Today glance (AE-09, AE-18). */
function alertStep(app, hash, owner, srcMap, nowMs) {
  var items = loadItems(app, owner);
  var live = items.filter(function (i) {
    return !i.deleted && i.kind === "alert";
  });
  var cands = live.filter(function (i) {
    return srcMap[i.source] && feed.mayPush(srcMap[i.source]);
  });
  var start = localDay(nowMs);
  var stamps = {};
  cands.forEach(function (c) {
    if (c.alert_pushed_at && /^\d{4}-/.test(c.alert_pushed_at) && Date.parse(c.alert_pushed_at) >= start) stamps[c.alert_pushed_at] = true;
  });
  var s = settingsOf(app, owner);
  var plan = feed.planAlertPush(cands, { now: nowMs, push: s.push, quietStart: s.quietStart, quietEnd: s.quietEnd, pushesToday: Object.keys(stamps).length });
  var setMark = function (id, v) {
    var rec = app.findRecordById("aerie_items", id);
    rec.set("alert_pushed_at", v);
    app.save(rec);
  };
  Object.keys(plan.mark).forEach(function (id) {
    setMark(id, plan.mark[id]);
  });
  var pushed = 0;
  if (plan.send) {
    var r = require(__hooks + "/lib/notify-core.js").pushToOwner(app, owner, plan.send.message);
    if (!r.limited && r.sent > 0) {
      var stamp = nowIso(nowMs);
      plan.send.ids.forEach(function (id) {
        setMark(id, stamp);
      });
      pushed = 1;
    } else {
      plan.send.ids.forEach(function (id) {
        setMark(id, "held"); // retried on the next run (nudge budget, ntfy down)
      });
    }
  }
  var d = new Date(nowMs);
  var date = agenda.ymd(d);
  var yesterday = agenda.ymd(new Date(nowMs - DAY));
  var glance = feed.alertGlance(live, nowMs, date);
  agenda.upsertGlance(app, hash, owner, "aerie:alert:" + date, glance);
  agenda.upsertGlance(app, hash, owner, "aerie:alert:" + yesterday, null);
  return { pushed: pushed, held: Object.keys(plan.mark).filter(function (k) { return plan.mark[k] === "held"; }).length, glance: glance ? 1 : 0 };
}

var IO = {
  send: function (req) {
    return $http.send(req);
  },
  toText: function (b) {
    return toString(b);
  },
  sha256: function (t) {
    return $security.sha256(t);
  },
};

/**
 * One cycle for one owner: poll every due source (each in its own try, so one failing source never
 * blocks the others), merge changed bodies into aerie_items, apply caps, then the alert push and
 * glance. opts.force polls every source regardless of schedule. Returns counts only.
 */
function runOwner(app, hash, owner, nowMs, opts) {
  var force = !!(opts && opts.force);
  var recs = ownerSources(app, owner).filter(function (r) {
    return feed.usesAerie(r.getStringSlice("use")) && r.getString("kind") !== "page";
  });
  var srcMap = {};
  var sourcesTrust = {};
  recs.forEach(function (r) {
    var p = plainSource(r);
    srcMap[r.id] = p;
    sourcesTrust[r.id] = { trust: p.trust || "press", name: p.name };
  });
  var out = { polled: 0, ok: 0, failed: 0, created: 0, updated: 0, not_modified: 0, unchanged: 0 };
  var idOf = function (key) {
    return agenda.projectedId(hash, owner, "aerie:item:" + key);
  };
  recs.forEach(function (rec) {
    var src = srcMap[rec.id];
    if (!force && !feed.isDue(src, nowMs)) return;
    var started = Date.now();
    out.polled++;
    var res = feed.pollSource(src, IO, nowMs);
    var itemCount = null;
    var changed = { created: 0, updated: 0 };
    try {
      if (res.outcome === "ok") {
        var incoming = [];
        for (var i = 0; i < res.items.length; i++) {
          var it = feed.normalizeItem(res.items[i], src, nowMs, IO.sha256);
          if (it) incoming.push(it);
        }
        itemCount = incoming.length;
        var plan = feed.reconcile(loadItems(app, owner), incoming, { now: nowMs, sources: sourcesTrust, idOf: idOf });
        applyReconcile(app, owner, plan);
        changed = { created: plan.creates.length, updated: plan.updates.length };
        out.created += changed.created;
        out.updated += changed.updated;
      }
    } catch (err) {
      res = { outcome: "error", error: feed.errorClass(err), feedUrl: res.feedUrl };
    }
    var sched = feed.schedule(src, { ok: res.outcome !== "error" && res.outcome !== "no_feed", retryAfterMs: res.retryAfterMs, maxAgeMs: res.maxAgeMs }, nowMs);
    if (res.outcome === "no_feed") sched = feed.schedule({ interval_min: 7 * 24 * 60, fail_count: 0 }, { ok: true }, nowMs); // re-checked daily (the cap)
    recordPoll(app, hash, owner, rec, src, res, sched, nowMs, itemCount);
    if (res.outcome === "error" || res.outcome === "no_feed") out.failed++;
    else out.ok++;
    if (res.outcome === "not_modified") out.not_modified++;
    if (res.outcome === "unchanged") out.unchanged++;
    log("aerie.polled", { source: rec.id, outcome: res.outcome, error: res.outcome === "error" ? res.error : undefined, created: changed.created, updated: changed.updated, ms: Date.now() - started });
  });
  if (out.created || out.updated) out.capped = applyRetention(app, owner, nowMs);
  var alerts = alertStep(app, hash, owner, srcMap, nowMs);
  out.pushed = alerts.pushed;
  out.glance = alerts.glance;
  return out;
}

/** Daily housekeeping for one owner: retention, then the 14-day tombstone purge. */
function purgeOwner(app, owner, nowMs) {
  return { expired: applyRetention(app, owner, nowMs), purged: purgeTombstones(app, owner, nowMs) };
}

module.exports = { owners: owners, seedStarters: seedStarters, runOwner: runOwner, purgeOwner: purgeOwner, applyRetention: applyRetention, purgeTombstones: purgeTombstones };
