/// <reference path="../pb_data/types.d.ts" />
// News digest (Refresh R2 S3, ADR-014). Every 30 minutes from 07:00 to 22:00 (mini PC local
// time), each owner's sources are fetched and the two headlines published as `news` glances.
// Owners refresh on demand from Settings → Digest. Logic: lib/digest-core.js.

cronAdd("digest_refresh", "*/30 * * * *", () => {
  const h = new Date().getHours();
  if (h < 7 || h >= 22) return;
  const lib = require(`${__hooks}/lib/digest-core.js`);
  const owners = {};
  for (const s of $app.findRecordsByFilter("digest_sources", "id != ''", "", 2000, 0)) owners[s.getString("owner")] = true;
  for (const o of Object.keys(owners)) {
    try {
      lib.refreshOwner($app, (x) => $security.md5(x), o);
    } catch (err) {
      console.log(JSON.stringify({ level: "error", msg: "digest.refresh_failed", error: String(err).slice(0, 200) }));
    }
  }
});

// Settings → Digest → Refresh now. Owner only; at most once a minute per owner.
routerAdd(
  "POST",
  "/api/sa/digest/refresh",
  (e) => {
    const key = "digest.manual." + e.auth.id;
    const last = e.app.store().get(key) || 0;
    if (Date.now() - last < 60_000) return e.json(429, { code: "RATE_LIMITED", message: "Refreshed less than a minute ago." });
    e.app.store().set(key, Date.now());
    const r = require(`${__hooks}/lib/digest-core.js`).refreshOwner(e.app, (x) => $security.md5(x), e.auth.id);
    return e.json(200, r);
  },
  $apis.requireAuth("users"),
);

// Settings → Digest → Add the starter list (only when the owner has no sources yet).
routerAdd(
  "POST",
  "/api/sa/digest/starters",
  (e) => {
    const owner = e.auth.id;
    if (e.app.findRecordsByFilter("digest_sources", "owner = {:o}", "", 1, 0, { o: owner }).length) return e.json(409, { code: "CONFLICT", message: "You already have sources." });
    const lib = require(`${__hooks}/lib/digest-core.js`);
    const c = e.app.findCollectionByNameOrId("digest_sources");
    lib.STARTERS.forEach((s, i) => {
      const r = new Record(c);
      r.set("owner", owner);
      r.set("name", s.name);
      r.set("kind", s.kind);
      r.set("input", s.input);
      r.set("status", "pending");
      r.set("sort", i);
      e.app.save(r);
    });
    return e.json(200, { added: lib.STARTERS.length });
  },
  $apis.requireAuth("users"),
);
