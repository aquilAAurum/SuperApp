# Planning intake: Stride and the "Veridian" dark mode

- **From:** Claude (`claude-code`, base agent) for Nick   · **To:** Qz (Product Manager, `gemini-antigravity`)   · **Date:** 2026-12-08
- **Status:** **Queued for planning** (Nick, 2026-12-08: "add these to our sprint planning … these will be planned by antigravity")
- **Ask for Qz:** place both items in the Phase 2 sequence (a sprint slot or a new D01), bring the open decisions below to Nick, and write the D01(s). This intake is input, not a plan: it records what the two documents say, what is already in the repo, and where they conflict with accepted ADRs, so planning starts from facts.
- **Source documents (owner uploads, not committed):** *Stride — Activity Tracker & Progressive Trainer: DevOps PRD* (5 pages) and *Design Brief: "Veridian" Dark Mode System* (3 pages). Their content is summarised below.

---

## 1. Stride (SA-2026-012)

### 1.1 What the document is

The same consultant handoff Qz turned into [SA-2026-012 v0.2](../../features/SA-2026-012_Stride.md) on 2026-12-02. That PRD is a **Proposal, deferred** (Nick, 2026-12-02, N-1: "not built now"). Nick has now asked for it to be planned, so **N-1 reopens**: the first planning step is Nick's go/no-go and which release (R1 first) goes in which sprint.

### 1.2 Differences between the handoff (as re-sent) and SA-2026-012 v0.2

Compared section by section; everything else is already in the PRD or its §9 review.

| Handoff | SA-2026-012 v0.2 | Planning note |
| :-- | :-- | :-- |
| ACWR chronic window "28–42 day" | Fixed 28-day chronic load (§5) | Decide: keep 28 (simpler, shown with inputs) or make the window a setting (28/42). Engine test ST-3 must cover whichever is chosen |
| Full Fit Profile field list: Body Water % and L, Protein % and lb, Bone Mass, Obesity %, Weight Control targets/deltas, **Health Assessment score**, segmental fat as well as muscle (mass, % of normal, % of total), Subcutaneous Fat, SMI, Waist-Hip Ratio, **Metabolic Age**, Body Type | `stride_body_comp` keeps named columns for weight, body fat, skeletal muscle, BMR, visceral, segments; "remaining Fit Profile fields" in `extra` (JSON) | Still fine for R1 (manual entry). If R4 (scale OCR) is scheduled, list the fields the review screen shows and which become columns |
| Manifest as a flat `scopes` list (`data.read`, `health.read` …) | §9 S-1: corrected manifest in §4.1 | Unchanged: S-1 stands |
| EatWell loop via `superapp://eatwell/...` and `nav.open` | §6: server-projected `core_training_day` / `core_nutrition_day` (S-6) | **Changed since 12-02:** cross-app `nav.open` and inbound `superapp://` links shipped in P2-2 (API 1.6; EatWell declares `/add?name&kcal&meal`). The *durable* daily loop still belongs in projected records (N-3), but "Open in EatWell" with context no longer waits for M5, so R5's link half can move earlier |
| `stride.*` events on the bus | §9 S-7: omitted until M5 bus | **Still blocked:** `bus.emit` has no handler (`apps/shell/src/bridge/router.ts` answers `NOT_IMPLEMENTED`). R5 events stay behind the bus |
| `files.upload` 25 MB | §9 S-5: schema capped below the shell limit | Check `FILE_MAX_BASE64` against the P2-1 fix before R1; scale images are small either way |
| OCR via shell vision bridge or on-device bundle | §9 S-4: WASM OCR impossible under the CSP; native ML Kit `vision.text` later (R4) | Unchanged; no ADR for `vision.text` exists yet |

### 1.3 Open decisions for Nick (from SA-2026-012 §11, still open)

| # | Decision | Blocks |
| :-- | :-- | :-- |
| N-1 | Build Stride now (reopened by this request); which sprint takes R1 "Log and plan" | Everything |
| N-2 | ADR-010 amendment: session and physiology reads, Stride stores its own training records (S-2) | R2 |
| N-3 | EatWell loop through server-projected core collections (S-6) | R3 |
| N-4 | Scale: manual entry first, ML Kit OCR later (S-4) | R4 |
| N-5 | First event target (type and date) | First plan in R1 |
| new | ACWR chronic window: 28 days or owner setting 28–42 (§1.2) | R1 engine |

### 1.4 Suggested shape (for Qz to accept or change)

- **R1 needs no platform work** (subapp update only, ADR-009) and fits one sprint: manifest, migration `stride_*`, import (Garmin CSV/TCX/GPX/FIT, Peloton CSV) with dedup, check-in with body map, rule engine as proposals, Today glance. Gates: Priya D18 for the pain rules (S-8) and the data-inventory row (S-11); Mara threat rows for the new collections.
- R2 (Health Connect sessions) needs N-2, an ADR-010 amendment and an APK; plan it with or after P2-4/P2-5 APKs to avoid an extra install.
- Acceptance ST-1..ST-7 in the PRD carry over unchanged.

