/// <reference path="../pb_data/types.d.ts" />
// Department of a person inside a large organization (e.g. a plant or function at Bimbo Bakeries).
// Optional; edited in the Contacts app, which groups a company's people by it. Additive (schema v1
// collections unchanged otherwise). Vault pushes don't send this field, so they never overwrite it.
migrate(
  (app) => {
    const c = app.findCollectionByNameOrId("contacts_people");
    c.fields.add(new TextField({ name: "department", max: 200 }));
    app.save(c);
  },
  (app) => {
    const c = app.findCollectionByNameOrId("contacts_people");
    c.fields.removeByName("department");
    app.save(c);
  },
);
