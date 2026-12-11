# Sprint P3-3 Plan: EatWell v2 — Precision Gut Health, Stride Fueling & Ecosystem Sync (Zero APK)

- **Doc ID:** D01 (Sprint Plan) · **Producer:** Janus / Qz (`gemini-antigravity`) · **Date:** 2026-12-08 (EST)
- **Status:** Approved scope (Nick, 2026-12-08; [`SA-2026-019`](../../features/SA-2026-019_EatWell_v2.md) `EW-Q1..EW-Q4` locked)
- **Ship path:** **Zero APK** — PocketBase migration `1767100000_eatwell_v2.js` + `core_training_day` & Open-Meteo Air Quality hooks (`deploy-server.ps1`) + `subapps/eatwell` `1.0.0` (`published/eatwell/eatwell-1.0.0.*`, `sync-subapps.ps1`).

---

## 1. Slices & Execution Order

| Slice | Scope | Primary Files | Done When |
| :--- | :--- | :--- | :--- |
| **Pre-Sprint** | `SA-2026-019_EatWell_v2.md` (`Qz`), `Sprint_P3-3_Plan.md` (`Janus`), `p3-3/D04_Threat_Model_Delta.md` (`Mara`, `T-113..T-116`), `p3-3/D09_Test_Plan.md` (`Russ`, `EW-1..EW-10`), `p3-3/D18_Privacy_Compliance.md` (`Priya`); plus `p3-3/D03_Design_Brief.md` (`Anansi`) | `docs/` | Governance docs validated & audited |
| **S1 — Server Projections (`core_training_day`, `core_air_quality`) & Migration** | Migration `1767100000_eatwell_v2.js` (extended `eatwell_*` fields + read-only `core_training_day` & `core_air_quality` added to `SERVER_DERIVED` in `ops.js` and `READ_ONLY_COLLECTIONS` in `apps/shell/src/sync/handlers.ts`); PocketBase hook projecting Stride → `core_training_day`; Open-Meteo Air Quality fetch (`air-quality-api.open-meteo.com`, fixed host, ≤ 256 KB, zero PII — `T-113`) + 24h barometric pressure delta in `weather-core.js` | `server/pb_migrations/`, `server/pb_hooks/`, `server/tests/` | `EW-3`, `EW-4`, `T-113`, `T-114` unit & PocketBase integration green |
| **S2 — Multi-Window Gut Engine, Nutrient Caps/Floors, Electrolytes & 5-Tier Search** | Upgrade `gut.ts` (`Fast 0.5–4h`, `Mid 4–16h`, `Delayed 16–36h` + environmental/pollen/pressure/run/sleep/stress confounder isolation + GI Markdown/CSV export); remove EatWell `Exercise` tile & wire `core_training_day` protein/carb/sweat-sodium adjustments; Hydration + Electrolyte quick-picks (`BodyArmor Flash I.V.`, `BodyArmor`, `BodyArmor Lyte` w/ erythritol FODMAP flag, `Liquid I.V. / Nuun`); Spotlight Nutrients (`Added Sugar`, `Sodium`, `Fiber`, `Caffeine` 2pm cutoff); 5-tier Shopping-List-first food search ranking | `subapps/eatwell/src/` | `EW-1..EW-7` unit & typecheck green |
| **S3 — Ecosystem Cards, Publish `1.0.0` & Full E2E/Axe** | Pre/post-run fueling card, 1-tap `+ Restock` on logged items, Dinner-Out/Gathering mode, Caffeine-to-Sleep insight, `"Usual Breakfast"` copy; `pnpm publish:subapp eatwell` (`1.0.0`); Playwright `eatwell.spec.ts` covering `EW-1..EW-10` + axe WCAG 2.1 AA in Light & Dark | `subapps/eatwell/`, `published/eatwell/`, `apps/shell/tests/e2e/eatwell.spec.ts` | `EW-1..EW-10`, full CI green |

---

## 2. Governance & Cross-Model Roles (Core v4.1)

- **Gemini (`gemini-antigravity`):** `janus` (`D01`), `qz` (`SA-2026-019`), `mara` (`T-113..T-116`), `priya` (`D18`), `russ` (`D09`), `jane` (independent audit & code review).
- **Claude Code (`claude-code`):** `anansi` (`p3-3/D03_Design_Brief.md`), `jules` (S1–S3 build & tests).
