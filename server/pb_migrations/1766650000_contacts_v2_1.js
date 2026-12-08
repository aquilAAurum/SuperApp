/// <reference path="../pb_data/types.d.ts" />
// Contacts v2.1 (SA-2026-007 §15, Sprint P2-5c, C21-2 / C21-4): additive person fields.
//
// contacts_people gains `prior_orgs` (JSON array of organization entity ids, kept in step with worked_at
// edges by the app) and `interests` (JSON array of normalized interest tags). Both are optional and
// additive: existing rows and older clients are unaffected.
migrate(
  (app) => {
    const people = app.findCollectionByNameOrId("contacts_people");
    people.fields.add(new JSONField({ name: "prior_orgs", maxSize: 100000 }));
    people.fields.add(new JSONField({ name: "interests", maxSize: 100000 }));
    app.save(people);
  },
  (app) => {
    const people = app.findCollectionByNameOrId("contacts_people");
    people.fields.removeByName("prior_orgs");
    people.fields.removeByName("interests");
    app.save(people);
  },
);
