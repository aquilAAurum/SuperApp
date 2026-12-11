// News digest (Refresh R2 S3, ADR-014). Pure rules first (unit-tested in Node): URL safety, feed
// discovery, RSS/Atom parsing, and choosing the two headlines. The thin PocketBase adapter at the
// bottom fetches with $http and writes glances. Logs never carry headlines or URLs, only counts.

var MAX_BYTES = 1024 * 1024;
/** Only YouTube channel pages (channel-id discovery) may be bigger: they run past 1 MB. Feeds stay at MAX_BYTES. */
var MAX_YOUTUBE_HTML_BYTES = 4 * 1024 * 1024;
var MAX_AGE_MS = 48 * 3600 * 1000;
var HEADLINES = 2;

/** Starter sources (Nick, 2026-11-29). Settings → Digest offers them when the list is empty. */
var STARTERS = [
  { name: "Milford Daily News", kind: "feed", input: "https://news.google.com/rss/search?q=site:milforddailynews.com&hl=en-US&gl=US&ceid=US:en" },
  { name: "Milford Free Press", kind: "feed", input: "https://news.google.com/rss/search?q=site:milfordfreepress.com&hl=en-US&gl=US&ceid=US:en" },
  { name: "Milford TV", kind: "youtube", input: "https://www.youtube.com/channel/UCDLGK0i4xf5qqHxdohy8Mng" },
  { name: "Local Raydio", kind: "youtube", input: "https://www.youtube.com/channel/UCTdvqBrWgImytR7wLZY8NtA" },
  { name: "Town of Milford News", kind: "feed", input: "https://www.milfordma.gov/RSSFeed.aspx?ModID=1&CID=All-newsflash.xml" },
];

var MAX_HOPS = 5;
var REDIRECTS = { 301: true, 302: true, 303: true, 307: true, 308: true };

/** Names that only make sense inside a home network or tailnet (ADR-014 #4, T-55). */
var PRIVATE_SUFFIX = /(^|\.)(localhost|localdomain|local|internal|intranet|corp|lan|home|arpa|ts\.net)$/;

/** Public wildcard DNS services whose names resolve to any address written in them, loopback included (T-55, 2026-12-06). */
var REBIND_SUFFIX = /(^|\.)(nip\.io|sslip\.io|xip\.io|traefik\.me|localtest\.me|lvh\.me|vcap\.me|local\.gd|lacolhost\.com)$/;

/**
 * An IPv4 address in any form a resolver accepts (dotted with 1 to 4 parts, each decimal, octal with a
 * leading 0, or hex with 0x) as a 32-bit number, else null. "2130706433", "0x7f000001", "0177.0.0.1" and
 * "127.1" are all 127.0.0.1.
 */
function ipv4Value(host) {
  var parts = String(host || "").split(".");
  if (parts.length < 1 || parts.length > 4) return null;
  var nums = [];
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i];
    var n;
    if (/^0x[0-9a-f]*$/i.test(p)) n = p.length > 2 ? parseInt(p.slice(2), 16) : 0;
    else if (/^0[0-7]+$/.test(p)) n = parseInt(p, 8);
    else if (/^(0|[1-9]\d*)$/.test(p)) n = parseInt(p, 10);
    else return null;
    nums.push(n);
  }
  var last = nums.pop();
  for (var j = 0; j < nums.length; j++) if (nums[j] > 255) return null;
  if (last >= Math.pow(256, 4 - nums.length)) return null;
  var v = 0;
  for (var k = 0; k < nums.length; k++) v = v * 256 + nums[k];
  return v * Math.pow(256, 4 - nums.length) + last;
}

