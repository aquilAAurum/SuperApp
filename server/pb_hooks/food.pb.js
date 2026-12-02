/// <reference path="../pb_data/types.d.ts" />
// Packaged-food lookup for EatWell (ADR-017): the phone never calls Open Food Facts itself; the
// shell asks these owner-only routes, which fetch from the fixed OFF host and cache in food_cache.
// Logic: lib/food-core.js. Logs carry counts and cache hits, never barcodes or search terms.
routerAdd(
  "GET",
  "/api/sa/food/barcode/{code}",
  (e) => {
    const lib = require(`${__hooks}/lib/food-core.js`);
    let r;
    try {
      r = lib.lookupBarcode($app, e.request.pathValue("code"), Date.now());
    } catch (err) {
      console.log(JSON.stringify({ level: "warn", msg: "food.barcode_failed", error: String(err).slice(0, 200) }));
      r = { status: 502, body: { code: "UNAVAILABLE", message: "Open Food Facts didn't answer. Try again in a moment." } };
    }
    console.log(JSON.stringify({ level: "info", msg: "food.barcode", status: r.status, cached: Boolean(r.body && r.body.cached) }));
    return e.json(r.status, r.body);
  },
  $apis.requireAuth("users"),
);

routerAdd(
  "GET",
  "/api/sa/food/search",
  (e) => {
    const lib = require(`${__hooks}/lib/food-core.js`);
    let r;
    try {
      r = lib.search($app, e.request.url.query().get("q"), Date.now());
    } catch (err) {
      console.log(JSON.stringify({ level: "warn", msg: "food.search_failed", error: String(err).slice(0, 200) }));
      r = { status: 502, body: { code: "UNAVAILABLE", message: "Open Food Facts didn't answer. Try again in a moment." } };
    }
    console.log(JSON.stringify({ level: "info", msg: "food.search", status: r.status, results: r.body && r.body.products ? r.body.products.length : 0, cached: Boolean(r.body && r.body.cached) }));
    return e.json(r.status, r.body);
  },
  $apis.requireAuth("users"),
);
