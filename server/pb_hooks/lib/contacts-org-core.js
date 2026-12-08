// Contacts v2 S4 (SA-2026-007 §14, Sprint P2-5, P25-C7, T-92..T-94): Mini PC organization enrichment and
// company news. Pure rules first (unit-tested in Node, plain CommonJS so PocketBase's JSVM loads it too):
// URL checks, outbound request building, website metadata parsing, proposal dedupe and headline
// normalising. enrichOrgAndFetchNews is the thin orchestrator that reads and writes through `app`.
// Outbound requests are built strictly from the organization's name and domain, never from people,
// contact points or interactions (T-93). Logs carry counts only (HB-DATA-03).

var DIGEST = require(typeof __hooks === "string" ? __hooks + "/lib/digest-core.js" : "./digest-core.js");
var FEED = require(typeof __hooks === "string" ? __hooks + "/lib/feed-core.js" : "./feed-core.js");

var UA = FEED.UA; // "Supra-feeds/1.0 (self-hosted)"
var MAX_BYTES = DIGEST.MAX_BYTES; // 1 MB
var LIVE_CAP = 50;
var RETENTION_DAYS = 90;
var COOLDOWN_MS = 60 * 1000;
var DAY = 24 * 3600 * 1000;
var DESCRIPTION_MAX = 2000;
var NAME_MAX = 200;

// ---- Text -----------------------------------------------------------------------------------------

/** Plain UTF-8 text: script and style blocks dropped whole, then feed-core's tag, control and bidi stripping (T-94). */
function cleanText(s, max) {
  var t = String(s === undefined || s === null ? "" : s);
  t = stripBlock(stripBlock(t, "script"), "style");
  return FEED.plainText(t, max);
}

/** Index just past the ">" that ends the closing tag starting at `from` ("</tag ...>"); -1 if unterminated. */
function closeEnd(lower, from) {
  var gt = lower.indexOf(">", from);
  return gt < 0 ? -1 : gt + 1;
}

/** True when `lower` has a real `<tag` open at i (next char ends the tag name). */
function isOpenAt(lower, i, tag) {
  var c = lower.charAt(i + 1 + tag.length);
  return c === "" || c === ">" || c === "/" || /\s/.test(c);
}

/**
 * Drops every <tag ...>...</tag ...> block (case-insensitive, tolerant of junk inside the closing tag).
 * Plain indexOf scanning, deliberately no HTML-filtering regex. An unterminated block is dropped to the end.
 */
function stripBlock(text, tag) {
  var lower = text.toLowerCase();
  var open = "<" + tag;
  var close = "</" + tag;
  var out = "";
  var pos = 0;
  while (pos < text.length) {
    var i = lower.indexOf(open, pos);
    while (i >= 0 && !isOpenAt(lower, i, tag)) i = lower.indexOf(open, i + 1);
    if (i < 0) break;
    out += text.slice(pos, i) + " ";
    var c = lower.indexOf(close, i + open.length);
    while (c >= 0 && !isOpenAt(lower, c + 1, tag)) c = lower.indexOf(close, c + 1);
    if (c < 0) return out;
    var end = closeEnd(lower, c);
    if (end < 0) return out;
    pos = end;
  }
  return out + text.slice(pos);
}

/** Bodies of <script type="application/ld+json"> blocks, found by indexOf scanning (no HTML-filtering regex). */
function ldJsonBodies(s) {
  var lower = s.toLowerCase();
  var bodies = [];
  var pos = 0;
  for (;;) {
    var i = lower.indexOf("<script", pos);
    while (i >= 0 && !isOpenAt(lower, i, "script")) i = lower.indexOf("<script", i + 1);
    if (i < 0) break;
    var gt = lower.indexOf(">", i);
    if (gt < 0) break;
    var c = lower.indexOf("</script", gt);
    while (c >= 0 && !isOpenAt(lower, c + 1, "script")) c = lower.indexOf("</script", c + 1);
    if (attrOf(s.slice(i, gt + 1), "type").toLowerCase() === "application/ld+json") {
      bodies.push(s.slice(gt + 1, c < 0 ? s.length : c));
    }
    if (c < 0) break;
    var end = closeEnd(lower, c);
    if (end < 0) break;
    pos = end;
  }
  return bodies;
}

