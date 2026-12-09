# Sprint P3-1 & P3-2 Plan: Supra Home Director (Flexible Tasks & Residential CMMS — Zero APK)

- **Doc ID:** D01 (Sprint Plan) · **Producer:** Janus / Qz (`gemini-antigravity`) · **Date:** 2026-12-08 (EST)
- **Status:** Approved scope (Nick, 2026-12-08; [`SA-2026-018`](../../features/SA-2026-018_Home_Director.md) `HD-Q1..HD-Q6` locked)
- **Ship path:** **Zero APK** — PocketBase migration `1766900000_home_director.js` (`deploy-server.ps1`) + `subapps/tasks` (`published/tasks/tasks-0.1.0.*`, `sync-subapps.ps1`). Zero new Android permissions.
- **Execution Gate:** Kickoff immediately following Phase 2 Close-Out Gate (`P2-5..P2-7` shipped, single final combined P2 APK verified, Advisory Board & Coach Bill close-out complete).

---

## 1. Sprint P3-1 — Core Flexible Tasks, Home Assets, Breakdown Tracking & Outsource 2-Step

| Slice | Scope | Primary Files | Done When |
| :--- | :--- | :--- | :--- |
| **Pre-Sprint** | `SA-2026-018_Home_Director.md` (`Qz`), `Sprint_P3-1_Plan.md` (`Janus`), `p3-1/D04_Threat_Model_Delta.md` (`Mara`, `T-109..T-112`), `p3-1/D09_Test_Plan.md` (`Russ`, `HD-1..HD-10`), `p3-1/D18_Privacy_Compliance.md` (`Priya`); plus `p3-1/D03_Design_Brief.md` (`Anansi`) | `docs/` | Governance docs validated & audited |
| **S1 — Schema & Pure Engines** | Migration `1766900000_home_director.js` (`tasks_assets`, `tasks_pm_rules`, `tasks_items`, `tasks_service_logs`, `tasks_weather_state`); `subapps/tasks` scaffold (`app.json`); pure soft-deadline/day-flipping/rollover/`every!` recurrence engine; `PM → Issue` (`Specific` vs `Repetitive`) impact & pre-use warning planner; 2-step Outsource state machine | `server/pb_migrations/`, `subapps/tasks/src/model.ts`, `engine.ts` | `HD-1..HD-2`, `HD-6`, `HD-8` unit & PocketBase integration green |
| **S2 — Home Assets, PM Starter Kit & Issue Tracking UI** | Home Assets registry (Make/Model/Serial/Consumables/Warranty/optional Manuals via `files.upload`), New England Starter Kit opt-in, 1-tap `+ Flag issue` on completion toast/sheet + standalone `+ Flag Issue`, `Specific` vs `Repetitive` indicator & repeat-count badge, Asset health badges (`Running` / `Issue open` / `Out of service`), lightweight dated Service Log (no root-cause forms or receipt tracking) | `subapps/tasks/src/main.ts`, `assets.ts` | `HD-4..HD-6` unit & E2E pass |
| **S3 — Today Integration, Outsource Contacts & Publish `0.1.0`** | Calendar-aware capacity bar (`core_agenda`), Phone-Ready Outsource Brief (Contacts Call/Text/Email + Asset specs), `Mark Scheduled` → `core_agenda` event creation, Today glance (`core_glances`), publish `published/tasks/tasks-0.1.0.*`, Playwright E2E + axe Light & Dark | `subapps/tasks/`, `published/tasks/`, `apps/shell/tests/e2e/tasks.spec.ts` | `HD-1..HD-8`, `HD-10` full CI green |

---

## 2. Sprint P3-2 — Weather-Driven Intelligence, Kids' Chores & Asset Health Horizon

| Slice | Scope | Primary Files | Done When |
| :--- | :--- | :--- | :--- |
| **S1 — Deterministic Weather-Task Engine** | Pure rules over `core_forecast` & `weather_alerts`: Dry-Window Flip (`needs_dry` tasks), First-Freeze / Deep-Freeze Guard (`Already winterized` seasonal suppression), Pre-Storm Prep (deduped by `cap_id`), Post-Storm / Heavy-Rain Check, per-rule Eye-Icon visibility toggles | `subapps/tasks/src/weather-rules.ts` | `HD-9`, `T-112` unit & E2E green |
| **S2 — Kids' Chores & Asset Horizon Dashboard** | Dedicated calm **Kids' Chores** checklist view (48 px targets, weekly streak, zero red guilt), warranty/expected-lifespan horizon & repetitive-issue rollup (*"What's aging out or having recurring issues?"*), publish `tasks` `0.2.0` | `subapps/tasks/`, `published/tasks/` | `HD-7`, `HD-9`, `HD-10` full CI green |

---

## 3. Governance & Cross-Model Roles (Core v4.1)

- **Gemini (`gemini-antigravity`):** `janus` (`D01`), `qz` (`SA-2026-018`), `mara` (`T-109..T-112`), `priya` (`D18`), `russ` (`D09`), `jane` (independent audit & code review).
- **Claude Code (`claude-code`):** `anansi` (`p3-1/D03_Design_Brief.md`), `jules` (build & tests).
