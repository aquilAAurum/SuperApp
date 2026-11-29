/// <reference path="../pb_data/types.d.ts" />
// ADR-012 #4 (Refresh R2): Today's "Message" hand-off needs the contact's preferred channel, which
// lives in contacts_people. The Contacts projection copies it onto the core_people twin, so the shell
// reads it without reaching into another app's collections.
migrate(
  (app) => {
    const c = app.findCollectionByNameOrId("core_people");
    c.fields.add(new TextField({ name: "preferredChannel", max: 50 }));
    app.save(c);
  },
  (app) => {
    const c = app.findCollectionByNameOrId("core_people");
    c.fields.removeByName("preferredChannel");
    app.save(c);
  },
);
