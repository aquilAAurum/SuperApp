/// <reference path="../pb_data/types.d.ts" />
// SA-2026-004 S4 (D4): files apps upload through the shell (files.upload). 25 MB per file; the
// original file name; created only by the owner-only upload route in files.pb.js (ops cannot carry files).
migrate(
  (app) => {
    const c = app.findCollectionByNameOrId("core_files");
    c.fields.add(new TextField({ name: "name", max: 200 }));
    const f = c.fields.getByName("file");
    f.maxSize = 26214400;
    app.save(c);
  },
  (app) => {
    const c = app.findCollectionByNameOrId("core_files");
    c.fields.removeByName("name");
    c.fields.getByName("file").maxSize = 52428800;
    app.save(c);
  },
);
