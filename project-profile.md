# Project Profile: Super app

**Profile version:** 0.1.0   ·   **Core version:** v4 (reimagined-bassoon @ `a1e54e3`, [ADR-001](docs/adr/ADR-001_Adopt_Core_v4.md))   ·   **Owner:** Qz (content), Nick (approval)

Everything product-specific lives here; Core personas read these values. A Profile may add or tighten Core rules but never relax one without an ADR approved by Nick. Product source: *Super app — Android phone shell product spec* (Nov 21, 2026), committed verbatim as [`docs/spec.md`](docs/spec.md).

## 1. Product

| Field | Value |
| :--- | :--- |
| **Name** | **~Supra~** (launcher title, Android app label, page title; renamed from "Super app" by Nick 2026-11-28). The Android package id `dev.superapp.shell` and code names (`superapp`, `@superapp/*`) are unchanged so updates install over the existing app and keep its data. |
| **Product** | A personal Android "super app": one sideloaded shell APK that hosts, launches and connects small web subapps, backed by a self-hosted PocketBase server on a Windows 11 mini PC that is the single source of truth. Single owner. |
| **Brand promise** | **One door, no surprises.** Every app behind one login; nothing lost, nothing hidden: sync state and errors are always visible. |
| **Magic moment** | From tapping the shell icon to using any subapp, signed in, in under 2 seconds, with no extra login. |
| **Primary input model** | **Touch** (phone). Every focusable element is a real button/link with a visible focus state so the same UI works with D-pad (Google TV) later. No hover-only UI. |
| **Feature ID prefix** | `SA-YYYY-NNN` (0xx platform/foundations, 1xx shell, 2xx data & sync, 3xx device & permissions, 4xx bus & devices, 5xx integrations, 9xx ADRs/papers) |
| **KPIs** | (1) Subapp handshake < 500 ms on the phone (M2). (2) Zero lost or duplicated writes in the airplane-mode test (M3). (3) 100 % of rejected bridge calls logged with app id, method, code, timestamp. (4) No integration secret ever present on the phone (M6). |

## 2. Platform & Architecture Constraints

| ID | Constraint | Source |
| :--- | :--- | :--- |
| SA-C1 | Shell is **Capacitor (Android)**, TypeScript + Vite + **Svelte 5**; minSdk 26, targetSdk current; Kotlin for custom plugins. Shell logic stays in shared TypeScript; native code only in plugins. | Spec §Tech stack; [ADR-002](docs/adr/ADR-002_Shell_UI_Svelte.md) |
| SA-C2 | **Every native call goes through `apps/shell/src/native/CapabilityBroker.ts`; every server call through `apps/shell/src/server/`.** Enforced by ESLint `no-restricted-imports`. | Spec implementation note 2 |
| SA-C3 | **Subapps run in sandboxed iframes** (`sandbox="allow-scripts allow-forms"`, never `allow-same-origin`) built via `srcdoc` with a shell-injected nonce CSP containing `connect-src 'none'`. Subapps import only `@superapp/sdk`. | Spec §Security; [ADR-003](docs/adr/ADR-003_Subapp_Isolation_Srcdoc_CSP.md) |
| SA-C4 | **Bridge API** is versioned in `packages/contracts` (envelope v1, API 1.0). Contract first → SDK → shell handler. Minor = additive; major keeps the previous adapter for ≥ 1 release. | Spec §Bridge API |
| SA-C5 | **Server is truth.** PocketBase (pinned version, `tools/pocketbase-ci.sh`) holds canonical data; the phone holds a cache + outbox only. Synced collections are written only through `POST /api/sa/ops` (baseVersion + opId idempotency). | Spec §Data layer, §Sync |
| SA-C6 | Network: server reachable only via Tailscale/LAN; the phone uses **Tailscale Serve HTTPS**. The APK has cleartext disabled; LAN `http://` addresses are dev/browser only. | Spec §Security; [ADR-003](docs/adr/ADR-003_Subapp_Isolation_Srcdoc_CSP.md) §Consequences |
| SA-C7 | **Device-agnostic contracts:** no API assumes a phone; form factor and capabilities come from `sys.capabilities` and `core_devices`. `car` and `background` manifest blocks stay null/empty in v1. | Spec §Scope |
| SA-C8 | Android permissions: **declare only v1 permissions, each with its feature** (Step 0 checks every `<uses-permission>` against an allow-list). Health Connect's 13 `health.*` permissions are added with EatWell ([ADR-010](docs/adr/ADR-010_Health_Connect_Capability.md), accepted by Nick 2026-11-28) and must match `packages/contracts/src/health.ts`. | Spec §Permissions rules; ADR-010 |