// ---- URLs (T-92, T-93) ----------------------------------------------------------------------------

/** { ok, url, host } or { ok: false, reason }: https only, no IP literals, loopback, private or tailnet names, userinfo or odd ports. */
function validateOrgUrl(url) {
  return DIGEST.checkUrl(url);
}

/** The Wikipedia summary URL for an organization name, "" when the name is empty. Takes the name only (T-93). */
function buildWikipediaUrl(orgName) {
  var n = cleanText(orgName, NAME_MAX);
  if (!n) return "";
  return "https://en.wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(n.replace(/\s+/g, "_"));
}

/** The Google News RSS search for `"name"` or `"name" OR domain`, "" when the name is empty. Name and domain only (T-93). */
function buildGoogleNewsUrl(orgName, domain) {
  var n = cleanText(orgName, NAME_MAX).replace(/"/g, "");
  if (!n) return "";
  var d = String(domain || "").trim().toLowerCase();
  var q = '"' + n + '"' + (/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(d) ? " OR " + d : "");
  return "https://news.google.com/rss/search?q=" + encodeURIComponent(q) + "&hl=en-US&gl=US&ceid=US:en";
}

// ---- Website metadata (T-94) ----------------------------------------------------------------------

function attrOf(tagText, name) {
  var m = new RegExp("\\b" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')", "i").exec(tagText);
  return m ? (m[1] !== undefined ? m[1] : m[2]) : "";
}

function ldNodes(v, out) {
  if (Array.isArray(v)) v.forEach(function (x) { ldNodes(x, out); });
  else if (v && typeof v === "object") {
    out.push(v);
    if (v["@graph"]) ldNodes(v["@graph"], out);
  }
  return out;
}

function isOrgType(t) {
  var list = Array.isArray(t) ? t : [t];
  return list.some(function (x) {
    return /^(Organization|Corporation|NGO|LocalBusiness|EducationalOrganization|GovernmentOrganization|OnlineBusiness)$/.test(String(x || "").replace(/^.*[/#]/, ""));
  });
}

function addressText(a) {
  if (!a) return "";
  if (typeof a === "string") return cleanText(a, 200);
  if (Array.isArray(a)) return addressText(a[0]);
  var parts = [a.addressLocality, a.addressRegion, a.addressCountry && (a.addressCountry.name || a.addressCountry)]
    .filter(function (x) { return typeof x === "string" && x; })
    .map(function (x) { return cleanText(x, 80); })
    .filter(Boolean);
  return parts.join(", ").slice(0, 200);
}

/**
 * Parses a homepage into { description, hq_location, industry, rss_url } (each "" when absent). The
 * description comes from <meta name="description">, og:description or schema.org Organization JSON-LD.
 * Everything is plain text; rss_url is an advertised, URL-checked feed link (T-92, T-94).
 */
function extractWebsiteMetadata(html, baseUrl) {
  var s = String(html || "");
  var out = { description: "", hq_location: "", industry: "", rss_url: "" };
  var meta = {};
  var re = /<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi; // quoted values may hold ">" (hostile markup)
  var m;
  while ((m = re.exec(s))) {
    var key = (attrOf(m[0], "name") || attrOf(m[0], "property")).toLowerCase();
    if ((key === "description" || key === "og:description") && !meta[key]) meta[key] = cleanText(attrOf(m[0], "content"), DESCRIPTION_MAX);
  }
  var ldDesc = "";
  ldJsonBodies(s).forEach(function (body) {
    var data;
    try {
      data = JSON.parse(body);
    } catch (_) {
      return;
    }
    ldNodes(data, []).forEach(function (n) {
      if (!isOrgType(n["@type"])) return;
      if (!ldDesc && typeof n.description === "string") ldDesc = cleanText(n.description, DESCRIPTION_MAX);
      if (!out.hq_location) out.hq_location = addressText(n.address || n.location);
      if (!out.industry && typeof n.industry === "string") out.industry = cleanText(n.industry, 200);
    });
  });
  out.description = meta.description || meta["og:description"] || ldDesc || "";
  if (baseUrl) out.rss_url = DIGEST.discoverFeed(s, baseUrl) || "";
  if (out.rss_url.length > 500) out.rss_url = "";
  return out;
}

/** A Wikipedia REST summary (parsed JSON or text) → plain description, "" for disambiguation pages or bad data. */
function parseWikipediaSummary(body) {
  var j = body;
  if (typeof body === "string") {
    try {
      j = JSON.parse(body);
    } catch (_) {
      return "";
    }
  }
  if (!j || typeof j !== "object" || j.type === "disambiguation" || typeof j.extract !== "string") return "";
  return cleanText(j.extract, DESCRIPTION_MAX);
}

// ---- Proposals ------------------------------------------------------------------------------------

var FACT_FIELDS = ["description", "hq_location", "industry", "rss_url"];

/**
 * New `contacts_enrichment` candidate rows. org: { entity, owner, description, hq_location, industry, rss_url }.
 * existing: the entity's proposals as { field, value } (any status). extracted: { description, hq_location,
 * industry, rss_url, source, observed_at }. Only a value that differs from the org's own and was never
 * proposed (proposed, accepted or rejected) is returned; owner fields are never written directly.
 */
function proposeFacts(org, existing, extracted) {
  var seen = {};
  (existing || []).forEach(function (e) {
    seen[e.field + "\u0000" + e.value] = true;
  });
  var rows = [];
  FACT_FIELDS.forEach(function (f) {
    var v = cleanText(extracted && extracted[f], f === "description" ? DESCRIPTION_MAX : 500);
    if (!v || v === String((org && org[f]) || "")) return;
    if (seen[f + "\u0000" + v]) return;
    seen[f + "\u0000" + v] = true;
    rows.push({ entity: org.entity, owner: org.owner, field: f, value: v, mode: "set", source: String(extracted.source || "website").slice(0, 100), confidence: 0.6, observed_at: extracted.observed_at || "", status: "proposed" });
  });
  return rows;
}

// ---- Headlines ------------------------------------------------------------------------------------

/** Small stand-in hash for Node tests and callers without one (FNV-1a over two seeds, 16 hex chars). */
function fallbackHash(t) {
  var a = 0x811c9dc5;
  var b = 0x01000193;
  for (var i = 0; i < t.length; i++) {
    a = Math.imul(a ^ t.charCodeAt(i), 16777619) >>> 0;
    b = Math.imul(b + t.charCodeAt(i), 2246822519) >>> 0;
  }
  return ("00000000" + a.toString(16)).slice(-8) + ("00000000" + b.toString(16)).slice(-8);
}

/**
 * Raw feed items (feed-core parseFeed shape) → stored headline shapes. https links only, tracking
 * parameters and markup removed, deduped by link and by title, newest first. At most 50 stay live;
 * items older than 90 days (or over the cap) come back with deleted: true. `hash(text)` defaults to a
 * small FNV hash; the adapter passes sha256.
 */
function normalizeOrgNews(rawItems, via, nowIso, hash) {
  var h = hash || fallbackHash;
  var nowMs = Date.parse(nowIso) || Date.now();
  var seenUrl = {};
  var seenTitle = {};
  var items = [];
  (rawItems || []).forEach(function (r) {
    if (!r) return;
    var link = FEED.cleanLink(r.link);
    if (!link || !DIGEST.checkUrl(link).ok) return;
    var publisher = cleanText(r.publisher, 120);
    var title = cleanText(r.title, 2000);
    if (publisher && title.slice(-(publisher.length + 3)).toLowerCase() === (" - " + publisher).toLowerCase()) title = title.slice(0, -(publisher.length + 3));
    title = cleanText(title, 300);
    if (!title) return;
    var uk = FEED.urlKey(link);
    var tk = FEED.normTitle(title, publisher);
    if (seenUrl[uk] || seenTitle[tk]) return;
    seenUrl[uk] = true;
    seenTitle[tk] = true;
    var at = r.at > 0 && r.at <= nowMs + 3600000 ? r.at : nowMs;
    items.push({
      title: title,
      url: link,
      source: publisher || DIGEST.checkUrl(link).host.replace(/^www\./, ""),
      via: via === "google_news" ? "google_news" : "rss",
      published_at: new Date(at).toISOString(),
      fetched_at: new Date(nowMs).toISOString(),
      body_hash: h(uk + "|" + tk),
      deleted: false,
    });
  });
  items.sort(function (a, b) {
    return Date.parse(b.published_at) - Date.parse(a.published_at);
  });
  var live = 0;
  items.forEach(function (it) {
    if (nowMs - Date.parse(it.published_at) > RETENTION_DAYS * DAY || live >= LIVE_CAP) it.deleted = true;
    else live++;
  });
  return items;
}

// ---- Triggers (pure) ------------------------------------------------------------------------------

function ms(s) {
  var t = Date.parse(String(s || "").replace(" ", "T"));
  return isNaN(t) ? 0 : t;
}

/**
 * Whether an updated organization row should run enrichment and/or a news fetch. org and before:
 * { enrich_requested_at, enriched_at, news_enabled }. Enrichment needs a request newer than the last
 * enrichment, outside the 60 s per-org cooldown; news also runs when news_enabled flips on.
 */
function shouldRun(org, before, nowMs) {
  var req = ms(org.enrich_requested_at);
  var done = ms(org.enriched_at);
  var requested = req > 0 && req > done && !(done > 0 && nowMs - done < COOLDOWN_MS);
  var flipped = !!org.news_enabled && !(before && before.news_enabled);
  return { enrich: requested, news: flipped || (requested && !!org.news_enabled) };
}

// ---- Orchestration --------------------------------------------------------------------------------

/**
 * One fetch through the shared T-55 checks (every redirect hop re-validated). io: { send(request) →
 * { statusCode, headers, body }, toText(body) }. Generic UA, no cookies or auth, 10 s timeout, 1 MB cap.
 * Returns the body text, or "" when anything is refused or fails.
 */
function fetchText(io, url) {
  try {
    var got = DIGEST.fetchChecked(function (u) {
      return io.send(FEED.buildRequest(u));
    }, url);
    var res = got.res;
    var st = Number(res.statusCode);
    if (st < 200 || st >= 300) return "";
    if (DIGEST.sizeError(res.headers, res.body ? res.body.length : 0, MAX_BYTES)) return "";
    return io.toText(res.body);
  } catch (_) {
    return "";
  }
}

function plainOrg(rec) {
  var o = { id: rec.id };
  ["entity", "owner", "name", "domain", "website", "description", "hq_location", "industry", "rss_url", "enriched_at", "enrich_requested_at"].forEach(function (f) {
    o[f] = rec.getString(f);
  });
  o.news_enabled = rec.getBool("news_enabled");
  return o;
}

function iso(n) {
  return new Date(n).toISOString();
}

function fetchNews(app, org, io, nowMs, hash) {
  var rss = org.rss_url && validateOrgUrl(org.rss_url).ok ? org.rss_url : "";
  var raw = [];
  var via = "rss";
  if (rss) {
    try {
      raw = FEED.parseFeed(fetchText(io, rss)).items;
    } catch (_) {
      raw = [];
    }
  }
  if (!raw.length) {
    via = "google_news";
    try {
      raw = FEED.parseFeed(fetchText(io, buildGoogleNewsUrl(org.name, org.domain))).items;
    } catch (_) {
      raw = [];
    }
  }
  var items = normalizeOrgNews(raw, via, iso(nowMs), hash);
  var stored = app.findRecordsByFilter("contacts_org_news", "owner = {:o} && org_entity = {:e}", "", 500, 0, { o: org.owner, e: org.entity });
  var byHash = {};
  stored.forEach(function (r) {
    byHash[r.getString("body_hash")] = r;
  });
  var col = app.findCollectionByNameOrId("contacts_org_news");
  var created = 0;
  var deleted = 0;
  items.forEach(function (it) {
    var ex = byHash[it.body_hash];
    if (ex) {
      if (it.deleted && !ex.getBool("deleted")) {
        ex.set("deleted", true);
        ex.set("version", ex.getInt("version") + 1);
        app.save(ex);
        deleted++;
      }
      return;
    }
    if (it.deleted) return;
    var rec = new Record(col);
    rec.set("org_entity", org.entity);
    rec.set("owner", org.owner);
    rec.set("title", it.title);
    rec.set("url", it.url);
    rec.set("source", it.source);
    rec.set("via", it.via);
    rec.set("published_at", it.published_at);
    rec.set("fetched_at", it.fetched_at);
    rec.set("body_hash", it.body_hash);
    rec.set("version", 1);
    rec.set("deleted", false);
    app.save(rec);
    created++;
  });
  // Stored live items that aged out or fell off the cap are soft-deleted too.
  var liveCount = 0;
  stored
    .filter(function (r) { return !r.getBool("deleted"); })
    .sort(function (a, b) { return ms(b.getString("published_at")) - ms(a.getString("published_at")); })
    .forEach(function (r) {
      if (nowMs - ms(r.getString("published_at")) > RETENTION_DAYS * DAY || liveCount >= LIVE_CAP) {
        r.set("deleted", true);
        r.set("version", r.getInt("version") + 1);
        app.save(r);
        deleted++;
      } else liveCount++;
    });
  return { created: created, deleted: deleted, via: via };
}

/**
 * Enrichment from public sources (the org's website and Wikipedia, by org name only) as proposed facts,
 * plus headlines from the company feed or Google News. io: { send, toText, sha256 }. `opts`:
 * { enrich: bool, news: bool } (both default true). Sets `enriched_at` on the org without touching
 * `enrich_requested_at`. Returns counts only; a failed source never blocks the others.
 */
function enrichOrgAndFetchNews(app, orgRecord, io, nowMs, opts) {
  var o = opts || {};
  var org = plainOrg(orgRecord);
  var out = { proposed: 0, created: 0, deleted: 0, sources: 0 };
  if (o.enrich !== false) {
    var extracted = { source: "website", observed_at: iso(nowMs) };
    var site = org.website && validateOrgUrl(org.website).ok ? org.website : org.domain && validateOrgUrl("https://" + org.domain).ok ? "https://" + org.domain : "";
    if (site) {
      var meta = extractWebsiteMetadata(fetchText(io, site), site);
      if (meta.description || meta.hq_location || meta.industry || meta.rss_url) out.sources++;
      FACT_FIELDS.forEach(function (f) {
        extracted[f] = meta[f];
      });
    }
    var wurl = buildWikipediaUrl(org.name);
    if (wurl) {
      var wiki = parseWikipediaSummary(fetchText(io, wurl));
      if (wiki) {
        out.sources++;
        if (!extracted.description) {
          extracted.description = wiki;
          extracted.source = "wikipedia";
        }
      }
    }
    var existing = app.findRecordsByFilter("contacts_enrichment", "owner = {:o} && entity = {:e}", "", 500, 0, { o: org.owner, e: org.entity }).map(function (r) {
      return { field: r.getString("field"), value: r.getString("value") };
    });
    var rows = proposeFacts(org, existing, extracted);
    var col = app.findCollectionByNameOrId("contacts_enrichment");
    rows.forEach(function (r) {
      var rec = new Record(col);
      for (var k in r) rec.set(k, r[k]);
      rec.set("version", 1);
      rec.set("deleted", false);
      app.save(rec);
    });
    out.proposed = rows.length;
  }
  if (o.news !== false && org.news_enabled) {
    var n = fetchNews(app, org, io, nowMs, io.sha256);
    out.created = n.created;
    out.deleted = n.deleted;
    out.sources++;
  }
  // A fresh copy: the hook's own record is mid-flight. The write does not satisfy "request newer than enriched".
  if (o.enrich !== false) {
    var fresh = app.findRecordById("contacts_organizations", org.id);
    fresh.set("enriched_at", iso(nowMs));
    fresh.set("version", fresh.getInt("version") + 1);
    app.save(fresh);
  }
  console.log(JSON.stringify({ level: "info", msg: "contacts_org.enriched", proposed: out.proposed, news_created: out.created, news_deleted: out.deleted, sources: out.sources }));
  return out;
}

module.exports = {
  UA: UA,
  LIVE_CAP: LIVE_CAP,
  RETENTION_DAYS: RETENTION_DAYS,
  COOLDOWN_MS: COOLDOWN_MS,
  cleanText: cleanText,
  validateOrgUrl: validateOrgUrl,
  buildWikipediaUrl: buildWikipediaUrl,
  buildGoogleNewsUrl: buildGoogleNewsUrl,
  extractWebsiteMetadata: extractWebsiteMetadata,
  parseWikipediaSummary: parseWikipediaSummary,
  proposeFacts: proposeFacts,
  normalizeOrgNews: normalizeOrgNews,
  shouldRun: shouldRun,
  fetchText: fetchText,
  enrichOrgAndFetchNews: enrichOrgAndFetchNews,
};
