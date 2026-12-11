# Test Plan: Sprint P2-3 (Weather close-out, Today/Settings UX & The Aerie R1)

- **Doc ID:** D09   · **Producer:** Russ (QA & Test Engineer, `gemini-antigravity`)   · **Date:** 2026-12-07
- **Sprint Plan:** [`../Sprint_P2-3_Plan.md`](../Sprint_P2-3_Plan.md) (Approved 2026-12-07)
- **PRDs:** [`SA-2026-011_Weather.md`](../../../features/SA-2026-011_Weather.md), [`SA-2026-009_Today_Home.md`](../../../features/SA-2026-009_Today_Home.md), [`SA-2026-014_The_Aerie.md`](../../../features/SA-2026-014_The_Aerie.md)
- **Threat Model:** [`THREAT_MODEL.md`](../../../../THREAT_MODEL.md) (`T-54`, `T-55`, `T-59`, `T-60`, `T-78..T-86`)

---

## 1. Slice S1 & S2: Weather R1 Close-out & Forecast Indicator on Today

| ID | Requirement / Criterion | Test layer | Exact test / verification |
| :-- | :-- | :-- | :-- |
| P23-W1 | Weather R1 Pixel checks (`WX-1..4`, `WX-7..9`, `WX-11`, `WX-13`) | Pixel D10 | Checklist in `uat` / D10: location consent & 0.01° rounding, Milford fallback, NWS warning on `alerts`, 7 pm brief via `superapp-ntfy`, `weather/now` tile, Weather subapp screens |
| P23-W2 | Shell mirrors `core_forecast` read-only (`WX-14`, `T-60`) | Unit + E2E | `apps/shell/src/today/forecast.test.ts` + `today.spec.ts`: forecast slots hydrate into mirror; no client write to `core_forecast` |
| P23-W3 | Compact weather indicator next to timed agenda events for today & tomorrow | Unit + E2E | `forecast.test.ts` + `today.spec.ts`: 3 pm tomorrow timed event renders outdoor condition (`Rain 70% · 52°`); all-day items & days > tomorrow show no indicator |
| P23-W4 | Drive verdict replaces outdoor condition when item has drive buffer and verdict ≠ `"ok"` | Unit + E2E | `forecast.test.ts` + `today.spec.ts`: `+25m drive` item during snow/ice slot displays drive verdict; `"ok"` verdict displays normal outdoor condition |
| P23-W5 | Stale forecast (> 3 h old) labelled visibly (`WX-8`) | Unit + E2E | `forecast.test.ts` + `today.spec.ts`: `issued_at` > 3 h old appends `"as of HH:MM"` |
| P23-W6 | Phone-calendar events matched **on-device only** (`T-54`, `T-59`, `WX-14`) | Unit + E2E | `forecast.test.ts` & `today/service.test.ts`: assert zero server requests, outbox ops, snapshots, or logs contain any device-calendar title, location, or attendee |
| P23-W7 | First-paint budget preserved (R3 S2) | Unit | `today/service.test.ts`: forecast matching runs after initial snapshot paint |

## 2. Slice S2b: Today & Settings UX Polish (Nick's 10 Edits)

| ID | Requirement / Criterion | Test layer | Exact test / verification |
| :-- | :-- | :-- | :-- |
| P23-U1 | **Agenda above Contacts:** Today renders Agenda section above People to reach | E2E | `today.spec.ts`: assert DOM & bounding-box order (`#agenda-h` top < `#reach-h` top) |
| P23-U2 | **Full + abbreviated contact names:** People to reach shows `First Last`, falls back to abbreviated (`First L.` / `F. Last`) when overflowing with zero clipping | Unit + E2E | `today/people.test.ts` (formatting cases: short name, long last name, single name, hyphenated); `today.spec.ts` (assert `scrollWidth <= clientWidth` at 360 px & 130% font scale) |
| P23-U3 | **ContactSheet Log + Schedule reach-out:** Quick buttons (Today, Tomorrow, In 3 days, Next week, custom date) create a synced `core_agenda` reach-out item alongside existing Log a touch | Unit + E2E | `today/service.test.ts` + `resolve.spec.ts`: tap contact → tap Tomorrow → `core_agenda` reach-out created for tomorrow with `person` link & toast; Log a touch still works unchanged |
| P23-U4 | **Swipeable Days on Today:** Left/right swipe moves day +1 / −1 without clashing with item swipe-to-resolve or horizontal People strip; keyboard/day-strip still works | Unit + E2E | `today/swipe.test.ts` + `today.spec.ts`: horizontal swipe on Today advances/rewinds day; swiping a checkable task still resolves the task, not the day |
| P23-U5 | **Swiped fade transitions (Days & Weeks):** Subtle fade/slide transition (`≤ 200 ms`) between days and weeks; disabled under `prefers-reduced-motion: reduce` (SA-U5) | E2E | `today.spec.ts`: transition class/duration ≤ 200 ms; under `reducedMotion: 'reduce'`, transition duration is `0ms` |
| P23-U6 | **People indicator on Agenda events:** Compact person/category chip + attendee/linked-person indicator on agenda rows | Unit + E2E | `today/agenda.test.ts` + `today.spec.ts`: event with linked contact or calendar attendees shows compact people indicator; tapping opens EventSheet / ContactSheet |
| P23-U7 | **Editable family labels (`kid1`, `kid2`, `partner`, etc.):** Custom labels saved and reflected across Today, Week, QuickAdd, EventSheet, CalendarSettings while internal keys (`kid1`, `kid2`, `partner`) stay stable | Unit + E2E | `today/agenda.test.ts` + `calendar.spec.ts` + `today.spec.ts`: rename `kid1` → `"Maya"`, reload, assert `"Maya"` shown on Today, Week, QuickAdd, EventSheet, and CalendarSettings; `category: 'kid1'` unchanged in storage |
| P23-U8 | **Easy calendar hiding:** One-tap Show/Hide toggle per calendar in CalendarSettings (restores previous category when re-shown) + quick Hide from EventSheet | Unit + E2E | `calendar.spec.ts`: toggle calendar off → events disappear from Today; toggle back on → previous category (e.g. `kid1`) restored; hide from EventSheet hides calendar |
| P23-U9 | **Multi-step Settings sub-menus:** Main Settings hub displays 1-line live summaries and navigates cleanly into sub-screens (Calendars & Labels, Digest, Notifications, App manager, Sync centre, Permissions, Diagnostics, Server & About) with Back focus restoration & axe WCAG 2.1 AA | E2E + axe | `shell.spec.ts` + `digest.spec.ts` + `calendar.spec.ts` + `updates.spec.ts`: verify hub summaries, sub-screen navigation, Back returns focus to triggering row, zero axe violations in light & dark themes |

