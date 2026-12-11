/// <reference path="../pb_data/types.d.ts" />
// Contacts v2 S4 (SA-2026-007 §14, P25-C7, T-92..T-94): Mini PC organization enrichment and company
// news. Saving an organization with a newer `enrich_requested_at` (or turning `news_enabled` on) fetches
// the org's public website, Wikipedia and its company feed or Google News, by org name and domain only.
// Proposed facts go to contacts_enrichment; headlines go to the read-only contacts_org_news. A cron
// refreshes news for orgs with `news_enabled`. Logic: lib/contacts-org-core.js (pure, unit-tested).
// Handlers cannot see top-level functions here, so everything lives in the library.

onRecordAfterUpdateSuccess((e) => {
  e.next();
  try {
    const lib = require(`${__hooks}/lib/contacts-org-core.js`);
    const now = Date.now();
    const rec = e.record;
    const before = e.record.original();
    const run = lib.shouldRun(
      { enrich_requested_at: rec.getString("enrich_requested_at"), enriched_at: rec.getString("enriched_at"), news_enabled: rec.getBool("news_enabled") },
      { news_enabled: before.getBool("news_enabled") },
      now,
    );
    if (!run.enrich && !run.news) return;
    lib.enrichOrgAndFetchNews(
      e.app,
      rec,
      { send: (req) => $http.send(req), toText: (b) => toString(b), sha256: (t) => $security.sha256(t) },
      now,
      { enrich: run.enrich, news: run.news },
    );
  } catch (err) {
    console.log(JSON.stringify({ level: "error", msg: "contacts_org.enrich_failed", error: String(err).slice(0, 200) }));
  }
}, "contacts_organizations");

cronAdd("contacts_org_news", "15 */6 * * *", () => {
  if ($app.store().get("contacts_org_news.running")) return;
  $app.store().set("contacts_org_news.running", true);
  try {
    const lib = require(`${__hooks}/lib/contacts-org-core.js`);
    const io = { send: (req) => $http.send(req), toText: (b) => toString(b), sha256: (t) => $security.sha256(t) };
    const orgs = $app.findRecordsByFilter("contacts_organizations", "news_enabled = true && deleted = false", "", 500, 0);
    let ok = 0;
    let failed = 0;
    for (const org of orgs) {
      try {
        lib.enrichOrgAndFetchNews($app, org, io, Date.now(), { enrich: false, news: true });
        ok++;
      } catch (err) {
        failed++;
      }
    }
    console.log(JSON.stringify({ level: "info", msg: "contacts_org.news_cycle", orgs: orgs.length, ok, failed }));
  } finally {
    $app.store().set("contacts_org_news.running", false);
  }
});