## 3. UX Constraints

| ID | Constraint |
| :--- | :--- |
| SA-U1 | Design tokens live in `apps/shell/src/styles/tokens.css` (token set **v1.0.0**), light/dark/system. Breaking changes need Jane's sign-off. |
| SA-U2 | Feedback goes through the **Toast** component in an `aria-live` region; `alert/confirm/prompt` are lint errors. |
| SA-U3 | **Fail visibly:** sync status (`Synced`, `Pending (n)`, `Offline`, `Error`) is always in the launcher header; every subapp error is attributed to an app id in Diagnostics. |
| SA-U4 | Android Back always closes the topmost surface (running app → launcher). |
| SA-U5 | Motion ≤ 0.2 s (`--motion-duration`); `prefers-reduced-motion` honoured. |

## 4. Sources of Truth (CORE-06)

| Domain | Source of truth |
| :--- | :--- |
| Product requirements | [`docs/spec.md`](docs/spec.md) (Nov 21, 2026 spec, verbatim) and `docs/features/` |
| Bridge API contract | `packages/contracts/src/methods.ts`, `envelope.ts`, `manifest.ts`, `errors.ts` |
| Data model | `server/pb_migrations/` (schema v1 = `schema_info.version` 1) |
| Server write path | `server/pb_hooks/lib/ops.js` (+ `ops.pb.js` route) |
| Client sync | `apps/shell/src/sync/` (store, data service, worker, resolve, engine) |
| Architecture decisions | `docs/adr/` |

## 5. Data Inventory (HB-DATA-01; Priya)

