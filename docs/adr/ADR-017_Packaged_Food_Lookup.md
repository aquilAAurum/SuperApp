---
id: ADR-017
title: Packaged-food lookup through the server (Open Food Facts), barcode photos without a camera permission
status: Proposed
date: 2026-12-02
decided_by: nick
supersedes: []
---

# ADR-017: Packaged-food lookup and barcode photos

## 1. Context

EatWell's offline reference foods (USDA SR28) cover generic foods. They don't cover the packaged and branded foods the owner actually buys, which is LoseIt's main strength. Subapps cannot reach the network (`connect-src 'none'`, ADR-003). The deprecated standalone app called Open Food Facts (OFF) straight from the phone and needed the camera for barcodes. On 2026-12-02 Nick gave the go-ahead to build slice 2 of SA-2026-008 R2, after being told that the mini PC would contact OFF (so OFF sees the barcodes and searches) and that a new APK is needed. This ADR records the design for acceptance at merge.

## 2. Decision

| # | Decision | Rationale |
| :-- | :-- | :-- |
| 1 | **Bridge API 1.5** (additive): `food.lookup {barcode}` and `food.search {query}` under a declared, non-consent scope `food.lookup`. The shell forwards them to owner-only server routes `GET /api/sa/food/barcode/{code}` and `GET /api/sa/food/search?q=`. | The phone never contacts a third party (SA-C5, SA-C6). The only data leaving is the barcode or the search text the owner typed or scanned. |
| 2 | The server fetches only from the **fixed host** `world.openfoodfacts.org`. Barcodes must be 8–14 digits and queries are restricted to letters, digits and a little punctuation (≤ 100 chars). The User-Agent names the app but no person. 8 s timeout; 2 MB cap. | No SSRF: input never forms a host or path segment beyond digits or an encoded query parameter. The owner's identity isn't sent. |
| 3 | Results are **normalised and bounded** in `lib/food-core.js`: per-100 g macros plus fibre, sugar and sodium; the label serving when it states grams; first brand; ingredient lines (≤ 60 × 80 chars); control characters stripped. Unusable products (no name or energy) are dropped. | Untrusted third-party data enters the app as plain text in a fixed shape (THREAT_MODEL T-63). |
| 4 | **Server-side cache** `food_cache`, with null API rules (only the routes read it). Barcodes are kept 30 days, misses 1 day, searches 7 days. A stale entry is served when OFF is down. | Repeat scans don't leave the house, OFF's rate limits are respected, and lookups keep working when OFF is unavailable. |
| 5 | **Barcode photos via `files.pick { capture: 'environment' }`** (API 1.5): an `<input capture>` that Capacitor's WebView turns into Android's camera app. The manifest does **not** declare `CAMERA` (Step 0 keeps it off the allow-list), so no permission is requested. The FileProvider shares the app's own `Pictures/` folder so the camera app can return the photo. | Gets a photo without granting Supra live camera access. |
| 6 | The **barcode is read in the subapp** with the browser's built-in `BarcodeDetector` (EAN-13/8, UPC-A/E). If it is missing or can't read the photo, the app asks for the digits by hand. | No decoding library and no extra native code. Typing the number always works. |
| 7 | The shell logs app id, method, result counts and cache hits. It **never logs barcodes or search terms**, which reveal what the owner eats. | HB-DATA-03. |

## 3. Consequences

- Needs a **new APK** (shell and Android changes) plus `deploy-server.ps1` (route, hook and migration). Older shells don't list `food.lookup` in `sys.capabilities`, so EatWell hides scanning and online search.
- OFF data is ODbL. EatWell shows "From Open Food Facts (open data, ODbL)" under results, and logged entries copy the numbers, not the database.
- Camera photos stay in the app's private `Pictures/` folder (Capacitor does not delete them). They're small and inside app storage; a cleanup can come with the M5 diagnostics work.
- OFF is crowd-sourced: values can be wrong or missing. Entries remain editable, and "Save to My foods" keeps a corrected copy.
