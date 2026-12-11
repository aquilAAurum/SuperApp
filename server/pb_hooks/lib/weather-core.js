// Weather & Sky R1 (SA-2026-011; PRD in aquilAAurum/weather). Pure rules first, unit-tested in Node:
// NWS parsing (ISO-8601 interval series), hourly and daily forecasts, upcoming changes, 15-min slots
// with outdoor/drive verdicts (core_forecast), the Today glance, alert classification and
// notification decisions, week-outlook change detection and the 7 pm brief. The thin PocketBase
// adapter at the bottom fetches NWS with $http and writes records. Logs never carry coordinates.
//
// Times are epoch ms. Local wall-clock time comes from the UTC offsets in NWS's hourly forecast
// periods (the forecast place's time zone, DST-correct), so no time-zone database is needed in the
// JSVM. Units are US (°F, mph, in), PRD O-4.

var UA = "Supra-weather/1.0 (self-hosted)";
var API = "https://api.weather.gov";
var HOUR = 3600 * 1000;
var MIN = 60 * 1000;
var DAY = 24 * HOUR;
var FALLBACK = { name: "Milford, MA", lat: 42.14, lon: -71.52, offsetMin: -300 };
var LOCATION_MAX_AGE_MS = DAY;
var BRIEF_MIN_GAP_MS = 20 * HOUR;
var BRIEF_WINDOW_MS = 3 * HOUR;

// ---- small helpers -------------------------------------------------------------------------------

function round(v, d) {
  if (v === null || v === undefined || !isFinite(v)) return null;
  var f = Math.pow(10, d || 0);
  return Math.round(v * f) / f;
}

function pad(n) {
  return (n < 10 ? "0" : "") + n;
}

/** Rounds coordinates to 0.01° (~1 km) before they leave the mini PC (WX-7). */
function roundCoord(v) {
  return Math.round(Number(v) * 100) / 100;
}

function cToF(c) {
  return c === null || c === undefined ? null : (c * 9) / 5 + 32;
}

/** Converts one NWS quantity to US units by its wmoUnit code. */
function toUS(value, uom) {
  if (value === null || value === undefined) return null;
  var u = String(uom || "");
  if (u.indexOf("degC") >= 0) return cToF(value);
  if (u.indexOf("km_h-1") >= 0) return value / 1.609344;
  if (u.indexOf("m_s-1") >= 0) return value * 2.236936;
  if (/(^|:)mm$/.test(u)) return value / 25.4;
  if (/(^|:)m$/.test(u)) return value / 1609.344; // visibility: metres → miles
  if (u.indexOf("Pa") >= 0 && u.indexOf("hPa") < 0) return value / 100; // → hPa
  return value;
}

/** ISO-8601 duration (P1DT6H, PT1H, PT30M) → ms; 0 when unparseable. */
function parseDuration(s) {
  var m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(String(s || ""));
  if (!m) return 0;
  return (Number(m[1] || 0) * 24 + Number(m[2] || 0)) * HOUR + Number(m[3] || 0) * MIN;
}

/** NWS "2026-12-01T15:00:00+00:00/PT5H" → { start, end } in ms. */
function parseValidTime(s) {
  var parts = String(s || "").split("/");
  var start = Date.parse(parts[0]);
  var dur = parseDuration(parts[1]);
  if (!isFinite(start) || !dur) return null;
  return { start: start, end: start + dur };
}

/**
 * A gridpoint layer → sorted [{ start, end, value }] in US units. Amount layers (QPF, snowfall, ice)
 * are totals over each interval; `perHour` spreads them evenly so an hour gets its share.
 */
function series(layer, perHour) {
  var out = [];
  if (!layer || !layer.values) return out;
  for (var i = 0; i < layer.values.length; i++) {
    var v = layer.values[i];
    var t = parseValidTime(v.validTime);
    if (!t) continue;
    var val = v.value;
    if (typeof val === "number") {
      val = toUS(val, layer.uom);
      if (perHour) val = val / ((t.end - t.start) / HOUR);
    }
    out.push({ start: t.start, end: t.end, value: val });
  }
  out.sort(function (a, b) {
    return a.start - b.start;
  });
  return out;
}

function at(s, ms) {
  var lo = 0;
  var hi = s.length - 1;
  while (lo <= hi) {
    var mid = (lo + hi) >> 1;
    if (ms < s[mid].start) hi = mid - 1;
    else if (ms >= s[mid].end) lo = mid + 1;
    else return s[mid].value;
  }
  return null;
}

/** Hourly forecast periods → [{ start, end, offsetMin, short, isDaytime }] (local offsets, DST-correct). */
function periods(hourlyProps) {
  var out = [];
  var ps = (hourlyProps && hourlyProps.periods) || [];
  for (var i = 0; i < ps.length; i++) {
    var p = ps[i];
    var m = /([+-])(\d{2}):(\d{2})$/.exec(String(p.startTime || ""));
    var start = Date.parse(p.startTime);
    if (!isFinite(start)) continue;
    out.push({
      start: start,
      end: Date.parse(p.endTime) || start + HOUR,
      offsetMin: m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : FALLBACK.offsetMin,
      short: String(p.shortForecast || ""),
      isDaytime: !!p.isDaytime,
    });
  }
  return out;
}

/** UTC offset (minutes) in force at `ms`, from the periods; nearest period outside their range. */
function offsetAt(ps, ms, fallback) {
  if (!ps || !ps.length) return fallback === undefined ? FALLBACK.offsetMin : fallback;
  if (ms < ps[0].start) return ps[0].offsetMin;
  for (var i = 0; i < ps.length; i++) if (ms >= ps[i].start && ms < ps[i].end) return ps[i].offsetMin;
  return ps[ps.length - 1].offsetMin;
}

/** Local wall-clock parts for `ms` at a fixed offset. */
function local(ms, offsetMin) {
  var d = new Date(ms + offsetMin * MIN);
  return {
    date: d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    weekday: d.getUTCDay(),
  };
}

function isoLocal(ms, offsetMin) {
  var l = local(ms, offsetMin);
  var sign = offsetMin < 0 ? "-" : "+";
  var a = Math.abs(offsetMin);
  return l.date + "T" + pad(l.hour) + ":" + pad(l.minute) + sign + pad(Math.floor(a / 60)) + ":" + pad(a % 60);
}

/** "3 pm", "3:20 pm", "noon", "midnight" */
function clock(ms, offsetMin) {
  var l = local(ms, offsetMin);
  if (l.minute === 0 && l.hour === 12) return "noon";
  if (l.minute === 0 && l.hour === 0) return "midnight";
  var h = l.hour % 12 || 12;
  return h + (l.minute ? ":" + pad(l.minute) : "") + (l.hour < 12 ? " am" : " pm");
}

var WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function hhmmToMin(s, dflt) {
  var m = /^(\d{2}):(\d{2})$/.exec(String(s || ""));
  return m ? Number(m[1]) * 60 + Number(m[2]) : dflt;
}

/** Inside a [start, end) wall-clock window that may wrap midnight (22:00–07:00). */
function inWindow(minuteOfDay, startMin, endMin) {
  if (startMin === endMin) return false;
  return startMin < endMin ? minuteOfDay >= startMin && minuteOfDay < endMin : minuteOfDay >= startMin || minuteOfDay < endMin;
}

// ---- weather type ---------------------------------------------------------------------------------

var SNOW = ["snow", "snow_showers", "blowing_snow"];
var ICE = ["freezing_rain", "freezing_drizzle", "freezing_spray", "ice_crystals"];
var MIX = ["sleet", "ice_pellets"];
var RAIN = ["rain", "rain_showers", "drizzle", "thunderstorms", "spray"];
var LIKELY = ["likely", "definite", "occasional", "periods", "frequent", "numerous", "widespread", "areas"];

/** A gridpoint `weather` value (list of conditions) → { type, thunder, fog, likely }. */
function weatherKind(conds) {
  var r = { type: "none", thunder: false, fog: false, likely: false };
  var rain = false;
  var snow = false;
  var ice = false;
  var mix = false;
  for (var i = 0; conds && i < conds.length; i++) {
    var w = conds[i] && conds[i].weather;
    if (!w) continue;
    if (RAIN.indexOf(w) >= 0) rain = true;
    if (SNOW.indexOf(w) >= 0) snow = true;
    if (ICE.indexOf(w) >= 0) ice = true;
    if (MIX.indexOf(w) >= 0) mix = true;
    if (w === "thunderstorms") r.thunder = true;
    if (w === "fog" || w === "freezing_fog") r.fog = true;
    if (conds[i].coverage && LIKELY.indexOf(conds[i].coverage) >= 0) r.likely = true;
  }
  if (ice) r.type = "ice";
  else if (mix || (rain && snow)) r.type = "mix";
  else if (snow) r.type = "snow";
  else if (rain) r.type = "rain";
  return r;
}