/** An IPv6 literal (brackets and zone allowed, IPv4 tail allowed) as eight 16-bit numbers, else null. */
function ipv6Parts(host) {
  var h = String(host || "").replace(/^\[|\]$/g, "").replace(/%.*$/, "").toLowerCase();
  if (h.indexOf(":") < 0 || !/^[0-9a-f:.]+$/.test(h)) return null;
  var tail = [];
  var m = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(h);
  if (m) {
    var v4 = m[2].split(".").map(Number);
    for (var t = 0; t < 4; t++) if (v4[t] > 255) return null;
    tail = [v4[0] * 256 + v4[1], v4[2] * 256 + v4[3]];
    h = m[1].slice(-2) === "::" ? m[1] : m[1].slice(0, -1);
  }
  var halves = h.split("::");
  if (halves.length > 2) return null;
  var read = function (x) {
    return x === "" ? [] : x.split(":");
  };
  var a = read(halves[0]);
  var b = halves.length === 2 ? read(halves[1]) : [];
  var want = 8 - tail.length;
  if (halves.length === 1 && a.length !== want) return null;
  if (halves.length === 2 && a.length + b.length >= want) return null;
  var groups = a.slice();
  if (halves.length === 2) for (var z = a.length + b.length; z < want; z++) groups.push("0");
  groups = groups.concat(b);
  var out = [];
  for (var i = 0; i < groups.length; i++) {
    if (!/^[0-9a-f]{1,4}$/.test(groups[i])) return null;
    out.push(parseInt(groups[i], 16));
  }
  return out.concat(tail);
}

function v4Denied(v) {
  var o = [Math.floor(v / 16777216) % 256, Math.floor(v / 65536) % 256, Math.floor(v / 256) % 256, v % 256];
  if (o[0] === 0) return "this network";
  if (o[0] === 127) return "loopback";
  if (o[0] === 10 || (o[0] === 172 && o[1] >= 16 && o[1] <= 31) || (o[0] === 192 && o[1] === 168)) return "private network";
  if (o[0] === 100 && o[1] >= 64 && o[1] <= 127) return "tailnet or carrier NAT (100.64.0.0/10)";
  if (o[0] === 169 && o[1] === 254) return o[2] === 169 && o[3] === 254 ? "cloud metadata" : "link-local";
  if (o[0] === 192 && o[1] === 0 && (o[2] === 0 || o[2] === 2)) return "reserved";
  if (o[0] === 198 && (o[1] === 18 || o[1] === 19)) return "reserved";
  if ((o[0] === 198 && o[1] === 51 && o[2] === 100) || (o[0] === 203 && o[1] === 0 && o[2] === 113)) return "reserved";
  if (o[0] >= 224) return "multicast or reserved";
  return null;
}

/**
 * Why an address must never be fetched (loopback, private, tailnet, link-local, metadata, ULA,
 * reserved), or null for a public address. Accepts IPv4 in any resolver form and IPv6, including
 * IPv4-mapped, NAT64 and 6to4 forms that carry an IPv4 address inside.
 */
function deniedAddress(addr) {
  var a = String(addr || "").trim();
  var v4 = ipv4Value(a);
  if (v4 !== null) return v4Denied(v4);
  var g = ipv6Parts(a);
  if (!g) return "not an address";
  var embedded = function (hi, lo) {
    return g[hi] * 65536 + g[lo];
  };
  var zeroTo = function (n) {
    for (var i = 0; i < n; i++) if (g[i] !== 0) return false;
    return true;
  };
  if (zeroTo(8)) return "unspecified";
  if (zeroTo(7) && g[7] === 1) return "loopback";
  if (zeroTo(5) && g[5] === 0xffff) return v4Denied(embedded(6, 7)) || null; // ::ffff:a.b.c.d
  if (zeroTo(6)) return v4Denied(embedded(6, 7)) || "reserved"; // ::a.b.c.d (deprecated)
  if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) return v4Denied(embedded(6, 7)); // NAT64
  if (g[0] === 0x2002) return v4Denied(embedded(1, 2)); // 6to4
  if ((g[0] & 0xfe00) === 0xfc00) return g[0] === 0xfd7a && g[1] === 0x115c && g[2] === 0xa1e0 ? "tailnet (fd7a:115c:a1e0::/48)" : "unique local (fc00::/7)";
  if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return "link-local";
  if ((g[0] & 0xff00) === 0xff00) return "multicast";
  if (g[0] === 0x2001 && g[1] === 0x0db8) return "reserved";
  return null;
}

