/// <reference path="../pb_data/types.d.ts" />
// Today home projections (SA-2026-009, ADR-011). After a successful write to a Contacts or EatWell
// collection, refresh the matching core_agenda item or core_glances card. Logic: lib/agenda-core.js.
// Ids are deterministic (md5 of owner + stable key), so repeated projections update one record.

onRecordAfterCreateSuccess((e) => {
  e.next();
  const lib = require(`${__hooks}/lib/agenda-core.js`);
  lib.guarded("syncKeyDate", () => lib.syncKeyDate(e.app, (s) => $security.md5(s), e.record.id, new Date(new Date().toDateString())));
}, "contacts_key_dates");

onRecordAfterUpdateSuccess((e) => {
  e.next();
  const lib = require(`${__hooks}/lib/agenda-core.js`);
  lib.guarded("syncKeyDate", () => lib.syncKeyDate(e.app, (s) => $security.md5(s), e.record.id, new Date(new Date().toDateString())));
}, "contacts_key_dates");

onRecordAfterCreateSuccess((e) => {
  e.next();
  const lib = require(`${__hooks}/lib/agenda-core.js`);
  lib.guarded("syncReachOut", () => lib.syncReachOut(e.app, (s) => $security.md5(s), e.record.id));
}, "contacts_people");

onRecordAfterUpdateSuccess((e) => {
  e.next();
  const lib = require(`${__hooks}/lib/agenda-core.js`);
  lib.guarded("syncReachOut", () => lib.syncReachOut(e.app, (s) => $security.md5(s), e.record.id));
}, "contacts_people");

// A logged touch moves the reach-out due date. A touch logged now (not history pushed from the
// vault) also fulfils a pending next_touch, which would otherwise keep the old due date ("reach
// out in 3 days" stayed after logging). Clearing it saves the person, which re-syncs the item.
onRecordAfterCreateSuccess((e) => {
  e.next();
  const lib = require(`${__hooks}/lib/agenda-core.js`);
  lib.guarded("syncReachOut", () => {
    const people = e.app.findRecordsByFilter("contacts_people", "entity = {:e}", "", 1, 0, { e: e.record.getString("entity") });
    if (!people.length) return;
    const p = people[0];
    if (!e.record.getString("source").startsWith("vault:") && p.getString("next_touch") !== "") {
      p.set("next_touch", "");
      e.app.save(p);
      return;
    }
    lib.syncReachOut(e.app, (s) => $security.md5(s), p.id);
  });
}, "contacts_interactions");

for (const c of ["eatwell_entries", "eatwell_water", "eatwell_plan"]) {
  onRecordAfterCreateSuccess((e) => {
    e.next();
    const lib = require(`${__hooks}/lib/agenda-core.js`);
    lib.guarded("syncEatwellDay", () => lib.syncEatwellDay(e.app, (s) => $security.md5(s), e.record.getString("owner"), e.record.getString("date")));
  }, c);
  onRecordAfterUpdateSuccess((e) => {
    e.next();
    const lib = require(`${__hooks}/lib/agenda-core.js`);
    lib.guarded("syncEatwellDay", () => lib.syncEatwellDay(e.app, (s) => $security.md5(s), e.record.getString("owner"), e.record.getString("date")));
  }, c);
}

// Full rebuild: once within a minute of each server start (fills Today from data that predates it
// or came from a restore), nightly after midnight local time (recurring dates roll forward), and on
// demand. JSVM has no onServe hook, so the startup run is a per-minute cron guarded by the app's
// in-memory store (cleared on restart). Handlers cannot see top-level functions here, so logic is in lib.
cronAdd("agenda_rebuild_startup", "* * * * *", () => {
  if ($app.store().has("agenda.rebuilt")) return;
  $app.store().set("agenda.rebuilt", true);
  require(`${__hooks}/lib/agenda-core.js`).rebuildLogged($app, (s) => $security.md5(s), "startup");
});

cronAdd("agenda_rebuild", "7 0 * * *", () => {
  require(`${__hooks}/lib/agenda-core.js`).rebuildLogged($app, (s) => $security.md5(s), "nightly");
});

// Rebuild now (superuser only): used by tests and after a manual import.
routerAdd(
  "POST",
  "/api/sa/agenda/rebuild",
  (e) => e.json(200, require(`${__hooks}/lib/agenda-core.js`).rebuildLogged(e.app, (s) => $security.md5(s), "manual") || {}),
  $apis.requireSuperuserAuth(),
);