var TYPE_WORD = { rain: "Rain", snow: "Snow", mix: "Wintry mix", ice: "Freezing rain", none: "Dry" };

// ---- hourly and daily -----------------------------------------------------------------------------

/**
 * Gridpoint properties + hourly-forecast properties → hourly rows from the hour containing `fromMs`.
 * Each row: t (ms), off (offset min), temp, feels, dew, rh, wind, gust, dir, pop, qpf, snow, ice,
 * sky, thunder, vis, type, fog, short. Numbers are rounded for display and sync size.
 */
function buildHourly(grid, hourlyProps, fromMs, hours) {
  var ps = periods(hourlyProps);
  var L = {
    temp: series(grid.temperature),
    feels: series(grid.apparentTemperature),
    dew: series(grid.dewpoint),
    rh: series(grid.relativeHumidity),
    wind: series(grid.windSpeed),
    gust: series(grid.windGust),
    dir: series(grid.windDirection),
    pop: series(grid.probabilityOfPrecipitation),
    qpf: series(grid.quantitativePrecipitation, true),
    snow: series(grid.snowfallAmount, true),
    ice: series(grid.iceAccumulation, true),
    sky: series(grid.skyCover),
    thunder: series(grid.probabilityOfThunder),
    vis: series(grid.visibility),
    wx: series(grid.weather),
  };
  var start = Math.floor(fromMs / HOUR) * HOUR;
  var out = [];
  for (var h = 0; h < (hours || 48); h++) {
    var t = start + h * HOUR;
    var temp = at(L.temp, t);
    if (temp === null) break; // past the end of the forecast
    var wind = at(L.wind, t);
    var gust = at(L.gust, t);
    var kind = weatherKind(at(L.wx, t));
    var short = "";
    for (var i = 0; i < ps.length; i++) {
      if (t >= ps[i].start && t < ps[i].end) {
        short = ps[i].short;
        break;
      }
    }
    out.push({
      t: t,
      off: offsetAt(ps, t),
      temp: round(temp),
      feels: round(at(L.feels, t)),
      dew: round(at(L.dew, t)),
      rh: round(at(L.rh, t)),
      wind: round(wind),
      gust: round(gust === null ? wind : Math.max(gust, wind || 0)),
      dir: round(at(L.dir, t)),
      pop: round(at(L.pop, t)) || 0,
      qpf: round(at(L.qpf, t), 3) || 0,
      snow: round(at(L.snow, t), 3) || 0,
      ice: round(at(L.ice, t), 3) || 0,
      sky: round(at(L.sky, t)),
      thunder: round(at(L.thunder, t)) || 0,
      vis: round(at(L.vis, t), 1),
      type: kind.type,
      fog: kind.fog,
      short: short,
    });
  }
  return out;
}

/** Snow amount → the §6.3 category label: "trace", "< 1 in", "1–3 in", "3–6 in", "6–12 in", "> 12 in". */
function snowCategory(inches) {
  if (!inches || inches < 0.05) return "";
  if (inches < 0.1) return "trace";
  if (inches < 1) return "< 1 in";
  if (inches < 3) return "1–3 in";
  if (inches < 6) return "3–6 in";
  if (inches < 12) return "6–12 in";
  return "> 12 in";
}

/** Hourly rows → one row per local date: hi, lo, pop, rain, snow, ice, thunder, gust, type, short. */
function buildDaily(hourly) {
  var days = [];
  var by = {};
  for (var i = 0; i < hourly.length; i++) {
    var r = hourly[i];
    var l = local(r.t, r.off);
    var d = by[l.date];
    if (!d) {
      d = by[l.date] = { date: l.date, wd: WEEKDAYS[l.weekday], hi: null, lo: null, pop: 0, qpf: 0, snow: 0, ice: 0, thunder: 0, gust: 0, hours: 0, shorts: {}, types: {} };
      days.push(d);
    }
    d.hours++;
    if (r.temp !== null) {
      d.hi = d.hi === null ? r.temp : Math.max(d.hi, r.temp);
      d.lo = d.lo === null ? r.temp : Math.min(d.lo, r.temp);
    }
    d.pop = Math.max(d.pop, r.pop || 0);
    d.qpf += r.qpf || 0;
    d.snow += r.snow || 0;
    d.ice += r.ice || 0;
    d.thunder = Math.max(d.thunder, r.thunder || 0);
    d.gust = Math.max(d.gust, r.gust || 0);
    if (r.type !== "none" && r.pop >= 30) d.types[r.type] = (d.types[r.type] || 0) + 1;
    if (r.short && l.hour >= 7 && l.hour <= 19) d.shorts[r.short] = (d.shorts[r.short] || 0) + 1;
  }
  return days.map(function (d) {
    var type = "none";
    if (d.ice >= 0.01) type = "ice";
    else if (d.snow >= 0.1 && d.qpf - d.snow / 10 > 0.05) type = "mix";
    else if (d.snow >= 0.1) type = "snow";
    else {
      var best = 0;
      for (var k in d.types)
        if (d.types[k] > best) {
          best = d.types[k];
          type = k;
        }
    }
    var short = "";
    var n = 0;
    for (var s in d.shorts)
      if (d.shorts[s] > n) {
        n = d.shorts[s];
        short = s;
      }
    return {
      date: d.date,
      wd: d.wd,
      hi: d.hi,
      lo: d.lo,
      pop: d.pop,
      rain: round(d.qpf, 2),
      snow: round(d.snow, 1),
      snowCat: snowCategory(d.snow),
      ice: round(d.ice, 2),
      thunder: d.thunder,
      gust: round(d.gust),
      type: type,
      short: short,
      partial: d.hours < 20,
    };
  });
}

/** Latest station observation → "now" (null when missing or more than 2 h old). */
function parseObservation(props, nowMs) {
  if (!props || !props.timestamp) return null;
  var t = Date.parse(props.timestamp);
  if (!isFinite(t) || nowMs - t > 2 * HOUR) return null;
  var q = function (o) {
    // NWS QC: V verified, C coarse pass, S screened; Z = no QC; X/Q/B = failed or questioned.
    if (!o || o.value === null || o.value === undefined) return null;
    if (o.qualityControl && "XQB".indexOf(o.qualityControl) >= 0) return null;
    return toUS(o.value, o.unitCode);
  };
  return {
    t: t,
    station: props.stationId || String(props.station || "").split("/").pop(),
    text: String(props.textDescription || ""),
    temp: round(q(props.temperature)),
    dew: round(q(props.dewpoint)),
    rh: round(q(props.relativeHumidity)),
    wind: round(q(props.windSpeed)),
    gust: round(q(props.windGust)),
    pressure: round(q(props.barometricPressure), 1),
    feels: round(q(props.heatIndex) !== null ? q(props.heatIndex) : q(props.windChill)),
  };
}

// ---- upcoming changes (§6.2; shown on Home and the glance, not pushed in R1) -------------------------