## 3. Slice S3 & S4: The Aerie R1 (`SA-2026-014`) & `I-3` Long-Link Cap

| ID | Requirement / Criterion | Test layer | Exact test / verification |
| :-- | :-- | :-- | :-- |
| AE-01 | Conditional GET (`If-None-Match` / `304`) & `body_hash` skip (K5 `I-5`) | Unit | `server/tests/unit/feed-core.test.ts` |
| AE-02 | Per-source schedule, time window, `Retry-After`, exponential backoff to 24 h, `failing` after 5 failures | Unit | `server/tests/unit/feed-core.test.ts` |
| AE-03 | Safe parsing: DTD/ENTITY refusal, 1 MB cap (`Content-Length` + body), 200-item cap, 300-char title, 280-char plain-text excerpt, bidi/control strip, `https:` links only (`T-78`, `T-79`) | Unit | `server/tests/unit/feed-core.test.ts` (hostile fixtures) |
| AE-04 | Dedupe: `guid`/Atom `id`, canonical URL (tracking params stripped, `T-82`), native-over-Google-News within 72 h with `also_in` | Unit | `server/tests/unit/feed-core.test.ts` |
| AE-05 | Retention: 30-day soft-delete + 14-day purge, 200/source & 3,000 total caps (`T-85`) | Unit + Integration | `feed-core.test.ts` + `server.test.ts` ("aerie retention") |
| AE-06 | Hooks-only writes on `aerie_items` & `aerie_feeds`; owner-only read (`T-86`) | Integration | `server.test.ts` ("aerie collections") |
| AE-07 | Shared fetcher: Today's 2-headline Digest reads from stored items; all existing `digest-core` & `digest.spec.ts` tests stay green | Unit + Integration + E2E | `digest-core.test.ts`, `server.test.ts`, `digest.spec.ts` |
| AE-08 | Request privacy: generic UA `Supra-feeds/1.0 (self-hosted)`, no Cookie/Referer/Authorization, count-only logs (`T-83`) | Unit | `feed-core.test.ts` |
| AE-09 | Town Alert Center push on `nudges` (app prefix, title ≤ 80 chars, `superapp://aerie/item/<id>`, quiet-hours hold, max 3/day, deduped, Alert Center host only, `T-84`) | Unit + Pixel D10 | `feed-core.test.ts`, `notify-core.test.ts`, Pixel D10 |
| AE-10 | Source health in `aerie_feeds` (status, counts, generic error class ≤ 80 chars) | Integration | `server.test.ts` ("aerie collections") |
| AE-11..16 | `subapps/aerie` `0.1.0`: Town/News/Meetings tabs grouped by day, pinned active alert, item sheet, offline mode, empty/failing states, Settings (`aerie_settings`), keyboard/D-pad focus + axe WCAG 2.1 AA | Unit + E2E + axe | `subapps/aerie/src/*.test.ts` + `apps/shell/tests/e2e/aerie.spec.ts` |
| AE-17 | Manifest passes validator, `sdk >=1.5 <2.0`, deep links `/item/:id` & `/section/:name`, zero network/innerHTML | Unit + Step 0 | `tools/aerie-manifest.test.mjs`, `pnpm check` |
| AE-18 | Active alert (≤ 24 h) writes `aerie/alert` Today glance with own-app deep link (`T-75`) | Unit + E2E | `feed-core.test.ts` + `today.spec.ts` |
| P23-I3 | **`launcher.open` long-link cap (`I-3`, API 1.7):** `packages/contracts/src/methods.ts` allows up to `2048` chars for `https:` URLs while non-`https:` schemes keep `128` chars and disallowed schemes (`javascript:`, `intent:`, `http:`) stay refused (`T-44`, `T-81`) | Unit + E2E | `packages/contracts/src/contracts.test.ts`, `apps/shell/src/launcher/external.test.ts`, `aerie.spec.ts` (opens 300+ char Google News URL via `launcher.open`) |

## 4. Verification Gates (CORE-01 & CORE-08)

- Every slice runs `pnpm check`, `pnpm test:e2e`, PocketBase integration, Windows install CI (incl. `ntfy.exe`), and Android debug APK in CI.
- Independent cross-model review (`gemini-antigravity` `jane`/`mara`/`russ` reviewing `claude-code` `jules`) before any merge.
- No test skipped, quarantined, or weakened; no new Android permission added.
