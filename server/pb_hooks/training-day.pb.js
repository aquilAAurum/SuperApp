/// <reference path="../pb_data/types.d.ts" />
// core_training_day projection (SA-2026-019 P3-3 S1, T-114). After a successful write to a Stride activity,
// readiness check-in, recovery row or workout, refresh that owner-day and the previous one (whose
// tomorrow_long_run_min depends on it). Numbers and enums only: no pain notes or region text.
// Logic: lib/training-day-core.js. Handlers cannot see top-level functions here, so everything goes through the lib.

for (const c of ["stride_activities", "stride_readiness", "stride_recovery", "stride_workouts"]) {
  onRecordAfterCreateSuccess((e) => {
    e.next();
    const lib = require(`${__hooks}/lib/training-day-core.js`);
    lib.guarded("syncDay", () => lib.onWrite(e.app, (s) => $security.md5(s), e.record));
  }, c);
  onRecordAfterUpdateSuccess((e) => {
    e.next();
    const lib = require(`${__hooks}/lib/training-day-core.js`);
    lib.guarded("syncDay", () => lib.onWrite(e.app, (s) => $security.md5(s), e.record));
  }, c);
}
