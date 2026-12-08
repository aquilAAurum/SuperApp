// The shared feed pipeline for the Digest and The Aerie (SA-2026-014 §7, ADR-023). Pure rules first
// (unit-tested in Node, plain CommonJS so PocketBase's JSVM loads it too): request building, safe
// parsing, dedupe, schedule and backoff, retention, alert pushes and glances. The thin PocketBase
// adapter lives in pb_hooks/aerie.pb.js. Nothing here logs titles, links or bodies (HB-DATA-03).

var DIGEST = require(typeof __hooks === "string" ? __hooks + "/lib/digest-core.js" : "./digest-core.js");

var UA = "Supra-feeds/1.0 (self-hosted)";
var ACCEPT = "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8";
var MAX_BYTES = DIGEST.MAX_BYTES; // 1 MB for every feed; only YouTube channel-id discovery may read 4 MB
var MAX_YOUTUBE_HTML_BYTES = DIGEST.MAX_YOUTUBE_HTML_BYTES;
var MAX_ITEMS = 200;
var TITLE_MAX = 300;
var EXCERPT_MAX = 280;
var NAME_MAX = 60;
var PER_SOURCE_CAP = 200;
var TOTAL_CAP = 3000;
var TOMBSTONE_DAYS = 14;
var DAY = 24 * 3600 * 1000;
var HOUR = 3600 * 1000;
var MIN = 60 * 1000;
var CROSS_FEED_MS = 72 * HOUR;
var MAX_BACKOFF_MS = DAY;
var FAILING_AFTER = 5;
var FAILING_RETRY_MS = 6 * HOUR;
var ALERT_FRESH_MS = 6 * HOUR;
var ALERT_HELD_MAX_MS = DAY;
var ALERT_GLANCE_MS = DAY;
var ALERT_PUSHES_PER_DAY = 3;
var ALERT_BODY_MAX = 80;
/** Only these hosts may trigger a push (T-84). The Town Alert Center is the only source that pushes (Q-4). */
var ALERT_HOSTS = ["www.milfordma.gov"];

// ---- Text -------------------------------------------------------------------------------------

/** Control characters, bidi overrides and isolates, line separators and the BOM (T-78). */
// eslint-disable-next-line no-control-regex -- stripping control characters is the point
var STRIP = new RegExp("[\\u0000-\\u001f\\u007f-\\u009f\\u200e\\u200f\\u2028\\u2029\\u202a-\\u202e\\u2066-\\u2069\\ufeff]", "g");

function codePoint(n) {
  // Control characters, surrogates and anything above U+10FFFF are dropped (SA-2026-014 §7.4).
  if (!(n >= 32) || n === 127 || (n >= 0x80 && n <= 0x9f) || (n >= 0xd800 && n <= 0xdfff) || n > 0x10ffff) return "";
  return String.fromCodePoint(n);
}

/**
 * Feed text → plain text: entities decoded (the five XML entities and bounded numeric references),
 * tags stripped until stable, control and bidi characters removed, whitespace collapsed, cut to `max`.
 * `<script>` in a title becomes inert text; markup never survives.
 */
function plainText(s, max) {
  var t = String(s === undefined || s === null ? "" : s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d{1,7});/g, function (_, n) {
      return codePoint(Number(n));
    })
    .replace(/&#x([0-9a-f]{1,6});/gi, function (_, n) {
      return codePoint(parseInt(n, 16));
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
  var prev;
  do {
    prev = t;
    t = t.replace(/<[^<>]*>/g, " ");
  } while (t !== prev);
  t = t
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .replace(STRIP, "")
    .trim();
  if (max && t.length > max) {
    t = t.slice(0, max);
    var last = t.charCodeAt(t.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) t = t.slice(0, -1); // never cut a surrogate pair in half
    t = t.trim();
  }
  return t;
}

// ---- Links ------------------------------------------------------------------------------------

var TRACKING = /^(utm_.*|itm_.*|at_.*|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|_hsenc|_hsmi|igshid|ref|ref_src|cmpid|ocid)$/i;

function isGoogleHost(h) {
  return /(^|\.)google\.[a-z.]+$/.test(h);
}

