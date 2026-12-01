/// <reference path="../pb_data/types.d.ts" />
// EatWell R2 (SA-2026-008): opt-in meal reminders on the settings record. Times are local HH:MM;
// an empty time means no reminder for that meal.
migrate(
  (app) => {
    const c = app.findCollectionByNameOrId("eatwell_settings");
    const TIME = "^$|^([01]\\d|2[0-3]):[0-5]\\d$";
    c.fields.add(new BoolField({ name: "remind_meals" }));
    for (const meal of ["breakfast", "lunch", "dinner"]) c.fields.add(new TextField({ name: "remind_" + meal, max: 5, pattern: TIME }));
    app.save(c);
  },
  (app) => {
    const c = app.findCollectionByNameOrId("eatwell_settings");
    for (const name of ["remind_meals", "remind_breakfast", "remind_lunch", "remind_dinner"]) c.fields.removeByName(name);
    app.save(c);
  },
);
