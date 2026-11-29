/// <reference path="../pb_data/types.d.ts" />
// Contacts 0.4.1 (D10 2026-11-29, ADR-007 rows 5-6): sending accounts open the Gmail or Outlook
// *app* instead of the web compose, which opened the default account (Gmail) or asked to sign in
// (Outlook). Adds `gmail_app` and `outlook_app`; the 0.4.0 values stay valid and are read as the apps.
migrate(
  (app) => {
    const c = app.findCollectionByNameOrId("contacts_identities");
    const f = c.fields.getByName("opener");
    f.values = ["gmail_app", "outlook_app", "mailto", "gmail_web", "outlook_web"];
    app.save(c);
  },
  (app) => {
    const c = app.findCollectionByNameOrId("contacts_identities");
    const f = c.fields.getByName("opener");
    f.values = ["gmail_web", "outlook_web", "mailto"];
    app.save(c);
  },
);
