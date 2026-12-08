/// <reference path="../pb_data/types.d.ts" />
// The Aerie R1 S3 (SA-2026-014 §7, ADR-023): the shared feed pipeline on the mini PC. Every 5 minutes
// the sources that are due are fetched (conditional GET, per-source interval and window, backoff),
// parsed safely, deduped and written to aerie_items and aerie_feeds; a new Town Alert Center item is
// pushed on `nudges` and shows as the `aerie/alert` Today glance. Today's Digest reads the same
// archive (lib/digest-core.js). Logic: lib/feed-core.js (pure) and lib/aerie-adapter.js (PocketBase).
// Handlers cannot see top-level functions here, so everything lives in the libraries.

// The owner's first save of The Aerie's settings adds the Milford catalogue and polls once right away,
// so the first open already has stories (the cron keeps them fresh). Both steps are non-fatal.
onRecordAfterCreateSuccess((e) => {
  e.next();
  const owner = e.record.getString("owner");
  const lib = require(`${__hooks}/lib/aerie-adapter.js`);
  try {
    lib.seedStarters(e.app, owner);
  } catch (err) {
    console.log(JSON.stringify({ level: "error", msg: "aerie.seed_failed", error: String(err).slice(0, 200) }));
  }
  try {
    lib.runOwner(e.app, (x) => $security.md5(x), owner, Date.now(), {});
  } catch (err) {
    console.log(JSON.stringify({ level: "error", msg: "aerie.first_poll_failed", error: String(err).slice(0, 200) }));
  }
}, "aerie_settings");

cronAdd("aerie_fetch", "*/5 * * * *", () => {
  if ($app.store().get("aerie.running")) return; // a slow cycle (10 s timeout per source) never overlaps the next
  $app.store().set("aerie.running", true);
  try {
    const lib = require(`${__hooks}/lib/aerie-adapter.js`);
    for (const owner of lib.owners($app)) {
      try {
        lib.seedStarters($app, owner);
        const r = lib.runOwner($app, (x) => $security.md5(x), owner, Date.now(), {});
        console.log(JSON.stringify({ level: "info", msg: "aerie.cycle", polled: r.polled, ok: r.ok, failed: r.failed, created: r.created, updated: r.updated, not_modified: r.not_modified, unchanged: r.unchanged, pushed: r.pushed }));
      } catch (err) {
        console.log(JSON.stringify({ level: "error", msg: "aerie.cycle_failed", error: String(err).slice(0, 200) }));
      }
    }
  } finally {
    $app.store().set("aerie.running", false);
  }
});

// Daily: items past retention are soft-deleted, tombstones older than 14 days are purged (§7.7, ADR-005).
cronAdd("aerie_purge", "41 3 * * *", () => {
  const lib = require(`${__hooks}/lib/aerie-adapter.js`);
  for (const owner of lib.owners($app)) {
    try {
      const r = lib.purgeOwner($app, owner, Date.now());
      console.log(JSON.stringify({ level: "info", msg: "aerie.purged", expired: r.expired, purged: r.purged }));
    } catch (err) {
      console.log(JSON.stringify({ level: "error", msg: "aerie.purge_failed", error: String(err).slice(0, 200) }));
    }
  }
});

// Superuser only: seed and poll every Aerie owner now ({ force: true } ignores the schedule). For setup and ops.
routerAdd(
  "POST",
  "/api/sa/aerie/refresh",
  (e) => {
    const lib = require(`${__hooks}/lib/aerie-adapter.js`);
    const force = !!(e.requestInfo().body || {}).force;
    const out = [];
    for (const owner of lib.owners(e.app)) {
      lib.seedStarters(e.app, owner);
      out.push(lib.runOwner(e.app, (x) => $security.md5(x), owner, Date.now(), { force }));
    }
    return e.json(200, { owners: out.length, polled: out.reduce((n, r) => n + r.polled, 0) });
  },
  $apis.requireSuperuserAuth(),
);

// Superuser only: run retention and the tombstone purge as of `nowMs` (tests and ops), for every owner with items.
routerAdd(
  "POST",
  "/api/sa/aerie/purge",
  (e) => {
    const lib = require(`${__hooks}/lib/aerie-adapter.js`);
    const nowMs = Number((e.requestInfo().body || {}).nowMs) || Date.now();
    const owners = {};
    for (const r of e.app.findRecordsByFilter("aerie_items", "id != ''", "", 6000, 0)) owners[r.getString("owner")] = true;
    let expired = 0;
    let purged = 0;
    for (const owner of Object.keys(owners)) {
      const r = lib.purgeOwner(e.app, owner, nowMs);
      expired += r.expired;
      purged += r.purged;
    }
    return e.json(200, { expired, purged });
  },
  $apis.requireSuperuserAuth(),
);
