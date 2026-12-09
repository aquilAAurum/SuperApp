// Recipe import (SA-2026-016, ADR-024 #1-#6): pure rules first (unit-tested in Node, plain CommonJS so
// PocketBase's JSVM loads it too). The thin PocketBase route lives in pb_hooks/recipes.pb.js.
//
// A URL goes through the same SSRF guard as the feeds (digest-core.checkUrl / fetchChecked: https only,
// no IP literals, private, tailnet or .local names, no odd ports, every redirect hop re-checked), a 1 MB
// cap (4 MB for a YouTube page), a 10 s timeout, a generic User-Agent and no cookies or credentials (T-98).
// The page is parsed into a DRAFT (JSON-LD, then a heuristic HTML fallback, or YouTube metadata) and
// returned; nothing is ever saved here. Every string in the draft is plain text: no HTML, scripts, control
// or bidi characters survive (T-99). YouTube step links are built by the server from a validated video id
// (T-100, T-102). Logs carry status, tier and counts, never page text or URLs (D18).
//
// CodeQL guardrail: no regular expression ever matches a <script> or <style> block (js/bad-tag-filter);
// blocks are removed with indexOf scanning (stripBlock) and the remaining tags by plainText().

var DIGEST = require(typeof __hooks === "string" ? __hooks + "/lib/digest-core.js" : "./digest-core.js");
var FEED = require(typeof __hooks === "string" ? __hooks + "/lib/feed-core.js" : "./feed-core.js");

var UA = "Supra-recipes/1.0 (self-hosted)";
var ACCEPT = "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5";
var MAX_URL = 2048;
var MAX_BYTES = DIGEST.MAX_BYTES; // 1 MB
var MAX_YOUTUBE_BYTES = DIGEST.MAX_YOUTUBE_HTML_BYTES; // YouTube watch pages run past 1 MB
var MAX_INGREDIENTS = 100;
var MAX_STEPS = 100;
var MAX_LINE = 2000;
var MAX_HOPS = 3;
var YT_HOSTS = ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"];
var YT_ID = /^[A-Za-z0-9_-]{11}$/;
var MAX_TIMESTAMP_S = 12 * 3600;

function isObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Plain text of one value: entities decoded, tags and control/bidi characters removed, bounded (T-99). */
function clean(s, max) {
  var t = String(s === undefined || s === null ? "" : s);
  // Script and style contents are code, not words: drop the block, then let plainText strip the other tags.
  if (t.indexOf("<") >= 0) t = stripBlock(stripBlock(t, "script"), "style");
  return FEED.plainText(t, max || MAX_LINE);
}

// ---- HTML scanning without tag-matching regular expressions --------------------------------------

/** Index of the next "<name" (any case) followed by whitespace, "/" or ">", at or after `from`; -1 when none. */
function findOpen(html, name, from, closing) {
  var lead = closing ? "</" : "<";
  var at = from;
  for (;;) {
    var i = html.indexOf(lead, at);
    if (i < 0) return -1;
    var word = html.substr(i + lead.length, name.length).toLowerCase();
    if (word === name) {
      var next = html.charAt(i + lead.length + name.length);
      if (next === "" || next === ">" || next === "/" || /\s/.test(next)) return i;
    }
    at = i + 1;
  }
}

/** Removes every <name ...>...</name> block; an unterminated block drops the rest of the document. */
function stripBlock(html, name) {
  var out = "";
  var pos = 0;
  for (;;) {
    var open = findOpen(html, name, pos, false);
    if (open < 0) return out + html.slice(pos);
    out += html.slice(pos, open);
    var close = findOpen(html, name, open + 1, true);
    if (close < 0) return out;
    var gt = html.indexOf(">", close);
    if (gt < 0) return out;
    pos = gt + 1;
  }
}

