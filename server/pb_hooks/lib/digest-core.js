// News digest (Refresh R2 S3, ADR-014). Pure rules first (unit-tested in Node): URL safety, feed
// discovery, RSS/Atom parsing, and choosing the two headlines. The thin PocketBase adapter at the
// bottom fetches with $http and writes glances. Logs never carry headlines or URLs, only counts.

var MAX_BYTES = 1024 * 1024;
var MAX_AGE_MS = 48 * 3600 * 1000;
var HEADLINES = 2;

/** Starter sources (Nick, 2026-11-29). Settings → Digest offers them when the list is empty. */
var STARTERS = [
  { name: "Milford Daily News", kind: "feed", input: "https://www.milforddailynews.com/section/feed" },
  { name: "Milford Free Press", kind: "feed", input: "https://www.milfordfreepress.com/categories/news/feed/" },
  { name: "Milford TV", kind: "youtube", input: "https://www.youtube.com/user/MyMilfordTV" },
  { name: "Local Raydio", kind: "youtube", input: "https://www.youtube.com/@LocalRaydio" },
];

/**
 * ADR-014 #4 / T-55: only public https hosts. No IP literals, localhost, single-label names, or
 * tailnet / private suffixes, so a typed URL cannot steer the mini PC at itself or the tailnet.
 */
