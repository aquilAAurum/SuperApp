/// <reference path="../pb_data/types.d.ts" />
// Server push (ADR-015, SA-2026-004 S3). Logic: lib/notify-core.js. Other hooks (Weather) call
// require(`${__hooks}/lib/notify-core.js`).pushToOwner(app, ownerId, { app, appName, title, ... }).

// A new device gets its secret ntfy topic straight away.
onRecordCreate((e) => {
  if (!/^supra-[a-z0-9]{24}$/.test(e.record.getString("ntfy_topic"))) {
    e.record.set("ntfy_topic", "supra-" + $security.randomStringWithAlphabet(24, "abcdefghijklmnopqrstuvwxyz0123456789"));
  }
  e.next();
}, "core_devices");

// The phone's subscription address for the ntfy app (Settings → Notifications). Owner only.
routerAdd(
  "GET",
  "/api/sa/notify/subscription",
  (e) => {
    const lib = require(`${__hooks}/lib/notify-core.js`);
    const id = e.request.url.query().get("device");
    let device;
    try {
      device = e.app.findRecordById("core_devices", id);
    } catch (_) {
      return e.json(404, { message: "Device not found." });
    }
    if (device.getString("owner") !== e.auth.id) return e.json(404, { message: "Device not found." });
    const topic = lib.ensureTopic(e.app, device);
    const url = lib.subscriptionUrl(lib.config().publicUrl, topic);
    return e.json(200, { topic: topic, url: url, configured: url !== null });
  },
  $apis.requireAuth("users"),
);

// Settings → Notifications → "Send a test push": one push to every device of the caller.
routerAdd(
  "POST",
  "/api/sa/notify/test",
  (e) => {
    const lib = require(`${__hooks}/lib/notify-core.js`);
    const r = lib.pushToOwner(e.app, e.auth.id, { app: "shell", appName: "Supra", title: "Test push", body: "Push from your server works.", channel: "status", click: "superapp://shell/" });
    return e.json(200, r);
  },
  $apis.requireAuth("users"),
);