/** Removes <!-- ... --> comments; an unterminated comment drops the rest. */
function stripComments(html) {
  var out = "";
  var pos = 0;
  for (;;) {
    var open = html.indexOf("<!--", pos);
    if (open < 0) return out + html.slice(pos);
    out += html.slice(pos, open);
    var close = html.indexOf("-->", open + 4);
    if (close < 0) return out;
    pos = close + 3;
  }
}

/** The raw text of every <script type="application/ld+json"> block (at most 20, each at most 500 KB). */
function ldJsonBodies(html) {
  var out = [];
  var pos = 0;
  while (out.length < 20) {
    var open = findOpen(html, "script", pos, false);
    if (open < 0) break;
    var gt = html.indexOf(">", open);
    if (gt < 0) break;
    var close = findOpen(html, "script", gt, true);
    if (close < 0) break;
    var attrs = html.slice(open, gt).toLowerCase();
    if (attrs.indexOf("application/ld+json") >= 0 && close - gt < 500000) out.push(html.slice(gt + 1, close));
    pos = close + 2;
  }
  return out;
}

/** The inner HTML of the first <name> element, "" when absent. */
function firstTag(html, name) {
  var open = findOpen(html, name, 0, false);
  if (open < 0) return "";
  var gt = html.indexOf(">", open);
  if (gt < 0) return "";
  var close = findOpen(html, name, gt, true);
  return close < 0 ? "" : html.slice(gt + 1, close);
}

/** content="..." of the first <meta> whose property or name is `key`. */
function metaContent(html, key) {
  var pos = 0;
  for (var guard = 0; guard < 200; guard++) {
    var open = findOpen(html, "meta", pos, false);
    if (open < 0) return "";
    var gt = html.indexOf(">", open);
    if (gt < 0) return "";
    var tag = html.slice(open, gt);
    pos = gt;
    var lower = tag.toLowerCase();
    if (lower.indexOf('"' + key + '"') < 0 && lower.indexOf("'" + key + "'") < 0) continue;
    var m = /content\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    if (m) return m[1] !== undefined ? m[1] : m[2];
  }
  return "";
}

var BLOCKS = ["script", "style", "noscript", "template", "svg", "iframe", "nav", "header", "footer", "aside", "form", "button", "select", "dialog"];

/** The document as plain-text lines: boilerplate blocks dropped, block-level tags become line breaks. */
function htmlToLines(html) {
  var h = stripComments(String(html || ""));
  for (var i = 0; i < BLOCKS.length; i++) h = stripBlock(h, BLOCKS[i]);
  h = h.replace(/<\/?(?:br|li|ul|ol|p|div|section|article|tr|h[1-6]|dt|dd|table)\b[^>]*>/gi, "\n");
  return h
    .split("\n")
    .map(function (l) {
      return clean(l, MAX_LINE);
    })
    .filter(Boolean);
}

/** Splits rich text into non-empty plain lines (line breaks and block tags both count). */
function splitLines(raw) {
  var s = String(raw === undefined || raw === null ? "" : raw)
    .replace(/<\/?(?:br|li|ul|ol|p|div|h[1-6])\b[^>]*>/gi, "\n")
    .replace(/\\n/g, "\n");
  return s
    .split(/\r?\n/)
    .map(function (l) {
      return clean(l, MAX_LINE);
    })
    .filter(Boolean);
}

// ---- Numbers: durations, yields, quantities ------------------------------------------------------

/** ISO-8601 duration ("PT1H30M", "P0DT45M") → whole minutes, null when it is not one. */
function parseDuration(v) {
  var m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(String(v === undefined || v === null ? "" : v).trim());
  if (!m || String(v).trim().length < 3) return null;
  var min = Number(m[1] || 0) * 1440 + Number(m[2] || 0) * 60 + Number(m[3] || 0) + Math.round(Number(m[4] || 0) / 60);
  return min >= 0 && min <= 100000 ? min : null;
}

var VULGAR = { "¼": 0.25, "½": 0.5, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125, "⅜": 0.375, "⅝": 0.625, "⅞": 0.875 };