/** The next 12 h → [{ kind, at, text }], most urgent first (precip, then wind, thunder, temperature). */
function upcomingChanges(hourly, nowMs) {
  var rows = hourly.filter(function (r) {
    return r.t + HOUR > nowMs && r.t < nowMs + 12 * HOUR;
  });
  var out = [];
  if (!rows.length) return out;
  var cur = rows[0];
  var wet = function (r) {
    return r.pop >= 50 && r.type !== "none";
  };
  var i;
  if (!wet(cur)) {
    for (i = 1; i < rows.length; i++)
      if (wet(rows[i])) {
        out.push({ kind: "precip_start", at: rows[i].t, text: TYPE_WORD[rows[i].type] + " likely from about " + clock(rows[i].t, rows[i].off) + " (" + rows[i].pop + " %)" });
        break;
      }
  } else {
    for (i = 1; i < rows.length; i++)
      if (!wet(rows[i])) {
        out.push({ kind: "precip_end", at: rows[i].t, text: TYPE_WORD[cur.type] + " ending around " + clock(rows[i].t, rows[i].off) });
        break;
      }
  }
  for (i = 1; i < rows.length && rows[i].t < nowMs + 6 * HOUR; i++) {
    var prev = rows[i - 1];
    if (wet(prev) && wet(rows[i]) && prev.type !== rows[i].type && (rows[i].type === "snow" || rows[i].type === "ice" || rows[i].type === "mix")) {
      out.push({ kind: "type_change", at: rows[i].t, text: TYPE_WORD[prev.type] + " turns to " + TYPE_WORD[rows[i].type].toLowerCase() + " around " + clock(rows[i].t, rows[i].off) });
      break;
    }
  }
  for (i = 1; i < rows.length && rows[i].t < nowMs + 6 * HOUR; i++) {
    if (rows[i].gust >= 40 || rows[i].gust - (cur.gust || 0) >= 20) {
      out.push({ kind: "gusts", at: rows[i].t, text: "Gusts to " + rows[i].gust + " mph after " + clock(rows[i].t, rows[i].off) });
      break;
    }
  }
  for (i = 0; i < rows.length && rows[i].t < nowMs + 6 * HOUR; i++) {
    if (rows[i].thunder >= 30) {
      out.push({ kind: "thunder", at: rows[i].t, text: "Thunderstorms possible from " + clock(rows[i].t, rows[i].off) });
      break;
    }
  }
  var wetBefore = rows.some(function (r) {
    return r.t <= nowMs + HOUR && r.qpf > 0;
  });
  for (i = 1; i < rows.length && rows[i].t <= nowMs + 3 * HOUR; i++) {
    var d = rows[i].temp - cur.temp;
    if (Math.abs(d) >= 15) {
      out.push({ kind: "temp", at: rows[i].t, text: (d < 0 ? "Falling" : "Rising") + " to " + rows[i].temp + "° by " + clock(rows[i].t, rows[i].off) });
      break;
    }
    if (wetBefore && cur.temp > 32 && rows[i].temp <= 32) {
      out.push({ kind: "freeze", at: rows[i].t, text: "Falling to " + rows[i].temp + "° by " + clock(rows[i].t, rows[i].off) + "; wet roads may freeze" });
      break;
    }
  }
  for (i = 0; i < rows.length; i++) {
    if (rows[i].feels !== null && rows[i].feels >= 95) {
      out.push({ kind: "heat", at: rows[i].t, text: "Heat index " + rows[i].feels + "° around " + clock(rows[i].t, rows[i].off) });
      break;
    }
    if (rows[i].feels !== null && rows[i].feels <= 0) {
      out.push({ kind: "cold", at: rows[i].t, text: "Wind chill " + rows[i].feels + "° around " + clock(rows[i].t, rows[i].off) });
      break;
    }
  }
  return out;
}

// ---- alerts (§6.1) --------------------------------------------------------------------------------

/** CAP event name → kind. */
function alertKind(event) {
  var e = String(event || "");
  if (/Warning$/i.test(e) || /^Tornado Emergency|^Flash Flood Emergency/i.test(e)) return "warning";
  if (/Watch$/i.test(e)) return "watch";
  if (/Advisory$/i.test(e)) return "advisory";
  return "statement";
}

/** /alerts/active features → normalised alerts (Actual only; tests and exercises dropped). */
function parseAlerts(geo) {
  var out = [];
  var fs = (geo && geo.features) || [];
  for (var i = 0; i < fs.length; i++) {
    var p = fs[i].properties || {};
    if (p.status && p.status !== "Actual") continue;
    if (p.messageType === "Cancel") continue;
    var refs = (p.references || []).map(function (r) {
      return String(r.identifier || r["@id"] || "");
    });
    out.push({
      cap_id: String(p.id || fs[i].id || "").slice(0, 200),
      event: String(p.event || "Alert").slice(0, 120),
      kind: alertKind(p.event),
      severity: String(p.severity || ""),
      urgency: String(p.urgency || ""),
      certainty: String(p.certainty || ""),
      headline: String(p.headline || p.event || "").slice(0, 400),
      description: String(p.description || "").slice(0, 4000),
      instruction: String(p.instruction || "").slice(0, 2000),
      onset: String(p.onset || p.effective || ""),
      ends: String(p.ends || p.expires || ""),
      sent: String(p.sent || ""),
      refs: refs,
    });
  }
  return out;
}

var CORE_ALERT_MAX = 20;

/** A capped plain string: no control characters and no angle brackets, so it can never carry markup (T-112). */
function plainStr(v, max) {
  var s = String(v === null || v === undefined ? "" : v);
  var out = "";
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    out += c < 32 || (c >= 127 && c <= 159) || c === 60 || c === 62 ? " " : s.charAt(i);
  }
  return out.trim().slice(0, max);
}

/**
 * The minimal alert projection synced to the phone in core_forecast.alerts (T-112): identity, kind and
 * timing only. Raw NWS headline / description / instruction are never copied. `active` defaults to true.
 */
function projectCoreAlerts(alerts) {
  var out = [];
  var list = Array.isArray(alerts) ? alerts : [];
  for (var i = 0; i < list.length && out.length < CORE_ALERT_MAX; i++) {
    var a = list[i] || {};
    var capId = plainStr(a.cap_id, 200);
    if (!capId || capId.indexOf("aurora:") === 0) continue;
    out.push({
      cap_id: capId,
      event: plainStr(a.event, 120),
      kind: plainStr(a.kind, 20),
      severity: plainStr(a.severity, 20),
      onset: plainStr(a.onset, 40),
      ends: plainStr(a.ends, 40),
      active: a.active !== false,
    });
  }
  return out;
}

/** Active alerts plus those that ended within the last 24 h (so post-storm checks can fire), sanitized. */
function coreAlertsFor(app, owner, activeAlerts, nowMs) {
  var out = (activeAlerts || []).map(function (a) {
    return { cap_id: a.cap_id, event: a.event, kind: a.kind, severity: a.severity, onset: a.onset, ends: a.ends, active: true };
  });
  var have = {};
  for (var i = 0; i < out.length; i++) have[out[i].cap_id] = true;
  try {
    var ended = app.findRecordsByFilter("weather_alerts", "owner = {:o} && deleted = false && active = false", "-updated", 50, 0, { o: owner });
    for (var j = 0; j < ended.length; j++) {
      var r = ended[j];
      var capId = r.getString("cap_id");
      var end = Date.parse(r.getString("ends"));
      if (have[capId] || !isFinite(end) || end > nowMs || nowMs - end > DAY) continue;
      have[capId] = true;
      out.push({ cap_id: capId, event: r.getString("event"), kind: r.getString("kind"), severity: r.getString("severity"), onset: r.getString("onset"), ends: r.getString("ends"), active: false });
    }
  } catch (_) {
    // best effort: active alerts alone are still projected
  }
  return projectCoreAlerts(out);
}

/** True when the alert is in force at `ms` (onset ≤ ms < ends; open-ended when either is missing). */
function alertCovers(a, ms) {
  var on = Date.parse(a.onset);
  var end = Date.parse(a.ends);
  return (!isFinite(on) || on <= ms) && (!isFinite(end) || ms < end);
}

/**
 * Whether and how to push one alert (§6.1, §6.4, ADR-015). `notified` holds CAP ids already pushed.
 * Returns null (do not push now) or { channel, exempt, update, title, body }.
 * - warnings: `alerts` channel, interrupt quiet hours, exempt from the 3-h budget;
 * - watches: `nudges`, exempt from the budget (Nick 2026-12-02), held during quiet hours;
 * - advisories: `nudges`, budgeted, held during quiet hours; statements are not pushed.
 */
function alertPush(a, notified, settings, inQuiet) {
  if (notified[a.cap_id]) return null;
  if (a.kind === "statement") return null;
  if (a.kind === "warning" && settings.notify_warnings === false) return null;
  if (a.kind !== "warning" && settings.notify_watches === false) return null;
  var channel = a.kind === "warning" ? "alerts" : "nudges";
  if (channel === "nudges" && inQuiet) return null;
  var update = a.refs.some(function (r) {
    return !!notified[r];
  });
  return {
    channel: channel,
    exempt: a.kind === "warning" || a.kind === "watch",
    update: update,
    title: (update ? "Updated: " : "") + a.event,
    body: (a.headline || a.event).slice(0, 200) + " (NWS)",
  };
}

// ---- 15-min slots and verdicts (§3.5, §7.3) -----------------------------------------------------------

var WINTER_ALERT = /(Winter|Ice|Blizzard|Snow|Freezing|Freeze)/i;

