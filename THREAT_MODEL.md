# Threat Model: Shell, bridge, server core and sync — SA-2026-001…003 (Doc ID D04)

Owner: Mara (Security Engineer). Data-inventory review: Priya. Template: Core `core/governance/comm-templates.md` §2. Covers milestones M1–M3 and the Contacts subapp delta (SA-2026-007, §C.2, Sprint R0); each later milestone appends its new surface before `3_BUILD` (HB-SEC-03).

## A. Scope

| Surface | Entry point | Introduced |
| :--- | :--- | :--- |
| Subapp ↔ shell handshake | `window.postMessage` `hello` → `welcome` + transferred `MessagePort` | M2 |
| Bridge API | Private `MessagePort` per app; envelope v1; methods in `packages/contracts/src/methods.ts` | M2 (`app.*`, `sys.*` implemented; others answer `NOT_IMPLEMENTED`) |
| Subapp bundles | Built-in bundles under `/builtin/<id>/<version>/` loaded via `srcdoc` | M2 (server bundles: M5) |
| Shell ↔ PocketBase | HTTPS to the configured server URL (auth, `core_devices`, `/api/health`) | M2 |
| Ops write path | `POST /api/sa/ops` (auth required) | M1 |
| PocketBase collections | API rules in `server/pb_migrations/1763740800_core_collections.js` | M1 |
| Device secrets | Keystore-backed secure storage (token, device id) | M2 |
| Local mirror + outbox | Encrypted SQLite (Android), IndexedDB (web); `data.*` bridge methods; catch-up and realtime from PocketBase | M3 |
| Android | Permissions `INTERNET`, `ACCESS_NETWORK_STATE`; no exported components except the launcher activity | M2 |

## B. Data Flow & Trust Boundaries

```text
[Subapp iframe: UNTRUSTED, opaque origin, CSP connect-src 'none']
   │  hello (window.postMessage, authenticated by event.source identity)
   │  requests over private MessagePort (token + schema + scope checks)
   ▼
[Shell WebView: TRUSTED]──CapabilityBroker──▶[Android plugins / Keystore]
   │  HTTPS (Tailscale Serve), bearer token
   ▼
[PocketBase on mini PC: TRUSTED, tailnet/LAN only]──hooks──▶[core_integrations secrets → HA / Jellyfin / Anthropic (M6)]
```

Boundaries crossed: B1 iframe → shell (every message validated on the shell side, CORE-12); B2 shell → server (server re-checks auth and API rules, CORE-13: PocketBase rules are the second line of defence); B3 shell → Android (only via the broker).

## C. Threats (STRIDE)