function splitUrl(u) {
  var m = /^https:\/\/([^/?#\s\\@]+)(:443)?([^?#\s]*)(?:\?([^#\s]*))?(?:#.*)?$/i.exec(String(u || "").trim());
  if (!m || /[^a-z0-9.-]/i.test(m[1])) return null; // https only, no credentials, ASCII host (xn-- form stays)
  var host = m[1].toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return null;
  return { host: host, path: m[3] || "", query: m[4] || "" };
}

function keepParam(name, host) {
  if (TRACKING.test(name)) return false;
  if (name === "oc" && isGoogleHost(host)) return false;
  return true;
}

/** A stored link: https only, fragment and tracking parameters removed ("" when it cannot be kept). T-81, T-82. */
function cleanLink(u) {
  var p = splitUrl(u);
  if (!p) return "";
  var q = p.query
    ? p.query.split("&").filter(function (kv) {
        return kv && keepParam(decodeURIComponent_(kv.split("=")[0]), p.host);
      })
    : [];
  var out = "https://" + p.host + (p.path || "") + (q.length ? "?" + q.join("&") : "");
  return out.length <= 2048 ? out : "";
}

function decodeURIComponent_(s) {
  try {
    return decodeURIComponent(s);
  } catch (_) {
    return s;
  }
}

/** The dedupe form of a link: lowercase host without `www.`, no fragment or trailing slash, sorted parameters. */
function urlKey(u) {
  var p = splitUrl(u);
  if (!p) return "";
  var q = (p.query ? p.query.split("&") : [])
    .filter(function (kv) {
      return kv && keepParam(decodeURIComponent_(kv.split("=")[0]), p.host);
    })
    .sort();
  return p.host.replace(/^www\./, "") + (p.path || "").replace(/\/+$/, "") + (q.length ? "?" + q.join("&") : "");
}

function hostOf(u) {
  var p = splitUrl(u);
  return p ? p.host : "";
}

// ---- Requests (AE-08, T-83) ---------------------------------------------------------------------

/**
 * One GET request for $http.send: the generic User-Agent, Accept, and the conditional headers when a
 * previous answer gave validators. Never a Cookie, Referer or Authorization header.
 * validators: { etag, last_modified }
 */
function buildRequest(url, validators) {
  var headers = { "User-Agent": UA, Accept: ACCEPT };
  var v = validators || {};
  if (v.etag) headers["If-None-Match"] = String(v.etag).slice(0, 200);
  if (v.last_modified) headers["If-Modified-Since"] = String(v.last_modified).slice(0, 64);
  return { url: url, method: "GET", timeout: 10, headers: headers };
}

// ---- Parsing (AE-03) ----------------------------------------------------------------------------

var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

function pad(n) {
  return (n < 10 ? "0" : "") + n;
}

/** "December 7, 2026" or "12/7/2026" → "2026-12-07", else "". */
function eventDate(s) {
  var t = plainText(s, 60);
  var m = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(t);
  if (m && MONTHS[m[1].toLowerCase()]) return m[3] + "-" + pad(MONTHS[m[1].toLowerCase()]) + "-" + pad(Number(m[2]));
  m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t);
  return m ? m[3] + "-" + pad(Number(m[1])) + "-" + pad(Number(m[2])) : "";
}

/** "06:00 PM - 07:30 PM" → ["18:00", "19:30"] (the second may be missing). */
function eventTimes(s) {
  var out = [];
  var re = /(\d{1,2}):(\d{2})\s*([AP]M)?/gi;
  var m;
  var t = plainText(s, 60);
  while ((m = re.exec(t)) && out.length < 2) {
    var h = Number(m[1]) % 12;
    if (m[3] && m[3].toUpperCase() === "PM") h += 12;
    if (!m[3]) h = Number(m[1]);
    if (h > 23 || Number(m[2]) > 59) continue;
    out.push(pad(h) + ":" + m[2]);
  }
  return out;
}

function tag(block, name) {
  var m = new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + name + ">", "i").exec(block);
  return m ? m[1] : "";
}

function attr(block, name, attrName) {
  var m = new RegExp("<" + name + "\\b([^>]*)>", "i").exec(block);
  var a = m && new RegExp(attrName + "=[\"']([^\"']+)[\"']", "i").exec(m[1]);
  return a ? a[1] : "";
}

/**
 * RSS 2.0 or Atom → { items, format }. Refuses DTDs and entities ("DTD not allowed"); reads at most
 * MAX_ITEMS items; `content:encoded` is never read. Every field is plain text. Returns raw items:
 * { guid, title, link, at, summary, publisher, publisherHost, startDate, startTime, endTime, location }.
 */
