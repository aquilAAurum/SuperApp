// Owner view retention (SA-2026-005 M5-26, M5-31; THREAT_MODEL T-72, §D). Plain CommonJS with no
// PocketBase globals: the app is passed in, so the rules are unit-tested in Node.
//   core_notifications: removed 30 days after posting (`at`, the delivery time the phone wrote on
//     each post; `created` for a row without one), read or not (Q-5 (a)).
//   diagnostics: removed 30 days after creation.

var DAY = 24 * 60 * 60 * 1000;
var RETENTION_DAYS = 30;

/** PocketBase's stored date format: `2026-12-03 10:00:00.000Z`. */
function pbDate(ms) {
  return new Date(ms).toISOString().replace("T", " ");
}

var RULES = [
  { collection: "core_notifications", filter: "(at != '' && at < {:cutoff}) || (at = '' && created < {:cutoff})" },
  { collection: "diagnostics", filter: "created < {:cutoff}" },
];

/** Hard-deletes expired rows in batches. Returns counts per collection. */
function purgeOwnerData(app, nowMs) {
  var cutoff = pbDate(nowMs - RETENTION_DAYS * DAY);
  var out = {};
  for (var i = 0; i < RULES.length; i++) {
    var rule = RULES[i];
    var n = 0;
    for (;;) {
      var batch = app.findRecordsByFilter(rule.collection, rule.filter, "", 200, 0, { cutoff: cutoff });
      if (!batch || batch.length === 0) break;
      for (var j = 0; j < batch.length; j++) app.delete(batch[j]);
      n += batch.length;
      if (batch.length < 200) break;
    }
    out[rule.collection] = n;
  }
  return out;
}

module.exports = { purgeOwnerData: purgeOwnerData, pbDate: pbDate, RETENTION_DAYS: RETENTION_DAYS, RULES: RULES };