---

## 2. "Veridian" dark mode (new; no PRD yet)

### 2.1 What the brief asks for

A green-toned dark theme described from screenshots of **Supra itself** (it names Today / Week / Apps / Settings, the "354 due" figure, Agenda items and the People overlay):

| Role | Brief | Value |
| :-- | :-- | :-- |
| Canvas | Deep Veridian, muted forest/charcoal green, never pure black | `#1A1E17` |
| Cards, widgets, overlay panel | Elevated green, "subtle texture" (linen / treated paper) | `#252A23` |
| Primary text | Cream / off-white | `#E0E0D1` |
| Secondary text | Dimmer desaturated grey-green | not given |
| Critical / due data and active nav | Warm amber-orange (one colour for "active" and "due") | `#DAA520` |
| Primary action ("+") | Brushed metallic copper | not given |
| Timeline active-block line | Saturated forest green | `#386956` |
| Depth | Soft diffused shadows in the same dark green | — |
| Motion | Gentle brighten / scale on tap; overlays fade in and scale up; smooth transitions | — |
| Accessibility | WCAG AA, no pure black (OLED smear) | — |

### 2.2 Contrast check (WCAG 2.1, computed 2026-12-08)

| Pair | Ratio | Result |
| :-- | :-- | :-- |
| Cream `#E0E0D1` on canvas / card | 12.7:1 / 11.0:1 | Pass (AA and AAA) |
| Amber `#DAA520` on canvas / card | 7.6:1 / 6.5:1 | Pass |
| Timeline green `#386956` on canvas / card | 2.7:1 / 2.3:1 | **Fails** the 3:1 non-text minimum (1.4.11): lighten it, or never let it be the only cue |
| Copper (sample `#B87333`) on canvas / card | 4.5:1 / 3.9:1 | Icon/large only on cards |
| Cream text on a copper fill | 2.8:1 | **Fails**: the "+" button needs a dark glyph (canvas green on copper is 4.5:1) or a lighter copper |
| Card vs canvas | 1.15:1 | Grouping by tint alone is weak; keep a hairline border or a shadow that reads |

Secondary text and copper have no values in the brief; Anansi picks them to pass these checks.

### 2.3 Conflicts with accepted decisions (resolve before building)

| # | Brief | Supra today | Needs |
| :-- | :-- | :-- | :-- |
| V-1 | Replace the look | Tokens v2.1.0 "Obsidian & Electric Cobalt" are the accepted default (ADR-012 #2, `apps/shell/src/styles/tokens.css`) | Nick: **a fourth theme option** (System / Light / Dark / Veridian) or **the new default dark**. Recommendation: an option first; promote it after living with it |
| V-2 | Amber means "active" and "due" | Amber `#F59E0B` is the **Contacts domain hue** and overdue outreach (spec §3); categories also use amber for `kid2` | Anansi D03: one meaning per colour, or remap domain/category hues under Veridian |
| V-3 | Soft shadows and texture | v2 rule: "hairline borders instead of shadows"; flat fills | D03 decision; texture as a tiny inline image (CSP-safe) and measured against the P2-1 cold-start and frame numbers |
| V-4 | No pure black anywhere | `--color-system-bars: #000000` behind status/navigation bars (P2-1, spec §8.3) | Decide per theme: Veridian bars use the canvas green, or keep black for OLED edges |
| V-5 | Whole-app look | Subapps receive only `theme: 'light' \| 'dark'` (`packages/contracts/src/envelope.ts`) and style themselves; the shell cannot restyle them | Shell-only theme in R1; a contract change (theme name or token hand-off) is a separate API decision if subapps should follow |
| V-6 | Motion on tap and overlays | Motion must respect reduced-motion settings | Keep transitions ≤ 200 ms and off under `prefers-reduced-motion` |

### 2.4 Suggested path

1. Qz writes a short PRD (next free feature ID) with the V-1 decision; Anansi writes the D03 with the final token set (including secondary text and copper) and the V-2 colour-meaning map.
2. Build as a token set only: a `[data-theme='veridian']` block in `tokens.css`, a fourth choice in Settings → Theme, shell state accepting `'veridian'` and sending `dark` to subapps (V-5). No component changes beyond shadows and texture.
3. Acceptance: axe AA on every shell screen in the Veridian theme; contrast table above re-run on the final tokens; cold-start and frame numbers within the P2-1 baseline; reduced-motion respected.

Shell change, so it ships in an APK: pair it with the next planned APK (P2-4 or P2-5) to avoid an extra install.