| ID | Category | Threat | L | I | Severity | Control | Verifying test |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-01 | Spoofing | Another frame (or a navigated subapp) sends `hello` claiming to be app X and receives X's port and scopes | M | H | **High** | Accept `hello` only from the exact `contentWindow` the shell created and is still awaiting; app id must match that frame; SDK range check; reject + log otherwise | unit `handshake.test.ts` "rejects and logs a hello forged from another frame"; e2e "a forged hello from another frame is rejected and logged" |
| T-02 | Spoofing | Subapp replays or forges requests after its session was revoked | M | M | Medium | 256-bit per-session token compared in constant time; `detach()` closes the port and drops queued messages | unit `router.test.ts` "detach closes the port and stops answering" |
| T-03 | Elevation | Subapp calls a method or collection it did not declare (e.g. contacts, another app's collection, `core_*` without scope) | H | H | **High** | Scope resolved per call from contracts; must be declared in manifest **and** consented for consent scopes; `data.own` limited to manifest `collections` | unit `router.test.ts` SCOPE_DENIED cases; e2e "undeclared scopes are denied and logged" |
| T-04 | Tampering | Malformed params crash handlers or smuggle fields | H | M | Medium | Ajv JSON Schema per method (`additionalProperties: false`) before any handler runs | unit `contracts.test.ts` "rejects unknown params"; `router.test.ts` INVALID_PARAMS |
| T-05 | Info disclosure | Subapp exfiltrates data over the network, reads shell DOM, storage or cookies | M | H | **High** | `sandbox="allow-scripts allow-forms"` (opaque origin); shell-injected CSP first in `<head>`: `default-src 'none'`, `connect-src 'none'`, `form-action 'none'`, `frame-src 'none'`, `base-uri 'none'`; nonce on scripts; Permissions Policy denies camera/mic/geolocation | e2e "the subapp cannot reach the network, the shell DOM, storage or cookies"; unit `sandbox.test.ts` |
| T-06 | DoS | Subapp floods the bridge | M | L | Low | Token bucket 50 req/s per app → `RATE_LIMITED` | unit `router.test.ts` "rate limits per app" |
| T-07 | Elevation | XSS in the shell WebView (would bypass every bridge check) | L | H | **High** | Shell CSP: `script-src 'self'`, no inline/eval; ESLint bans `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`{@html}`; subapp-provided strings rendered as text only | lint (CI); CodeQL `security-extended` |
| T-08 | Info disclosure | Tokens or URLs with credentials leak into logs or exported diagnostics | M | M | Medium | Logger redacts `token/secret/password/authorization/cookie/apikey` keys and reduces `*Url` fields to origin; session token never logged | unit `core.test.ts` "redacts secrets and URLs"; `router.test.ts` "never logs the session token" |
| T-09 | Spoofing / MITM | Phone talks to an attacker-controlled server or over cleartext | L | H | Medium | URL policy: HTTPS, or HTTP only to LAN/Tailscale; APK `cleartextTrafficPermitted=false`, system CAs only; server reachable only on tailnet/LAN | unit `core.test.ts` URL policy; e2e "refuses plain HTTP to a public host"; Step 0 manifest checks |
| T-10 | Tampering | Client writes synced records directly, skipping version checks, or sets `owner`/`version` | M | H | **High** | Synced collections: create/update/delete rules `null`; writes only via `/api/sa/ops`, which strips server-owned fields and checks `baseVersion` in a transaction | unit `ops.test.ts`; integration "synced collections cannot be written directly"; unit "clients cannot set server-owned fields" |
| T-11 | Repudiation / integrity | Retries duplicate writes; concurrent replays race | H | M | Medium | `opId` ledger (`processed_ops`, unique index) inside the same transaction; replay returns the original result | unit + integration "same opId twice → one record" |
| T-12 | Info disclosure | Integration secrets reach the phone | L | H | Medium | `core_integrations` has null API rules and a hidden `secret` field; only hooks read it | integration "integration secrets are never readable by clients" |
| T-13 | Info disclosure | Tokens copied off the device via Android backup / device transfer | L | H | Medium | Keystore-backed storage; `allowBackup=false`; data-extraction rules exclude all domains | Step 0 "Android backups disabled" |
| T-14 | DoS | A subapp hangs on start or leaks iframes | M | L | Low | 10 s start timeout → `crashed`; max 3 suspended iframes (LRU destroy); explicit destroy path (CORE-15) | unit `lifecycle.test.ts` (timeout, LRU, destroyAll); e2e "app.close destroys the iframe" |
| T-15 | Tampering / Elevation | Subapp writes to another app's or a core collection through `data.*` | M | H | **High** | Router resolves scope from the collection: own prefix → `data.own` **and** listed in manifest `collections`; `core_*` → `core.<x>.write`; anything else denied. Server re-checks ownership and synced-collection status | unit `router.test.ts` SCOPE_DENIED cases; integration "app collections are synced" |
| T-16 | Info disclosure | Phone lost or backed up: synced personal data read from disk | L | H | Medium | SQLCipher database, Keystore-held random passphrase, `allowBackup=false` (ADR-004) | Step 0 (backup off); manual check on device (D10) |
| T-17 | Integrity | Offline edits silently overwrite newer server data | M | H | **High** | `baseVersion` fixed at enqueue; server 409 → conflict row, server wins in mirror, owner decides; rebase uses a new opId | unit `sync.test.ts` conflict cases; e2e "a forced version conflict appears in Needs attention" |
| T-18 | Repudiation / integrity | Crash between server apply and local commit duplicates or loses writes | M | H | **High** | Outbox in the durable store, mirror + outbox in one commit, opId replay | unit "killing the shell mid-sync"; e2e "killing the app mid-sync loses nothing" |
| T-19 | DoS | A subapp floods writes and fills the outbox | L | M | Low | 50 req/s bridge limit per app; SDK backs off on `RATE_LIMITED` | unit `router.test.ts`, `sdk.test.ts` |

### C.2 Contacts subapp (SA-2026-007), Sprint R0 delta

New surface: `contacts_*` collections and the `core_people` mirror hook (built, PR #8); the vault importer (CLI, off-phone); channel launching from contact data (R2: `launcher.open` `ChannelTarget`, Kotlin launch plugin, `<queries>`); message templates and notes rendered in the subapp (R3/R5); bulk third-party personal data on the phone mirror.

| ID | Category | Threat | Likelihood | Impact | Severity | Control | Verifying test |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20 | Tampering / Elevation | **Channel-target injection**: a contact field (phone, email, UPN, LinkedIn URL) carries extra URL/intent syntax (`&text=`, `#Intent;…;component=`, `javascript:`) and the launcher opens something other than the intended app or prefills attacker text | M | H | **High** | Subapps pass a typed `ChannelTarget`, never a URL; per-channel JSON Schema (E.164 regex, RFC 5321-lite email, `https://www.linkedin.com/in/` prefix, UPN); the shell builds the intent from a fixed template table, encodes every value, allow-lists schemes and packages; no `component`/`selector` from data | R2: contract tests per channel; fuzz set (Mara) on the template builder; unit "rejects a phone with URL syntax" |
| T-21 | Info disclosure / Repudiation | **Cross-context send**: a message goes out from the wrong identity (e.g. Milford email to a USCD colleague, personal mobile to a work contact) | M | H | **High** | Resolver takes the identity from the membership's context; cross-context guard sheet requires explicit "Send from … anyway"; every override logged; "Sending from" banner when the mechanism cannot force the account (ADR-007) | R2: Russ K3 adversarial matrix (0 wrong-identity sends); unit resolver hard filters |
| T-22 | Tampering / DoS | **Import parsing**: hostile or malformed vault content (YAML bombs, huge files, odd encodings, path tricks in a Drive zip) crashes or misleads the importer | L | M | Medium | Importer runs off-phone on the owner's PC; YAML parsed with the `core` schema (no custom tags), errors reported per note, not thrown; vault walk skips dot-folders and Templates; no zip extraction in the importer (S5 zip path would add size/entry caps and no path use from the archive) | Supra---Contacts `tests/vault.test.ts` "bad YAML is reported, not thrown"; R1: size/entry caps if an on-phone importer is built |
| T-23 | Tampering | **Stale vault overwrites app data** after cutover (an old copy re-pushed deletes or reverts edits made in Supra) | M | H | **High** | `cutover` record in `contacts_imports`; importer refuses to push afterwards (no override); before cutover every removal is a soft delete restorable for 14 days (ADR-005, ADR-008) | Supra---Contacts `tests/supra.test.ts` "cutover … push is refused"; `tools/pb-integration.sh` (real PocketBase): refused push, server untouched |
| T-24 | Elevation (XSS) | **Stored XSS** through notes, imported note bodies, templates or merge fields rendered in the subapp | M | M | Medium | No HTML sinks (ESLint, HB-SEC-04); Markdown rendered with raw HTML disabled; merge fields inserted as text; subapp CSP `connect-src 'none'` limits impact; graph viewer already uses `textContent` only | Lint; R3 unit "template with <script> renders as text"; Supra---Contacts `tests/graph.test.ts` "no HTML sinks" |
| T-25 | Info disclosure | **Lost or shared phone** exposes the whole network (third-party names, numbers, notes) | L | H | Medium | SQLCipher mirror with Keystore key (ADR-004); biometric unlock recommended on for `contacts` (M4); no message bodies stored; graph exports to files use `--no-contact-info` when shared | Step 0 backups off; D10 manual SQLCipher check |
| T-26 | Tampering | **`core_people` divergence**: another subapp edits a contact's `core_people` twin and the mirror silently overwrites it, or the Contacts app trusts edited core data | L | M | Low | Single writer: only the server hook writes `core_people` for contact-owned ids; the Contacts subapp gets `core.people.read` only (ADR-006); edits happen in `contacts_*` | Integration "mirror each contact into core_people … through delete and restore"; R1: manifest scope review (Jane) |
| T-27 | Info disclosure | **Package visibility expansion**: `<queries>` entries for handler apps let the shell (and a compromised shell) enumerate more installed apps | L | L | Low | Only the packages accepted in ADR-007; Step 0 allow-list checks the manifest | Step 0 manifest check (R2) |

### C.3 Health Connect and EatWell (ADR-010, SA-2026-008)

New surface: `device.health.*` bridge methods, the in-repo Kotlin Health Connect plugin and its rationale activity, 13 `android.permission.health.*` permissions, the shell consent sheet, `eatwell_*` collections (diet and body weight: health-adjacent personal data).

| ID | Category | Threat | Likelihood | Impact | Severity | Control | Verifying test |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-28 | Info disclosure | A subapp reads health data the owner never approved for it | M | H | **High** | Scope must be declared **and** consented on Supra's sheet; Health Connect then grants per data type to the shell; `read` filters to granted metrics and reports `missing`; status needs the scope declared | unit `router.test.ts` consent cases; `device-handlers.test.ts` "reads only granted metrics", "status needs the scope declared" |
| T-29 | Info disclosure | Health readings leak into logs, Diagnostics or the server | M | H | **High** | Handlers log app id, method, metric names and counts only; readings are never written to the mirror or PocketBase | unit `device-handlers.test.ts` "never logs health values" |
| T-30 | Tampering | A subapp writes misleading or foreign health records, or deletes another app's | L | M | Medium | Write types limited to nutrition/weight/hydration with bounded values (Ajv); upsert/delete only by the app's own `clientRecordId`; separate `device.health.write` consent | unit `contracts.test.ts` "validates Health Connect params"; `device-handlers.test.ts` "writes only granted types" |
| T-31 | Elevation | The plugin is asked for a broader Health Connect permission than the contract allows | L | H | Medium | Plugin allow-list (`READ`/`WRITE` maps) rejects unknown names; manifest declares only contract permissions (Step 0 compares both) | Step 0 "Health Connect permissions match the contract"; code review of `HealthConnectPlugin.kt` |
| T-32 | Repudiation | Consent decided once is silently reused after the owner changed their mind | L | M | Low | Settings → Permissions lists and resets decisions; reset ends the app session; Health Connect revocations are re-read on every call (`status` before `read`/`write`) | unit `permissions.test.ts`; manual on phone |
| T-28 | Info disclosure | **Identifiers in logs**: launch instrumentation leaks numbers, addresses or message bodies into diagnostics | M | M | Medium | `contacts.launch` events carry channel, handler, network/context ids, ranks and timings only; logger redaction (HB-DATA-03) extended with E.164/email patterns | R2: unit "launch log carries no address or number" |


### C.3 Subapp updates by pull (ADR-009)

| ID | STRIDE | Threat | L | I | Risk | Mitigation | Verified by |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-29 | Tampering | **Modified bundle in transit or on the server** (inbox file swapped, record edited) runs on the phone | L | H | Medium | Phone verifies the zip's SHA-256 against the record and the zip's own `app.json` (hash-covered) for id/version and manifest validity before storing; clients cannot write `subapps`; protected file field; Step 0 checks `published/` integrity | unit `updates.test.ts` "rejects a zip whose hash does not match…"; e2e "hash does not match is rejected"; integration "published subapps" |
| T-30 | Elevation | **Malicious or careless update** (a merged PR) ships hostile code or adds scopes | L | H | Medium | Release = Nick merging to `main` (branch protection, PR diff shows `app.json` scopes); bundle runs in the same sandbox/CSP as builtins (`connect-src 'none'`, no same-origin); consent sheets for new scopes arrive with M4 | Review; e2e isolation tests apply to all bundles |
| T-31 | DoS | **Broken update** bricks an app, or a downgrade/replay reinstalls an old vulnerable version | M | M | Medium | Rollback after two crashes within 60 s; rolled-back versions blocked; only versions newer than installed and builtin are taken; published versions immutable and must increase; 10 MB cap | unit rollback cases; e2e "crashes twice within 60 s is rolled back" |
| T-32 | Tampering | **Mini PC pulls a rewritten `main`** | L | M | Low | `sync-subapps.ps1` fast-forward only, refuses a diverged branch; copies bundles only (no hooks/migrations) | Script review; Windows CI job runs the copy path |
| T-40 | Tampering | One app rewrites or deletes another app's agenda items or glances through `core.agenda.write` | M | M | Medium | Shell enforces per-record ownership (`source_app` / `app_id` must equal the caller; existing record checked on update/delete) | unit `handlers.test.ts` (ADR-011) |
| T-41 | Spoofing | An app fakes items "from Contacts" to mislead the owner | L | M | Low | Same ownership rule: `source_app` is forced to the caller's id; projected items are written only by server hooks | unit `handlers.test.ts` |
| T-42 | Info disclosure | Health readings on Today leak into storage, logs or sync | L | H | Medium | Opt-in, off by default; aggregate read on demand; never written to mirror/server/logs (only a count is logged) | unit `service.test.ts` "never stores it" |
| T-43 | Tampering | Malformed or hostile agenda text breaks the shell UI | M | M | Medium | Server field patterns/limits; Svelte text interpolation only (no `{@html}`, lint-enforced); deep links parsed to an installed app id only | lint; unit `agenda.test.ts` appOfLink |

### C.3b Contacts launch (0.4.0): calls, texts, WhatsApp, LinkedIn, email from a chosen account

No new bridge surface: Contacts uses `launcher.open` (`apps.launch`, consent on first use). T-44 holds: only `tel:`, `sms:`, `mailto:` and `https:` targets; values from vault notes are URL-encoded, so a note cannot add parameters or change the target (unit `external.test.ts` "Contacts launch links…", including a hostile address). T-21 (wrong identity): the From account is shown on the Email button itself ("Email from Milford") and remembered per person; Gmail opens account-addressed, Outlook uses its web compose (it cannot force the account in the app, ADR-007 row 6). `contacts_identities` holds addresses only, never tokens. Launch logs record channel and opener, never numbers or addresses.

### C.4 Android Back for apps with their own screens (bridge API 1.2)

| ID | STRIDE | Threat | L | I | Risk | Mitigation | Verified by |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-33 | DoS (UX) | **Back trap**: a subapp calls `app.handleBack(true)` and never gives it back, so Android Back no longer leaves it | L | L | Low | Only the app in front receives `app.back`, only while active; the request is cleared when the app stops; the shell header's *Back to launcher* button and the Android home gesture always leave the app; consent sheets and shell overlays still take Back first | unit `host/back.test.ts`; e2e Contacts back-one-card |

### C.5 Permissions and device (SA-2026-004, M4)

| ID | STRIDE | Threat | L | I | Risk | Mitigation | Verified by |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-44 | Elevation | A subapp uses `launcher.open` to open arbitrary intents, URLs or apps (phishing pages, `intent:` URIs, payment apps) | M | M | Medium | Needs `apps.launch` in the manifest and a consent grant. Targets are limited to an allowlist of package ids (in `<queries>`) and the `https:`, `tel:`, `sms:`, `mailto:` and `geo:` schemes. `intent:`, `javascript:`, `file:` and `content:` are refused with `INVALID_PARAMS`. The URL is never logged, only its kind. No app-specific mail schemes: Contacts email uses `mailto:` and Android's chooser (ADR-007 §2.1) | unit `launcher.test.ts` |
| T-45 | Tampering | A forged or edited server `grants` row widens what an app may do on the phone | L | H | Medium | The phone is the authority: the server copy is a mirror for visibility and backup and is **never read back into enforcement**. Grants are owner-only rows tied to this device | unit `grants-mirror.test.ts` "server rows never grant" |
| T-46 | Info disclosure | Precise location leaks to an app or off the device (S2) | M | H | High | Per-app consent and the Android permission, asked in context. Coarse accuracy unless the app asks for high accuracy and the owner allowed it. The shell never stores or logs coordinates. Weather rounds to 0.01° before any network call | unit `sensors.test.ts` "coarse by default", `device-handlers.test.ts` "never logs coordinates"; e2e "location asks first and is coarse by default" |
| T-47 | Info disclosure | An app copies the whole address book (S2) | M | H | High | Read-only, consent per app, `query` required beyond 500 results, at most 200 results per call, every call logged with a count (no content) | unit `sensors.test.ts` "refuses to list a large address book…", `device-handlers.test.ts` "logs counts only" |
| T-48 | Spoofing / Info disclosure | A notification impersonates another app or the shell, or shows private details on the lock screen (S3) | M | M | Medium | Title is prefixed with the app name by the shell. Private visibility with a redacted public version. Channels are owned by the shell. Budget and quiet hours (ADR-015). Deep links are routed only to installed apps. **Residual (accepted by Nick, D10 2026-11-29):** without a public version, the lock screen shows full text when the phone allows sensitive content; the phone setting governs | unit `notify/policy.test.ts`, `notify/handlers.test.ts` (prefix, own-app deep links, budget, quiet hours, no text in logs), server `notify-core.test.ts`; e2e "a notification asks first, carries the app name…" |
| T-49 | Tampering | Shared-in content (S4) carries hostile text or files to an app | M | M | Medium | Shared text is passed as data only (no HTML). Files go through the picker or share sheet with size and mime limits, are stored in `core_files` (owner-only, 25 MB) and served with short-lived file tokens | unit `files/rules.test.ts` (types, names, sizes, empty shares), `files/handlers.test.ts` (own files only, caps, https-only share); integration "files.upload route" (owner-only, protected file); e2e "files: pick through the phone picker…" |

### C.6 Refresh R2 one-tap resolution (ADR-012 #3, #4)

| ID | STRIDE | Threat | L | I | Risk | Mitigation | Verified by |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-50 | Tampering / Elevation | The shell's log-touch route (`POST /api/sa/contacts/touch`) is used to write into Contacts beyond one interaction, for another owner, or in bulk | L | M | Low | Owner auth; the person must belong to the caller and not be deleted (404 otherwise); kind from a fixed list; note ≤ 2000; one interaction plus `last_touch`/passed `next_touch` only; id derived from owner + opId (retries are duplicates); 60 per owner per hour; logs carry the kind only | unit `touch-core.test.ts`; integration "log touch route" (projection clears, idempotent, anonymous / bad kind / unknown person refused) |
| T-51 | Information disclosure | Message hand-off leaks a contact's number or address into logs, or opens an arbitrary intent | L | M | Low | Hand-off links are built by the shell from `core_people` and must pass the `launcher.open` scheme allowlist (`sms:`, `tel:`, `mailto:`, `https:`); the log records the scheme only. Supra reads no messages | unit `today/people.test.ts` (every link passes the allowlist); e2e "message hand-off on the preferred channel…" |

### C.7 News digest (Refresh R2 S3, ADR-014)

| ID | STRIDE | Threat | L | I | Risk | Mitigation | Verified by |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-55 | SSRF / Tampering | A source address typed in Settings steers the mini PC at itself, the tailnet or the home network, or a hostile feed floods or breaks it | L | M | Low | The server fetches only public `https:` hosts on port 443: no IP literals, `localhost`, single-label names, `.local`, `.internal`, `.lan`, `.home`, `.arpa` or `.ts.net`. 10 s timeout, 1 MB cap per response, 100 items per feed; discovered feeds pass the same check. Feed text is parsed as data (tags stripped, entities decoded), never rendered as HTML. Manual refresh is limited to once a minute per owner. Logs carry counts only | unit `digest-core.test.ts` (blocked hosts, parsing, unsafe links dropped); integration "news digest" (failing source recorded, owner-only sources, rate limit) |
| T-56 | Info disclosure / Spoofing | A headline link opens something other than a web page | L | L | Low | Only `https:` links are kept (`core_glances.link` pattern), and Today opens them through the `launcher.open` allowlist (T-44) | unit `digest-core.test.ts` ("javascript:" link dropped); e2e "open a headline from Today" |

### C.8 Phone calendars (Refresh R3 S1, ADR-013 #2)

| ID | STRIDE | Threat | L | I | Risk | Mitigation | Verified by |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-54 | Info disclosure | Calendar events (who, where, when) leak to the server, logs, the encrypted mirror, subapps or other apps | L | H | Medium | `READ_CALENDAR` is asked only when the owner turns it on in Settings. The in-repo `DeviceCalendarPlugin.kt` is read-only, with a range of at most 62 days and 1500 events, and only the calendars the owner shows. Events live in memory as Today items (`source_app: calendar`): never written to the mirror, never synced, not exposed to subapps (no bridge method). Logs carry counts only. A tap opens the event in the phone's calendar app by id.. **R3 S1.1 (2026-12-01):** event colours and per-event categories are local preferences (event ids and colour numbers only). Attendees (name, email, response) are read only when the owner opens an event sheet, matched to `core_people` by email in memory, and never stored or logged. Only an explicit tap sends anything on: *Log meeting* writes a Contacts interaction through the touch route (T-50) with the event title as its note, and *Add to Contacts* opens a prefilled Contacts form that saves nothing until the owner taps Save | unit `calendar/device.test.ts`, `calendar/service.test.ts` ("logs counts only"); e2e Settings → Calendars; manual on the Pixel (D10) |

### C.9 Fast start (Refresh R3 S2, I-9)

| ID | STRIDE | Threat | L | I | Risk | Mitigation | Verified by |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-57 | Info disclosure | The Today snapshot (today's agenda titles, reach-outs, glances) is read outside the encrypted database, or outlives sign-out | L | M | Low | Kept in Keystore-backed secure storage (the same store as the server token), never in plain preferences or files. Capped at 60 KB. It never includes phone calendar events (T-54). It is shown only on the day it was saved, and removed on sign-out or when the server rejects the session | unit `today/snapshot.test.ts` (day check, calendar exclusion, cap), `today/service.test.ts` |
| T-58 | Spoofing / Elevation | Starting from the stored identity lets a revoked session keep using the app | L | M | Low | Local data was already readable offline (M3). The server is still asked to confirm the session right after start (`refreshAuth`); a 401/403/404 signs out locally, clears the token, identity and snapshot, and asks to sign in. Every server request still carries the token, which the server checks | unit `server/ServerClient.test.ts` ("a rejected session in the background signs out…") |
| T-59 | Info disclosure | The owner's position leaks through Weather: precise coordinates stored or sent to NWS, logged, or tied to an identity | L | M | Low | The subapp asks `device.location` with consent and stores only 0.01° (~1 km) in `weather_places`; the server re-rounds before any request and sends only that point plus the generic `Supra-weather/1.0 (self-hosted)` User-Agent, no owner identity (PRD §3.1, WX-7). A fix older than 24 h falls back to Milford, MA. Logs carry counts and the fallback flag, never coordinates or place names. Device-calendar events are matched to `core_forecast` slots on the phone only (planned; T-54 holds) | unit `weather-core.test.ts` (resolvePlace rounding and fallback), `subapps/weather/src/model.test.ts` (placeWrite); e2e "reports the phone position rounded to 0.01°" |
| T-60 | Tampering / DoS | NWS responses are malformed or hostile, or a burst of place writes floods NWS from the mini PC | L | L | Low | Fixed host (`api.weather.gov`) and paths built from numbers only; JSON parsed as data, text fields capped before storage and shown with `textContent`. Server-derived `weather_*` and `core_forecast` records are written only by hooks (null API rules, no manifest declares `core_forecast`). Place-triggered refresh at most once a minute per owner; scheduled polls every 15 min (alerts every 5) with conditional requests. Alert pushes go through the ntfy library (T-48); only Weather's warnings and watches skip the nudge budget, checked by app id | unit `weather-core.test.ts`, `notify-core.test.ts` ("lets Weather warnings and watches skip the nudge budget, and nothing else"); integration "weather collections" (direct writes refused) |

## D. Data Inventory Delta (Priya)

See [`project-profile.md` §5](project-profile.md). New in Refresh R3 S2: the Today snapshot and the signed-in identity (id, name, email), both in Keystore-backed secure storage and removed on sign-out. New in Refresh R3 S1: phone calendar events, read on the phone and held in memory only (not stored, not synced). New in Refresh R2 S3: `digest_sources` (the owner's news source names and addresses, status and last error; no article text) and `news` glances (today's two headlines, source names and links). New in Refresh R2: `core_people.preferredChannel` (copied from Contacts; free text ≤ 50) and interactions written by Today (`source: supra-today`). New with SA-2026-007 (R0): third-party contact data in `contacts_*` and `core_people` (owner-only; soft deletes purged after 14 days, ADR-005), the importer's local SQLite file on the machine that runs the migration (git-ignored; delete after cutover), and identities (the owner's own addresses and numbers, R1). No message content is stored; interactions hold date, channel, outcome and a short note. New in M3: encrypted local mirror and outbox of synced records (Android), IndexedDB copy in browser builds. New in M1–M2: server token and device id (Keystore), `core_devices` row, in-memory diagnostics buffers, `processed_ops` ledger (30-day retention, no payload beyond the op result).

## E. Residual Risk & Sign-off

| Risk | Owner | Accepted until |
| :-- | :-- | :-- |
| `welcome` is posted with target origin `*` because the sandboxed frame has an opaque origin. A subapp that navigates itself between sending `hello` and the shell's synchronous reply could in theory receive its own port in a different document. Same app, same scopes; no cross-app escalation. | Mara | M5 review (revisit with server-installed bundles) |
| Subapp CSP keeps `style-src 'unsafe-inline'` (frameworks set inline styles). Impact is confined to the subapp's own sandbox. | Mara | Accepted |
| Shell `connect-src` allows `https:` and `http:` because the server address is user-configured; restriction is enforced in code by the URL policy, not by CSP. | Mara | Re-evaluate in M6 (consider pinning to the configured origin at runtime via a native allow-list) |
| Web/E2E builds keep secrets in memory only; there is no Keystore in the browser. Not a production path. | Mara | Accepted |
| PocketBase integration test (T-10–T-12) runs only in CI, not in the authoring environment of Sprint 1. | Kumi Wai | First green CI run |
| SA-2026-007: Gmail and Outlook compose intents have no documented from-account selector; until the S4 spike results exist, T-21 relies on the guard sheet and a "Sending from" banner rather than a forced account. | Mara | ADR-007 decision (end of R0) |
| SA-2026-007: the importer's local SQLite file holds the whole network in plain SQLite on the owner's PC during migration. | Priya | Cutover (delete the file afterwards; Supra---Contacts runbook-migration §4) |

### C.7 EatWell gut health (SA-2026-008 R2 slice 3)

New surface: `eatwell_symptoms` (symptom scores, stool type, notes: health data) and the avoid list; on-phone trigger analysis.

| ID | Category | Threat | Likelihood | Impact | Severity | Control | Verifying test |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-52 | Info disclosure | Gut check-ins (health data) leak from the server, the phone, logs or another app | L | H | Medium | Owner-only list/view rules, writes only via ops (T-10); app-owned collection, so other subapps get `SCOPE_DENIED` (T-15); SQLCipher mirror (ADR-004); EatWell never logs record contents; not written to Health Connect | Integration "take gut check-ins"; unit `router.test.ts` own-collection rule |
| T-53 | Safety (misleading output) | The avoid list misses a trigger (unlabelled ingredients), or "Possible triggers" reads as a diagnosis | M | M | Medium | Dish knowledge fills in likely ingredients when no list exists and errs toward warning; UI says the scan can't see unlabelled ingredients and that a pattern is not proof (elimination trial with the care team) | Unit `triggers.test.ts` (ported + dish knowledge), `gut.test.ts` |

### C.10 Packaged-food lookup and barcode photos (ADR-017)

New surface: `food.lookup` / `food.search` bridge methods; owner-only routes `/api/sa/food/*` that fetch from `world.openfoodfacts.org`; the server-only `food_cache`; `files.pick` `capture`; the FileProvider path for camera photos.

| ID | Category | Threat | Likelihood | Impact | Severity | Control | Verifying test |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-61 | Elevation (SSRF) | A crafted barcode or query makes the mini PC fetch another host or path (tailnet, itself) | L | H | Medium | Fixed host in code; barcode must be 8–14 digits (contract and server); query character allow-list, URL-encoded as a parameter only | Unit `food-core.test.ts` "accepts only…", "builds URLs only on the fixed host"; contract test; integration "validates input before any outbound call" |
| T-62 | Info disclosure | Barcodes and searches reveal diet (and possibly health conditions) to OFF or in logs | M | M | Medium | Only the barcode or query is sent, under an app User-Agent with no personal data; owner approved (ADR-017); the server cache means repeats aren't re-sent; shell and server logs carry counts only | Unit `food/handlers.test.ts` "logs no barcode or query"; route logs reviewed (status/counts only) |
| T-63 | Tampering | Untrusted OFF product data (huge strings, control characters, absurd values, HTML) breaks or misleads the app | M | M | Medium | Normalised and bounded on the server (shape, lengths, numeric ranges, 2 MB response cap); rendered as text only (HB-SEC-04); numbers editable before logging | Unit `food-core.test.ts` "strips control characters and caps sizes", "rejects unusable products" |
| T-64 | Elevation | Camera capture grows into live camera access, or the FileProvider over-shares | L | M | Low | No `CAMERA` permission (Step 0 allow-list); Android's camera app takes the photo; the FileProvider adds only the app's own `Pictures/` | Step 0 permission check; E2E "scan barcode asks the shell for a camera photo" |
| T-65 | DoS | Repeated lookups hit OFF's rate limits or slow the mini PC | M | L | Low | Server cache (30 d / 1 d / 7 d), 8 s timeout, search only on an explicit tap (not per keystroke), bridge rate limit | Integration "answers from the cache" |

