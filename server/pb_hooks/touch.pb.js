/// <reference path="../pb_data/types.d.ts" />
// POST /api/sa/contacts/touch { opId, person, kind, note?, day? } (ADR-012 #3, T-50).
// Owner only. Writes one contacts_interactions record and the person's last_touch; the agenda hooks
// then re-project the reach-out item, so it leaves People to reach. Idempotent per opId (the
// interaction id is derived from owner + opId), so the phone can retry safely. Logs carry the kind
// only, never the person or the note.
routerAdd(
  "POST",
  "/api/sa/contacts/touch",
  (e) => {
    const lib = require(`${__hooks}/lib/touch-core.js`);
    const v = lib.validateTouch(JSON.parse(JSON.stringify(e.requestInfo().body || {})), new Date());
    if (!v.ok) return e.json(400, { code: "INVALID_PARAMS", message: v.message });
    const t = v.value;
    const owner = e.auth.id;

    let person;
    try {
      person = e.app.findRecordById("contacts_people", t.person);
    } catch (_) {
      person = null;
    }
    if (!person || person.getString("owner") !== owner || person.getBool("deleted")) return e.json(404, { code: "NOT_FOUND", message: "No such contact." });

    const id = $security.md5(owner + "|touch|" + t.opId).slice(0, 15);
    try {
      e.app.findRecordById("contacts_interactions", id);
      return e.json(200, { id: id, duplicate: true });
    } catch (_) {
      // Not logged yet.
    }

    const key = "touch.rl." + owner;
    const kept = lib.admit(e.app.store().get(key), Date.now());
    if (!kept) {
      console.log(JSON.stringify({ level: "warn", msg: "contacts.touch_rate_limited" }));
      return e.json(429, { code: "RATE_LIMITED", message: "Too many touches logged this hour." });
    }
    e.app.store().set(key, kept);

    e.app.runInTransaction((tx) => {
      const rec = new Record(tx.findCollectionByNameOrId("contacts_interactions"));
      rec.set("id", id);
      rec.set("owner", owner);
      rec.set("entity", person.getString("entity"));
      rec.set("occurred_on", t.day);
      rec.set("kind", t.kind);
      rec.set("summary", t.note);
      rec.set("source", "supra-today");
      rec.set("deleted", false);
      tx.save(rec);
      const patch = lib.personPatch({ last_touch: person.getString("last_touch"), next_touch: person.getString("next_touch") }, t.day);
      const keys = Object.keys(patch);
      if (keys.length) {
        const p = tx.findRecordById("contacts_people", t.person);
        for (const k of keys) p.set(k, patch[k]);
        tx.save(p);
      }
    });
    console.log(JSON.stringify({ level: "info", msg: "contacts.touch_logged", kind: t.kind }));
    return e.json(200, { id: id, duplicate: false });
  },
  $apis.requireAuth("users"),
);
