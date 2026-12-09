# Sprint P3-1 Privacy, Safety & Compliance Review: Supra Home Director (D18)

- **Doc ID:** D18 (Privacy & Compliance) · **Producer:** Priya (`gemini-antigravity`) · **Date:** 2026-12-08 (EST)
- **Scope:** [`SA-2026-018`](../../../features/SA-2026-018_Home_Director.md) (`subapps/tasks`, `tasks_*` collections, optional `files.upload` manuals/nameplate photos, consumables retail links, weather-triggered maintenance proposals).

---

## 1. Data Inventory Addition (Promote to `THREAT_MODEL.md §D` at P3-1 Kickoff)

| Collection / Store | Data Held | Owner / Access | Retention | Leaves Mini PC? |
| :--- | :--- | :--- | :--- | :--- |
| `tasks_assets` | Home equipment make, model, serial #, install/warranty dates, consumables, preferred contractor link, status | Owner-only (`/api/sa/ops`, SQLCipher mirror) | Until owner deletes (14-day soft-delete restore) | **No** (100% self-hosted) |
| `tasks_pm_rules` | Preventive maintenance cadence, criticality tier, `needs_dry` flag, default owner | Owner-only | Until deleted | **No** |
| `tasks_items` | Household tasks, kids' chores, PM work orders, specific/repetitive issues, outsource schedule links | Owner-only | Until deleted | **No** |
| `tasks_service_logs` | Lightweight service/fix dates, short notes, DIY vs contractor, `specific` vs `repetitive` tag (no cost/receipt data) | Owner-only | Retained for equipment reliability history | **No** |
| `tasks_weather_state` | Per-season winterization flag & dismissed NWS `cap_id` list | Owner-only | Rolling 12 months | **No** |

---

## 2. Safety & Liability Guardrails (Required in `D03` & UI)

1. **Non-Professional Maintenance Disclaimer:** Home Director PM starter templates and weather/breakdown reminders are **general household reminders**, not licensed HVAC, electrical, plumbing, gas, or structural engineering advice. On **Protect the House** / gas / electrical / urgent `out_of_service` breakdowns, display a concise calm reminder: *"Follow manufacturer safety instructions; contact a licensed technician for gas, electrical, or structural issues."*
2. **Kids' Chores Privacy (`HD-Q2`):** In R1, kids' chores use family display labels stored solely in the owner's private PocketBase instance with zero third-party telemetry, zero external sharing, and zero child-account authentication surface (COPPA-safe by design).
3. **Consumables Retail Search Links (`T-111`):** Outbound search links via `launcher.open` transmit only the generic consumable part name (e.g. `20x25x1 MERV-11 filter`) — never serial numbers, street addresses, or household data.
4. **Licences:** Zero third-party SaaS CMMS APIs; pure TypeScript domain logic (zero new non-OSI dependencies).

**Verdict:** **APPROVED** for Sprint P3-1 Pre-Sprint gate (`Priya`, `gemini-antigravity`, 2026-12-08).