/** Outdoor verdict for one slot: [level, reason]. Thresholds are the PRD §7.3 defaults. */
function outdoorVerdict(s, alerts) {
  for (var i = 0; i < alerts.length; i++) if (alerts[i].kind === "warning") return ["warning", alerts[i].event];
  if (s.thunder >= 20) return ["likely", "Thunder " + s.thunder + " %"];
  if (s.pop >= 50 && s.type !== "none") return ["likely", TYPE_WORD[s.type] + " " + s.pop + " %"];
  if (s.qpf * 4 >= 0.1) return ["likely", "Rain " + round(s.qpf * 4, 2) + " in/h"];
  if (s.gust >= 35) return ["likely", "Gusts " + s.gust + " mph"];
  if (s.feels !== null && s.feels >= 95) return ["likely", "Heat index " + s.feels + "°"];
  if (s.feels !== null && s.feels <= 10) return ["likely", "Wind chill " + s.feels + "°"];
  if (s.pop >= 30 && s.type !== "none") return ["heads_up", TYPE_WORD[s.type] + " " + s.pop + " %"];
  if (s.thunder >= 10) return ["heads_up", "Thunder " + s.thunder + " %"];
  if (s.gust >= 25) return ["heads_up", "Gusts " + s.gust + " mph"];
  return ["ok", ""];
}

/** Drive verdict for one slot (§7.3 travel): snow, ice, fog/visibility and winter alerts. */
function driveVerdict(s, alerts) {
  for (var i = 0; i < alerts.length; i++) {
    if (WINTER_ALERT.test(alerts[i].event) || /Fog|Flood|Wind/i.test(alerts[i].event)) return [alerts[i].kind === "warning" ? "warning" : "likely", alerts[i].event];
  }
  if (s.ice > 0) return ["likely", "Freezing rain"];
  if (s.snow * 4 >= 0.25) return ["likely", "Snow " + round(s.snow * 4, 1) + " in/h"];
  if (s.vis !== null && s.vis < 0.25) return ["likely", "Fog, visibility under ¼ mi"];
  if (s.snow > 0 || (s.type === "snow" && s.pop >= 30)) return ["heads_up", "Snow " + s.pop + " %"];
  if (s.type === "mix" && s.pop >= 30) return ["heads_up", "Wintry mix " + s.pop + " %"];
  if (s.vis !== null && s.vis < 1) return ["heads_up", "Visibility " + s.vis + " mi"];
  return ["ok", ""];
}

function lerp(a, b, f) {
  if (a === null || a === undefined) return b;
  if (b === null || b === undefined) return a;
  return Math.round(a + (b - a) * f);
}

/**
 * Hourly rows + active alerts → core_forecast days: [{ date, slots }] for `dates` (local YYYY-MM-DD).
 * 96 slots a day (92 or 100 on DST days). Temperature and feels-like are interpolated between hours;
 * precipitation, wind and PoP come from the containing hour (NWS is hourly, so `src` is "nws").
 */
function buildSlots(hourly, alerts, dates) {
  var want = {};
  for (var d = 0; d < dates.length; d++) want[dates[d]] = [];
  for (var i = 0; i < hourly.length; i++) {
    var h = hourly[i];
    var next = hourly[i + 1];
    for (var q = 0; q < 4; q++) {
      var t = h.t + q * 15 * MIN;
      var off = h.off;
      var l = local(t, off);
      if (!want[l.date]) continue;
      var f = q / 4;
      var s = {
        t: isoLocal(t, off),
        temp: next ? lerp(h.temp, next.temp, f) : h.temp,
        feels: next ? lerp(h.feels, next.feels, f) : h.feels,
        pop: h.pop,
        type: h.type,
        rate: h.qpf >= 0.3 ? "heavy" : h.qpf >= 0.1 ? "moderate" : h.qpf > 0 ? "light" : "none",
        qpf: round(h.qpf / 4, 3),
        snow: round(h.snow / 4, 3),
        ice: round(h.ice / 4, 3),
        gust: h.gust,
        thunder: h.thunder,
        sky: h.sky,
        vis: h.vis,
        src: "nws",
      };
      var active = alerts.filter(function (a) {
        return alertCovers(a, t);
      });
      var o = outdoorVerdict(s, active);
      var v = driveVerdict(s, active);
      s.out = o[0];
      s.out_why = o[1];
      s.drive = v[0];
      s.drive_why = v[1];
      want[l.date].push(s);
    }
  }
  return dates.map(function (date) {
    return { date: date, slots: want[date] };
  });
}

// ---- Today glance (§3.4) --------------------------------------------------------------------------

function cap(s, n) {
  s = String(s || "");
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

/** The `weather/now` glance. `now` is the station observation (may be null), `hour0` the current hour. */
function nowGlance(date, now, hour0, changes, activeAlerts, fetchedMs, offsetMin, fallback) {
  var temp = now && now.temp !== null ? now.temp : hour0 ? hour0.temp : null;
  var cond = (now && now.text) || (hour0 && hour0.short) || "";
  var warning = null;
  for (var i = 0; i < activeAlerts.length; i++) {
    var k = activeAlerts[i].kind;
    if (k === "warning" && (!warning || warning.kind !== "warning")) warning = activeAlerts[i];
    else if (k === "watch" && !warning) warning = activeAlerts[i];
  }
  var lead = warning ? warning.event : changes.length ? changes[0].text : "";
  var src = (now && now.temp !== null ? now.station : "NWS") + " " + clock(fetchedMs, offsetMin);
  return {
    app_id: "weather",
    key: "now",
    date: date,
    title: cap((temp === null ? "" : temp + "° ") + cond, 60) || "Weather",
    value: temp,
    unit: "°F",
    target: null,
    detail: cap((lead ? lead + " · " : "") + (fallback ? "Milford, MA · " : "") + src, 120),
    deep_link: "superapp://weather",
  };
}

// ---- week outlook changes (§6.3) ------------------------------------------------------------------

/**
 * Compares the 7-day outlook with a baseline (`{ date: day }`). A change is reported when a day gains
 * or loses precipitation (PoP crosses 40 %), its snow category changes, rain changes by ≥ 0.5 in, ice
 * appears, or the type changes. Returns [{ date, wd, text, up }]; `up` means worse.
 */
function diffOutlook(baseline, daily) {
  var out = [];
  if (!baseline) return out;
  for (var i = 0; i < daily.length; i++) {
    var d = daily[i];
    var b = baseline[d.date];
    if (!b || d.partial) continue;
    var wasWet = b.pop >= 40;
    var isWet = d.pop >= 40;
    if (isWet !== wasWet) {
      out.push({ date: d.date, wd: d.wd, text: isWet ? TYPE_WORD[d.type === "none" ? "rain" : d.type] + " now likely " + d.wd + " (" + d.pop + " %)" : d.wd + " now looks dry (was " + b.pop + " %)", up: isWet });
      continue;
    }
    if (d.snowCat !== b.snowCat && (d.snowCat || b.snowCat)) {
      out.push({ date: d.date, wd: d.wd, text: d.wd + " snow now " + (d.snowCat || "none") + " (was " + (b.snowCat || "none") + ")", up: (d.snow || 0) > (b.snow || 0) });
      continue;
    }
    if (d.ice >= 0.01 && !(b.ice >= 0.01)) {
      out.push({ date: d.date, wd: d.wd, text: "Ice now possible " + d.wd, up: true });
      continue;
    }
    if (Math.abs((d.rain || 0) - (b.rain || 0)) >= 0.5) {
      out.push({ date: d.date, wd: d.wd, text: d.wd + " rain now " + d.rain + " in (was " + b.rain + " in)", up: d.rain > b.rain });
      continue;
    }
    if (isWet && wasWet && d.type !== b.type && d.type !== "none" && b.type !== "none") {
      out.push({ date: d.date, wd: d.wd, text: d.wd + " now " + TYPE_WORD[d.type].toLowerCase() + " (was " + TYPE_WORD[b.type].toLowerCase() + ")", up: d.type !== "rain" });
    }
  }
  return out;
}

function baselineOf(daily) {
  var b = {};
  for (var i = 0; i < daily.length; i++) {
    var d = daily[i];
    b[d.date] = { pop: d.pop, rain: d.rain, snow: d.snow, snowCat: d.snowCat, ice: d.ice, type: d.type };
  }
  return b;
}

/** Push an outlook change outside the brief only for worsening days within 48 h, once a local day. */
function outlookPush(changes, nowMs, offsetMin, lastPushDate) {
  var today = local(nowMs, offsetMin).date;
  if (lastPushDate === today) return null;
  var soon = local(nowMs + 48 * HOUR, offsetMin).date;
  var hits = changes.filter(function (c) {
    return c.up && c.date >= today && c.date <= soon;
  });
  if (!hits.length) return null;
  return { title: "Forecast change", body: cap(hits.map(function (c) { return c.text; }).join(". "), 200), date: today };
}

// ---- the 7 pm brief (§5) --------------------------------------------------------------------------

/**
 * Is the brief due? Fires once per local date (date in the zone in force when it fires), at or after
 * the brief time and within 3 h of it, and never within 20 h of the last brief (travel west, WX-2).
 */
function briefDue(nowMs, offsetMin, settings, lastBrief) {
  if (settings.brief_enabled === false) return null;
  var l = local(nowMs, offsetMin);
  var at = hhmmToMin(settings.brief_time, 19 * 60);
  var m = l.hour * 60 + l.minute;
  if (m < at || m >= at + BRIEF_WINDOW_MS / MIN) return null;
  if (lastBrief) {
    if (lastBrief.date === l.date) return null;
    var sent = Date.parse(lastBrief.sent_at);
    if (isFinite(sent) && nowMs - sent < BRIEF_MIN_GAP_MS) return null;
  }
  return l.date;
}

/** Contiguous wet hours (PoP ≥ 50 %) on a day between 6 am and 11 pm → "rain 2–5 pm (70 %)". */
function wetWindow(hourly, date) {
  var rows = hourly.filter(function (r) {
    var l = local(r.t, r.off);
    return l.date === date && l.hour >= 6 && l.hour <= 23;
  });
  var start = null;
  var end = null;
  var pop = 0;
  var type = "rain";
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].pop >= 50 && rows[i].type !== "none") {
      if (start === null) {
        start = rows[i];
        type = rows[i].type;
      }
      end = rows[i];
      pop = Math.max(pop, rows[i].pop);
    } else if (start !== null) break;
  }
  if (start === null) return "";
  var a = clock(start.t, start.off);
  var b = clock(end.t + HOUR, end.off);
  return TYPE_WORD[type].toLowerCase() + " " + a.replace(/ (am|pm)$/, b.slice(-3) === a.slice(-3) ? "" : " $1") + "–" + b + " (" + pop + " %)";
}