/** "1 1/2", "3/4", "2.5", "½", "1½" → a number, else null. */
function parseQty(s) {
  var t = String(s || "").trim();
  var m = /^(\d+)?\s*([¼½¾⅓⅔⅛⅜⅝⅞])$/.exec(t);
  if (m) return Number(m[1] || 0) + VULGAR[m[2]];
  m = /^(\d{1,4})\s+(\d{1,3})\/(\d{1,3})$/.exec(t);
  if (m && Number(m[3]) > 0) return Number(m[1]) + Number(m[2]) / Number(m[3]);
  m = /^(\d{1,3})\/(\d{1,3})$/.exec(t);
  if (m && Number(m[2]) > 0) return Number(m[1]) / Number(m[2]);
  m = /^(\d{1,6})(?:[.,](\d{1,3}))?$/.exec(t);
  if (m) return Number(m[1] + (m[2] ? "." + m[2] : ""));
  return null;
}

/** A recipeYield ("4 servings", 6, ["8", "8 servings"]) → a bounded number or null. */
function parseYield(v) {
  var first = Array.isArray(v) ? v[0] : v;
  var m = /(\d{1,4}(?:\.\d{1,2})?)/.exec(String(first === undefined || first === null ? "" : first));
  if (!m) return null;
  var n = Number(m[1]);
  return n > 0 && n <= 1000 ? n : null;
}

var UNITS = {
  cup: "cup", cups: "cup", c: "cup",
  tablespoon: "tbsp", tablespoons: "tbsp", tbsp: "tbsp", tbs: "tbsp", tbsps: "tbsp", tb: "tbsp",
  teaspoon: "tsp", teaspoons: "tsp", tsp: "tsp", tsps: "tsp",
  ounce: "oz", ounces: "oz", oz: "oz",
  pound: "lb", pounds: "lb", lb: "lb", lbs: "lb",
  gram: "g", grams: "g", g: "g", kilogram: "kg", kilograms: "kg", kg: "kg",
  milliliter: "ml", milliliters: "ml", ml: "ml", liter: "l", liters: "l", l: "l",
  clove: "clove", cloves: "clove", can: "can", cans: "can", pinch: "pinch", dash: "dash",
  slice: "slice", slices: "slice", stick: "stick", sticks: "stick", package: "package", packages: "package", pkg: "package",
  bunch: "bunch", head: "head", sprig: "sprig", sprigs: "sprig", quart: "qt", quarts: "qt", pint: "pt", pints: "pt", gallon: "gal", gallons: "gal",
};

/** One ingredient line → { qty?, unit?, name, note? } (name always present; the line is plain text already). */
function parseIngredient(line) {
  var s = clean(line, 300);
  var out;
  var note = "";
  var paren = /\(([^()]{1,120})\)/.exec(s);
  if (paren) {
    note = paren[1];
    s = clean(s.replace(paren[0], " "), 300);
  }
  var comma = s.indexOf(",");
  if (comma > 0) {
    note = note ? note + "; " + s.slice(comma + 1).trim() : s.slice(comma + 1).trim();
    s = s.slice(0, comma).trim();
  }
  var m = /^((?:\d{1,4}\s+)?\d{1,3}\/\d{1,3}|\d{1,4}\s*[¼½¾⅓⅔⅛⅜⅝⅞]|[¼½¾⅓⅔⅛⅜⅝⅞]|\d{1,6}(?:[.,]\d{1,3})?)\s*(.*)$/.exec(s);
  var qty = m ? parseQty(m[1]) : null;
  if (qty !== null && m) {
    var rest = m[2].trim();
    var w = /^([A-Za-z]{1,12})\.?\s+(.+)$/.exec(rest) || /^([A-Za-z]{1,12})\.?$/.exec(rest);
    var unit = w ? UNITS[w[1].toLowerCase()] : undefined;
    if (unit && w && w[2]) {
      rest = w[2].replace(/^of\s+/i, "");
      out = { qty: qty, unit: unit, name: rest };
    } else {
      out = { qty: qty, name: rest || s };
    }
  } else {
    out = { name: s };
  }
  out.name = clean(out.name, 200) || clean(line, 200);
  if (note) out.note = clean(note, 200);
  return out;
}

