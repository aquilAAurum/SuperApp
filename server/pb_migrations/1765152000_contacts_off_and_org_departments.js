/// <reference path="../pb_data/types.d.ts" />
// Contacts app 0.3.0, both additive, both edited in the app only (vault pushes don't send them):
// - contacts_people.no_reach_out: "Off" on the card. Takes the contact out of the reach-out queue,
//   including never-touched contacts that ADR-012 #8 would otherwise queue.
// - contacts_organizations.departments: departments belong to the organization (Bimbo Bakeries:
//   plants, functions), each with the entity ids of its people:
//   [{ "name": "Manufacturing", "people": ["<entity id>", ...] }]. Supersedes the per-person
//   contacts_people.department from 1764806400, which the app still reads as a fallback.
migrate(
  (app) => {
    const people = app.findCollectionByNameOrId("contacts_people");
    people.fields.add(new BoolField({ name: "no_reach_out" }));
    app.save(people);
    const orgs = app.findCollectionByNameOrId("contacts_organizations");
    orgs.fields.add(new JSONField({ name: "departments", maxSize: 100000 }));
    app.save(orgs);
  },
  (app) => {
    const people = app.findCollectionByNameOrId("contacts_people");
    people.fields.removeByName("no_reach_out");
    app.save(people);
    const orgs = app.findCollectionByNameOrId("contacts_organizations");
    orgs.fields.removeByName("departments");
    app.save(orgs);
  },
);