/**
 * Builds the brief for local date `date` (the evening it is sent): tomorrow at a glance, its hourly
 * strip 6 am–11 pm, the week's rain and snow with changes since the last brief, and active alerts.
 * Returns { title, body (≤ 2 lines), content, baseline }.
 */
function buildBrief(date, hourly, daily, alerts, prevBaseline, placeName, fallback) {
  var tomorrowIdx = -1;
  for (var i = 0; i < daily.length; i++)
    if (daily[i].date > date) {
      tomorrowIdx = i;
      break;
    }
  var tm = tomorrowIdx >= 0 ? daily[tomorrowIdx] : null;
  var changes = diffOutlook(prevBaseline, daily);
  var byDate = {};
  for (var c = 0; c < changes.length; c++) byDate[changes[c].date] = changes[c];
  var week = daily
    .filter(function (d) {
      return d.date > date;
    })
    .map(function (d) {
      var ch = byDate[d.date];
      return { date: d.date, wd: d.wd, hi: d.hi, lo: d.lo, type: d.type, pop: d.pop, rain: d.rain, snowCat: d.snowCat, ice: d.ice, short: d.short, change: ch ? { text: ch.text, up: ch.up } : null };
    });
  var parts = [];
  var window = tm ? wetWindow(hourly, tm.date) : "";
  if (tm) parts.push("Tomorrow: " + tm.hi + "°/" + tm.lo + "°" + (window ? ", " + window : tm.short ? ", " + tm.short.toLowerCase() : ""));
  var worse = changes.filter(function (x) {
    return x.up;
  });
  if (worse.length) parts.push(worse[0].text + " ↑");
  else {
    for (var w = 1; w < week.length; w++)
      if (week[w].snowCat && week[w].snowCat !== "trace") {
        parts.push("Snow " + week[w].wd + " " + week[w].snowCat);
        break;
      }
  }
  var activeWarn = alerts.filter(function (a) {
    return a.kind === "warning" || a.kind === "watch";
  });
  if (activeWarn.length) parts.push(activeWarn[0].event + " in effect");
  var strip = tm
    ? hourly
        .filter(function (r) {
          var l = local(r.t, r.off);
          return l.date === tm.date && l.hour >= 6 && l.hour <= 23;
        })
        .map(function (r) {
          return { t: r.t, off: r.off, temp: r.temp, pop: r.pop, type: r.type, wind: r.wind, gust: r.gust };
        })
    : [];
  return {
    title: tm ? "Tomorrow " + tm.hi + "°/" + tm.lo + "°" + (tm.short ? " · " + tm.short : "") : "Weather brief",
    body: cap(parts.join(". ") + (parts.length ? "." : ""), 240),
    content: {
      date: date,
      place: placeName,
      fallback: !!fallback,
      tomorrow: tm ? { date: tm.date, wd: tm.wd, hi: tm.hi, lo: tm.lo, pop: tm.pop, type: tm.type, short: tm.short, window: window, hourly: strip } : null,
      week: week,
      alerts: alerts.map(function (a) {
        return { event: a.event, kind: a.kind, headline: a.headline, ends: a.ends };
      }),
    },
    baseline: baselineOf(daily),
  };
}

// ---- aurora (SA-2026-017 CA-19, THREAT_MODEL T-108) -----------------------------------------------------

// NOAA SWPC planetary K-index forecast: public, no key, fixed host, no request data about the owner.
var KP_URL = "https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json";
var KP_MAX_BYTES = 256 * 1024;
var KP_MIN = 5; // Milford / New England visibility threshold (G1 storm)
var KP_CACHE_MS = 30 * MIN;
var KP_SLOT_MS = 3 * HOUR;

/**
 * SWPC forecast JSON → [{ start, kp }] for predicted slots with an integer Kp ≥ KP_MIN. Accepts the
 * array-of-arrays form (first row is the header) and the array-of-objects form. Anything else is dropped;
 * no text from the feed is ever kept, only the validated number and the slot time (T-108).
 */
function parseKpForecast(json) {
  var out = [];
  if (!Array.isArray(json)) return out;
  var cols = null;
  for (var i = 0; i < json.length; i++) {
    var r = json[i];
    var time;
    var kp;
    var kind;
    if (Array.isArray(r)) {
      if (!cols) {
        cols = { time: r.indexOf("time_tag"), kp: r.indexOf("kp"), obs: r.indexOf("observed") };
        if (cols.time < 0 || cols.kp < 0) return [];
        continue;
      }
      time = r[cols.time];
      kp = r[cols.kp];
      kind = cols.obs >= 0 ? r[cols.obs] : "predicted";
    } else if (r && typeof r === "object") {
      time = r.time_tag;
      kp = r.kp;
      kind = r.observed || "predicted";
    } else continue;
    if (kind !== "predicted") continue;
    var start = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(String(time || "")) ? Date.parse(String(time).replace(" ", "T") + (String(time).length === 16 ? ":00" : "") + "Z") : NaN;
    var k = Math.floor(Number(kp) + 1e-6); // 4.67 is "5-", not yet Kp 5
    if (!isFinite(start) || !isFinite(k) || k < KP_MIN || k > 9) continue;
    out.push({ start: start, kp: k });
  }
  out.sort(function (a, b) {
    return a.start - b.start;
  });
  return out;
}

/**
 * Storm slots → evening windows [{ start, end, kp }] that are still ahead of `nowMs` and fall in local
 * darkness (6 pm – 5 am at `offsetMin`): you cannot see the aurora by day. Contiguous slots join; kp is the max.
 */
function auroraWindows(slots, nowMs, offsetMin) {
  var out = [];
  var cur = null;
  for (var i = 0; i < slots.length; i++) {
    var s = slots[i];
    var end = s.start + KP_SLOT_MS;
    if (end <= nowMs) continue;
    var h = local(s.start, offsetMin).hour;
    if (h >= 5 && h < 18) {
      cur = null;
      continue;
    }
    if (cur && s.start <= cur.end) {
      cur.end = end;
      cur.kp = Math.max(cur.kp, s.kp);
    } else {
      cur = { start: s.start, end: end, kp: s.kp };
      out.push(cur);
    }
  }
  return out;
}

/** GET the SWPC forecast: fixed host, 10 s timeout, ≤ 256 KB, generic UA, cached 30 min. Throws on any failure. */
function fetchKp(app, nowMs) {
  var cache = app.store().get("weather.kp") || null;
  if (cache && nowMs - cache.at < KP_CACHE_MS) return cache.slots;
  var res = $http.send({ url: KP_URL, method: "GET", timeout: 10, headers: { "User-Agent": UA, Accept: "application/json" } });
  if (res.statusCode < 200 || res.statusCode >= 300) throw new Error("SWPC HTTP " + res.statusCode);
  var raw = String(res.raw || "");
  if (raw.length > KP_MAX_BYTES) throw new Error("SWPC response too large");
  var slots = parseKpForecast(JSON.parse(raw));
  app.store().set("weather.kp", { at: nowMs, slots: slots });
  return slots;
}

