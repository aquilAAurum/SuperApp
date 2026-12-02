// Server push through self-hosted ntfy (ADR-015 #1, #8; SA-2026-004 D1: the single push path).
// Pure rules first (unit-tested in Node), then a thin adapter over PocketBase's $http.

var PRIORITY = { alerts: 5, nudges: 3, briefs: 2, status: 1 };
var NUDGE_INTERVAL_MS = 3 * 60 * 60 * 1000;
var TOPIC_RE = /^supra-[a-z0-9]{24}$/;

/**
 * One push message. The app name prefixes the title (T-48: no impersonation), the tap target must be a
 * superapp:// link, and the body stays short: ntfy notifications can show on the lock screen.
 * msg: { app, appName, title, body?, channel?, click?, id?, exempt? }
 */
function buildMessage(msg) {
  var channel = PRIORITY[msg.channel] ? msg.channel : "nudges";
  var title = String(msg.title || "").trim();
  if (!title) throw new Error("title required");
  var click = msg.click ? String(msg.click) : "";
  if (click && !/^superapp:\/\/[a-z][a-z0-9]{1,31}(\/|$)/.test(click)) throw new Error("click must be a superapp:// link");
  return {
    title: (String(msg.appName || msg.app || "Supra") + ": " + title).slice(0, 160),
    body: String(msg.body || "").trim().slice(0, 500),
    priority: PRIORITY[channel],
    channel: channel,
    click: click,
    tags: "supra," + channel,
  };
}

/** ADR-015 #4 on the server: one new nudge per owner and app per 3 h; the same id may replace. */
function allowNudge(state, key, id, now) {
  var prev = state[key];
  if (prev && prev.id !== id && now - prev.at < NUDGE_INTERVAL_MS) return false;
  state[key] = { id: id, at: prev && prev.id === id ? prev.at : now };
  return true;
}

function isTopic(t) {
  return TOPIC_RE.test(String(t || ""));
}

/** Subscription address for the phone's ntfy app; null until the public URL is configured. */
function subscriptionUrl(publicBase, topic) {
  if (!publicBase || !isTopic(topic)) return null;
  return String(publicBase).replace(/\/+$/, "") + "/" + topic;
}

// --- PocketBase adapter -----------------------------------------------------

function config() {
  return {
    url: ($os.getenv("SUPRA_NTFY_URL") || "http://127.0.0.1:8091").replace(/\/+$/, ""),
    publicUrl: ($os.getenv("SUPRA_NTFY_PUBLIC_URL") || "").replace(/\/+$/, ""),
  };
}

/** The device's topic, created on first use for devices registered before ntfy existed. */
function ensureTopic(app, device) {
  var t = device.getString("ntfy_topic");
  if (isTopic(t)) return t;
  t = "supra-" + $security.randomStringWithAlphabet(24, "abcdefghijklmnopqrstuvwxyz0123456789");
  device.set("ntfy_topic", t);
  app.save(device);
  return t;
}

function publish(topic, m) {
  var cfg = config();
  var headers = { Title: m.title, Priority: String(m.priority), Tags: m.tags };
  if (m.click) headers.Click = m.click;
  try {
    var res = $http.send({ url: cfg.url + "/" + topic, method: "POST", body: m.body || m.title, headers: headers, timeout: 10 });
    return { ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode };
  } catch (err) {
    return { ok: false, status: 0, error: String(err).slice(0, 200) };
  }
}

/**
 * Push to every device of an owner. Returns counts only; never logs the message text.
 * Rate-limits nudges per owner+app (state kept in the app store, reset on restart).
 */
function pushToOwner(app, ownerId, msg) {
  var m = buildMessage(msg);
  // Weather's NWS warnings and watches skip the budget (ADR-015 #4 amendment, Nick 2026-12-02).
  // Server callers only: subapps reach notify through the shell, never this library.
  if (m.channel === "nudges" && !(msg.exempt === true && msg.app === "weather")) {
    var state = app.store().get("notify.nudges") || {};
    if (!allowNudge(state, ownerId + "|" + (msg.app || "server"), String(msg.id || m.title), Date.now())) {
      console.log(JSON.stringify({ level: "info", msg: "notify.rate_limited", app: msg.app || "server" }));
      return { devices: 0, sent: 0, limited: true };
    }
    app.store().set("notify.nudges", state);
  }
  var devices = app.findRecordsByFilter("core_devices", "owner = {:o}", "", 50, 0, { o: ownerId });
  var sent = 0;
  var lastError = "";
  for (var i = 0; i < devices.length; i++) {
    var r = publish(ensureTopic(app, devices[i]), m);
    if (r.ok) sent++;
    else lastError = r.error || "HTTP " + r.status;
  }
  console.log(JSON.stringify({ level: sent === devices.length ? "info" : "warn", msg: "notify.pushed", app: msg.app || "server", channel: m.channel, devices: devices.length, sent: sent }));
  return { devices: devices.length, sent: sent, error: lastError || undefined };
}

module.exports = {
  PRIORITY: PRIORITY,
  NUDGE_INTERVAL_MS: NUDGE_INTERVAL_MS,
  buildMessage: buildMessage,
  allowNudge: allowNudge,
  isTopic: isTopic,
  subscriptionUrl: subscriptionUrl,
  config: config,
  ensureTopic: ensureTopic,
  pushToOwner: pushToOwner,
};
