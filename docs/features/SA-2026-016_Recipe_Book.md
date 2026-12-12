# Feature Name: Recipe Book (`recipes` subapp)

**Feature ID:** SA-2026-016
**Status:** Approved (Nick, 2026-12-08; RB-Q1..RB-Q6 accepted as recommended)
- **Doc ID:** D02 (PRD) · **Producer:** Qz (`gemini-antigravity`) · **Consumers:** Anansi (D03), Mara (D04), Priya (D18), Jane, Jules, Russ, Kumi Wai
- **Version:** 1.3 · **Date:** 2026-12-12 (EST) (1.0 approved 2026-12-08; 1.1 adds the §9 addendum for Recipe Book `0.2.0`; 1.2 adds the §10 addendum for `0.3.0`; 1.3 adds §11 for `0.3.1`)
- **Owner(s):** Qz (content), Nick (approval)
- **Subapp id:** `recipes` · **Display name:** `Recipe Book` (`RB-Q1`)
- **Depends on:** SA-2026-003 (data & sync), SA-2026-004 S4 (Share-to-Supra `share.receive`, `launcher.open`), SA-2026-005 (M5 inter-app message bus `bus.emit`/`bus.on` + `nav.open`), SA-2026-008 (EatWell menu planner, grocery list & trigger engine), ADR-009 (subapp updates by pull), ADR-017 / ADR-023 (Mini PC server-side fetch & SSRF hardening).

---

## 1. Problem & Goal