/**
 * Stores each upcoming storm window as a `statement` alert `Aurora Kp N`
 * (cap_id `aurora:<start ISO>`); earlier aurora records no longer predicted are deactivated. The shell
 * renders only the integer Kp and the time (never any feed text).
 */
function refreshAurora(app, hash, owner, nowMs, off) {
  var lib = require(__hooks + "/lib/agenda-core.js");
  var wins = auroraWindows(fetchKp(app, nowMs), nowMs, off);
  var seen = {};
  for (var i = 0; i < wins.length; i++) {
    var w = wins[i];
    var iso = new Date(w.start).toISOString();
    var id = lib.projectedId(hash, owner, "weather:aurora:" + iso);
    seen[id] = true;
    save(app, "weather_alerts", id, owner, {
      cap_id: "aurora:" + iso,
      event: "Aurora Kp " + w.kp,
      kind: "statement",
      headline: "Possible Northern Lights",
      onset: iso,
      ends: new Date(w.end).toISOString(),
      active: true,
    });
  }
  var old = app.findRecordsByFilter("weather_alerts", "owner = {:o} && active = true && cap_id ~ 'aurora:'", "", 100, 0, { o: owner });
  for (var k = 0; k < old.length; k++) {
    if (!seen[old[k].id]) {
      old[k].set("active", false);
      app.save(old[k]);
    }
  }
  return wins.length;
}

// ---- air quality, pollen and pressure (SA-2026-019 EW-3/EW-4, THREAT_MODEL T-113) ----------------------------

// Open-Meteo air quality: public, no key, fixed host. Only 0.01°-rounded coordinates leave the mini PC.
var AQ_HOST = "https://air-quality-api.open-meteo.com/v1/air-quality";
var AQ_MAX_BYTES = 256 * 1024;
var AQ_CACHE_MS = 3 * HOUR;
var AQ_HOURLY = "us_aqi,pm2_5,alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,olive_pollen,ragweed_pollen";

/** Request URL for a place: fixed host, coordinates rounded to 0.01°, hourly variables for today only. */
function airQualityUrl(lat, lon) {
  return AQ_HOST + "?latitude=" + roundCoord(lat) + "&longitude=" + roundCoord(lon) + "&hourly=" + AQ_HOURLY + "&timezone=auto&forecast_days=1";
}

function maxOf(arr, lo, hi) {
  var best = null;
  if (!Array.isArray(arr)) return best;
  for (var i = 0; i < arr.length; i++) {
    var v = arr[i];
    if (typeof v !== "number" || !isFinite(v)) continue;
    v = Math.min(hi, Math.max(lo, v));
    if (best === null || v > best) best = v;
  }
  return best;
}

function maxAcross(hourly, keys, hi) {
  var best = null;
  for (var i = 0; i < keys.length; i++) {
    var m = maxOf(hourly[keys[i]], 0, hi);
    if (m !== null && (best === null || m > best)) best = m;
  }
  return best === null ? 0 : round(best, 1);
}

/**
 * Open-Meteo response text → { us_aqi, pm2_5, pollen_tree, pollen_grass, pollen_weed, mold } (daily maxima,
 * clamped to the collection ranges). Throws on an oversized payload or malformed JSON. Only finite numbers
 * are read; no text from the feed is ever kept (T-113). Open-Meteo has no mold index, so mold is 0.
 */
function parseAirQuality(raw, maxBytes) {
  var s = String(raw === null || raw === undefined ? "" : raw);
  if (s.length > (maxBytes === undefined ? AQ_MAX_BYTES : maxBytes)) throw new Error("air quality response too large");
  var json = JSON.parse(s);
  var h = json && typeof json === "object" && json.hourly && typeof json.hourly === "object" ? json.hourly : null;
  if (!h) throw new Error("air quality response has no hourly data");
  var aqi = maxOf(h.us_aqi, 0, 500);
  var pm = maxOf(h.pm2_5, 0, 1000);
  return {
    us_aqi: aqi === null ? null : round(aqi, 0),
    pm2_5: pm === null ? null : round(pm, 1),
    pollen_tree: maxAcross(h, ["alder_pollen", "birch_pollen", "olive_pollen"], 10000),
    pollen_grass: maxAcross(h, ["grass_pollen"], 10000),
    pollen_weed: maxAcross(h, ["mugwort_pollen", "ragweed_pollen"], 10000),
    mold: 0,
  };
}

/** 24 h barometric pressure change in hPa, one decimal; null when either reading is missing. */
function computePressureDelta(currentHpa, prevHpa) {
  if (currentHpa === null || currentHpa === undefined || currentHpa === "" || prevHpa === null || prevHpa === undefined || prevHpa === "") return null;
  var a = Number(currentHpa);
  var b = Number(prevHpa);
  if (!isFinite(a) || !isFinite(b)) return null;
  return round(a - b, 1);
}

function fetchAirQuality(app, place, nowMs) {
  var url = airQualityUrl(place.lat, place.lon);
  var key = "weather.aq." + url;
  var cache = app.store().get(key) || null;
  if (cache && nowMs - cache.at < AQ_CACHE_MS) return cache.aq;
  var res = $http.send({ url: url, method: "GET", timeout: 10, headers: { "User-Agent": UA, Accept: "application/json" } });
  if (res.statusCode < 200 || res.statusCode >= 300) throw new Error("Open-Meteo HTTP " + res.statusCode);
  var aq = parseAirQuality(String(res.raw || ""), AQ_MAX_BYTES);
  app.store().set(key, { at: nowMs, aq: aq });
  return aq;
}

function prevDate(date) {
  var p = date.split("-");
  return new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]) - 1)).toISOString().slice(0, 10);
}

/**
 * Stores today's core_air_quality row for the owner (server-derived, numbers only). The 24 h pressure delta
 * is today's station pressure minus the value stored on yesterday's row. Throws on any fetch/parse failure;
 * the caller wraps it in guarded() so weather sync never depends on it.
 */
function refreshAirQuality(app, hash, owner, place, today, obs, nowMs) {
  var lib = require(__hooks + "/lib/agenda-core.js");
  var aq = fetchAirQuality(app, place, nowMs);
  var pressure = obs && typeof obs.pressure === "number" && isFinite(obs.pressure) && obs.pressure >= 800 && obs.pressure <= 1150 ? obs.pressure : null;
  var prev = null;
  try {
    var y = app.findRecordById("core_air_quality", lib.projectedId(hash, owner, "aq:" + prevDate(today)));
    if (!y.getBool("deleted") && y.getString("pressure_hpa") !== "") prev = y.getFloat("pressure_hpa");
  } catch (_) {
    prev = null;
  }
  var delta = computePressureDelta(pressure, prev);
  if (delta !== null && (delta < -200 || delta > 200)) delta = null;
  var id = lib.projectedId(hash, owner, "aq:" + today);
  var rec;
  try {
    rec = app.findRecordById("core_air_quality", id);
    rec.set("version", rec.getInt("version") + 1);
  } catch (_) {
    rec = new Record(app.findCollectionByNameOrId("core_air_quality"));
    rec.set("id", id);
    rec.set("owner", owner);
    rec.set("version", 1);
  }
  rec.set("date", today);
  rec.set("us_aqi", aq.us_aqi);
  rec.set("pm2_5", aq.pm2_5);
  rec.set("pollen_tree", aq.pollen_tree);
  rec.set("pollen_grass", aq.pollen_grass);
  rec.set("pollen_weed", aq.pollen_weed);
  rec.set("mold", aq.mold);
  rec.set("pressure_hpa", pressure);
  rec.set("pressure_delta_24h", delta);
  rec.set("fetched_at", new Date(nowMs).toISOString());
  rec.set("deleted", false);
  app.save(rec);
  return rec;
}

function isAurora(a) {
  return String((a && a.cap_id) || "").indexOf("aurora:") === 0;
}

// ---- place resolution (§3.3) ------------------------------------------------------------------------

/** The current place, or the Milford fallback when there is none or its fix is older than 24 h. */
function resolvePlace(place, nowMs) {
  if (place && place.source !== "fallback") {
    var at = Date.parse(place.located_at);
    if (isFinite(at) && nowMs - at <= LOCATION_MAX_AGE_MS) return { name: place.name || "Current location", lat: roundCoord(place.lat), lon: roundCoord(place.lon), fallback: false };
  }
  return { name: FALLBACK.name, lat: FALLBACK.lat, lon: FALLBACK.lon, fallback: true };
}