function parseFeed(xml) {
  var s = String(xml || "");
  if (DIGEST.declaresDtd(s)) throw new Error("DTD not allowed");
  var isAtom = /<feed[\s>]/i.test(s) && !/<rss[\s>]/i.test(s);
  if (!isAtom && !/<(rss|rdf:RDF)[\s>]/i.test(s)) throw new Error("not a feed");
  var re = isAtom ? /<entry[\s>][\s\S]*?<\/entry>/gi : /<item[\s>][\s\S]*?<\/item>/gi;
  var items = [];
  var m;
  var seen = 0;
  while ((m = re.exec(s)) && seen < MAX_ITEMS) {
    seen++;
    var b = m[0];
    var link;
    if (isAtom) {
      var lm = /<link\b[^>]*rel=["']alternate["'][^>]*>/i.exec(b) || /<link\b[^>]*>/i.exec(b);
      var hm = lm && /href=["']([^"']+)["']/i.exec(lm[0]);
      link = hm ? plainText(hm[1], 2100) : "";
    } else {
      link = plainText(tag(b, "link"), 2100) || plainText(tag(b, "guid"), 2100);
    }
    var when = plainText(tag(b, isAtom ? "published" : "pubDate"), 60) || plainText(tag(b, "updated"), 60) || plainText(tag(b, "dc:date"), 60);
    var at = Date.parse(when);
    var times = eventTimes(tag(b, "calendarEvent:EventTimes"));
    var pubUrl = attr(b, "source", "url");
    items.push({
      guid: plainText(tag(b, isAtom ? "id" : "guid"), 300),
      title: plainText(tag(b, "title"), 2000),
      link: link,
      at: isNaN(at) ? 0 : at,
      summary: plainText(tag(b, isAtom ? "summary" : "description"), 4000),
      publisher: plainText(tag(b, "source"), NAME_MAX),
      publisherHost: hostOf(plainText(pubUrl, 300)),
      startDate: eventDate(tag(b, "calendarEvent:EventDates")),
      startTime: times[0] || "",
      endTime: times[1] || "",
      location: plainText(tag(b, "calendarEvent:Location"), 120),
    });
  }
  return { items: items, format: isAtom ? "atom" : "rss" };
}

// ---- Normalising and dedupe keys (AE-04) --------------------------------------------------------

/** The lower-case title with a trailing " - Source" removed and punctuation and spacing collapsed. */
function normTitle(title, publisher) {
  var t = String(title || "");
  if (publisher && t.slice(-(publisher.length + 3)).toLowerCase() === (" - " + publisher).toLowerCase()) t = t.slice(0, -(publisher.length + 3));
  return t
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isGoogleNews(link) {
  return /^news\.google\.com$/.test(hostOf(link)) && /\/(rss\/)?articles\//.test(String(link));
}

/** A `site:` host from a Google News query, so only that publisher's pages are kept (catalogue #22). */
function siteFilter(input) {
  var m = /[?&]q=site:([a-z0-9.-]+)/i.exec(String(input || ""));
  return m ? m[1].toLowerCase() : "";
}

function meetingBody(title) {
  var t = String(title || "")
    .replace(/\(pdf\)/gi, " ")
    .replace(/\b(notice of (public )?meeting|agenda|meeting)\b/gi, " ")
    .replace(/^\s*(town of )?milford\s+/i, "")
    .replace(/[-–—:,]+\s*$/g, " ")
    .replace(/^\s*[-–—:,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t.replace(/\s*[-–—]\s*$/, "").slice(0, NAME_MAX);
}

function itemKindFor(src) {
  if (src.kind === "youtube") return "video";
  if (src.section === "alerts") return "alert";
  if (src.section === "meetings") return /agenda/i.test(src.name || "") ? "agenda" : "meeting";
  if (src.section === "jobs") return /bid/i.test(src.name || "") ? "bid" : "job";
  if (src.section === "events") return "event";
  return "news";
}

/** The reader-facing section: the Alert Center and the library feed show in Town (§7.6). */
function itemSection(section) {
  return section === "alerts" || section === "library" ? "town" : section || "news";
}

function iso(ms) {
  return ms > 0 ? new Date(ms).toISOString() : "";
}

/**
 * One raw item → a stored-item shape, or null when it has no title or (for a Google `site:` query) comes
 * from another publisher. src: { id, name, kind, input, section, trust }. sha256(text) → hex.
 * `published_at` is the first fetch time when the feed gave no date.
 */
function normalizeItem(raw, src, nowMs, sha256) {
  var google = isGoogleNews(raw.link);
  var site = google ? siteFilter(src.input) : "";
  if (site && raw.publisherHost.replace(/^www\./, "") !== site.replace(/^www\./, "")) return null; // #22: www. pages only, not data.* pages
  var title = plainText(raw.title, 2000);
  if (google && raw.publisher && title.slice(-(raw.publisher.length + 3)).toLowerCase() === (" - " + raw.publisher).toLowerCase()) title = title.slice(0, -(raw.publisher.length + 3));
  title = plainText(title, TITLE_MAX);
  if (!title) return null;
  var link = cleanLink(raw.link);
  var native = google ? raw.publisherHost : hostOf(link);
  var titleKey = native ? sha256(native.replace(/^www\./, "") + "|" + normTitle(title, raw.publisher)) : "";
  var identity;
  if (google) identity = titleKey || sha256("t|" + normTitle(title, raw.publisher));
  else if (raw.guid) identity = sha256("g|" + src.id + "|" + raw.guid);
  else if (link) identity = sha256("u|" + src.id + "|" + urlKey(link));
  else identity = sha256("t|" + src.id + "|" + normTitle(title) + "|" + raw.at);
  var kind = itemKindFor(src);
  var published = raw.at > 0 && raw.at <= nowMs + HOUR ? raw.at : nowMs;
  var starts = raw.startDate ? raw.startDate + "T" + (raw.startTime || "00:00") : "";
  var ends = raw.startDate && raw.endTime ? raw.startDate + "T" + raw.endTime : "";
  var excerpt = src.trust === "aggregator" ? "" : plainText(raw.summary, EXCERPT_MAX);
  if (excerpt === title) excerpt = "";
  var it = {
    source: src.id,
    source_name: plainText(src.name, NAME_MAX),
    section: itemSection(src.section),
    kind: kind,
    title: title,
    excerpt: excerpt,
    link: link,
    link_host: hostOf(link),
    via: src.trust === "aggregator" && google ? "Google News" : "",
    published_at: iso(published),
    fetched_at: iso(nowMs),
    starts_at: kind === "meeting" || kind === "event" ? starts : "",
    ends_at: kind === "meeting" || kind === "event" ? ends : "",
    location: kind === "meeting" || kind === "event" ? raw.location : "",
    body: src.section === "meetings" ? meetingBody(title) : "",
    alert_level: kind === "alert" ? "notice" : "none",
    dedupe_key: identity,
    title_key: titleKey,
    also_in: [],
    expires_at: "",
    alert_pushed_at: "",
  };
  it.expires_at = iso(expiresAt(it, nowMs));
  return it;
}

// ---- Retention (AE-05, T-85) ------------------------------------------------------------------

function ms(s) {
  var t = Date.parse(String(s || "").replace(" ", "T"));
  return isNaN(t) ? 0 : t;
}

/** §7.7: news, community, video and alerts 30 days after publication; meetings 14 days after they start; jobs and bids 60 days. */
function expiresAt(it, nowMs) {
  var pub = ms(it.published_at) || ms(it.fetched_at) || nowMs;
  if (it.kind === "job" || it.kind === "bid") return pub + 60 * DAY;
  if ((it.kind === "meeting" || it.kind === "event" || it.kind === "agenda") && it.starts_at && ms(it.starts_at)) return ms(it.starts_at) + 14 * DAY;
  return pub + 30 * DAY;
}

/**
 * Ids to soft-delete: past their retention, over 200 live items in a source, over 3,000 live items in
 * all; the oldest go first. live: stored items that are not deleted.
 */
function retention(live, nowMs, caps) {
  var c = caps || {};
  var perSource = c.perSource || PER_SOURCE_CAP;
  var total = c.total || TOTAL_CAP;
  var drop = {};
  var keep = [];
  live.forEach(function (it) {
    if (it.expires_at && ms(it.expires_at) <= nowMs) drop[it.id] = true;
    else keep.push(it);
  });
  var age = function (it) {
    return ms(it.published_at) || ms(it.fetched_at);
  };
  keep.sort(function (a, b) {
    return age(b) - age(a);
  });
  var count = {};
  var left = [];
  keep.forEach(function (it) {
    count[it.source] = (count[it.source] || 0) + 1;
    if (count[it.source] > perSource) drop[it.id] = true;
    else left.push(it);
  });
  left.slice(total).forEach(function (it) {
    drop[it.id] = true;
  });
  return Object.keys(drop);
}

/** Tombstones (deleted items) last updated more than 14 days ago are purged for good (ADR-005). */
function purgeable(tombstones, nowMs) {
  return tombstones
    .filter(function (t) {
      return t.deleted && ms(t.updated) && ms(t.updated) < nowMs - TOMBSTONE_DAYS * DAY;
    })
    .map(function (t) {
      return t.id;
    });
}

// ---- Reconcile: dedupe within and across feeds (AE-04) ------------------------------------------

var TRUST_RANK = { official: 0, press: 1, community: 2, aggregator: 3 };

function rankOf(it, sources) {
  var s = sources[it.source];
  var r = s && TRUST_RANK[s.trust] !== undefined ? TRUST_RANK[s.trust] : 2;
  return it.kind === "alert" ? r - 0.5 : r;
}

function capAlso(list) {
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var e = { name: String(list[i].name || "").slice(0, NAME_MAX), link: String(list[i].link || "").slice(0, 300) };
    if (out.some(function (x) { return x.name === e.name && x.link === e.link; })) continue;
    if (JSON.stringify(out.concat([e])).length > 900) break;
    out.push(e);
  }
  return out;
}

var UPDATABLE = ["source_name", "section", "kind", "title", "excerpt", "link", "link_host", "via", "starts_at", "ends_at", "location", "body", "alert_level", "title_key"];

/** A link worth matching on: not just a site's home page, which many items could share. */
function matchKey(link) {
  var k = urlKey(link);
  return k.indexOf("/") >= 0 || k.indexOf("?") >= 0 ? k : "";
}

/**
 * Merges one fetch's items into what is stored. Within a source: the same id (guid or canonical URL)
 * updates the item. Across sources: the same canonical URL or the same publisher-and-title key within
 * 72 h is one story; the better-ranked source is kept (official, then press, then aggregator; an alert
 * beats a plain notice) and the other is listed in `also_in`. Two outlets on one story stay two.
 * stored: plain records with `id` (live and deleted). ctx: { now, sources: { id: { trust, name } }, idOf(dedupeKey) }.
 * Returns { creates: [item], updates: [{ id, patch }], softDeletes: [id] }.
 */
function reconcile(stored, incoming, ctx) {
  var sources = ctx.sources || {};
  var byId = {};
  var pool = [];
  stored.forEach(function (s) {
    byId[s.id] = s;
    if (!s.deleted) pool.push(s);
  });
  var out = { creates: [], updates: [], softDeletes: [] };
  var patches = {};

  function touch(rec, patch) {
    for (var k in patch) rec[k] = patch[k];
    if (rec._new) return;
    patches[rec.id] = patches[rec.id] || {};
    for (var j in patch) patches[rec.id][j] = patch[j];
  }

  function refresh(rec, it) {
    var patch = {};
    UPDATABLE.forEach(function (f) {
      var a = rec[f] === undefined || rec[f] === null ? "" : rec[f];
      if (String(a) !== String(it[f])) patch[f] = it[f];
    });
    if (Object.keys(patch).length) {
      patch.fetched_at = it.fetched_at;
      if (patch.starts_at !== undefined) patch.expires_at = iso(expiresAt(Object.assign({}, rec, patch), ctx.now));
      touch(rec, patch);
    }
  }

  function near(a, b) {
    var x = ms(a.published_at) || ms(a.fetched_at);
    var y = ms(b.published_at) || ms(b.fetched_at);
    return Math.abs(x - y) <= CROSS_FEED_MS;
  }

  incoming.forEach(function (it) {
    var id = ctx.idOf(it.dedupe_key);
    var ex = byId[id];
    if (ex) {
      // A tombstone is never resurrected (retention, caps, superseded). The same Google News story
      // from two queries has one id; the first source keeps it.
      if (!ex.deleted && ex.source === it.source) refresh(ex, it);
      return;
    }
    var uk = matchKey(it.link);
    var same = null;
    var cross = null;
    for (var i = 0; i < pool.length; i++) {
      var s = pool[i];
      if (s.source === it.source) {
        if (!same && uk && matchKey(s.link) === uk) same = s;
      } else if (!cross && near(s, it) && ((uk && matchKey(s.link) === uk) || (it.title_key && s.title_key === it.title_key))) cross = s;
    }
    if (same) {
      refresh(same, it);
      return;
    }
    if (cross) {
      if (rankOf(cross, sources) <= rankOf(it, sources)) {
        var merged = capAlso((cross.also_in || []).concat([{ name: it.via || it.source_name, link: it.link }]));
        if (JSON.stringify(merged) !== JSON.stringify(cross.also_in || [])) touch(cross, { also_in: merged });
        return;
      }
      it.also_in = capAlso((cross.also_in || []).concat([{ name: cross.via || cross.source_name, link: cross.link }]));
      it.alert_pushed_at = cross.alert_pushed_at || "";
      out.softDeletes.push(cross.id);
      cross.deleted = true;
      byId[cross.id] = cross;
      pool.splice(pool.indexOf(cross), 1);
    }
    it.id = id;
    it._new = true;
    byId[id] = it;
    pool.push(it);
    out.creates.push(it);
  });

  Object.keys(patches).forEach(function (id) {
    if (out.softDeletes.indexOf(id) < 0) out.updates.push({ id: id, patch: patches[id] });
  });
  out.creates.forEach(function (c) {
    delete c._new;
  });
  return out;
}

// ---- Schedule and backoff (AE-02) -------------------------------------------------------------

/** "07-22" → hours 7 to 22 (local), wrapping past midnight when the start is later; "" is all day. */
function inWindow(win, hour) {
  var m = /^(\d{2})-(\d{2})$/.exec(String(win || ""));
  if (!m) return true;
  var a = Number(m[1]);
  var b = Number(m[2]);
  if (a === b) return true;
  return a < b ? hour >= a && hour < b : hour >= a || hour < b;
}

/** A source runs only when due (`next_fetch_at` passed) and inside its window (alerts: all day). */
function isDue(src, nowMs) {
  if (!inWindow(src.window, new Date(nowMs).getHours())) return false;
  var at = ms(src.next_fetch_at);
  return !at || at <= nowMs;
}

/** Retry-After as milliseconds: delta seconds or an HTTP date; capped at 24 h; 0 when absent or unusable. */
function parseRetryAfter(value, nowMs) {
  var v = String(value || "").trim();
  if (!v) return 0;
  var d = /^\d{1,9}$/.test(v) ? Number(v) * 1000 : Date.parse(v) - nowMs;
  if (!(d > 0)) return 0;
  return Math.min(d, MAX_BACKOFF_MS);
}

/** `Cache-Control: max-age=N` as milliseconds (0 when absent), capped at 24 h. */
function parseMaxAge(value) {
  var m = /max-age=(\d{1,8})/i.exec(String(value || ""));
  return m ? Math.min(Number(m[1]) * 1000, MAX_BACKOFF_MS) : 0;
}

/**
 * When to poll next, and the new failure count. ±10 % jitter on the interval (`rand` in [0,1)); a
 * `Cache-Control` max-age longer than the interval is honoured. After a failure: `Retry-After` when sent,
 * else the interval doubles per failure up to 24 h; from the 5th consecutive failure the source is
 * `failing` and retried every 6 h.
 * outcome: { ok, retryAfterMs?, maxAgeMs? }
 * Returns { next_fetch_at, fail_count, failing }.
 */
function schedule(src, outcome, nowMs, rand) {
  var r = rand ? rand() : Math.random();
  var interval = Math.max(10, Number(src.interval_min) || 60) * MIN;
  var jitter = 0.9 + 0.2 * r;
  var count = 0;
  var delay;
  if (outcome.ok) {
    delay = Math.min(Math.max(interval, outcome.maxAgeMs || 0), MAX_BACKOFF_MS) * jitter;
  } else {
    count = (Number(src.fail_count) || 0) + 1;
    if (outcome.retryAfterMs) delay = Math.min(outcome.retryAfterMs, MAX_BACKOFF_MS);
    else if (count >= FAILING_AFTER) delay = FAILING_RETRY_MS;
    else delay = Math.min(interval * Math.pow(2, count), MAX_BACKOFF_MS) * jitter;
  }
  return { next_fetch_at: new Date(nowMs + Math.round(delay)).toISOString(), fail_count: count, failing: count >= FAILING_AFTER };
}

// ---- One poll (AE-01, AE-03) --------------------------------------------------------------------

/** A short, generic class for a failure: never content, never a URL (HB-DATA-03). */
function errorClass(e) {
  var t = String(e && e.message !== undefined ? e.message : e);
  var h = /HTTP (\d{3})/.exec(t);
  if (h) return "HTTP " + h[1];
  if (/DTD not allowed/i.test(t)) return "DTD not allowed";
  if (/response over|too large/i.test(t)) return "Response too large";
  if (/blocked url|redirect refused/i.test(t)) return "Address not allowed";
  if (/not a feed/i.test(t)) return "Not a feed";
  if (/timeout|timed out|deadline/i.test(t)) return "Timeout";
  return "Fetch failed";
}

/**
 * Fetches one source with a conditional GET. src: { kind, input, feed_url, etag, last_modified, body_hash }.
 * io: { send(request) → { statusCode, headers, body }, toText(body), sha256(text) }.
 * Returns { outcome, ... }:
 *   "not_modified"  304: nothing else changes (AE-01)
 *   "unchanged"     200 whose body equals body_hash: not parsed (K5, I-5)
 *   "ok"            { items (raw), feedUrl, etag, lastModified, bodyHash, maxAgeMs }
 *   "no_feed"       { error } no feed could be resolved
 *   "error"         { error (generic class), retryAfterMs? }
 */
function pollSource(src, io, nowMs) {
  try {
    var feedUrl = src.feed_url;
    var plain = function (url) {
      return io.send(buildRequest(url));
    };
    if (!feedUrl) {
      var r = DIGEST.resolveFeed({ kind: src.kind, input: src.input }, DIGEST.makeFetchText(plain, io.toText));
      if (!r.url) return { outcome: "no_feed", error: String(r.error || "No feed found").slice(0, 80) };
      feedUrl = r.url;
    }
    var validators = { etag: src.etag, last_modified: src.last_modified };
    var fetched = DIGEST.fetchChecked(function (url) {
      return io.send(buildRequest(url, url === feedUrl ? validators : null));
    }, feedUrl);
    var res = fetched.res;
    var status = Number(res.statusCode);
    if (status === 304) return { outcome: "not_modified", feedUrl: feedUrl };
    if (status < 200 || status >= 300) {
      return { outcome: "error", feedUrl: feedUrl, error: "HTTP " + status, retryAfterMs: status === 429 || status === 503 ? parseRetryAfter(headerOf(res.headers, "Retry-After"), nowMs) : 0 };
    }
    var tooBig = DIGEST.sizeError(res.headers, res.body ? res.body.length : 0, MAX_BYTES);
    if (tooBig) return { outcome: "error", feedUrl: feedUrl, error: "Response too large" };
    var text = io.toText(res.body);
    if (DIGEST.declaresDtd(text)) return { outcome: "error", feedUrl: feedUrl, error: "DTD not allowed" };
    var bodyHash = io.sha256(text);
    var etag = headerOf(res.headers, "ETag").slice(0, 200);
    var lastModified = headerOf(res.headers, "Last-Modified").slice(0, 64);
    var maxAgeMs = parseMaxAge(headerOf(res.headers, "Cache-Control"));
    if (src.body_hash && bodyHash === src.body_hash) return { outcome: "unchanged", feedUrl: feedUrl, etag: etag, lastModified: lastModified, bodyHash: bodyHash, maxAgeMs: maxAgeMs };
    var parsed = parseFeed(text);
    return { outcome: "ok", feedUrl: feedUrl, items: parsed.items, etag: etag, lastModified: lastModified, bodyHash: bodyHash, maxAgeMs: maxAgeMs };
  } catch (e) {
    return { outcome: "error", error: errorClass(e) };
  }
}

function headerOf(headers, name) {
  var want = name.toLowerCase();
  for (var k in headers || {}) {
    if (Object.prototype.hasOwnProperty.call(headers, k) && k.toLowerCase() === want) {
      var v = headers[k];
      return String(Array.isArray(v) ? v[0] : v === undefined || v === null ? "" : v);
    }
  }
  return "";
}

// ---- Alerts: push and Today glance (AE-09, AE-18) -----------------------------------------------

function minutesOf(hhmm, fallback) {
  var m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || ""));
  return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
}

/** Quiet hours (default 22:00 to 07:00, wrapping midnight) at `nowMs` in the mini PC's local time. */
function inQuiet(nowMs, start, end) {
  var d = new Date(nowMs);
  var m = d.getHours() * 60 + d.getMinutes();
  var a = minutesOf(start, 22 * 60);
  var b = minutesOf(end, 7 * 60);
  if (a === b) return false;
  return a < b ? m >= a && m < b : m >= a || m < b;
}

/** Only the Town Alert Center host, from a catalogue row, may push (T-84). */
function mayPush(src) {
  return !!src && src.section === "alerts" && src.origin === "aerie_starter" && ALERT_HOSTS.indexOf(hostOf(src.feed_url || src.input)) >= 0;
}

/**
 * Decides this run's alert push. cands: live alert items from push-capable sources, each
 * { id, title, published_at, fetched_at, alert_pushed_at } where alert_pushed_at is "" (new), "held",
 * "skipped" or the ISO time it was sent. ctx: { now, push: "nudge"|"off", quietStart, quietEnd, pushesToday }.
 * Returns { mark: { id: "held"|"skipped" }, send: null | { ids, message } }. A new alert published
 * within 6 h is sent; in quiet hours it is held and sent as one push when they end; at most 3 pushes a
 * day; an id is never sent twice; with the push off nothing is sent.
 */
function planAlertPush(cands, ctx) {
  var now = ctx.now;
  var mark = {};
  var ready = [];
  var quiet = inQuiet(now, ctx.quietStart, ctx.quietEnd);
  cands.forEach(function (c) {
    var state = c.alert_pushed_at || "";
    if (state && state !== "held") return; // sent or skipped: never again
    var age = now - (ms(c.published_at) || ms(c.fetched_at));
    if (ctx.push === "off") mark[c.id] = "skipped";
    else if (state === "" && age > ALERT_FRESH_MS) mark[c.id] = "skipped"; // old backlog (first run) never pushes
    else if (state === "held" && age > ALERT_HELD_MAX_MS) mark[c.id] = "skipped";
    else if (quiet) mark[c.id] = "held";
    else ready.push(c);
  });
  if (!ready.length) return { mark: mark, send: null };
  if ((ctx.pushesToday || 0) >= ALERT_PUSHES_PER_DAY) {
    ready.forEach(function (c) {
      mark[c.id] = "skipped";
    });
    return { mark: mark, send: null };
  }
  ready.sort(function (a, b) {
    return (ms(b.published_at) || ms(b.fetched_at)) - (ms(a.published_at) || ms(a.fetched_at));
  });
  var one = ready.length === 1;
  var newest = ready[0];
  return {
    mark: mark,
    send: {
      ids: ready.map(function (c) {
        return c.id;
      }),
      message: {
        app: "aerie",
        appName: "The Aerie",
        title: "Town alert",
        body: one ? plainText(newest.title, ALERT_BODY_MAX) : ready.length + " town alerts",
        channel: "nudges",
        click: one ? "superapp://aerie/item/" + newest.id : "superapp://aerie/section/town",
        id: one ? newest.id : "batch-" + newest.id,
      },
    },
  };
}

/** The `aerie/alert` Today glance while an alert is at most 24 h old, else null (it is cleared). T-75: own app only. */
function alertGlance(items, nowMs, date) {
  var best = null;
  items.forEach(function (it) {
    if (it.kind !== "alert" || it.deleted) return;
    var at = ms(it.published_at) || ms(it.fetched_at);
    if (!at || nowMs - at > ALERT_GLANCE_MS || at > nowMs + HOUR) return;
    if (!best || at > best.at) best = { at: at, it: it };
  });
  if (!best) return null;
  var d = plainText(best.it.title, 120);
  return { key: "alert", app_id: "aerie", date: date, title: "Town alert", detail: d, link: "", value: null, unit: "", target: null, deep_link: "superapp://aerie/item/" + best.it.id };
}

// ---- Digest reading from the archive (AE-07) ----------------------------------------------------

/** Stored items of one source as the digest's { title, link, at } (ADR-014 §4.2 still picks and caps them). */
function digestItems(stored, sourceId) {
  return stored
    .filter(function (it) {
      return !it.deleted && it.source === sourceId && it.link;
    })
    .map(function (it) {
      return { title: it.title, link: it.link, at: ms(it.published_at) };
    });
}

/** Whether a source's `use` list (array or string) includes The Aerie. */
function usesAerie(use) {
  var list = typeof use === "string" ? use.split(/[\s,]+/) : Array.prototype.slice.call(use || []);
  return list.indexOf("aerie") >= 0;
}

// ---- R1 Milford starter catalogue (SA-2026-014 §6, §9; ADR-023 §3) -----------------------------

var CIVIC = "https://www.milfordma.gov/RSSFeed.aspx?";
var LIB = "https://www.milfordtownlibrary.org/RSSFeed.aspx?";
var GN = "https://news.google.com/rss/search?";

/**
 * The verified R1 catalogue (live run 2026-12-06). `name` and `input` of the five digest starters match
 * digest-core's STARTERS so one row serves both. `window` is "" for all day; hours are local.
 */
var AERIE_STARTERS = [
  { name: "Town of Milford News", kind: "feed", input: CIVIC + "ModID=1&CID=All-newsflash.xml", section: "town", trust: "official", interval_min: 30, window: "07-22" },
  { name: "Town Alert Center", kind: "feed", input: CIVIC + "ModID=63&CID=All-0", section: "alerts", trust: "official", interval_min: 10, window: "" },
  { name: "Town Agendas", kind: "feed", input: CIVIC + "ModID=65&CID=All-0", section: "meetings", trust: "official", interval_min: 60, window: "06-22" },
  { name: "Town Calendar", kind: "feed", input: CIVIC + "ModID=58&CID=All-calendar.xml", section: "meetings", trust: "official", interval_min: 60, window: "06-22" },
  { name: "Library News", kind: "feed", input: LIB + "ModID=1&CID=All-newsflash.xml", section: "library", trust: "official", interval_min: 120, window: "07-22" },
  { name: "Library Agendas", kind: "feed", input: LIB + "ModID=65&CID=All-0", section: "meetings", trust: "official", interval_min: 120, window: "07-22" },
  { name: "Milford Daily News", kind: "feed", input: GN + "q=site:milforddailynews.com&hl=en-US&gl=US&ceid=US:en", section: "news", trust: "aggregator", interval_min: 60, window: "07-22" },
  { name: "Milford Free Press", kind: "feed", input: GN + "q=site:milfordfreepress.com&hl=en-US&gl=US&ceid=US:en", section: "news", trust: "aggregator", interval_min: 60, window: "07-22" },
  { name: "Google News: Milford MA", kind: "feed", input: GN + "q=Milford+MA&hl=en-US&gl=US&ceid=US:en", section: "news", trust: "aggregator", interval_min: 60, window: "07-22" },
  { name: "Milford TV", kind: "youtube", input: "https://www.youtube.com/channel/UCDLGK0i4xf5qqHxdohy8Mng", section: "meetings", trust: "community", interval_min: 120, window: "07-22" },
  { name: "Local Raydio", kind: "youtube", input: "https://www.youtube.com/channel/UCTdvqBrWgImytR7wLZY8NtA", section: "community", trust: "community", interval_min: 120, window: "07-22" },
];

/**
 * The starters an owner still needs. existing: the owner's digest_sources as { id, input, use, origin }.
 * A catalogue row whose input an owner source already has is marked for The Aerie (`mark`), not
 * duplicated, so each address is fetched once. Returns { add: [starter], mark: [{ id, starter }] }.
 */
function planStarters(existing) {
  var byInput = {};
  existing.forEach(function (e) {
    byInput[e.input] = e;
  });
  var out = { add: [], mark: [] };
  AERIE_STARTERS.forEach(function (s) {
    var e = byInput[s.input];
    if (!e) out.add.push(s);
    else if (!usesAerie(e.use)) out.mark.push({ id: e.id, starter: s });
  });
  return out;
}

module.exports = {
  UA: UA,
  MAX_BYTES: MAX_BYTES,
  MAX_YOUTUBE_HTML_BYTES: MAX_YOUTUBE_HTML_BYTES,
  MAX_ITEMS: MAX_ITEMS,
  TITLE_MAX: TITLE_MAX,
  EXCERPT_MAX: EXCERPT_MAX,
  PER_SOURCE_CAP: PER_SOURCE_CAP,
  TOTAL_CAP: TOTAL_CAP,
  TOMBSTONE_DAYS: TOMBSTONE_DAYS,
  ALERT_PUSHES_PER_DAY: ALERT_PUSHES_PER_DAY,
  ALERT_HOSTS: ALERT_HOSTS,
  AERIE_STARTERS: AERIE_STARTERS,
  plainText: plainText,
  cleanLink: cleanLink,
  urlKey: urlKey,
  buildRequest: buildRequest,
  parseFeed: parseFeed,
  normTitle: normTitle,
  normalizeItem: normalizeItem,
  expiresAt: expiresAt,
  retention: retention,
  purgeable: purgeable,
  reconcile: reconcile,
  inWindow: inWindow,
  isDue: isDue,
  parseRetryAfter: parseRetryAfter,
  schedule: schedule,
  errorClass: errorClass,
  pollSource: pollSource,
  inQuiet: inQuiet,
  mayPush: mayPush,
  planAlertPush: planAlertPush,
  alertGlance: alertGlance,
  digestItems: digestItems,
  usesAerie: usesAerie,
  planStarters: planStarters,
};
