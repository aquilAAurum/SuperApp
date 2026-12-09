/// <reference path="../pb_data/types.d.ts" />
// core_nutrition_day projection (SA-2026-012 §3.5, ST-12, T-106b). After a successful write to an EatWell
// entry or weight, refresh that owner-day; a settings write (goal weight, budget) refreshes the last 14
// days. Numeric totals only: no meal names or symptom text. Logic: lib/nutrition-day-core.js.
// Handlers cannot see top-level functions here, so everything goes through the lib.

for (const c of ["eatwell_entries", "eatwell_weights"]) {
  onRecordAfterCreateSuccess((e) => {
    e.next();
    const lib = require(`${__hooks}/lib/nutrition-day-core.js`);
    lib.guarded("syncDay", () => lib.syncDay(e.app, (s) => $security.md5(s), e.record.getString("owner"), e.record.getString("date")));
  }, c);
  onRecordAfterUpdateSuccess((e) => {
    e.next();
    const lib = require(`${__hooks}/lib/nutrition-day-core.js`);
    lib.guarded("syncDay", () => lib.syncDay(e.app, (s) => $security.md5(s), e.record.getString("owner"), e.record.getString("date")));
  }, c);
}

onRecordAfterCreateSuccess((e) => {
  e.next();
  const lib = require(`${__hooks}/lib/nutrition-day-core.js`);
  lib.guarded("syncRecent", () => lib.syncRecent(e.app, (s) => $security.md5(s), e.record.getString("owner"), new Date()));
}, "eatwell_settings");

onRecordAfterUpdateSuccess((e) => {
  e.next();
  const lib = require(`${__hooks}/lib/nutrition-day-core.js`);
  lib.guarded("syncRecent", () => lib.syncRecent(e.app, (s) => $security.md5(s), e.record.getString("owner"), new Date()));
}, "eatwell_settings");