// ---- PocketBase adapter -----------------------------------------------------------------------------

/** GET a NWS URL as JSON. Conditional (If-Modified-Since) with an in-memory cache, so 15-min polls are cheap. */
function nws(app, path) {
  var url = API + path;
  var cache = app.store().get("weather.http." + url) || null;
  var headers = { "User-Agent": UA, Accept: "application/geo+json" };
  if (cache && cache.lastModified) headers["If-Modified-Since"] = cache.lastModified;
  var res = $http.send({ url: url, method: "GET", timeout: 20, headers: headers });
  if (res.statusCode === 304 && cache) return cache.json;
  if (res.statusCode < 200 || res.statusCode >= 300) throw new Error("NWS HTTP " + res.statusCode + " " + path.split("?")[0].split("/").slice(0, 2).join("/"));
  var json = res.json;
  var lm = res.headers && (res.headers["Last-Modified"] || res.headers["last-modified"]);
  var lmv = Array.isArray(lm) ? lm[0] : lm;
  app.store().set("weather.http." + url, { lastModified: lmv || "", json: json });
  return json;
}

function save(app, collection, id, owner, fields) {
  var rec;
  try {
    rec = app.findRecordById(collection, id);
  } catch (_) {
    rec = new Record(app.findCollectionByNameOrId(collection));
    rec.set("id", id);
    rec.set("owner", owner);
  }
  for (var k in fields) rec.set(k, fields[k]);
  rec.set("deleted", false);
  app.save(rec);
  return rec;
}

function one(app, collection, owner, filter, sort) {
  var r = app.findRecordsByFilter(collection, "owner = {:o} && deleted = false" + (filter ? " && " + filter : ""), sort || "-updated", 1, 0, { o: owner });
  return r.length ? r[0] : null;
}

var JSON_FIELDS = ["grid", "now", "changes", "hourly", "daily", "baseline", "refs", "content", "slots", "alerts"];

/** A record as a plain object. JSON fields export as raw bytes in the JSVM, so they are re-read as text. */
function plain(rec) {
  if (!rec) return null;
  var o = JSON.parse(JSON.stringify(rec.publicExport()));
  for (var i = 0; i < JSON_FIELDS.length; i++) {
    var k = JSON_FIELDS[i];
    if (!(k in o)) continue;
    var raw = rec.getString(k);
    try {
      o[k] = raw ? JSON.parse(raw) : null;
    } catch (_) {
      o[k] = null;
    }
  }
  return o;
}

function settingsOf(app, owner) {
  var s = plain(one(app, "weather_settings", owner));
  return s || {};
}

function push(app, owner, msg) {
  return require(__hooks + "/lib/notify-core.js").pushToOwner(app, owner, msg);
}

/** Owners with a current place: everyone who has opened the weather app. */
function owners(app) {
  var o = {};
  var rs = app.findRecordsByFilter("weather_places", "current = true && deleted = false", "", 2000, 0);
  for (var i = 0; i < rs.length; i++) o[rs[i].getString("owner")] = true;
  return Object.keys(o);
}

function gridFor(app, place) {
  var key = "weather.grid." + place.lat + "," + place.lon;
  var g = app.store().get(key);
  if (g) return g;
  var p = nws(app, "/points/" + place.lat + "," + place.lon).properties;
  var st = nws(app, "/gridpoints/" + p.gridId + "/" + p.gridX + "," + p.gridY + "/stations?limit=3");
  g = {
    wfo: p.gridId,
    x: p.gridX,
    y: p.gridY,
    tz: p.timeZone,
    stations: ((st && st.features) || []).slice(0, 3).map(function (f) {
      return f.properties.stationIdentifier;
    }),
  };
  app.store().set(key, g);
  return g;
}

/**
 * Refresh one owner (every 15 min; Nick 2026-12-02): forecast, observation, alerts; writes the
 * snapshot, the glance, core_forecast slots and alerts, then pushes alerts and outlook changes.
 */
function refreshOwner(app, hash, owner, nowMs) {
  var lib = require(__hooks + "/lib/agenda-core.js");
  var placeRec = one(app, "weather_places", owner, "current = true");
  var place = resolvePlace(plain(placeRec), nowMs);
  var snapId = lib.projectedId(hash, owner, "weather:snapshot");
  var g = gridFor(app, place);
  var base = "/gridpoints/" + g.wfo + "/" + g.x + "," + g.y;
  var gridProps = nws(app, base).properties;
  var hourlyProps = nws(app, base + "/forecast/hourly").properties;
  var hourly7 = buildHourly(gridProps, hourlyProps, nowMs, 168);
  if (!hourly7.length) throw new Error("empty forecast");
  var off = hourly7[0].off;
  var obs = null;
  for (var i = 0; i < g.stations.length && !obs; i++) {
    try {
      obs = parseObservation(nws(app, "/stations/" + g.stations[i] + "/observations/latest").properties, nowMs);
    } catch (_) {
      // try the next station
    }
  }
  var alerts = refreshAlerts(app, hash, owner, place, nowMs, off);
  var active = alerts.filter(function (a) {
    return alertCovers(a, nowMs);
  });
  var daily = buildDaily(hourly7);
  var changes = upcomingChanges(hourly7, nowMs);
  var settings = settingsOf(app, owner);

  // Outlook (§6.3): baseline from the last push or brief; push worsening days within 48 h.
  var prev = plain(one(app, "weather_snapshots", owner));
  var baseline = prev && prev.baseline && prev.baseline.days ? prev.baseline : { days: baselineOf(daily), pushed: "" };
  var diff = diffOutlook(baseline.days, daily);
  if (settings.notify_outlook !== false && !inQuietHours(settings, nowMs, off)) {
    var op = outlookPush(diff, nowMs, off, baseline.pushed);
    if (op) {
      push(app, owner, { app: "weather", appName: "Weather", title: op.title, body: op.body, channel: "nudges", id: "outlook:" + op.date, click: "superapp://weather" });
      baseline = { days: baselineOf(daily), pushed: op.date };
    }
  }

  save(app, "weather_snapshots", snapId, owner, {
    place: placeRec ? placeRec.id : "",
    place_name: place.name,
    fallback: place.fallback,
    fetched_at: new Date(nowMs).toISOString(),
    issued_at: String(gridProps.updateTime || ""),
    grid: { wfo: g.wfo, x: g.x, y: g.y, tz: g.tz, station: obs ? obs.station : "", offsetMin: off },
    now: obs,
    changes: changes,
    hourly: hourly7.slice(0, 48),
    daily: daily,
    baseline: baseline,
    error: "",
  });

  var today = local(nowMs, off).date;
  var tomorrow = local(nowMs + DAY, off).date;
  lib.upsertGlance(app, hash, owner, "weather:now:" + today, nowGlance(today, obs, hourly7[0], changes, active, nowMs, off, place.fallback));
  var days = buildSlots(hourly7, alerts, [today, tomorrow]);
  for (var d = 0; d < days.length; d++) {
    var forecastFields = {
      app_id: "weather",
      date: days[d].date,
      place_name: place.name,
      issued_at: String(gridProps.updateTime || ""),
      slots: days[d].slots,
    };
    // Today's row also carries the 7-day numeric outlook and the sanitized alerts (HD-9, T-112).
    if (days[d].date === today) {
      forecastFields.daily = daily;
      forecastFields.alerts = coreAlertsFor(app, owner, alerts, nowMs);
    }
    save(app, "core_forecast", lib.projectedId(hash, owner, "forecast:" + days[d].date), owner, forecastFields);
  }
  // CA-19: aurora is an enhancement, never a dependency: a SWPC failure changes nothing else.
  guarded("aurora", function () {
    refreshAurora(app, hash, owner, nowMs, off);
  });
  // EW-3/EW-4: air quality and pressure delta are an enhancement too; failure never blocks the weather sync.
  guarded("air_quality", function () {
    refreshAirQuality(app, hash, owner, place, today, obs, nowMs);
  });
  return { hours: hourly7.length, alerts: active.length, fallback: place.fallback };
}

function inQuietHours(settings, nowMs, off) {
  var l = local(nowMs, off);
  return inWindow(l.hour * 60 + l.minute, hhmmToMin(settings.quiet_start, 22 * 60), hhmmToMin(settings.quiet_end, 7 * 60));
}