// ---- schema.org/Recipe -----------------------------------------------------------------------------

function typeIs(node, want) {
  var t = node && node["@type"];
  var list = Array.isArray(t) ? t : [t];
  for (var i = 0; i < list.length; i++) if (typeof list[i] === "string" && list[i].split("/").pop().toLowerCase() === want) return true;
  return false;
}

/** The first Recipe node in parsed JSON-LD (arrays, @graph, mainEntity; depth and node count bounded). */
function findRecipeNode(json) {
  var budget = { n: 0 };
  function walk(v, depth) {
    if (depth > 6 || budget.n++ > 2000 || v === null || typeof v !== "object") return null;
    if (Array.isArray(v)) {
      for (var i = 0; i < v.length; i++) {
        var f = walk(v[i], depth + 1);
        if (f) return f;
      }
      return null;
    }
    if (typeof v !== "object") return null;
    if (typeof v["@type"] !== "undefined" && typeIs(v, "recipe")) return v;
    var keys = ["@graph", "mainEntity", "mainEntityOfPage", "itemListElement"];
    for (var k = 0; k < keys.length; k++) {
      var f2 = walk(v[keys[k]], depth + 1);
      if (f2) return f2;
    }
    return null;
  }
  return walk(json, 0);
}

function nameOf(v) {
  if (Array.isArray(v)) return nameOf(v[0]);
  if (isObject(v)) return nameOf(v.name);
  return typeof v === "string" ? clean(v, 120) : "";
}

/** recipeInstructions in any of its schema.org shapes → plain step texts (HowToSection names become lines of their own). */
function instructionTexts(v, out, depth) {
  if (out.length >= MAX_STEPS || depth > 4 || v === undefined || v === null) return;
  if (typeof v === "string") {
    splitLines(v).forEach(function (l) {
      if (out.length < MAX_STEPS) out.push(l);
    });
  } else if (Array.isArray(v)) {
    for (var i = 0; i < v.length; i++) instructionTexts(v[i], out, depth + 1);
  } else if (isObject(v)) {
    if (v.itemListElement) {
      var head = clean(v.name, 120);
      if (head) out.push(head + ":");
      instructionTexts(v.itemListElement, out, depth + 1);
    } else instructionTexts(v.text !== undefined ? v.text : v.name, out, depth + 1);
  }
}

function numberIn(v) {
  var m = /(\d+(?:\.\d+)?)/.exec(String(v === undefined || v === null ? "" : v));
  return m ? Math.round(Number(m[1]) * 10) / 10 : null;
}

function nutritionOf(n) {
  if (!isObject(n)) return null;
  var out = {};
  var map = { kcal: n.calories, protein_g: n.proteinContent, carb_g: n.carbohydrateContent, fat_g: n.fatContent };
  for (var k in map) {
    var x = numberIn(map[k]);
    if (x !== null && x >= 0 && x <= 100000) out[k] = x;
  }
  return Object.keys(out).length ? out : null;
}

function tagsOf(node) {
  var raw = [];
  [node.recipeCategory, node.recipeCuisine, node.keywords].forEach(function (v) {
    if (typeof v === "string") raw = raw.concat(v.split(","));
    else if (Array.isArray(v)) raw = raw.concat(v);
  });
  var seen = {};
  var out = [];
  raw.forEach(function (t) {
    var c = clean(t, 40).toLowerCase();
    if (c && !seen[c] && out.length < 12) {
      seen[c] = true;
      out.push(c);
    }
  });
  return out;
}