Recipes currently live scattered across browser tabs, YouTube bookmarks, pasted notes, and a lightweight `eatwell_recipes` list inside EatWell. EatWell is intentionally built to be a calm daily food diary, meal planner, and grocery checkout list — not a full recipe manager or large-gathering event planner. At the same time, planning either a normal week or a large gathering (holidays, cookouts, family dinners) requires pulling real recipes, checking FODMAP and allergen safety for yourself and guests, sorting ideas into **Confirmed** vs **Maybe**, and sending finalized dishes and scaled ingredients straight into EatWell's weekly menu and grocery list (where the `Target` and `Shaw's` deep-link pills already live).

**Goal:** Build a dedicated **Recipe Book** subapp inside Supra that is the single canonical home for recipes and gathering menus — ingesting recipes cleanly from web pages, YouTube videos, or copy-and-paste, flagging FODMAPs and allergens per ingredient, managing large gatherings with **Confirmed vs Maybe** menus, and integrating cleanly with EatWell via Supra's inter-app communication so:
1. **Recipe Book pushes** single recipes or confirmed gathering menus directly to EatWell's **Meal Plan** and **Grocery List**.
2. **EatWell pulls** directly from Recipe Book's canonical library alongside its food directory (`eatwell_foods` + USDA SR28) when building weekly menus and logging meals — even offline.

---

## 2. Product Principles (Input to Anansi D03)

1. **Single source of truth.** Recipes live in Recipe Book; EatWell consumes them via `core_recipes` rather than maintaining a disconnected second recipe book (`RB-Q2`).
2. **Propose, never blindly auto-save.** Every web, YouTube, or pasted import opens an editable **Draft Review** sheet so messy sites or video descriptions can be verified and trimmed in seconds before saving.
3. **Calm cook mode.** Reading a saved recipe in the kitchen stays clean, high-contrast, and distraction-free — big legible text, tap-to-check ingredients, clear steps, zero ad/blog-story bloat.
4. **Label-reading help, not medical advice (Priya / D18).** FODMAP and allergen flags use deterministic ingredient matching to surface cautions early, never claiming clinical certainty or detecting cross-contamination / unlabelled sub-ingredients.
5. **Zero external fetches from the phone WebView (ADR-003).** All web page and YouTube scraping runs through a hardened Mini PC PocketBase route; copy-and-paste parsing and cooking work 100% offline.

---

## 3. Core Features & User Flows

### 3.1 Recipe Ingestion (3 Channels)

All three channels land on the same **Draft Review & Edit** screen showing extracted title, yield/servings, prep/cook times, structured ingredient lines (`qty`, `unit`, `name`), numbered steps, source URL/video timestamp links, and live FODMAP/allergen flags.

| Channel | How It Starts | Parsing Strategy | Offline? |
| :--- | :--- | :--- | :--- |
| **1. Web Page URL** | Paste URL in Recipe Book **or** Android **Share → Supra → Recipe Book** from Chrome/browser (`share.receive` `text/plain`). | Mini PC fetches `https://` URL via SSRF-hardened PocketBase hook (`/api/sa/recipes/import`). **Tier 1 (deterministic):** extracts `schema.org/Recipe` JSON-LD, Microdata, or RDFa (~85–90% of recipe sites, zero AI cost). **Tier 2 (heuristic fallback):** strips boilerplate/nav/ads and extracts ingredient + instruction blocks into Draft Review. | Mini PC required for fetch; saved recipe is 100% offline. |
| **2. YouTube Video URL** | Paste `youtube.com/watch`, `youtu.be`, or `/shorts/` URL **or** Android **Share → Supra → Recipe Book** from the YouTube app. | Mini PC fetches video metadata (title, channel, duration) + **video description** (most cooking channels list full ingredients/measurements in the description) + **public captions/transcript** when available (zero YouTube API key required). Extracts ingredients & steps, preserving timestamp deep-links (`https://youtu.be/<id>?t=<sec>` via `launcher.open`) so tapping a step can jump right to that moment in YouTube. | Mini PC required for fetch; saved recipe is 100% offline. |
| **3. Copy & Paste** | Tap **+ Add → Paste text** (or share raw text from Notes/Messages via `share.receive`). | Runs **100% locally in the subapp** using deterministic line/section parsing (reusing EatWell's `parseIngredient()` for vulgar fractions, ranges, units, and ingredient names). Splits title, yield, ingredients, and numbered steps cleanly. | **100% offline.** |

Optional AI Cleanup (R2 / Opt-In via `ai.chat`, `RB-Q3`): For unstructured YouTube transcripts or blog posts without `schema.org/Recipe` markup, an explicit **"Clean up with AI"** button in Draft Review can structure raw text into clean ingredients and steps when the owner enables `ai.chat`. R1 requires zero external AI API keys.

---

### 3.2 Recipe Library & Cook View

- **Library Screen:** Fast search across title, ingredients, and tags; filter pills for **Course** (`Breakfast`, `Lunch`, `Dinner`, `Side`, `Appetizer`, `Dessert`, `Snack`, `Drink`), **Favorites**, **Dietary-Safe** (`Low-FODMAP`, `Flare-safe`, `My avoid list clear`, or specific top-9 allergen exclusions), and custom tags (e.g., `Weeknight`, `Grill`, `Make-ahead`).
- **Recipe Detail & Cook View:**
  - Header: title, source attribution link (opens original web page or YouTube video via `launcher.open`), yield, prep/cook time, favorite toggle, and **FODMAP + Allergen badge strip**.
  - **Dynamic Serving Scaler:** `½×`, `1×`, `2×`, or exact target servings — recalculates every ingredient quantity live (clean fractions like `1½ cups`).
  - **Ingredients List:** Tap-to-check off while cooking, with inline FODMAP/allergen indicator pills on flagged ingredients.
  - **Steps List:** Numbered steps (with optional YouTube timestamp chips when imported from video) + tap-to-highlight active step.
  - **Nutrition (Optional):** Preserves `schema.org` per-serving calories/macros when present, or lets the owner enter/estimate per-serving nutrition so EatWell can log it seamlessly.
  - **Action Bar:** **Send to Menu (EatWell)** · **Send to Grocery List (EatWell)** · **Add to Event** · **Edit**.

---

### 3.3 FODMAP & Allergy Cautions and Flags

To guarantee Recipe Book and EatWell never disagree on whether a dish is safe, both subapps share **one deterministic trigger engine** extracted from EatWell's existing `subapps/eatwell/src/triggers.ts` and `subapps/eatwell/src/gut.ts` into a shared workspace package (`@superapp/nutrition`).

- **Monash FODMAP Families (5):** `Fructans` (wheat, onion, garlic, inulin), `GOS` (legumes, cashews), `Lactose`, `Excess fructose` (honey, apple, mango, HFCS), `Polyols` (mushrooms, stone fruit, sugar alcohols) → summarized as **`Low FODMAP`** / **`FODMAP Caution`** / **`High FODMAP`**, plus **Gas risk** (`low`/`medium`/`high`) and **Flare-safe** flag.
- **US Top-9 Allergens:** `Milk / Dairy`, `Egg`, `Peanut`, `Tree nuts`, `Soy`, `Wheat / Gluten`, `Fish`, `Shellfish`, `Sesame`.
- **Common Sensitivities & Gut Flare Roughage:** `Onion`, `Garlic`, `Spicy`, `Caffeine`, `Alcohol`, `Sugar alcohols`, `Seeds, skins & roughage`.
- **Per-Ingredient Cautions & Swap Hints:**
  - Every flagged ingredient highlights the exact matched trigger(s) (e.g., *`2 cloves garlic` → High FODMAP (Fructans) · Garlic*).
  - Built-in low-FODMAP & common allergy **swap hints** on flagged lines (e.g., *garlic → garlic-infused oil*; *onion → green onion tops / chives*; *wheat pasta → rice pasta*; *milk → lactose-free or almond milk*), clearly marked as culinary hints.
  - Supports **manual recipe-level override notes** (e.g., *"Made with garlic-infused oil & GF pasta — tested OK"*), while never silently hiding allergen warnings.
- **Personal Avoid Profile Sync (`RB-Q6`):** EatWell's avoid list syncs into a shared `core_dietary_profile` record so updating an avoidance in either EatWell or Recipe Book immediately updates flags in both apps (color + icon + text label — never color alone, WCAG 2.1 AA).
- **Mandatory Disclaimer (Priya / D18):** Visible in the Dietary Flags info sheet: *"Ingredient-scanning help only, not medical advice. Cannot detect cross-contamination, 'may contain' warnings, or unlabelled sub-ingredients."*

---

### 3.4 Event Planner (Large Gatherings)

> **Superseded by §10 (Recipe Book `0.3.0`, Nick 2026-12-12).** The planner is now: event name, date, headcount, items (recipes scaled to the headcount, or products by name / UPC), then one **Add to shopping list**. Guests and dietary cautions, the Confirmed/Maybe board, courses, the summary strip and the menu send below are cut. Kept as the 1.0 record.

Built for holidays, family dinners, cookouts, and multi-course hosting where brainstorming ideas and locking down a final menu happen over days or weeks.

- **Gathering Record:** Event name (e.g., *"Thanksgiving 2026"*), date, target **headcount** (e.g., `14 guests`), notes, optional link to a Today/Calendar event (`core_agenda`), and **Guest Dietary Restrictions**.
- **Guest Dietary Cautions:**
  - Tag restrictions/allergies for the gathering — either free-text guest labels (e.g., *"Aunt Sarah — Gluten, Tree nuts"*) or linked from Supra's `core_people` (`core.people.read`, optional).
  - Every dish in the gathering automatically displays **Safe / Caution / Conflict** indicators naming *which* guest restriction/allergy is triggered and by *which* ingredient.
- **Confirmed vs Maybe Menu Board:**
  - Two explicit sections grouped by **Course** (`Appetizer`, `Main`, `Side`, `Salad`, `Bread`, `Dessert`, `Drink`, `Other`):
    - **`Confirmed`** — locked-in dishes that count toward headcount coverage and default into grocery/menu exports.
    - **`Maybe` (Ideas)** — candidate recipes or brainstormed ideas still under consideration.
  - Each dish card can be:
    - A **linked Recipe** from Recipe Book with a per-event **target servings** override (e.g., `2×` → 16 servings), **or**
    - A **free-text Idea card** (e.g., *"Store-bought sourdough rolls"* or *"Mom's apple pie"*), with optional **Who's bringing it** (`host` vs guest name), notes, and manual FODMAP/allergen tags.
  - **1-tap Promote (`Maybe → Confirmed`) and Demote (`Confirmed → Maybe`)** with a 6-second **Undo** toast.
- **Gathering Summary Strip:**
  - Shows Confirmed vs Maybe dish counts per course, total planned servings vs headcount, and a **Dietary Coverage Check** (flags if a restricted guest has 0 safe Mains).
- **Gathering Batch Actions (`RB-Q4`):**
  - **Send Confirmed Menu to EatWell:** Sends all `Confirmed` linked recipes (scaled to chosen servings) to EatWell's Meal Plan on the event date.
  - **Send Confirmed Ingredients to EatWell Groceries:** Defaults to **`Confirmed` host dishes** (excluding items marked *"Guest bringing"*), with a quick review modal to optionally tick specific `Maybe` items or uncheck pantry staples already on hand, merging duplicate units and pushing the batch into EatWell's Grocery List (with `Target` & `Shaw's` deep-link pills).

---

### 3.5 Inter-App Communication with EatWell

Subapps cannot read each other's collections (`T-15`). Recipe Book and EatWell integrate through two native Supra patterns:

```text
recipes_items ──(PocketBase hook)──▶ core_recipes ──(core.recipes.read, offline mirror)──▶ EatWell
recipes ──(bus.emit durable: recipes.menu.send / recipes.groceries.send)──▶ core_events ──(bus.on, idempotent)──▶ EatWell
recipes -. (optional nav.open superapp://eatwell/plan | /groceries) .-> EatWell
```

1. **EatWell Pulls from Recipe Book (`core_recipes`):**
   - PocketBase hook (`server/pb_hooks/recipes.pb.js`) projects `recipes_items` into read-only `core_recipes` (id, title, yield_servings, ingredients, per-serving nutrition, FODMAP/allergen flags, tags, favorite, source_url, deleted).
   - EatWell declares `core.recipes.read` and lists `core_recipes` alongside `eatwell_foods` and USDA SR28 in Plan & Today pickers — works offline from the phone mirror.
   - Legacy `eatwell_recipes`: 1-tap idempotent importer moves existing recipes into Recipe Book, then EatWell becomes read-only on `core_recipes` with an *"Edit in Recipe Book"* `nav.open` link (`RB-Q2`).
2. **Recipe Book Pushes to EatWell (`bus.emit` / `bus.on` Durable Topics):**
   - Implements Supra's M5 durable bus (`core_events`, `ADR-024`) so events persist and deliver reliably even when EatWell is closed:
     - `recipes.menu.send`: `{ transferId, targetDate, meal, eventTitle?, items: [{ recipeId, name, servings, nutrition? }] }` → EatWell deduplicates by `transferId` and inserts `eatwell_plan` rows.
     - `recipes.groceries.send`: `{ transferId, sourceLabel, items: [{ qty?, unit?, name, aisle? }] }` → EatWell deduplicates by `transferId`, runs `mergeIntoList()` + `aisleFor()`, and writes to `eatwell_groceries`.
   - Confirmation toast offers 1-tap **"Open EatWell"** (`nav.open("superapp://eatwell/groceries")` or `/plan`).

---

## 4. Data Contract & Manifest

### 4.1 Manifest (`subapps/recipes/app.json`)

```json
{
  "id": "recipes",
  "name": "Recipe Book",
  "version": "0.1.0",
  "sdk": ">=1.8 <2.0",
  "entry": "index.html",
  "formFactors": ["phone", "tablet"],
  "scopes": {
    "required": ["data.own", "nav.open"],
    "optional": [
      "apps.launch",
      "core.people.read",
      "core.agenda.write",
      "core.dietary_profile.read",
      "core.dietary_profile.write",
      "files.read",
      "files.write",
      "ai.chat",
      "device.haptics"
    ]
  },
  "collections": [
    "recipes_items",
    "recipes_events",
    "recipes_event_dishes",
    "recipes_settings"
  ],
  "events": {
    "emits": ["recipes.menu.send", "recipes.groceries.send"],
    "listens": []
  },
  "deepLinks": ["/recipe/:id", "/import?url", "/events", "/events/:id"],
  "intents": [{ "action": "share.receive", "types": ["text/plain"] }],
  "car": null,
  "background": { "tasks": [] }
}
```

### 4.2 Collections (`server/pb_migrations/<ts>_recipes.js`)

All synced collections carry standard Supra metadata (`owner`, `version`, `deleted`, writes only via `/api/sa/ops`, owner-only access rules):

| Collection | Key Fields | Notes |
| :--- | :--- | :--- |
| `recipes_items` | `title`, `yield_servings`, `prep_min`, `cook_min`, `course`, `tags`, `ingredients` (`[{qty?, unit?, name, note?, group?}]`), `steps` (`[{text, timestamp_s?}]`), `nutrition`, `source_kind` (`web`/`youtube`/`paste`/`manual`), `source_url`, `source_author`, `notes`, `dietary_notes`, `favorite` | Canonical recipe store; hook projects to `core_recipes` |
| `recipes_events` | `title`, `date`, `headcount`, `notes`, `agenda_id`, `guests` (`[{id, name, person_id?, avoid_ids}]`), `status` (`planning`/`finalized`/`archived`) | Large gathering events |
| `recipes_event_dishes` | `event_id`, `status` (`confirmed`/`maybe`), `course`, `recipe_id` (nullable), `title`, `servings`, `bringing`, `manual_triggers`, `notes`, `sort_order` | Linked recipes and free-text idea cards |
| `recipes_settings` | `unit_system`, `keep_screen_awake`, `default_target_meal` | One live record |
| `core_recipes` *(projected)* | `recipe_id`, `title`, `yield_servings`, `ingredients`, `nutrition`, `fodmap`, `allergen_ids`, `flare_safe`, `tags`, `favorite`, `source_url` | Read-only to subapps (`core.recipes.read`); consumed by EatWell |
| `core_dietary_profile` *(shared)* | `avoid_ids` (`string[]`), `updated_by` | Read/write by EatWell & Recipe Book (`RB-Q6`) |

### 4.3 Server Route & Bridge Extension (`ADR-024`, API 1.8)

- **PocketBase route `POST /api/sa/recipes/import`** (`$apis.requireAuth("users")`): accepts `{ url: string }` (`https://` only, ≤ 2048 chars), returns structured Draft Review payload without writing to DB.
- **Bridge method `recipes.importUrl`** (API 1.8): shell proxy to `/api/sa/recipes/import`, keeping subapp CSP strictly `connect-src 'none'`.

---

## 5. Security, Privacy & Compliance (Input to Mara D04 & Priya D18)

| Threat / Risk | Mitigation |
| :--- | :--- |
| **SSRF via recipe URLs** | Reuse `feed-core.js` SSRF guard on Mini PC: `https:` only, DNS resolve & block RFC1918 / loopback / link-local / Tailscale (`100.64.0.0/10`) / private IPv6 before connect, max 3 redirects (re-checked per hop), max body `2 MiB`, `10 s` timeout, generic UA (`Supra-recipes/1.0`), zero cookies/auth headers. |
| **XSS / Malicious HTML** | Strip all HTML tags/scripts server-side; return plain UTF-8 text only; Svelte text interpolation / `textContent` only (zero `innerHTML`, strict `srcdoc` CSP). |
| **YouTube URL / timestamp injection** | Strict host allowlist (`youtube.com`, `www.youtube.com`, `m.youtube.com`, `youtu.be`) and video-ID regex (`^[A-Za-z0-9_-]{11}$`); timestamp links built as `https://youtu.be/<id>?t=<int>` and validated by `launcher.open` (`T-44`, `T-81`). |
| **Inter-app bus abuse / duplicates** | `bus.emit` restricted to `recipes.*` (`canEmit`); payload Ajv-validated; max 200 grocery items per transfer; EatWell deduplicates by `transferId`. |
| **Medical / allergen liability (Priya D18)** | Explicit disclaimer that FODMAP/allergen flags are deterministic ingredient-scanning helpers, not medical advice, and cannot detect cross-contamination or unlabelled packaged sub-ingredients. |
| **Privacy / logging** | Server logs import status, parser tier, and counts only — never guest names, dietary profiles, or recipe notes. |

---

## 6. Release Plan

| Release | Scope | Platform Needs | Ship Path |
| :--- | :--- | :--- | :--- |
| **R1 — Core Cookbook, Ingestion, FODMAP/Allergens, Events & EatWell Bridge** | Shared `@superapp/nutrition` trigger engine; `recipes` subapp (Library, Cook View, Serving Scaler, Copy & Paste offline parser, Web URL + YouTube URL Mini PC importer + Draft Review, FODMAP/Allergy flags + swap hints, Event Planner Confirmed vs Maybe + Guest Dietary Cautions); `core_recipes` & `core_dietary_profile`; durable M5 `bus.emit`/`bus.on` + EatWell receivers; 1-tap `eatwell_recipes` migration. | ADR-024 (Recipe Import + Durable Bus), Bridge API 1.8, PocketBase migration + hook, Shell bus + import proxy | **Paired into P2-6 APK (alongside Glanceable, `RB-Q5`) + PocketBase deploy + `recipes` & `eatwell` subapp publish** |
| **R2 — Hosting Polish & Optional AI Cleanup** | Opt-in *"Clean up with AI"* (`ai.chat`) in Draft Review; Make-Ahead Prep Timeline to Today (`core_agenda`); recipe photos via `files.upload`; shareable guest menu card with allergen legend. | Zero APK | Subapp publish (ADR-009) |
| **R3 — Cookbook Photo OCR & Pantry** | Photo capture of printed cookbook pages / handwritten cards into Draft Review; pantry-staple exclusion profile. | TBD (OCR ADR if on-device) | Subapp / APK |

---

## 7. Acceptance Criteria (`RB-1..RB-10`)

| ID | Criterion | Verification |
| :--- | :--- | :--- |
| **RB-1** | Web URL with `schema.org/Recipe` JSON-LD imports into Draft Review; heuristic fallback works on plain HTML; SSRF targets (`127.0.0.1`, `100.64.x.x`, `http://`, `file://`) are rejected. | Server unit + PocketBase integration tests |
| **RB-2** | YouTube URL (`watch`, `youtu.be`, `shorts`, Share-to-Supra) extracts title, description ingredients/steps (or transcript fallback), and valid timestamp links into Draft Review. | Server unit tests with recorded YouTube fixtures |
| **RB-3** | Copy-and-paste text parses offline into structured ingredients and steps and saves without network. | Subapp unit + Playwright E2E (offline) |
| **RB-4** | Shared `@superapp/nutrition` engine flags all 5 Monash FODMAP groups, US top-9 allergens, sensitivities, and flare-safe status identically in Recipe Book and EatWell, with swap hints and medical disclaimer. | Shared package unit tests + Recipe Book & EatWell E2E |
| **RB-5** | *(0.3.0, §10, supersedes the 1.0 wording)* Event Planner: an event has a name, date and headcount; items are recipes from the book (scaled to the headcount) or products found by name, UPC lookup or product search; one **Add to shopping list** sends them, with UPCs, to EatWell's groceries. Events saved by the older planner stay readable. | Subapp unit + Playwright E2E |
| **RB-6** | **Send to Menu** emits durable `recipes.menu.send`; EatWell receives it (open or later), creates scaled `eatwell_plan` item(s), and ignores duplicate `transferId` deliveries. | Bridge + PocketBase integration + cross-app E2E |
| **RB-7** | **Send to Grocery List** (recipe or Confirmed gathering menu) emits durable `recipes.groceries.send`; EatWell merges quantities into `eatwell_groceries` with aisles, where `Target` & `Shaw's` pills work immediately. | Bridge + cross-app E2E |
| **RB-8** | **EatWell pulls from Recipe Book:** Saving/editing a recipe updates `core_recipes`; EatWell's Plan & Add-Food pickers list it alongside `eatwell_foods` and USDA SR28, working offline. | PocketBase hook integration + EatWell E2E |
| **RB-9** | Existing `eatwell_recipes` migrate in one tap into Recipe Book without duplicating records or breaking `eatwell_plan` history. | Unit + migration E2E |
| **RB-10** | All Recipe Book screens pass `axe-core` WCAG 2.1 AA in Light and Dark themes with zero horizontal scroll at 360 px / 130% font. | Playwright + `axe-core` E2E |

---

## 8. Decisions (Locked — Nick, 2026-12-08)

| # | Decision | Choice |
| :--- | :--- | :--- |
| **`RB-Q1`** | Display name (`id: "recipes"`) | **`Recipe Book`** |
| **`RB-Q2`** | Legacy `eatwell_recipes` | **1-tap migrate into Recipe Book**, then EatWell read-only on `core_recipes` with *"Edit in Recipe Book"* link |
| **`RB-Q3`** | Messy YouTube videos | **Deterministic description + caption transcript extraction in R1** (zero AI keys); opt-in *"Clean up with AI"* (`ai.chat`) in R2 |
| **`RB-Q4`** | Event Planner grocery export default | **`Confirmed` host dishes by default** (excluding *"Guest bringing"*), with checkboxes to add `Maybe` items or untick pantry staples |
| **`RB-Q5`** | Roadmap placement | **Bundled into P2-6 APK alongside Glanceable** (right after P2-5 Contacts v2) to share one Pixel APK install cycle |
| **`RB-Q6`** | Personal Avoid List source of truth | **Shared `core_dietary_profile`** synced between EatWell and Recipe Book |

---

## 9. Addendum: Recipe Book 0.2.0 (2026-12-12, Zero APK)

Nick's requests of 2026-12-12: move EatWell's recipes into Recipe Book as EatWell's Recipes page is retired, add ingredients by UPC/barcode, and search by ingredient. Built subapp-only (ADR-009): `subapps/recipes/**`, its E2E spec and this document. No shell, SDK, contracts, server or Android change.

### 9.1 EatWell recipes → Recipe Book (RB-9, `RB-Q2`)

**Where the data is.** EatWell keeps recipes in `eatwell_recipes` (migration `1764633600_eatwell_plan.js`): `name`, `yield_servings`, `ingredients` `[{ qty?, unit?, name }]`, `notes`, `favorite`, and per-serving `kcal`, `protein_g`, `carbs_g`, `fat_g`, `fiber_g`, `sugar_g`, `sodium_mg`.

**Why a bus event, not a read.** The SDK's data scope admits only the app's own prefix (`recipes_*`) or `core_*` (`packages/contracts/src/methods.ts` `dataScope`), and a manifest may only declare its own prefix (`manifest.ts`), so Recipe Book cannot read `eatwell_recipes`, and should not. The sanctioned path already exists: EatWell emits the durable topic `eatwell.recipes.export` (declared in both manifests, ADR-024), and Recipe Book, which owns `recipes_recipes`, creates the rows. No shared collection, file or core change is needed.

**Field mapping** (`subapps/recipes/src/bridge.ts`, unit-tested in `bridge.test.ts`):

| EatWell | Recipe Book |
| :-- | :-- |
| `id` | record id `legacyRecipeId(id)`: 15 characters derived by hash, the same every time |
| `name` | `title` (first 120 characters; a longer name is kept in full in the notes) |
| `yield_servings` | `yield_servings` |
| `ingredients[].qty / unit / name` | `ingredients[].qty / unit / name` (up to 100 lines; a name over 120 characters and any extra keys go into that line's `note`) |
| `notes` | `notes` (up to 8000) |
| `favorite` | `favorite` |
| `kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg` | `nutrition` `{ kcal, protein_g, carb_g, fat_g, fiber_g, sugar_g, sodium_mg }`, per serving, in the keys `core_recipes` and EatWell's picker read; shown in Cook View as *Per serving: …* and kept through edits |
| any other plain field | appended to `notes` under *Kept from EatWell:* |
| — | `tags: ["from EatWell"]`, `source_kind: manual`, `course`, `steps` empty |

**Idempotent.** Re-running never makes a copy: (1) the record id is derived from the EatWell id; (2) `importPlan` skips ids already on the phone, including ones the owner deleted after the move (they are not brought back); (3) the shell refuses a second create of the same id (`CONFLICT`), which counts as *already moved*; (4) each handled event is acked, and the bus treats a repeated `transferId` as the same event.

**Trigger (simplest safe option).** Recipe Book imports **automatically**: every launch polls the waiting `eatwell.recipes.export` events and a live listener takes new ones; the toast reads *Added N recipes from EatWell.* No one-time marker is kept because the un-acked event queue *is* the marker: an acked event is never offered again, a failed write leaves its event un-acked so the next launch retries, and a marker could only hide a later send. **Manual:** *+ Add → Import from EatWell* polls again and says *Nothing new from EatWell.* (with *Open EatWell*), *Already moved. Nothing was duplicated.*, or how many it added.

**Sender side (EatWell, not in this change).** Only EatWell can start a send. Until 0.2.0 that was EatWell's *Move legacy recipes to Recipe Book* button on its Recipes page. With that page retired, EatWell needs another sender: the recommended, subapp-only change in EatWell is to call its existing `moveLegacyRecipes()` once on launch when `legacyRecipes(raw.recipes)` is not empty (a one-time marker in EatWell is optional, since Recipe Book dedupes), and keep a manual *Send recipes to Recipe Book* action elsewhere (for example Settings). EatWell's `legacyExportPayloads` currently trims `notes` to 2000 characters, sends at most 60 ingredient lines, and leaves out `fiber_g`, `sugar_g` and `sodium_mg`; Recipe Book 0.2.0 already accepts all of these, so widening the sender is enough for a lossless move.

### 9.2 Ingredients by UPC / barcode

- Draft Review → **+ Add by barcode**: type the numbers (8 to 14 digits; spaces and dashes are ignored) or **Scan with camera** (a photo read by the browser's `BarcodeDetector`, as in EatWell). The lookup is EatWell's: `sa.food.lookup` through the owner's server (Open Food Facts, ADR-017); only the barcode leaves the phone. The reader is copied into `subapps/recipes/src/upc.ts`, because subapps import only `@superapp/sdk` and shared packages, never each other.
- The new line takes the product name and carries `product: { upc, name, brand, per100 { kcal, protein_g, carbs_g, fat_g, fiber_g?, sugar_g?, sodium_mg? }, serving { label, grams }, label[] }` inside the `ingredients` JSON (no schema change). The cook sets the amount. The line shows `UPC … · brand · name · kcal per 100 g · serving` in Draft Review and Cook View.
- Label ingredients (at most 30 lines, 600 characters) are scanned by the FODMAP, allergen and avoid-list engine, so *Greek yogurt* is flagged for milk from its label. If a recipe would pass the 32 KB `ingredients` field, label lists are dropped first, then product names that repeat the line name; past that, Save explains instead of failing.
- Unknown barcode: *Add with barcode* keeps the UPC on a line whose name the cook types. Store-only SKUs that are not UPC/EAN numbers cannot be looked up (no service knows them).
- Manifest: optional scopes `food.lookup` (granted by declaring) and `files.read` (asked on first scan). The button appears only when the shell reports `food.lookup` (API 1.5).

### 9.3 Search by ingredient

The Library search is case-insensitive and matches parts of words. Every word typed must appear in the title, a tag, or an ingredient's name, note, product name, brand or UPC, so *garlic rice* finds a dish with both. A barcode typed with spaces or dashes matches its digits. When a recipe is listed because of an ingredient, its row says *Has: …*. The hint under the box reads *Title, tag, ingredient, product or barcode*.

### 9.4 Fix

*Open EatWell* after Send to Menu / Send to Groceries opened `superapp://eatwell/plan` and `/groceries`, which EatWell does not declare, so the shell refused them. It now opens EatWell's root, which needs no declaration (SA-2026-005 Q-7).

### 9.5 Tests

Unit: `bridge.test.ts` (mapping, kept fields, bad rows, idempotency across repeats, replays and deletes) and `upc.test.ts` (barcode cleaning, product on the line, round trip, 32 KB fit, label flags, search). E2E (`apps/shell/tests/e2e/recipes.spec.ts`): three overlapping export events seeded into `core_events` import as exactly two recipes with every field mapped, all events acked, nothing added by *Import from EatWell* or on reopen; barcode add (known and unknown), save, Cook View, and search by ingredient, brand and UPC, with axe on the barcode dialog.

## 10. Addendum: Recipe Book 0.3.0, simplified event planner (2026-12-12, Zero APK)

Nick, on the phone: the RB-5 planner is "essentially unusable". His decision: one event planner, in Recipe Book; EatWell's 1.1.0 copy (SA-2026-019 EW-15) is removed in EatWell `1.1.1`. Built subapp-only (ADR-009): `subapps/recipes/**`, `subapps/eatwell/**`, their E2E specs, `published/` and docs. No shell, SDK, contracts, server or Android change.

### 10.1 The flow (RB-5 as built)

1. **Events → + New event:** *Event name*, *Date*, *Headcount (people)*, all three required (headcount 1 to 200). **Create event** opens it.
2. **+ Add item:** one search box, *Recipe, product or UPC*. The sheet stays open, so items go in one after another (*Added …* is announced); **Done** closes it.
   - **A recipe from the book** (same search as the Library: title, tag, ingredient, product, brand, UPC). It is scaled to the headcount: *Recipe · 12 servings (3×)*. Changing the headcount rescales it. Cook View → **Add to Event** adds the open recipe the same way.
   - **A product by UPC:** typing 8 to 14 digits (spaces and dashes ignored) offers **Look up UPC …**, the same `sa.food.lookup` (owner's server, Open Food Facts) as *Add by barcode*; **Scan a barcode** reads a photo with `upc.ts`. An unknown barcode is kept on the next item typed by name.
   - **A product by name:** **Search products for "…"** uses the server's product search (`sa.food.search`, the same optional `food.lookup` scope Recipe Book already declares), listing name, brand and UPC. **Add "…" as typed** adds a product with no UPC.
   - Adding the same product again (same UPC, else same name) counts one more. A product's count can be typed on the event screen; **×** removes any item.
3. **Add to shopping list (N items):** one durable `recipes.groceries.send` (the existing Recipe Book → EatWell channel, `sourceLabel` = event name). Recipe ingredients are scaled and merged by name and unit with the products; an ingredient added by barcode (0.2.0) carries its UPC too. The toast offers **Open EatWell**. The transfer id is fixed per visit of the event screen, so a double tap or a retry is one transfer.

**Cut:** guests and dietary cautions, the conflict matrix and coverage check, Confirmed/Maybe, courses, reordering, who-brings-it, notes, status, the event menu send and the pantry-staples review. Cook View's **Send to Menu** / **Send to Groceries** for one recipe are unchanged.

### 10.2 Storage (no schema change)

- `recipes_events`: the form writes `title`, `date`, `headcount` only; a new event gets `status: planning`, `notes: ''`. Edits leave older `notes` and `status` as they are.
- `recipes_event_items`: a recipe item is `{ recipe_id, title, course: '' }` with no `servings`, so it follows the headcount. A product is `{ recipe_id: '', course: 'Product', title, servings: <how many>, notes: 'upc:<digits>' }`: the collection has no product or UPC column, and adding one is a server migration.
- **Older events stay readable.** Items from the 0.1/0.2 planner are listed: a linked recipe with its fixed `servings` (kept, not rescaled), an idea as a plain item. They go on the list, except a dish a guest brings (`bringing`), which shows *<name> brings it, not bought* and is listed under *Not added*. Event notes are shown. Guest rows (`recipes_event_guests`) are kept and deleted with their event.

### 10.3 UPCs to EatWell

EatWell 1.1.0 keeps a grocery row's UPC as a `;upc:<digits>` suffix on `source` (`upcOf` / `withUpc`) and its Target / Shaw's links then search that number (EW-14), but its `recipes.groceries.send` consumer read only `qty`, `unit`, `name`, `aisle`. The shell also refuses any other key on a grocery item (`packages/contracts/src/bus.ts` `GROCERY_ITEM`). So Recipe Book sends the UPC as the same `;upc:<digits>` tag at the end of `name` (`groceryPayload`, at most 200 characters with the tag), and EatWell 1.1.1 (`splitUpcTag`) cuts it off before cleaning the name and writes `source` `recipes:<event>;upc:<digits>`. An EAN-13 with a leading 0 becomes the 12-digit UPC-A there. Ship both together: an EatWell older than 1.1.1 would show the tag in the item name. A `upc` key in the bus contract would be cleaner (shell change, APK), optional follow-up.

### 10.4 Tests

Unit `events.test.ts`: the three-field form, recipe scaling to the headcount, product writes with UPCs and repeat counting, the shopping lines (scaled ingredients, barcode UPCs, products, older ideas, guest-brought dishes left off), the `;upc:` tag in the payload and its shape. EatWell `plan.test.ts`: the tag is split off and stored on the row. E2E `recipes.spec.ts`: create an event → add a recipe and a UPC-looked-up product (and the same product again from the product search) → Add to shopping list → EatWell's groceries hold the scaled ingredients and the product with `UPC 818290011565` and its UPC store link, nothing added again on reopen, axe on the Add item sheet, the event screen and EatWell's list; an event saved by the older planner opens and shops; the 360 px axe pass covers the events list, the form, the Add item sheet and the event screen.

---

---

## 11. Addendum: Recipe Book 0.3.1, Veridian readiness (2026-12-12, Zero APK)

**Recipe Book 0.3.1 (2026-12-12, subapp-only, zero APK):** Veridian readiness from Nick's request that Veridian carry through to subapps. The shell still sends `theme: 'dark'` for Veridian (V-5), so this release adds `src/theme.ts` (reads `palette` or `theme`; adds `data-palette="veridian"`) and a Veridian token block, with every text colour at least 4.5:1 and every control at least 3:1 on the Veridian surfaces. It paints Veridian as soon as the shell change CD-14 ships; until then nothing changes on the phone. Root cause, values and tests: [SA-2026-015 §5](SA-2026-015_Veridian_Dark_Mode.md). Tests: `theme.test.ts`; the RB-10 sweep (Library, Cook View, Events, add-item sheet, planner) runs in Veridian too.

## Change log

| Version | Date | Change |
| :-- | :-- | :-- |
| 1.3 | 2026-12-12 | §11 addendum for Recipe Book `0.3.1` (Zero APK): Veridian readiness (SA-2026-015 §5; shell part CD-14). Jules with Qz. |
| 1.2 | 2026-12-12 | §10 addendum for Recipe Book `0.3.0` (Zero APK): RB-5 simplified to event name, date, headcount, items (recipe scaled to the headcount, or a product by name, UPC lookup, scan or product search) and one **Add to shopping list** over `recipes.groceries.send`, UPCs carried as EatWell's `;upc:` tag. Guests, board, courses and the event menu send cut; older events stay readable. EatWell's own planner removed in EatWell `1.1.1` (SA-2026-019) |
| 1.1 | 2026-12-12 | §9 addendum for Recipe Book `0.2.0` (Zero APK): EatWell recipe import over `eatwell.recipes.export` with full field mapping, automatic plus manual *Import from EatWell*, idempotent by derived ids; ingredients by UPC/barcode through `food.lookup` with the product stored on the line; search by ingredient, product, brand and UPC; *Open EatWell* opens EatWell's root. Sender-side follow-up for EatWell recorded in §9.1 |
| 1.0 | 2026-12-08 | Approved by Nick; `RB-Q1`..`RB-Q6` accepted as recommended |