/** Alerts for the owner's place (every 5 min and on refresh): store, expire, push (§6.1). */
function refreshAlerts(app, hash, owner, place, nowMs, off) {
  var lib = require(__hooks + "/lib/agenda-core.js");
  if (!place) place = resolvePlace(plain(one(app, "weather_places", owner, "current = true")), nowMs);
  if (off === undefined) {
    var snap = plain(one(app, "weather_snapshots", owner));
    off = snap && snap.grid && typeof snap.grid.offsetMin === "number" ? snap.grid.offsetMin : FALLBACK.offsetMin;
  }
  var alerts = parseAlerts(nws(app, "/alerts/active?point=" + place.lat + "," + place.lon));
  var settings = settingsOf(app, owner);
  var quiet = inQuietHours(settings, nowMs, off);
  var notified = {};
  var known = app.findRecordsByFilter("weather_alerts", "owner = {:o} && notified_at != ''", "-updated", 500, 0, { o: owner });
  for (var k = 0; k < known.length; k++) notified[known[k].getString("cap_id")] = true;
  var seen = {};
  for (var i = 0; i < alerts.length; i++) {
    var a = alerts[i];
    var id = lib.projectedId(hash, owner, "weather:alert:" + a.cap_id);
    seen[id] = true;
    var fields = { cap_id: a.cap_id, event: a.event, kind: a.kind, severity: a.severity, urgency: a.urgency, certainty: a.certainty, headline: a.headline, description: a.description, instruction: a.instruction, onset: a.onset, ends: a.ends, sent: a.sent, active: true, refs: a.refs };
    var p = alertPush(a, notified, settings, quiet);
    if (p) {
      var r = push(app, owner, { app: "weather", appName: "Weather", title: p.title, body: p.body, channel: p.channel, exempt: p.exempt, id: "alert:" + a.cap_id, click: "superapp://weather" });
      // A failed push leaves notified_at empty, so the next 5-min poll retries it.
      if (r && (r.sent > 0 || r.devices === 0)) {
        fields.notified_at = new Date(nowMs).toISOString();
        notified[a.cap_id] = true;
      }
    }
    save(app, "weather_alerts", id, owner, fields);
  }
  var stale = app.findRecordsByFilter("weather_alerts", "owner = {:o} && active = true", "", 500, 0, { o: owner });
  for (var s = 0; s < stale.length; s++) {
    if (!seen[stale[s].id] && !isAurora({ cap_id: stale[s].getString("cap_id") })) {
      stale[s].set("active", false);
      app.save(stale[s]);
    }
  }
  // Keep today's core_forecast.alerts fresh between 15-min refreshes (best effort; the row may not exist yet).
  guarded("core_alerts", function () {
    var today = local(nowMs, off).date;
    var row;
    try {
      row = app.findRecordById("core_forecast", lib.projectedId(hash, owner, "forecast:" + today));
    } catch (_) {
      return;
    }
    row.set("alerts", coreAlertsFor(app, owner, alerts, nowMs));
    app.save(row);
  });
  return alerts;
}

/** The brief cron (every minute): build and push the brief when due (§5). */
function maybeBrief(app, hash, owner, nowMs) {
  var lib = require(__hooks + "/lib/agenda-core.js");
  var snap = plain(one(app, "weather_snapshots", owner));
  if (!snap || !snap.hourly || !snap.hourly.length) return null;
  var off = snap.grid && typeof snap.grid.offsetMin === "number" ? snap.grid.offsetMin : FALLBACK.offsetMin;
  var settings = settingsOf(app, owner);
  var last = plain(one(app, "weather_briefs", owner, "", "-sent_at"));
  var date = briefDue(nowMs, off, settings, last);
  if (!date) return null;
  if (inQuietHours(settings, nowMs, off)) return null; // a brief moved into quiet hours waits (ADR-015 #3)
  var alerts = app.findRecordsByFilter("weather_alerts", "owner = {:o} && deleted = false && active = true", "", 50, 0, { o: owner }).map(plain).filter(function (a) {
    return !isAurora(a);
  });
  var prevBaseline = last && last.content && last.content.baseline ? last.content.baseline : snap.baseline ? snap.baseline.days : null;
  var b = buildBrief(date, snap.hourly, snap.daily, alerts, prevBaseline, snap.place_name, snap.fallback);
  var content = b.content;
  content.baseline = b.baseline;
  save(app, "weather_briefs", lib.projectedId(hash, owner, "weather:brief:" + date), owner, { date: date, title: cap(b.title, 120), body: b.body, content: content, sent_at: new Date(nowMs).toISOString() });
  // The brief resets the outlook baseline, so the next push compares with what the owner was told.
  var rec = one(app, "weather_snapshots", owner);
  if (rec) {
    var bl = plain(rec).baseline || {};
    rec.set("baseline", { days: b.baseline, pushed: bl.pushed || "" });
    app.save(rec);
  }
  push(app, owner, { app: "weather", appName: "Weather", title: b.title, body: b.body, channel: "briefs", id: "brief:" + date, click: "superapp://weather" });
  return date;
}

/** Daily: soft-delete past core_forecast days, alerts ended 30+ days ago and briefs older than 90 days. */
function purge(app, nowMs) {
  var today = new Date(nowMs - DAY).toISOString().slice(0, 10);
  var old = function (collection, filter, params) {
    var rs = app.findRecordsByFilter(collection, "deleted = false && " + filter, "", 500, 0, params);
    for (var i = 0; i < rs.length; i++) {
      rs[i].set("deleted", true);
      app.save(rs[i]);
    }
    return rs.length;
  };
  // core_air_quality rows older than 90 days: soft-delete with a version bump (server-derived, read-only to clients).
  var aqOld = app.findRecordsByFilter("core_air_quality", "deleted = false && date < {:d}", "", 500, 0, { d: new Date(nowMs - 90 * DAY).toISOString().slice(0, 10) });
  for (var q = 0; q < aqOld.length; q++) {
    aqOld[q].set("deleted", true);
    aqOld[q].set("version", aqOld[q].getInt("version") + 1);
    app.save(aqOld[q]);
  }
  return {
    air_quality: aqOld.length,
    forecast: old("core_forecast", "date < {:d}", { d: today }),
    alerts: old("weather_alerts", "active = false && updated < {:t}", { t: new Date(nowMs - 30 * DAY).toISOString().replace("T", " ") }),
    briefs: old("weather_briefs", "date < {:d}", { d: new Date(nowMs - 90 * DAY).toISOString().slice(0, 10) }),
  };
}

function guarded(what, fn) {
  try {
    return fn();
  } catch (err) {
    console.log(JSON.stringify({ level: "error", msg: "weather." + what + "_failed", error: String(err).slice(0, 200) }));
    return null;
  }
}

module.exports = {
  FALLBACK: FALLBACK,
  roundCoord: roundCoord,
  toUS: toUS,
  parseDuration: parseDuration,
  parseValidTime: parseValidTime,
  series: series,
  periods: periods,
  offsetAt: offsetAt,
  local: local,
  isoLocal: isoLocal,
  clock: clock,
  inWindow: inWindow,
  weatherKind: weatherKind,
  buildHourly: buildHourly,
  buildDaily: buildDaily,
  snowCategory: snowCategory,
  parseObservation: parseObservation,
  upcomingChanges: upcomingChanges,
  alertKind: alertKind,
  parseAlerts: parseAlerts,
  alertCovers: alertCovers,
  projectCoreAlerts: projectCoreAlerts,
  alertPush: alertPush,
  outdoorVerdict: outdoorVerdict,
  driveVerdict: driveVerdict,
  buildSlots: buildSlots,
  nowGlance: nowGlance,
  diffOutlook: diffOutlook,
  baselineOf: baselineOf,
  outlookPush: outlookPush,
  briefDue: briefDue,
  wetWindow: wetWindow,
  buildBrief: buildBrief,
  resolvePlace: resolvePlace,
  KP_URL: KP_URL,
  KP_MAX_BYTES: KP_MAX_BYTES,
  parseKpForecast: parseKpForecast,
  auroraWindows: auroraWindows,
  fetchKp: fetchKp,
  refreshAurora: refreshAurora,
  isAurora: isAurora,
  AQ_MAX_BYTES: AQ_MAX_BYTES,
  airQualityUrl: airQualityUrl,
  parseAirQuality: parseAirQuality,
  computePressureDelta: computePressureDelta,
  refreshAirQuality: refreshAirQuality,
  refreshOwner: refreshOwner,
  refreshAlerts: refreshAlerts,
  maybeBrief: maybeBrief,
  inQuietHours: inQuietHours,
  owners: owners,
  purge: purge,
  guarded: guarded,
};