/** A schema.org Recipe node → a draft (Tier 1). */
function draftFromRecipeNode(node) {
  var ingredients = [];
  var list = Array.isArray(node.recipeIngredient) ? node.recipeIngredient : Array.isArray(node.ingredients) ? node.ingredients : typeof node.recipeIngredient === "string" ? [node.recipeIngredient] : [];
  for (var i = 0; i < list.length && ingredients.length < MAX_INGREDIENTS; i++) {
    if (typeof list[i] !== "string") continue;
    if (!clean(list[i], 300)) continue;
    ingredients.push(parseIngredient(list[i]));
  }
  var texts = [];
  instructionTexts(node.recipeInstructions, texts, 0);
  var cook = parseDuration(node.cookTime);
  var prep = parseDuration(node.prepTime);
  var total = parseDuration(node.totalTime);
  if (cook === null && prep === null && total !== null) cook = total;
  var draft = {
    title: clean(node.name, 200),
    source_author: nameOf(node.author),
    yield_servings: parseYield(node.recipeYield),
    prep_min: prep,
    cook_min: cook,
    tags: tagsOf(node),
    ingredients: ingredients,
    steps: texts.map(function (t) {
      return { text: clean(t, MAX_LINE) };
    }),
  };
  var nut = nutritionOf(node.nutrition);
  if (nut) draft.nutrition = nut;
  return draft;
}

// ---- Heuristic HTML fallback (Tier 2) --------------------------------------------------------------