| Data | Purpose | Where | Retention | Protection |
| :--- | :--- | :--- | :--- | :--- |
| Owner email, name, password hash | Sign-in | PocketBase `users` (mini PC) | Account lifetime | PocketBase bcrypt; server reachable only on tailnet/LAN; backups encrypted off-box (runbook) |
| Server auth token, device id | Silent sign-in, device identity | Phone: Android Keystore-backed secure storage | Until sign-out | Keystore; `allowBackup=false`; never logged (redacted) |
| Server URL, theme, safe-mode flag | Settings | Phone: Capacitor Preferences | Until changed | Non-sensitive |
| Device record (name, model-derived name, capabilities, lastSeen) | Device registry for cross-device bus | PocketBase `core_devices` | Until removed | Owner-only API rules |
| Shell logs, bridge inspector, rejected-call log | Diagnostics | Phone memory (ring buffers, 500–1000 entries) | Session | Secrets/URLs redacted (`logger.ts`); export to `diagnostics` below (SA-2026-005 S2) |
| **Notification inbox** (`core_notifications`; SA-2026-005 S2, M5-24..M5-27): per subapp `notify.post`, the app id, title (≤ 120), body (≤ 1000), deep link (≤ 512, limited to the posting app), read time, and the new fields `at` (delivery time after quiet hours; the inbox hides a row until then) and `channel` (one of `alerts`, `nudges`, `briefs`, `status`, ADR-015). The shell's own notifications and server pushes write no row (Q-4 (a)) | Inbox in Settings and the Today header (M5-25) | PocketBase (mini PC) + phone mirror (synced collection, written only via the ops route) | **30 days after posting, read or not** (Q-5 (a)): server cron `owner_retention` hard-deletes rows with `at` (or `created` without `at`) older than 30 days (`server/pb_hooks/lib/owner-core.js`); the phone hides older rows meanwhile and drops purged ones from the mirror | Owner-only rules (T-72; integration-tested); SQLCipher mirror (ADR-004); ADR-015 copy keeps health detail out of titles; logs carry app, channel and counts, never text (T-48). *Priya draft, base-agent review, 2026-12-03 (Nick-approved method)* |
| **Diagnostics export** (`diagnostics`; SA-2026-005 S2, M5-28..M5-31): one record per owner upload: `device`, a zip (`logs.jsonl`, `rejections.jsonl`, `inspector.jsonl`, `health.json`; ≤ 20 MB, protected file field) and a text `summary` (≤ 5000); the share sheet sends the text summary only, never the zip or a URL (Q-6 (a)) | Owner's own troubleshooting | Built in phone memory, uploaded to PocketBase (mini PC); not kept on the phone and not synced | **30 days after creation**: the same `owner_retention` cron hard-deletes the record and its file | **Redacted twice** (T-73 amended): field allow-list, then value patterns over every zip entry, the summary and the share text (URLs of any scheme, email, E.164 and national phone numbers by heuristic (open item R-1), bearer tokens and JWTs); health values never logged; owner-only rules, no update rule (T-72; integration-tested). *Priya draft, base-agent review, 2026-12-03 (Nick-approved method)* |
| People, files, tags, settings, notifications, messages, app collections (synced) | Shared core and app data | PocketBase (canonical) + phone mirror and outbox (M3) | Soft delete → hard delete after 14 days, restorable until then ([ADR-005](docs/adr/ADR-005_Restore_Op_And_14_Day_Purge.md)); outbox rows removed when confirmed | Owner-only reads; writes only via ops route; phone copy in **SQLCipher-encrypted SQLite** with a Keystore-held key (ADR-004) |
| Integration tokens (Home Assistant, Jellyfin, Anthropic) | Server-side proxies | PocketBase `core_integrations.secret` (hidden field, null API rules) | Until rotated | **Never sent to the phone** (integration test asserts it) |
| Contacts, location (M4) | Subapp features with consent | Phone + mini PC only | Per feature | Consent per app; logged access |
| Agenda items and daily glances (`core_agenda`, `core_glances`) | Today home: events, tasks, reminders, focus blocks, dates, per-app daily summaries (ADR-011); each item's self-tagged `category` (you, partner, kid 1, kid 2, family, FYI) and `commitment` (hard, FYI) (ADR-013 #1). Reach-outs for contacts with no logged touch carry the day they entered the queue (ADR-012 #8) | PocketBase + phone mirror | Synced-collection retention (soft delete, 14-day purge) | Owner-only; per-app ownership enforced by the shell; projections written by server hooks |
| **EatWell gut check-ins** (`eatwell_symptoms`): overall and per-symptom scores, Bristol stool type, free-text notes; the avoid list (trigger ids) on `eatwell_settings` | Owner's own symptom tracking and possible-trigger analysis (SA-2026-008 R2 slice 3) | PocketBase (mini PC) + phone mirror; analysis runs on the phone only | Account lifetime; soft delete → purge after 14 days (ADR-005) | Health data: owner-only rules, writes only via ops, SQLCipher mirror (ADR-004), never logged, never sent to Health Connect or third parties |
| Packaged-food lookups: barcodes and search terms sent to Open Food Facts; normalised product data cached (`food_cache`) | EatWell packaged foods (ADR-017) | Sent from the mini PC to `world.openfoodfacts.org` (no account, app User-Agent); cache on PocketBase | Barcodes 30 days, misses 1 day, searches 7 days | Cache is server-only (null API rules); never logged; the owner's identity is never sent |
| Health Connect readings (steps, active/total calories, exercise, sleep, resting heart rate, weight, water, nutrition) | EatWell activity tiles, exercise-adjusted budget, trends (ADR-010) | **Phone only**, read live from Health Connect; never stored in the mirror or on the server | Not retained by Supra (Health Connect keeps its own) | Supra consent sheet per app + Health Connect per-type grants; values never logged (unit-tested); Settings → Permissions reset |
| Consent decisions (app id, scope, allow/deny) | Grant flow (spec §Permissions) | Phone: Capacitor Preferences (`grants.v1`), the authority; server `grants` collection, a one-way mirror per device (SA-2026-004 S1), never read back into enforcement (T-45) | Until reset; server rows removed when the phone forgets a decision | Owner-only rows; non-sensitive; "Allow once" never persisted or mirrored |
| Device location and the phone's address book (names, phones, emails) | `device.location`, `device.contacts.list` for subapps that declare them (SA-2026-004 S2) | **Read live on the phone**; the shell stores and logs none of it (logs hold counts and precision only) | Not retained by the shell; an app keeps only what it saves in its own collections | Supra consent per app plus the Android permission at use; location coarse (0.01°) unless the app asks for high accuracy; contacts read-only, search required above 500, ≤ 200 per call (T-46, T-47) |
| Notifications and push (ADR-015) | `notify.post` from subapps; server push (Weather warnings, briefs) | Phone: Android notifications (private on the lock screen); mini PC: ntfy cache of pushed messages; `core_devices.ntfy_topic` (hidden, per device) | ntfy cache 24 h; topics until the device record is deleted | Owner-only routes; tailnet-only ntfy; secret topic per device; logs carry app, channel and counts, never text (T-48) |
| Files apps upload, and content shared into Supra | `files.upload` / `files.get` / `files.getUrl`; Android "Share to Supra" (SA-2026-004 S4) | PocketBase `core_files` (protected file field, owner-only, `sourceApp`); shared content held in memory until delivered | Until deleted by the owning app (soft delete, 14-day purge); shares are not stored by the shell | Consent per app (`files.read`, `files.write`); an app sees only its own files; 25 MB per file; signed links ~2 min; logs carry counts and sizes only (T-49) |
| **EatWell diary** (`eatwell_*`): meals and nutrients, own foods, body weight, water, profile (sex, birth year, height, activity, goals), recipes, meal plan, grocery list, meal-reminder times; one-time import of the deprecated app's backup file (read on the phone, written as these records) | Owner's food diary and goals (SA-2026-008) | PocketBase (mini PC) + phone mirror | Account lifetime; soft delete → purge after 14 days (ADR-005) | Owner-only rules; writes only via ops; SQLCipher mirror (ADR-004); copies the owner chooses are written to Health Connect |
| Today snapshot and signed-in identity (R3 S2) | Written by the shell after Today loads / at sign-in | Keystore-backed secure storage on the phone: today's agenda titles, reach-outs and glances (≤ 60 KB, no calendar events); user id, name and email. Removed on sign-out or an expired session | Until the next day / sign-out |
| Phone calendar events (ADR-013 #2) | Settings → Calendars; Android `CalendarProvider`, read-only | **Memory only** on the phone while Supra runs; never stored, synced or logged (counts only). Per-calendar category choices in a local preference | While the app runs |
| News digest sources and headlines (ADR-014) | Settings → Digest; the mini PC fetches public feeds | `digest_sources` (names, addresses, status) and today's `news` glances (source, headline, link). No article text, no tracking; logs hold counts only | Until removed / one day |
| **Weather** (`weather_*`, `core_forecast`; SA-2026-011 R1) | Forecast, alerts, the evening brief and Today's weather tile and 15-min slots | PocketBase (mini PC) + phone mirror: the current place rounded to 0.01° with its fix time, settings (time zone, brief time, quiet hours, notification toggles), one live NWS snapshot, NWS alerts, briefs, forecast slots for today and tomorrow. NWS receives only the rounded point and a generic User-Agent | Place and settings until changed; snapshot overwritten every 15 min; alerts 30 days after they end; briefs 90 days; slots until the day has passed | Owner-only rules; server-derived records written by hooks only; logs carry no coordinates (T-59) |
| **Supra Contacts** graph (`contacts_*`): names, emails, phones, job titles, departments, organizations, the owner's own sending-account addresses (`contacts_identities`, no tokens), contexts and memberships, and phone-contact details the owner chooses to add (source `phone`), birthdays/anniversaries, reach-out dates, interaction notes, relationships; third parties' personal data from the owner's Obsidian vault | Owner's personal CRM: outreach, important dates, network graph | Source: Obsidian vault on the phone (Google Drive backup). PocketBase `contacts_*` (mini PC) + phone mirror; importer's local SQLite file on the machine that runs it | Mirrors the vault: removed from the server when removed from the vault (soft delete → purge after 14 days) | Owner-only list/view rules; writes only via ops route; phone copy SQLCipher (ADR-004); never sent to third parties; shared graph exports use `--no-contact-info`; backups encrypted off-box (runbook). Approved by Nick 2026-11-27 (Supra Contacts O-4) |

## 6. Environments

| Environment | Purpose | Status |
| :--- | :--- | :--- |
| Developer workstation | `pnpm dev` (shell in browser), subapps standalone via SDK dev mock | Active |
| CI (GitHub Actions, ubuntu-24.04) | Required checks, debug APK artifact, PocketBase integration | Active (`.github/workflows/ci.yml`) |
| Mini PC (Windows 11) | PocketBase service (NSSM) behind Tailscale Serve HTTPS; Home Assistant OS VM, Jellyfin | **Active** since 2026-11-28 (PocketBase via `tools/install-windows.ps1`; HA and Jellyfin not yet). Step 0 reports it as MANUAL. |
| Phone (Android, sideloaded) | Production shell | **Active** since 2026-11-28 (debug APK via `adb`) |

## 7. Required Status Checks on `main` (Kumi Wai specifies → Nick applies in Settings → Branches)

- `CI / Step 0, docs, lint, typecheck, unit, SDK size, audit`
- `CI / E2E + accessibility (Playwright, axe-core)`
- `CI / PocketBase integration (migrations, version + idempotency hooks)`
- `CI / Android debug APK (Writer Deploys)`
- `CI / Dependency review` (PRs)
- `CodeQL / analyze`

## 8. Hardening Status (against Core `core/governance/hardening-baseline.md`)

Status as of Sprint 1. "Wired" = gate exists in CI; "Green in CI" = it has passed on the working branch (run links go in the PR Evidence Bundle).

| HB-ID | Status | Evidence / Note |
| :--- | :--- | :--- |
| HB-QUAL-01 Lint | Wired | `eslint.config.js` (flat, TS + Svelte) |
| HB-QUAL-02 Unit tests | Green in CI | Vitest: contracts, SDK, router, handshake, lifecycle, sandbox, sync, ops logic, packer |
| HB-QUAL-03 Hermetic E2E | Green in CI | `apps/shell/tests/e2e` (PocketBase mocked with `page.route`; ops answered by the real `ops.js`) |
| HB-QUAL-04 Step 0 | Wired | `tools/validate.mjs` |
| HB-QUAL-05 Type checking | Wired | `tsc` / `svelte-check --fail-on-warnings` |
| HB-QUAL-06 Platform guard tests | Recommended (Core ADR-002; required at `6.5`), not yet assessed | Step 0 already checks the Android manifest (permission allow-list, backups off, cleartext off) without an Android SDK; a full assessment is due before the next MRB |
| HB-A11Y-01 axe-core | Wired | E2E scans setup, launcher, diagnostics, settings |
| HB-A11Y-02 Input traversal | Open | Touch-first; D-pad traversal test arrives with the TV shell |
| HB-SEC-01 SAST | Wired | `codeql.yml` (Nick's CodeQL Advanced setup, pinned): actions, java-kotlin, javascript-typescript with `security-extended`; results in Security → Code scanning |
| HB-SEC-02 Secret scanning | **Manual (Nick)** | Repo setting |
| HB-SEC-03 Threat model | Done for M1–M3 | `THREAT_MODEL.md` |
| HB-SEC-04 No HTML sinks | Wired | ESLint `no-restricted-syntax`, `svelte/no-at-html-tags` |
| HB-SEC-05 SECURITY.md | Done | `SECURITY.md` |
| HB-SUP-01 Pinned actions | Done | Step 0 checks every `uses:` is a 40-char SHA |
| HB-SUP-02 Lockfile | Done | `pnpm install --frozen-lockfile` |
| HB-SUP-03 Audit | Wired | `pnpm audit --prod --audit-level high` |
| HB-SUP-04 Dependency review | Wired | PR job |
| HB-SUP-05 Dependabot | Done | npm, actions, gradle |
| HB-SUP-06/07 SBOM, provenance | Wired | `release.yml` |
| HB-ELEC-* | N/A | Platform is Capacitor, not Electron. The WebView analogues are SA-C3, SA-C6, Step 0 manifest checks and the shell CSP (THREAT_MODEL T-07). |
| HB-DATA-01 Inventory | Done | §5 |
| HB-DATA-02 Encryption at rest | Done (verified on device 2026-11-28, D10 R-6) | Tokens in Keystore; mirror/outbox SQLCipher (ADR-004). Backups encrypted off-box (runbook). |
| HB-DATA-03 No secrets in logs | Wired | `logger.ts` redaction + unit test |
| HB-REL-01 Tag-only builds | Wired | `release.yml` |
| HB-REL-02 Signing | Wired, keystore pending | Secrets in `release` environment (manual) |
| HB-REL-03 Tested rollback | Open | Shell: reinstall previous APK (runbook). Subapp rollback arrives with the App manager (M5). |
| HB-OPS-01 JSON logs | Done | Shell `logger.ts`, tools, deploy script |
| HB-OPS-02/03 SLOs, backup/restore | Open | Runbook drafted (`docs/runbook.md`); restore test is a manual monthly task |
| HB-LEG-01 Licence policy | Wired | dependency-review denies GPL-3/AGPL |
| HB-LEG-02 Privacy notice | N/A | Single-owner, not distributed |
