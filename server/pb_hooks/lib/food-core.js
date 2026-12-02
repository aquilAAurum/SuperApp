// Packaged-food lookup for EatWell (SA-2026-008 R2 slice 2, ADR-017). Pure rules first (unit-tested
// in Node): input validation, the fixed Open Food Facts URLs, and normalising OFF product JSON into
// a small, bounded shape. The thin PocketBase adapter at the bottom fetches with $http and caches
// in `food_cache`. Logs never carry barcodes or search terms (they reveal what the owner eats).

var OFF = "https://world.openfoodfacts.org";
var UA = "Supra-EatWell/1.0 (self-hosted personal app)";
var FIELDS = "code,product_name,product_name_en,brands,serving_size,serving_quantity,nutriments,ingredients_text,ingredients_text_en";
var DAY = 24 * 3600 * 1000;
var TTL = { barcode: 30 * DAY, miss: 1 * DAY, search: 7 * DAY };
var MAX_RESULTS = 20;

/** 8 (EAN-8) to 14 (GTIN-14) digits; spaces and dashes typed by hand are dropped. */
function barcode(s) {
  var d = String(s === null || s === undefined ? "" : s).replace(/[\s-]/g, "");
  return /^\d{8,14}$/.test(d) ? d : null;
}

/** Search terms: letters, digits and a little punctuation, 2-100 chars, lowercased for the cache key. */
function query(s) {
  var q = String(s === null || s === undefined ? "" : s)
    // Explicit ranges: PocketBase's JSVM (goja) has no \p{...} Unicode property escapes.
    .replace(/[^A-Za-z0-9\u00C0-\u024F '&.,-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
  return q.length >= 2 ? q : null;
}

function barcodeUrl(code) {
  return OFF + "/api/v2/product/" + code + ".json?fields=" + FIELDS;
}

function searchUrl(q) {
  return OFF + "/cgi/search.pl?search_simple=1&action=process&json=1&page_size=" + MAX_RESULTS + "&fields=" + FIELDS + "&search_terms=" + encodeURIComponent(q);
}

function text(v, max) {
  if (typeof v !== "string") return "";
  var out = "";
  for (var i = 0; i < v.length && out.length < max; i++) {
    var c = v.charCodeAt(i);
    out += c < 32 || c === 127 ? " " : v[i];
  }
  return out.replace(/\s+/g, " ").trim();
}

/** A bounded non-negative number (OFF sends numbers or numeric strings), unrounded. */
function raw(v, max) {
  var n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && isFinite(n) && n >= 0 && n <= max ? n : null;
}

function num(v, max) {
  var n = raw(v, max);
  return n === null ? null : Math.round(n * 10) / 10;
}

/** Ingredient lines from OFF's free text: split on commas outside brackets, tidy, cap. */
function ingredients(s) {
  var t = text(s, 3000);
  if (!t) return [];
  var out = [];
  var depth = 0;
  var cur = "";
  for (var i = 0; i < t.length; i++) {
    var ch = t[i];
    if (ch === "(" || ch === "[") depth++;
    if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
    if ((ch === "," || ch === ";") && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out
    .map(function (x) {
      return x.replace(/_/g, "").replace(/\s+/g, " ").replace(/^[\s.]+|[\s.]+$/g, "").slice(0, 80);
    })
    .filter(Boolean)
    .slice(0, 60);
}

/**
 * OFF product → { barcode, name, brand, per100: {kcal, protein_g, carbs_g, fat_g, fiber_g?, sugar_g?, sodium_mg?},
 * serving: {label, grams} | null, ingredients: string[] }. Null when unusable (no name or no energy).
 */
function normalize(p) {
  if (!p || typeof p !== "object") return null;
  var name = text(p.product_name_en || p.product_name, 120);
  var n = p.nutriments && typeof p.nutriments === "object" ? p.nutriments : {};
  var kcal = num(n["energy-kcal_100g"], 1000);
  if (kcal === null) {
    var kj = num(n["energy_100g"], 4200);
    if (kj !== null) kcal = Math.round(kj / 4.184);
  }
  if (!name || kcal === null) return null;
  var per100 = { kcal: Math.round(kcal), protein_g: num(n.proteins_100g, 100) || 0, carbs_g: num(n.carbohydrates_100g, 100) || 0, fat_g: num(n.fat_100g, 100) || 0 };
  var fiber = num(n.fiber_100g, 100);
  var sugar = num(n.sugars_100g, 100);
  // Grams in OFF; convert to mg before rounding (0.03 g sodium = 30 mg).
  var sodium = raw(n.sodium_100g, 100);
  var salt = raw(n.salt_100g, 100);
  if (fiber !== null) per100.fiber_g = fiber;
  if (sugar !== null) per100.sugar_g = sugar;
  if (sodium !== null) per100.sodium_mg = Math.round(sodium * 1000);
  else if (salt !== null) per100.sodium_mg = Math.round(salt * 393.4);
  var grams = num(p.serving_quantity, 5000);
  var label = text(p.serving_size, 60);
  var code = barcode(p.code);
  return {
    barcode: code,
    name: name,
    brand: text(String(p.brands || "").split(",")[0], 80),
    per100: per100,
    serving: grams && grams > 0 ? { label: label || grams + " g", grams: grams } : null,
    ingredients: ingredients(p.ingredients_text_en || p.ingredients_text),
  };
}

function normalizeSearch(json) {
  var list = json && Array.isArray(json.products) ? json.products : [];
  var out = [];
  var seen = {};
  for (var i = 0; i < list.length && out.length < MAX_RESULTS; i++) {
    var f = normalize(list[i]);
    var key = f ? (f.barcode || f.name + "|" + f.brand).toLowerCase() : "";
    if (f && !seen[key]) {
      seen[key] = true;
      out.push(f);
    }
  }
  return out;
}

function fresh(fetchedMs, ttl, now) {
  return typeof fetchedMs === "number" && now - fetchedMs < ttl;
}

// ------------------------------------------------------------------ PocketBase adapter (JSVM only)

function cacheGet(app, key) {
  try {
    var r = app.findFirstRecordByData("food_cache", "key", key);
    return { rec: r, data: JSON.parse(r.getString("data") || "null"), fetched: new Date(r.getString("fetched")).getTime() };
  } catch (_) {
    return null;
  }
}

function cachePut(app, hit, key, data) {
  var r = hit ? hit.rec : new Record(app.findCollectionByNameOrId("food_cache"));
  r.set("key", key);
  r.set("data", JSON.stringify(data));
  r.set("fetched", new Date().toISOString());
  app.save(r);
}

function fetchJson(url) {
  var res = $http.send({ url: url, method: "GET", timeout: 8, headers: { "User-Agent": UA, Accept: "application/json" } });
  if (res.statusCode === 404) return { status: 404 };
  if (res.statusCode < 200 || res.statusCode >= 300) return { status: res.statusCode };
  var body = res.raw || "";
  if (body.length > 2 * 1024 * 1024) return { status: 502 };
  return { status: 200, json: JSON.parse(body) };
}

/** { status, body } for GET /api/sa/food/barcode/{code}. */
function lookupBarcode(app, raw, now) {
  var code = barcode(raw);
  if (!code) return { status: 400, body: { code: "INVALID_PARAMS", message: "A barcode is 8 to 14 digits." } };
  var key = "b:" + code;
  var hit = cacheGet(app, key);
  if (hit && fresh(hit.fetched, hit.data ? TTL.barcode : TTL.miss, now)) {
    return hit.data ? { status: 200, body: { product: hit.data, cached: true } } : { status: 404, body: { code: "NOT_FOUND", message: "Open Food Facts doesn't know this barcode yet." } };
  }
  var r = fetchJson(barcodeUrl(code));
  if (r.status === 404 || (r.status === 200 && r.json && r.json.status === 0)) {
    cachePut(app, hit, key, null);
    return { status: 404, body: { code: "NOT_FOUND", message: "Open Food Facts doesn't know this barcode yet." } };
  }
  if (r.status !== 200) return hit && hit.data ? { status: 200, body: { product: hit.data, cached: true, stale: true } } : { status: 502, body: { code: "UNAVAILABLE", message: "Open Food Facts didn't answer. Try again in a moment." } };
  var product = normalize(r.json && r.json.product);
  if (product && !product.barcode) product.barcode = code;
  cachePut(app, hit, key, product);
  return product ? { status: 200, body: { product: product, cached: false } } : { status: 404, body: { code: "NOT_FOUND", message: "Open Food Facts has this barcode but no nutrition facts for it." } };
}

/** { status, body } for GET /api/sa/food/search?q= */
function search(app, raw, now) {
  var q = query(raw);
  if (!q) return { status: 400, body: { code: "INVALID_PARAMS", message: "Search for at least two letters." } };
  var key = "q:" + q.toLowerCase();
  var hit = cacheGet(app, key);
  if (hit && fresh(hit.fetched, TTL.search, now)) return { status: 200, body: { products: hit.data || [], cached: true } };
  var r = fetchJson(searchUrl(q));
  if (r.status !== 200) return hit ? { status: 200, body: { products: hit.data || [], cached: true, stale: true } } : { status: 502, body: { code: "UNAVAILABLE", message: "Open Food Facts didn't answer. Try again in a moment." } };
  var products = normalizeSearch(r.json);
  cachePut(app, hit, key, products);
  return { status: 200, body: { products: products, cached: false } };
}

module.exports = {
  OFF: OFF,
  UA: UA,
  TTL: TTL,
  barcode: barcode,
  query: query,
  barcodeUrl: barcodeUrl,
  searchUrl: searchUrl,
  ingredients: ingredients,
  normalize: normalize,
  normalizeSearch: normalizeSearch,
  fresh: fresh,
  lookupBarcode: lookupBarcode,
  search: search,
};