/**
 * ADR-014 #4 / T-55: may the server fetch this URL? Only public https hosts on port 443: no
 * credentials, no IP literal in any form (dotted, decimal, hex, octal, IPv6), no localhost,
 * single-label, non-ASCII or numeric-TLD names, no tailnet or private suffixes and no wildcard DNS
 * services that answer with private addresses. { ok, url, host } or { ok: false, reason }.
 * Applied to typed URLs, discovered feeds, guesses, every redirect hop and every stored link.
 */
function checkUrl(u) {
  var s = String(u || "").trim();
  var m = /^https:\/\/([^/?#:@\s\\]+)(?::(\d+))?(?:[/?#][^\s\\]*)?$/i.exec(s);
  if (!/^https:\/\//i.test(s)) return { ok: false, reason: "not https" };
  if (/^https:\/\/(?:[^/?#]*@)?\[/i.test(s)) return { ok: false, reason: "IP address" };
  if (!m) return { ok: false, reason: "malformed address" };
  var host = m[1].toLowerCase();
  if (m[2] && m[2] !== "443") return { ok: false, reason: "port other than 443" };
  if (host.charAt(0) === "[" || host.indexOf("[") >= 0) return { ok: false, reason: "IP address" };
  if (/[^a-z0-9.-]/.test(host)) return { ok: false, reason: "non-ASCII or invalid host" };
  if (ipv4Value(host) !== null) return { ok: false, reason: "IP address" };
  var labels = host.split(".");
  if (labels.length < 2 || labels.some(function (l) { return l === ""; })) return { ok: false, reason: "not a public host name" };
  if (!/^([a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(labels[labels.length - 1])) return { ok: false, reason: "not a public host name" };
  if (PRIVATE_SUFFIX.test(host)) return { ok: false, reason: "private host name" };
  if (REBIND_SUFFIX.test(host)) return { ok: false, reason: "wildcard DNS name" };
  return { ok: true, url: s, host: host };
}

/** The URL when checkUrl allows it, else null (the historical T-55 helper). */
function safeUrl(u) {
  var c = checkUrl(u);
  return c.ok ? c.url : null;
}

/** A redirect's Location resolved against the URL that answered; "" when it cannot be resolved safely. */
function resolveLocation(loc, base) {
  var l = String(loc || "").trim();
  if (!l || /[\s\\]/.test(l)) return "";
  for (var c = 0; c < l.length; c++) if (l.charCodeAt(c) < 32 || l.charCodeAt(c) === 127) return "";
  if (/^[a-z][a-z0-9+.-]*:/i.test(l)) return l;
  var m = /^(https:\/\/[^/?#]+)([^?#]*)(\?[^#]*)?/i.exec(base);
  if (!m) return "";
  if (l.slice(0, 2) === "//") return "https:" + l;
  if (l.charAt(0) === "/") return m[1] + l;
  if (l.charAt(0) === "?") return m[1] + (m[2] || "/") + l;
  if (l.charAt(0) === "#") return m[1] + (m[2] || "/") + (m[3] || "");
  return m[1] + (m[2] || "/").replace(/[^/]*$/, "") + l;
}

/** A response header, case-insensitively; PocketBase gives arrays of values. */
function header(headers, name) {
  if (!headers) return "";
  var want = name.toLowerCase();
  for (var k in headers) {
    if (Object.prototype.hasOwnProperty.call(headers, k) && k.toLowerCase() === want) {
      var v = headers[k];
      return String(Array.isArray(v) ? v[0] : v === undefined || v === null ? "" : v);
    }
  }
  return "";
}

/**
 * Q-8 / T-55: fetch with redirects followed by hand. `send(url)` makes one request that does not
 * follow redirects and returns { statusCode, headers, body }. Every hop (the first URL included) must
 * pass checkUrl; with `opts.resolve(host)` (where the runtime can resolve names) every address the
 * name resolves to must pass deniedAddress too. At most `opts.maxHops` redirects (default 5).
 * Returns { res, hops: [{ status, host }], finalUrl }; throws "redirect refused: <reason>" or
 * "blocked url: <reason>" before anything is sent to a refused hop.
 */
function fetchChecked(send, url, opts) {
  var o = opts || {};
  var maxHops = o.maxHops === undefined ? MAX_HOPS : o.maxHops;
  var hops = [];
  var cur = url;
  for (;;) {
    var why = hops.length ? "redirect refused: " : "blocked url: ";
    var c = checkUrl(cur);
    if (!c.ok) throw new Error(why + c.reason);
    if (o.resolve) {
      var addrs = o.resolve(c.host) || [];
      if (!addrs.length) throw new Error(why + "name does not resolve");
      for (var i = 0; i < addrs.length; i++) {
        var d = deniedAddress(addrs[i]);
        if (d) throw new Error(why + "resolves to a " + d + " address");
      }
    }
    var res = send(c.url);
    var status = Number(res && res.statusCode);
    if (!REDIRECTS[status]) return { res: res, hops: hops, finalUrl: c.url };
    var next = resolveLocation(header(res.headers, "Location"), c.url);
    if (!next) throw new Error("redirect refused: missing or malformed Location");
    if (hops.length >= maxHops) throw new Error("redirect refused: more than " + maxHops + " redirects");
    hops.push({ status: status, host: c.host });
    cur = next;
  }
}

/** T-79 / F-2: the size cap (1 MB unless `max` is given), from the declared Content-Length first, then the bytes received. */
function sizeError(headers, length, max) {
  var cap = max || MAX_BYTES;
  var declared = Number(header(headers, "Content-Length"));
  if ((declared && declared > cap) || length > cap) return "response over " + cap / (1024 * 1024) + " MB";
  return null;
}

/**
 * T-79 / F-3: a feed that declares a DTD or entities is refused, never expanded (no XXE, no billion
 * laughs). Markup inside CDATA sections is content, so an article quoting "<!DOCTYPE html>" passes.
 */
function declaresDtd(xml) {
  var s = String(xml || "").replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");
  return /<!DOCTYPE|<!ENTITY/i.test(s);
}

/** A body treated as a feed: refused when it declares a DTD. */
function feedBody(text) {
  if (declaresDtd(text)) throw new Error("DTD not allowed");
  return text;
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
  // The origin stops at the first "/", "?" or "#": "https://a.example?x" has origin "https://a.example".
  var m = /^(https:\/\/[^/?#]+)(\/[^?#]*)?/i.exec(base);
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

/** feed-core.js loads this file, so it is required only when the adapter runs (no load-time cycle). */
function feedCore() {
  return require(typeof __hooks === "string" ? __hooks + "/lib/feed-core.js" : "./feed-core.js");
}

/**
 * A text fetcher over one-request `send`: hop-checked redirects, 2xx only, the 1 MB cap before the
 * bytes are turned into text. `toText` turns the body into a string (PocketBase's `toString`).
 */
function makeFetchText(send, toText, opts) {
  return function (url, o) {
    var r = fetchChecked(send, url, opts);
    var res = r.res;
    if (res.statusCode < 200 || res.statusCode >= 300) throw new Error("HTTP " + res.statusCode);
    var tooBig = sizeError(res.headers, res.body ? res.body.length : 0, o && o.maxBytes);
    if (tooBig) throw new Error(tooBig);
    return toText(res.body);
  };
}

/**
 * PocketBase 0.34.2 `$http.send` follows up to 10 redirects inside Go's http.DefaultClient and has no
 * option to stop it, does not report the final URL, cannot resolve names, and reads the whole body
 * before it returns (checked against the v0.34.2 source and by a local probe, 2026-12-06). So inside
 * PocketBase the hop checks in fetchChecked see only the first URL; redirects that the Go client
 * follows are not re-checked (T-55 residual, documented). The 1 MB cap applies after the download,
 * which the 10 s timeout bounds. fetchChecked is the same policy the validator applies with real
 * hop-by-hop control, and the adapter picks it up unchanged if PocketBase ever exposes manual redirects.
 */
function pbSend(url) {
  // One request builder for every outbound feed request (generic User-Agent, no cookies; AE-08, T-83).
  return $http.send(feedCore().buildRequest(url));
}

function fetchText(url, o) {
  return makeFetchText(pbSend, toString)(url, o);
}

/** Resolves a source's feed URL once (homepage discovery, /feed/ and /rss, or YouTube's channel id). */
function resolveFeed(src, fetchFn) {
  var get = fetchFn || fetchText;
  if (src.kind === "youtube") {
    var page = youtubePage(src.input);
    if (!page) return { url: null, error: "Not a YouTube channel, /user/ link or @handle" };
    var direct = /channel\/(UC[0-9A-Za-z_-]{22})/.exec(page);
    if (direct) return { url: youtubeFeed(direct[1]) };
    var id = youtubeChannelId(get(page, { maxBytes: MAX_YOUTUBE_HTML_BYTES }));
    return id ? { url: youtubeFeed(id) } : { url: null, error: "Channel id not found on the page" };
  }
  var u = safeUrl(src.input);
  if (!u) return { url: null, error: "Only public https addresses" };
  var body = get(u);
  if (/<(rss|feed)[\s>]/i.test(body) || parseFeed(body).length) {
    feedBody(body);
    return { url: u };
  }
  var found = discoverFeed(body, u);
  if (found) return { url: found };
  var root = "https://" + checkUrl(u).host; // the checked host, never a prefix of the raw string
  var guesses = [root + "/feed/", root + "/rss"];
  for (var i = 0; i < guesses.length; i++) {
    try {
      var g = get(guesses[i]);
      if (/<(rss|feed)[\s>]/i.test(g)) {
        feedBody(g);
        return { url: guesses[i] };
      }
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

/** A source's stored items from the Aerie archive as the digest's { title, link, at }. */
function archiveItems(app, feed, owner, sourceId) {
  try {
    var rows = app.findRecordsByFilter("aerie_items", "owner = {:o} && source = {:s} && deleted = false", "-published_at", 50, 0, { o: owner, s: sourceId });
    return feed.digestItems(
      rows.map(function (r) {
        return { source: sourceId, title: r.getString("title"), link: r.getString("link"), published_at: r.getString("published_at"), deleted: false };
      }),
      sourceId,
    );
  } catch (_) {
    return [];
  }
}

/** Refresh one owner's digest: read shared sources from the archive, fetch the rest, publish the headline glances. */
function refreshOwner(app, hash, owner) {
  // The Aerie's own catalogue rows (use: aerie only) never reach Today's headlines; rows with no `use` predate it.
  var all = app.findRecordsByFilter("digest_sources", "owner = {:o}", "sort,created", 200, 0, { o: owner });
  var sources = [];
  for (var n = 0; n < all.length; n++) {
    var use = Array.prototype.slice.call(all[n].getStringSlice("use"));
    if (!use.length || use.indexOf("digest") >= 0) sources.push(all[n]);
  }
  var read = [];
  var working = 0;
  var feed = feedCore();
  for (var i = 0; i < sources.length; i++) {
    var s = sources[i];
    var items = [];
    if (feed.usesAerie(s.getStringSlice("use"))) {
      // ADR-023 #4: a source shared with The Aerie is fetched once by the aerie cron (feed-core.js) and
      // stored in aerie_items. The digest only reads the archive; its picking rules are unchanged.
      items = archiveItems(app, feed, owner, s.id);
      if (s.getString("status") === "working") working++;
      read.push({ name: s.getString("name"), items: items });
      continue;
    }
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
      items = parseFeed(feedBody(fetchText(url)));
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
  MAX_BYTES: MAX_BYTES,
  MAX_YOUTUBE_HTML_BYTES: MAX_YOUTUBE_HTML_BYTES,
  MAX_HOPS: MAX_HOPS,
  safeUrl: safeUrl,
  checkUrl: checkUrl,
  deniedAddress: deniedAddress,
  resolveLocation: resolveLocation,
  fetchChecked: fetchChecked,
  makeFetchText: makeFetchText,
  sizeError: sizeError,
  declaresDtd: declaresDtd,
  feedBody: feedBody,
  parseFeed: parseFeed,
  discoverFeed: discoverFeed,
  youtubeChannelId: youtubeChannelId,
  youtubePage: youtubePage,
  pickHeadlines: pickHeadlines,
  digestGlances: digestGlances,
  resolveFeed: resolveFeed,
  refreshOwner: refreshOwner,
};
