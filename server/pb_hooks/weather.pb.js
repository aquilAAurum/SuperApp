/// <reference path="../pb_data/types.d.ts" />
// Weather & Sky R1 (SA-2026-011; PRD in aquilAAurum/weather §3.1). The mini PC fetches NWS for each
// owner's current place and writes weather_* records, the `weather/now` glance and core_forecast
// slots; pushes go through ntfy (ADR-015). Logic: lib/weather-core.js. Handlers cannot see top-level
// functions here, so everything lives in the library.

// Every 15 min (Nick, 2026-12-02): forecast, observation, alerts, glance, slots, outlook changes, and
// (CA-19, T-108) the NOAA SWPC Kp forecast: fixed host, 10 s, <= 256 KB, no key, no owner data, cached 30 min.
cronAdd("weather_refresh", "*/15 * * * *", () => {
  const lib = require(`${__hooks}/lib/weather-core.js`);
  for (const owner of lib.owners($app)) {
    lib.guarded("refresh", () => {
      const r = lib.refreshOwner($app, (s) => $security.md5(s), owner, Date.now());
      console.log(JSON.stringify({ level: "info", msg: "weather.refreshed", hours: r.hours, alerts: r.alerts, fallback: r.fallback }));
    });
  }
});

// Alerts every 5 min in between (NWS alerts carry max-age=5; WX-4: on the phone within 6 min).
cronAdd("weather_alerts", "2-59/5 * * * *", () => {
  const lib = require(`${__hooks}/lib/weather-core.js`);
  if (new Date().getMinutes() % 15 === 0) return; // the refresh covers these minutes
  for (const owner of lib.owners($app)) {
    lib.guarded("alerts", () => lib.refreshAlerts($app, (s) => $security.md5(s), owner, null, Date.now()));
  }
});

// The 7 pm brief: checked every minute, sent once per local date (§5, WX-2).
cronAdd("weather_brief", "* * * * *", () => {
  const lib = require(`${__hooks}/lib/weather-core.js`);
  for (const owner of lib.owners($app)) {
    lib.guarded("brief", () => {
      const date = lib.maybeBrief($app, (s) => $security.md5(s), owner, Date.now());
      if (date) console.log(JSON.stringify({ level: "info", msg: "weather.brief_sent" }));
    });
  }
});

// Daily housekeeping: past forecast days, alerts ended 30+ days ago, briefs older than 90 days.
cronAdd("weather_purge", "23 3 * * *", () => {
  const lib = require(`${__hooks}/lib/weather-core.js`);
  lib.guarded("purge", () => console.log(JSON.stringify({ level: "info", msg: "weather.purged", counts: lib.purge($app, Date.now()) })));
});

// The phone moved (or opened the app for the first time): refresh that owner now, not at :15.
// At most once a minute per owner, so a burst of writes costs one NWS round.
for (const hook of [onRecordAfterCreateSuccess, onRecordAfterUpdateSuccess]) {
  hook((e) => {
    e.next();
    const owner = e.record.getString("owner");
    if (!e.record.getBool("current")) return;
    const key = "weather.place_refresh." + owner;
    const last = e.app.store().get(key) || 0;
    if (Date.now() - last < 60_000) return;
    e.app.store().set(key, Date.now());
    const lib = require(`${__hooks}/lib/weather-core.js`);
    lib.guarded("refresh", () => lib.refreshOwner(e.app, (s) => $security.md5(s), owner, Date.now()));
  }, "weather_places");
}

// Refresh now (superuser only): used by tests and after setup.
routerAdd(
  "POST",
  "/api/sa/weather/refresh",
  (e) => {
    const lib = require(`${__hooks}/lib/weather-core.js`);
    const out = [];
    for (const owner of lib.owners(e.app)) out.push(lib.guarded("refresh", () => lib.refreshOwner(e.app, (s) => $security.md5(s), owner, Date.now())));
    return e.json(200, { owners: out.length, ok: out.filter((x) => x).length });
  },
  $apis.requireSuperuserAuth(),
);