function safeUrl(u) {
  var m = /^https:\/\/([^/?#:@\s]+)(?::(\d+))?(?:[/?#][^\s]*)?$/i.exec(String(u || "").trim());
  if (!m) return null;
  var host = m[1].toLowerCase();
  if (m[2] && m[2] !== "443") return null;
  if (host.indexOf(".") < 0) return null;
  if (/^[\d.]+$/.test(host) || host.indexOf("[") >= 0) return null;
  if (/(^|\.)(localhost|local|internal|lan|home|arpa|ts\.net)$/.test(host)) return null;
  return String(u).trim();
}

/**
 * Feed text → plain text. Entities are decoded first and tags stripped after, repeatedly, so an
 * encoded "&lt;script&gt;" cannot come back as markup; any `<` or `>` left is dropped. Headlines are
 * shown as text (never HTML) anyway; this keeps the stored value inert (CodeQL js/incomplete-multi-character-sanitization).
 */
function decode(s) {
  var t = String(s || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, function (_, n) {
      return String.fromCharCode(Number(n));
    })
    .replace(/&#x([0-9a-f]+);/gi, function (_, n) {
      return String.fromCharCode(parseInt(n, 16));
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
  var prev;
  do {
    prev = t;
    t = t.replace(/<[^<>]*>/g, "");
  } while (t !== prev);
  return t.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
}

function tag(block, name) {
  var m = new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + name + ">", "i").exec(block);
  return m ? m[1] : "";
}

function absolute(href, base) {
  if (/^https?:\/\//i.test(href)) return href;
  var m = /^(https:\/\/[^/]+)(\/[^?#]*)?/i.exec(base);
  if (!m) return "";
  if (href.charAt(0) === "/") return href.charAt(1) === "/" ? "https:" + href : m[1] + href;
  var dir = (m[2] || "/").replace(/[^/]*$/, "");
  return m[1] + dir + href;
}

/** RSS 2.0 or Atom (including YouTube's) → [{ title, link, at }] with `at` in ms (0 when missing). */
function parseFeed(xml) {
  var s = String(xml || "");
  var out = [];
  var isAtom = /<feed[\s>]/i.test(s) && !/<rss[\s>]/i.test(s);
  var re = isAtom ? /<entry[\s>][\s\S]*?<\/entry>/gi : /<item[\s>][\s\S]*?<\/item>/gi;
  var m;
  while ((m = re.exec(s)) && out.length < 100) {
    var b = m[0];
    var title = decode(tag(b, "title"));
    var link;
    if (isAtom) {
      var lm = /<link\b[^>]*rel=["']alternate["'][^>]*>/i.exec(b) || /<link\b[^>]*>/i.exec(b);
      var hm = lm && /href=["']([^"']+)["']/i.exec(lm[0]);
      link = hm ? decode(hm[1]) : "";
    } else {
      link = decode(tag(b, "link")) || decode(tag(b, "guid"));
    }
    var when = decode(tag(b, isAtom ? "published" : "pubDate")) || decode(tag(b, "updated")) || decode(tag(b, "dc:date"));
    var at = Date.parse(when);
    if (title && safeUrl(link)) out.push({ title: title.slice(0, 300), link: link, at: isNaN(at) ? 0 : at });
  }
  return out;
}

/** A homepage's advertised feed, else null. */
function discoverFeed(html, pageUrl) {
  var re = /<link\b[^>]*>/gi;
  var m;
  while ((m = re.exec(String(html || "")))) {
    var t = m[0];
    if (!/rel=["']?alternate/i.test(t) || !/type=["']application\/(rss|atom)\+xml["']/i.test(t)) continue;
    var h = /href=["']([^"']+)["']/i.exec(t);
    if (!h) continue;
    var u = safeUrl(absolute(decode(h[1]), pageUrl));
    if (u) return u;
  }
  return null;
}

/** YouTube channel id from a channel page (`"channelId":"UC…"`, `<meta itemprop="identifier">`, or `externalId`). */
function youtubeChannelId(html) {
  var s = String(html || "");
  var m = /"(?:channelId|externalId)"\s*:\s*"(UC[0-9A-Za-z_-]{22})"/.exec(s) || /itemprop=["'](?:channelId|identifier)["'][^>]*content=["'](UC[0-9A-Za-z_-]{22})["']/.exec(s) || /channel\/(UC[0-9A-Za-z_-]{22})/.exec(s);
  return m ? m[1] : null;
}

/** The page to read for a youtube source: a channel URL, a /user/ URL or an @handle. */
function youtubePage(input) {
  var s = String(input || "").trim();
  if (/^@[\w.-]{3,100}$/.test(s)) return "https://www.youtube.com/" + s;
  var m = /^https:\/\/(?:www\.|m\.)?youtube\.com\/(channel\/UC[0-9A-Za-z_-]{22}|user\/[\w.-]+|c\/[\w.-]+|@[\w.-]+)\/?$/i.exec(s);
  return m ? "https://www.youtube.com/" + m[1] : null;
}

var youtubeFeed = function (id) {
  return "https://www.youtube.com/feeds/videos.xml?channel_id=" + id;
};

/**
 * ADR-014 §4.2: newest first, at most one item per source, nothing older than 48 h, two in all.
 * sources: [{ name, items: [{ title, link, at }] }]
 */
function pickHeadlines(sources, now) {
  var best = [];
  for (var i = 0; i < sources.length; i++) {
    var items = (sources[i].items || []).filter(function (it) {
      return it.at > 0 && it.at <= now + 3600 * 1000 && now - it.at <= MAX_AGE_MS;
    });
    items.sort(function (a, b) {
      return b.at - a.at;
    });
    if (items.length) best.push({ source: sources[i].name, title: items[0].title, link: items[0].link, at: items[0].at });
  }
  best.sort(function (a, b) {
    return b.at - a.at;
  });
  return best.slice(0, HEADLINES);
}

/** core_glances fields for the digest: one per headline, or a single "nothing new" card. */
function digestGlances(headlines, date) {
  if (!headlines.length) return [{ key: "news_none", app_id: "news", date: date, title: "Local news", detail: "No new local news", link: "", value: null, unit: "", target: null, deep_link: "" }];
  return headlines.map(function (h, i) {
    var t = h.title.length > 120 ? h.title.slice(0, 119) + "…" : h.title;
    return { key: "headline_" + (i + 1), app_id: "news", date: date, title: h.source.slice(0, 60), detail: t, link: h.link, value: null, unit: "", target: null, deep_link: "" };
  });
}

// ---- PocketBase adapter (JSVM only) ----------------------------------------------------------

function fetchText(url) {
  if (!safeUrl(url)) throw new Error("blocked url");
  var res = $http.send({ url: url, method: "GET", timeout: 10, headers: { "User-Agent": "Supra-digest/1.0", Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8" } });
  if (res.statusCode < 200 || res.statusCode >= 300) throw new Error("HTTP " + res.statusCode);
  if (res.body && res.body.length > MAX_BYTES) throw new Error("response over 1 MB");
  return toString(res.body);
}

/** Resolves a source's feed URL once (homepage discovery, /feed/ and /rss, or YouTube's channel id). */
function resolveFeed(src) {
  if (src.kind === "youtube") {
    var page = youtubePage(src.input);
    if (!page) return { url: null, error: "Not a YouTube channel, /user/ link or @handle" };
    var direct = /channel\/(UC[0-9A-Za-z_-]{22})/.exec(page);
    if (direct) return { url: youtubeFeed(direct[1]) };
    var id = youtubeChannelId(fetchText(page));
    return id ? { url: youtubeFeed(id) } : { url: null, error: "Channel id not found on the page" };
  }
  var u = safeUrl(src.input);
  if (!u) return { url: null, error: "Only public https addresses" };
  var body = fetchText(u);
  if (parseFeed(body).length || /<(rss|feed)[\s>]/i.test(body)) return { url: u };
  var found = discoverFeed(body, u);
  if (found) return { url: found };
  var root = /^(https:\/\/[^/]+)/.exec(u)[1];
  var guesses = [root + "/feed/", root + "/rss"];
  for (var i = 0; i < guesses.length; i++) {
    try {
      if (/<(rss|feed)[\s>]/i.test(fetchText(guesses[i]))) return { url: guesses[i] };
    } catch (_) {
      // try the next guess
    }
  }
  return { url: null, error: "No feed found" };
}

function ymd(d) {
  var p = function (n) {
    return (n < 10 ? "0" : "") + n;
  };
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
}

/** Refresh one owner's digest: fetch every source, record status, publish the headline glances. */
function refreshOwner(app, hash, owner) {
  var sources = app.findRecordsByFilter("digest_sources", "owner = {:o}", "sort,created", 50, 0, { o: owner });
  var read = [];
  var working = 0;
  for (var i = 0; i < sources.length; i++) {
    var s = sources[i];
    var items = [];
    try {
      var url = s.getString("feed_url");
      if (!url) {
        var r = resolveFeed({ kind: s.getString("kind"), input: s.getString("input") });
        if (!r.url) {
          s.set("status", "no_feed");
          s.set("last_error", String(r.error || "No feed found").slice(0, 200));
          s.set("items", 0);
          s.set("last_checked", new Date().toISOString());
          app.save(s);
          continue;
        }
        url = r.url;
        s.set("feed_url", url);
      }
      items = parseFeed(fetchText(url));
      s.set("status", "working");
      s.set("last_error", "");
      working++;
    } catch (err) {
      s.set("status", "failing");
      s.set("last_error", String(err).slice(0, 200));
    }
    s.set("items", items.length);
    s.set("last_checked", new Date().toISOString());
    app.save(s);
    read.push({ name: s.getString("name"), items: items });
  }
  var date = ymd(new Date());
  var want = sources.length ? digestGlances(pickHeadlines(read, Date.now()), date) : [];
  var lib = require(__hooks + "/lib/agenda-core.js");
  var keys = ["headline_1", "headline_2", "news_none"];
  for (var k = 0; k < keys.length; k++) {
    var g = null;
    for (var j = 0; j < want.length; j++) if (want[j].key === keys[k]) g = want[j];
    lib.upsertGlance(app, hash, owner, "news:" + keys[k] + ":" + date, g);
  }
  console.log(JSON.stringify({ level: "info", msg: "digest.refreshed", sources: sources.length, working: working, headlines: want.filter(function (x) { return x.key !== "news_none"; }).length }));
  return { sources: sources.length, working: working };
}

module.exports = {
  STARTERS: STARTERS,
  MAX_AGE_MS: MAX_AGE_MS,
  safeUrl: safeUrl,
  parseFeed: parseFeed,
  discoverFeed: discoverFeed,
  youtubeChannelId: youtubeChannelId,
  youtubePage: youtubePage,
  pickHeadlines: pickHeadlines,
  digestGlances: digestGlances,
  resolveFeed: resolveFeed,
  refreshOwner: refreshOwner,
};
