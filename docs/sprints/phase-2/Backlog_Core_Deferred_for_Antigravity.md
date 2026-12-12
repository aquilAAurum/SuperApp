[Product Manager] - [Qz]

[[CONTEXT: core/personas/qz.md, project-profile.md]]

To: Antigravity (core, shell and server builds) · Cc: Janus (for Nick)

## Backlog: core, shell and server items deferred for Antigravity

- **Date:** 2026-12-12 · **Status:** Backlog (not scheduled into a sprint) · **Branch:** `ccr-c5552c86-lcrp33` (PR #115)
- **Why this list exists:** on 2026-12-11 and 2026-12-12 Nick had subapp-only work done in Claude Code sessions while Antigravity was down. Each subapp shipped with an interim (Zero APK, ADR-009) and recorded the core, shell or server change it is waiting on as a blocker. Nick deferred those changes to Antigravity. This file collects them in one place so they can be ranked into a sprint.
- **Rules that still apply:** contracts first, then SDK, then the shell handler (AGENTS.md §3); native plugins only in `CapabilityBroker.ts`; any new server collection goes through the AGENTS.md §11 pre-flight checklist; a new network path or bridge method needs a threat row (Mara) before build. Nothing here is approved for build until Nick slots it into a sprint.
- **IDs:** `CD-n` (Core Deferred). The next free ID is `CD-7`.

### Summary

| ID | Title | Waiting subapp | Ships as | Source |
| :-- | :-- | :-- | :-- | :-- |
| CD-1 | Shell: launch a URL in a named Android app, with web fallback | EatWell | **APK** | PR #114; SA-2026-019 §4 (Addendum A, EW-17, §4.3) |
| CD-2 | Contracts: optional `upc` key on `GROCERY_ITEM` | Recipe Book, EatWell | **APK** (shell) | PR #115; SA-2026-016 §10.3; SA-2026-019 §4.3 |
| CD-3 | Bridge: read-only `familyLabels` in `app.getContext()` | Home Director | **APK** | PR #115; SA-2026-018 §7.4 |
| CD-4 | Bridge plus server: `files.importUrl({ url, accept })` | Home Director | **APK + server deploy** | PR #115; SA-2026-018 §7.6 |
| CD-5 | Server: `aerie_state` collection | The Aerie | **Server deploy only** (no APK) | PR #115; SA-2026-014 §18.2, §8.4 |
| CD-6 | Server: Aerie excerpts for aggregator and YouTube items | The Aerie | **Server deploy only** (no APK) | PR #115; SA-2026-014 §18.1 |

All six: **owner Antigravity**, deferred by Nick on 2026-12-11/12.

---

### CD-1 Shell: launch a URL in a named Android app, with web fallback

- **Owner:** Antigravity · **Release:** APK (shell + Android manifest) · **Source:** PR #114; [SA-2026-019 §4](../../features/SA-2026-019_EatWell_v2.md) Addendum A (EW-17, §4.3)
- **Why:** EatWell's Shaw's grocery link opens the Shaw's website, not the Shaw's app. `apps/shell/src/launcher/external.ts` refuses `intent:` URLs by design (T-44) and the native side sends an https URL as a plain `ACTION_VIEW` with no package (`CapabilityBroker.launch` → `AppLauncher.openUrl`). Android only opens the app if it holds verified App Links for that `www.shaws.com` path, and on Nick's phone it does not.
- **Minimal change:** a new launch target `{ kind: 'url-in-package', url, package }` with the same https validation as today, which sets `Intent.setPackage(<package>)` and falls back to the plain URL when the app is missing or refuses it. Add `com.safeway.client.android.shaws` to `EXTERNAL_APPS` and to the manifest `<queries>`. If the app does not accept the search URL in an intent, open the app's home screen by package (same allowlist entry).
- **Waiting subapp and interim:** EatWell 1.1.x keeps the web link (`…shaws.com/shop/search-results.html?q=<UPC or name>`), which opens in the browser.
- **Acceptance:**
  1. With the Shaw's app installed, a Shaw's grocery link from EatWell opens the Shaw's app (on the search, or on its home screen if search by URL is not accepted).
  2. Without the app, the same link opens the website, as today.
  3. `intent:` URLs are still refused; a package not on the allowlist is refused; the URL passes the existing https checks (unit tests in the launcher).
  4. The manifest gains only the one `<queries>` package entry; no new permission.
- **Verification pending:** Nick's phone output of `adb shell am start -W -a android.intent.action.VIEW -d "https://www.shaws.com/shop/search-results.html?q=milk" com.safeway.client.android.shaws` and `adb shell pm get-app-links com.safeway.client.android.shaws`. These decide between "search URL in the app" and "app home screen" before build.

### CD-2 Contracts: optional `upc` key on `GROCERY_ITEM`

- **Owner:** Antigravity · **Release:** APK (the shell validates bus payloads) · **Source:** PR #115; [SA-2026-016 §10.3](../../features/SA-2026-016_Recipe_Book.md); [SA-2026-019 §4.3](../../features/SA-2026-019_EatWell_v2.md)
- **Why:** the shell refuses unknown keys on `recipes.groceries.send` items. `GROCERY_ITEM` in `packages/contracts/src/bus.ts` allows only `qty`, `unit`, `name`, `aisle`, so a product's UPC cannot travel as its own field.
- **Minimal change:** add an optional `upc` string key (digits only, 8 to 14) to `GROCERY_ITEM` in `packages/contracts/src/bus.ts`, then the SDK types, then the shell's payload check. Older payloads without `upc` stay valid.
- **Waiting subapps and interim:** Recipe Book 0.3.0 appends a `;upc:<digits>` tag to the item `name` (`groceryPayload`); EatWell 1.1.1 cuts it off (`splitUpcTag`) and stores it on the row's `source`. Once the key ships in an APK, both subapps switch to `upc` (EatWell keeps reading the tag for items already queued).
- **Acceptance:**
  1. A bus item with `upc: "818290011565"` passes the contract; a non-digit or over-long `upc` is refused; an item without `upc` passes as before (contract unit tests).
  2. An item with any other unknown key is still refused.
  3. After the subapp follow-up, Recipe Book sends `upc` with no tag in `name`, and EatWell's grocery row gets the UPC and its UPC store links (existing E2E in `recipes.spec.ts`, updated).

### CD-3 Bridge: read-only `familyLabels` in `app.getContext()`

- **Owner:** Antigravity · **Release:** APK (bridge result shape) · **Source:** PR #115; [SA-2026-018 §7.4](../../features/SA-2026-018_Home_Director.md)
- **Why:** the owner's custom family names (Kid 1 / Kid 2 renames) live in the shell-local pref `labels.v1` (`apps/shell/src/today/labels.ts`, `PREF_LABELS`). No bridge method exposes them, so subapps cannot show them. Agenda (core) already uses the names.
- **Minimal change:** add an optional, read-only `familyLabels` (the five family chips: You, Partner, Kid 1, Kid 2, Family, each with its display name) to the `app.getContext()` result in `packages/contracts/src/links.ts`, then the SDK, then the shell handler reading `labels.v1`. No new scope; no write path.
- **Waiting subapp and interim:** Home Director 0.3.0 already reads `familyLabels` when present. Until then it falls back to the default names You / Partner / Kid 1 / Kid 2 / Family. No subapp change is needed once the field ships.
- **Acceptance:**
  1. After renaming Kid 1 in Settings, Home Director's Who chips show the new name on the next open.
  2. With no renames, `familyLabels` holds the defaults (or is absent) and Home Director shows the defaults.
  3. Subapps cannot change the labels through the bridge (no new method or scope; contract test).

### CD-4 Bridge plus server: `files.importUrl({ url, accept })`

- **Owner:** Antigravity · **Release:** APK (bridge method) **and** server deploy (route) · **Source:** PR #115; [SA-2026-018 §7.6](../../features/SA-2026-018_Home_Director.md)
- **Why:** Home Director needs to download appliance manuals by URL. Subapps have `connect-src 'none'`, and the shell has no import-by-URL method.
- **Minimal change:** a `files.importUrl({ url, accept })` bridge method (contract, SDK, shell handler under `apps/shell/src/server/`) backed by a server route that fetches the file and hands it back like a picked file. Server route requirements:
  - https only, with an SSRF guard that reuses the T-55 egress approach (no loopback, RFC 1918, `100.64.0.0/10`, link-local or ULA; checked on redirects too). The T-55 redirect work is paused on the local branch `t55-redirect-wip`; finish or reuse it rather than writing a second guard.
  - a 25 MB size cap, enforced while streaming;
  - a content-type check against `accept` (for manuals, `application/pdf`);
  - the same consent as `files.write`.
- **Waiting subapp and interim:** Home Director 0.3.0's **Find it online** opens a web search for the model's manual; the owner downloads the PDF and then picks it with the existing file picker.
- **Acceptance:**
  1. An https PDF URL under 25 MB imports into Home Director's appliance manuals after the `files.write` consent.
  2. `http:`, IP literals, private or tailnet addresses and redirects to them are refused (server unit tests, including redirect cases).
  3. A file over 25 MB, or one whose content type is not in `accept`, is refused with a clear error and nothing is stored.
  4. A threat row (Mara) covers the new route before build.

### CD-5 Server: `aerie_state` collection

- **Owner:** Antigravity · **Release:** server deploy only, **no APK** · **Source:** PR #115; [SA-2026-014 §18.2](../../features/SA-2026-014_The_Aerie.md) (and §8.4, the R2 item already planned)
- **Why:** The Aerie's read and hidden state needs its own home. R2's `aerie_state` collection was already planned in SA-2026-014 §8.4.
- **Minimal change:** one PocketBase migration creating `aerie_state` with owner rules (owner-only list, view, create, update, delete), plus `aerie_state` in the Aerie manifest scope (`subapps/aerie/app.json`). Follow the AGENTS.md §11 pre-flight checklist (`FakeOpsServer` prefix; it is owner-written, so not `SERVER_DERIVED`).
- **Waiting subapp and interim:** The Aerie 0.2.0 stores read and hidden state in `aerie_settings.followed_bodies` as `{ "aerie_state": 1, "read": …, "hidden": … }` (approved by Nick 2026-12-12). It must be moved out before R2's followed boards use that field.
- **Acceptance:**
  1. The migration applies and rolls back cleanly in the PocketBase integration test; another owner cannot read or write the rows.
  2. After the Aerie follow-up, read and hidden state is written to `aerie_state`, existing state is moved from `followed_bodies`, and `followed_bodies` is cleared.
  3. R2 followed boards are not started until 2 is done.

### CD-6 Server: Aerie excerpts for aggregator and YouTube items

- **Owner:** Antigravity · **Release:** server deploy only, **no APK** · **Source:** PR #115; [SA-2026-014 §18.1](../../features/SA-2026-014_The_Aerie.md)
- **Why:** News (Google News) and YouTube items have no summary, so The Aerie opens the article directly instead of the item page. In `server/pb_hooks/lib/feed-core.js`, `normalizeItem` stores an empty `excerpt` for every aggregator item, and `parseFeed` never reads YouTube's `media:description` (YouTube Atom has no `summary`).
- **Minimal change:** in `normalizeItem`, keep a plain-text excerpt (≤ 280 characters) for aggregator items whose description is more than the headline and link list; in `parseFeed`, read `media:description` for YouTube entries. Excerpts stay plain text (no HTML).
- **Waiting subapp and interim:** The Aerie 0.2.0 already shows any excerpt it receives, with no app change. Until then News and YouTube taps open the article in the browser.
- **Acceptance:**
  1. `feed-core` unit tests: a Google News item whose description is only the headline and links still gets an empty excerpt; one with real text gets a plain-text excerpt ≤ 280 characters; a YouTube entry's `media:description` becomes its excerpt; HTML is stripped.
  2. After the server deploy, a YouTube item in The Aerie opens its item page with the summary.

---

### Change log

| Version | Date | Change |
| :-- | :-- | :-- |
| 0.1 | 2026-12-12 | Created with CD-1..CD-6 at Nick's request (items deferred 2026-12-11/12). Qz. |

From: Qz