var ING_HEAD = /^(?:ingredients?|what you(?:'|’)ll need|you will need)\b[\s:]*$/i;
var STEP_HEAD = /^(?:instructions?|directions?|method|preparation|steps?|how to make(?: it)?)\b[\s:]*$/i;
var END_HEAD = /^(?:notes?|nutrition(?: facts| information)?|reviews?|comments?|related|share|you may also like|more recipes|tips?|equipment|print|save)\b[\s:]*$/i;

/** Plain lines → { ingredients, steps } by finding the "Ingredients" and "Instructions" headings. */
function sectionsFromLines(lines) {
  var ings = [];
  var steps = [];
  var mode = "";
  for (var i = 0; i < lines.length; i++) {
    var l = lines[i];
    var short = l.length <= 40;
    if (short && ING_HEAD.test(l)) mode = "ing";
    else if (short && STEP_HEAD.test(l)) mode = "step";
    else if (short && END_HEAD.test(l)) mode = "";
    else if (mode === "ing" && ings.length < MAX_INGREDIENTS && l.length <= 300) ings.push(l);
    else if (mode === "step" && steps.length < MAX_STEPS) steps.push(l);
  }
  return { ingredients: ings, steps: steps };
}

function draftFromHeuristics(html) {
  var lines = htmlToLines(html);
  var sec = sectionsFromLines(lines);
  var h1 = clean(firstTag(stripBlock(html, "script"), "h1"), 200);
  var title = h1 || clean(metaContent(html, "og:title"), 200) || clean(firstTag(html, "title"), 200);
  return {
    title: title,
    source_author: clean(metaContent(html, "author"), 120),
    yield_servings: null,
    prep_min: null,
    cook_min: null,
    tags: [],
    ingredients: sec.ingredients.map(parseIngredient),
    steps: sec.steps.map(function (t) {
      return { text: t };
    }),
  };
}

// ---- YouTube ---------------------------------------------------------------------------------------

/** Pulls a JSON string literal (quote-delimited, escapes honoured) that follows `"<key>":` in a page. */
function jsonStringAfter(html, key) {
  var at = html.indexOf('"' + key + '":"');
  if (at < 0) return "";
  var start = at + key.length + 4; // past `"key":"`
  var i = start;
  while (i < html.length) {
    var c = html.charAt(i);
    if (c === "\\") i += 2;
    else if (c === '"') break;
    else i++;
  }
  if (i >= html.length || i - start > 20000) return "";
  try {
    var v = JSON.parse('"' + html.slice(start, i) + '"');
    return typeof v === "string" ? v : "";
  } catch (_) {
    return "";
  }
}

/** "1:05" or "1:02:03" → seconds, null when not a timestamp within 12 hours. */
function timestampSeconds(t) {
  var m = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/.exec(t);
  if (!m) return null;
  var s = Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  if (Number(m[3]) > 59 || (m[1] && Number(m[2]) > 59)) return null;
  return s <= MAX_TIMESTAMP_S ? s : null;
}

/** A YouTube watch link built by the server from a validated id; never copied from page text (T-100, T-102). */
function youtubeLink(id, seconds) {
  return "https://youtu.be/" + id + "?t=" + Math.floor(seconds);
}

/** Parses a YouTube host URL → { id } or { error }. Hosts and the 11-character id are both allow-listed. */
function parseYouTubeUrl(url) {
  var m = /^https:\/\/([^/?#]+)(\/[^?#]*)?(?:\?([^#]*))?/i.exec(String(url || "").trim());
  if (!m) return null;
  var host = m[1].toLowerCase();
  if (YT_HOSTS.indexOf(host) < 0) return null;
  var path = m[2] || "/";
  var id = "";
  if (host === "youtu.be") id = path.split("/")[1] || "";
  else if (path === "/watch") {
    (m[3] || "").split("&").forEach(function (kv) {
      var p = kv.split("=");
      if (p[0] === "v" && !id) id = p[1] || "";
    });
  } else {
    var seg = path.split("/");
    if (seg[1] === "shorts" || seg[1] === "live" || seg[1] === "embed") id = seg[2] || "";
  }
  return YT_ID.test(id) ? { id: id } : { error: "not a valid video link" };
}

/**
 * YouTube watch-page HTML → a draft: title, channel, the description's ingredients and steps, and a
 * timestamp link per `MM:SS` / `HH:MM:SS` line. Captions are not fetched (R1: description only).
 */
function draftFromYouTube(html, id) {
  var title = clean(jsonStringAfter(html, "title") || metaContent(html, "og:title") || firstTag(html, "title"), 200).replace(/\s*-\s*YouTube$/i, "");
  var author = clean(jsonStringAfter(html, "ownerChannelName") || jsonStringAfter(html, "author"), 120);
  var lengthMatch = /"lengthSeconds":"(\d{1,6})"/.exec(html);
  var length = lengthMatch ? Number(lengthMatch[1]) : 0;
  var desc = jsonStringAfter(html, "shortDescription") || metaContent(html, "og:description") || metaContent(html, "description");
  var lines = splitLines(desc);
  var sec = sectionsFromLines(lines);
  var steps;
  var stamped = [];
  lines.forEach(function (l) {
    var m = /^(?:[-•*]\s*)?\(?((?:\d{1,2}:)?\d{1,2}:\d{2})\)?\s*[-–—:.)]?\s*(.{1,300})$/.exec(l);
    if (!m) return;
    var s = timestampSeconds(m[1]);
    var text = clean(m[2], 300);
    if (s === null || !text || (length && s > length)) return;
    if (stamped.length < MAX_STEPS) stamped.push({ text: text, timestamp_s: s, link: youtubeLink(id, s) });
  });
  if (stamped.length) steps = stamped;
  else
    steps = sec.steps.map(function (t) {
      return { text: t };
    });
  var ings = sec.ingredients.filter(function (l) {
    return timestampSeconds(l.split(/\s/)[0]) === null;
  });
  return {
    title: title,
    source_author: author,
    yield_servings: null,
    prep_min: null,
    cook_min: length >= 60 ? Math.round(length / 60) : null,
    tags: [],
    ingredients: ings.map(parseIngredient),
    steps: steps,
  };
}

// ---- The import --------------------------------------------------------------------------------------

/** Validates the typed address before any request: { ok, url, kind, id? } or { ok: false, reason }. */
function validateImportUrl(input) {
  var s = typeof input === "string" ? input.trim() : "";
  if (!s || s.length > MAX_URL) return { ok: false, reason: "url must be an https address of at most " + MAX_URL + " characters" };
  var c = DIGEST.checkUrl(s);
  if (!c.ok) return { ok: false, reason: c.reason };
  if (YT_HOSTS.indexOf(c.host) >= 0) {
    var yt = parseYouTubeUrl(s);
    if (!yt || yt.error) return { ok: false, reason: "not a valid YouTube video link" };
    return { ok: true, kind: "youtube", id: yt.id, url: "https://www.youtube.com/watch?v=" + yt.id };
  }
  return { ok: true, kind: "web", url: c.url };
}

/** One GET for $http.send: generic UA and Accept only. Never a Cookie, Referer or Authorization header (T-98). */
function buildRequest(url) {
  return { url: url, method: "GET", timeout: 10, headers: { "User-Agent": UA, Accept: ACCEPT } };
}

/** A response header, case-insensitively (PocketBase gives arrays of values). */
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

function reply(status, body) {
  return { status: status, body: body };
}

/** Finishes a draft: bounds, the shared fields, and the tier used. Returns null when it holds no recipe. */
function finish(draft, tier, kind, sourceUrl) {
  if (!draft || (!draft.ingredients.length && !draft.steps.length)) return null;
  var out = {
    tier: tier,
    source_kind: kind,
    source_url: sourceUrl,
    title: draft.title || "Imported recipe",
    source_author: draft.source_author || "",
    yield_servings: draft.yield_servings,
    prep_min: draft.prep_min,
    cook_min: draft.cook_min,
    tags: draft.tags || [],
    ingredients: draft.ingredients.slice(0, MAX_INGREDIENTS),
    steps: draft.steps.slice(0, MAX_STEPS),
  };
  if (draft.nutrition) out.nutrition = draft.nutrition;
  return out;
}

/** Parses fetched page HTML into a draft (no network). kind: "web" | "youtube". */
function parsePage(html, kind, sourceUrl, id) {
  if (kind === "youtube") return finish(draftFromYouTube(html, id), "youtube", "youtube", sourceUrl);
  var bodies = ldJsonBodies(html);
  for (var i = 0; i < bodies.length; i++) {
    var json;
    try {
      json = JSON.parse(bodies[i]);
    } catch (_) {
      continue;
    }
    var node = findRecipeNode(json);
    var d = node ? finish(draftFromRecipeNode(node), "json-ld", "web", sourceUrl) : null;
    if (d) return d;
  }
  return finish(draftFromHeuristics(html), "heuristic", "web", sourceUrl);
}

/**
 * The route's logic. io: { send(request) → { statusCode, headers, body }, toText(body) }.
 * Returns { status, body }: 200 { draft } | 400 INVALID_PARAMS | 422 NO_RECIPE | 502 UNAVAILABLE.
 * Nothing is written anywhere; the owner reviews the draft and saves it themselves.
 */
function importUrl(input, io) {
  var v = validateImportUrl(input);
  if (!v.ok) return reply(400, { code: "INVALID_PARAMS", message: "Only public https recipe or YouTube addresses are accepted." });
  var res;
  try {
    res = DIGEST.fetchChecked(
      function (url) {
        return io.send(buildRequest(url));
      },
      v.url,
      { maxHops: MAX_HOPS },
    ).res;
  } catch (e) {
    return reply(/blocked url|redirect refused/.test(String(e && e.message)) ? 400 : 502, /blocked url|redirect refused/.test(String(e && e.message)) ? { code: "INVALID_PARAMS", message: "That address is not allowed." } : { code: "UNAVAILABLE", message: "Could not fetch that page." });
  }
  var status = Number(res && res.statusCode);
  if (!(status >= 200 && status < 300)) return reply(502, { code: "UNAVAILABLE", message: "The site answered with an error (" + status + ")." });
  var type = headerOf(res.headers, "Content-Type").toLowerCase();
  if (type && type.indexOf("text/html") < 0 && type.indexOf("xhtml") < 0) return reply(422, { code: "NO_RECIPE", message: "That address is not a web page." });
  var cap = v.kind === "youtube" ? MAX_YOUTUBE_BYTES : MAX_BYTES;
  if (DIGEST.sizeError(res.headers, res.body ? res.body.length : 0, cap)) return reply(502, { code: "UNAVAILABLE", message: "The page is too large." });
  var html;
  try {
    html = String(io.toText(res.body));
  } catch (_) {
    return reply(502, { code: "UNAVAILABLE", message: "Could not read that page." });
  }
  var draft = parsePage(html, v.kind, v.kind === "youtube" ? "https://youtu.be/" + v.id : FEED.cleanLink(v.url) || v.url, v.id);
  if (!draft) return reply(422, { code: "NO_RECIPE", message: "No recipe found on that page. You can paste the text instead." });
  return reply(200, { draft: draft });
}

// ---- core_recipes projection (ADR-024 #13, T-102) ----------------------------------------------------

function arr(v) {
  return Array.isArray(v) ? v : [];
}

/** A recipes_recipes record (plain object) → the read-only core_recipes row (never copies notes or dietary notes). */
function projectRecipe(r) {
  return {
    recipe_id: r.id,
    title: String(r.title || "(untitled)").slice(0, 200),
    yield_servings: typeof r.yield_servings === "number" ? r.yield_servings : 0,
    ingredients: arr(r.ingredients),
    nutrition: isObject(r.nutrition) ? r.nutrition : {},
    fodmap: ["low", "caution", "high"].indexOf(r.fodmap) >= 0 ? r.fodmap : "low",
    allergen_ids: arr(r.allergen_ids).filter(function (x) {
      return typeof x === "string";
    }),
    flare_safe: !!r.flare_safe,
    tags: arr(r.tags),
    favorite: !!r.favorite,
    source_url: typeof r.source_url === "string" ? r.source_url : "",
    deleted: !!r.deleted,
  };
}

function sameProjection(a, b) {
  return !!a && JSON.stringify(a) === JSON.stringify(b);
}

// ---- core_events retention (ADR-024 #11, T-101) ------------------------------------------------------

var EVENT_TTL_DAYS = 30;
var EVENT_PAYLOAD_MAX = 16384;

function eventExpiry(nowMs) {
  return new Date(nowMs + EVENT_TTL_DAYS * 86400000).toISOString();
}

/** The cutoff in PocketBase's date format: events created before it are purged for good. */
function purgeCutoff(nowMs) {
  return new Date(nowMs - EVENT_TTL_DAYS * 86400000).toISOString().replace("T", " ");
}

/** A server-side check of a written event: its topic must sit under its source app's prefix and its payload be within the cap. "" when fine. */
function eventError(ev) {
  var app = String(ev.source_app || "");
  var topic = String(ev.topic || "");
  if (!app || topic.indexOf(app + ".") !== 0) return "topic must start with the source app id";
  var size = JSON.stringify(ev.payload_json === undefined ? null : ev.payload_json).length;
  if (size > EVENT_PAYLOAD_MAX) return "payload over " + EVENT_PAYLOAD_MAX + " bytes";
  return "";
}

module.exports = {
  UA: UA,
  MAX_URL: MAX_URL,
  MAX_BYTES: MAX_BYTES,
  EVENT_TTL_DAYS: EVENT_TTL_DAYS,
  EVENT_PAYLOAD_MAX: EVENT_PAYLOAD_MAX,
  stripBlock: stripBlock,
  stripComments: stripComments,
  ldJsonBodies: ldJsonBodies,
  htmlToLines: htmlToLines,
  parseDuration: parseDuration,
  parseQty: parseQty,
  parseIngredient: parseIngredient,
  findRecipeNode: findRecipeNode,
  parseYouTubeUrl: parseYouTubeUrl,
  timestampSeconds: timestampSeconds,
  validateImportUrl: validateImportUrl,
  buildRequest: buildRequest,
  parsePage: parsePage,
  importUrl: importUrl,
  projectRecipe: projectRecipe,
  sameProjection: sameProjection,
  eventExpiry: eventExpiry,
  purgeCutoff: purgeCutoff,
  eventError: eventError,
};
