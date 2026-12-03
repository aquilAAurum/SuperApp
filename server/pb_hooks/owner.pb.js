/// <reference path="../pb_data/types.d.ts" />
// SA-2026-005 S2 retention: inbox rows and diagnostics exports are removed 30 days after posting or
// creation (M5-26, M5-31; T-72). Logic is in lib/owner-core.js (handlers cannot see top-level code).

cronAdd("owner_retention", "29 3 * * *", () => {
  try {
    const counts = require(`${__hooks}/lib/owner-core.js`).purgeOwnerData($app, Date.now());
    console.log(JSON.stringify({ level: "info", msg: "owner.purged", counts: counts }));
  } catch (err) {
    console.log(JSON.stringify({ level: "error", msg: "owner.purge_failed", error: String(err).slice(0, 200) }));
  }
});

// Purge now (superuser only): used by the integration tests, with an optional clock (`nowMs`) so a
// 30-day boundary can be checked without waiting.
routerAdd(
  "POST",
  "/api/sa/owner/purge",
  (e) => {
    const body = e.requestInfo().body || {};
    const now = typeof body.nowMs === "number" && isFinite(body.nowMs) ? body.nowMs : Date.now();
    return e.json(200, require(`${__hooks}/lib/owner-core.js`).purgeOwnerData(e.app, now));
  },
  $apis.requireSuperuserAuth(),
);
