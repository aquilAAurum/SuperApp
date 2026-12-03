[Peer Review / Architecture Auditor] - [Jane]
[[CONTEXT: core/personas/jane.md, project-profile.md, docs/sprints/phase-2/p2-2/D03_Design_Brief.md]]
To: Janus (Workflow Manager)

## Peer Review Report: D03 Input Model Contract and accessibility audit, Sprint P2-2 S1 + S2 (Doc ID D08)

> Prepared by Claude acting as Jane (Core v4 persona, D08 producer per `core/governance/doc-registry.md`), in an agent session separate from the ones that wrote D03 (Anansi) and the S1/S2 code (Jules). Nick gave the agent autonomy on 2026-12-03 to pass work to personas for check-offs. **Independence:** Jane did not author D03 or the code under review, and this session did not either; but every author is the same model identity (Claude). Under a strict reading of Jane §2 "Independence" and ADR-002 ("same agent session **or identity**"), Janus may still need Nick (or a human reviewer) for the `5_REVIEW` exit; the Sprint P2-2 Plan §3 accepts "the base agent reviewing a persona's work" for agent-authored PRs. **This session also made fixes** (as Jules, commits listed in §D): those commits are not independently reviewed by this report and need a second look on PR #57. Reviewed the code and docs as they are, without relying on earlier reports.

### A. Context
| Field | Value |
| :-- | :-- |
| Project / Profile | [`project-profile.md`](../../../../project-profile.md), Core `spec-core.md`, design guide §5 |
| Sprint | P2-2 (SA-2026-005 S1 Links, S2 Owner view) |
| Artifact under review | PR #57, P2-2 head `a4fb01b` (branch `p2-2-reviews`), against [D03](D03_Design_Brief.md) §C.1–C.6 |
| Evidence | **Local runs only; no CI run exists for these commits, so nothing here is claimed as passing in CI (CORE-01).** E2E (Playwright + axe-core, `--trace off`, port 4213 via a config extending `apps/shell/playwright.config.ts`): at `a4fb01b` the 7 relevant specs (`updates`, `inbox`, `diagnostics`, `quickadd`, `eatwell`, `links`, `today`) 59 passed; after the fixes at `93450d0` the same 7 plus `shell.spec.ts` 80 passed and the full suite 115 passed (114 before). `pnpm check` at `93450d0`: Step 0, lint, typecheck, unit 694 passed in 63 files (658 at `a4fb01b`) |

### B. Summary
**Final Status: PASS with follow-ups.** No BLOCKER and no open Major. The Input Model Contract (D03 §C.2) is complete and logical, and the build follows it for touch and keyboard/D-pad focus order on every new surface, with one deviation on Android Back (J-1). Two Minor defects were fixed during the review with tests (J-2, J-3).
**Issues found:** 7 (2 fixed, 2 Minor open, 3 Info)

### C. Learning & Preference Signal (populated by Janus after Nick's decision)
| Field | Value |
| :-- | :-- |
| Human_Preference_Rating | Pending Nick |
| Eval case | — |

### D. Findings
| ID | Component | Standard tested | Expected | Actual | Severity | Evidence / Status |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| J-1 | `App.svelte` `onBackButton`; App manager, App detail, Inbox, Export logs | D03 §C.2 "Back / Escape" column; SA-U4 (Back closes the topmost surface) | Android Back from App detail returns to the App manager list with focus on that app's row; from App manager to Settings (focus on its row); from Inbox to where it was opened; from Export logs to Diagnostics | The on-screen ← does all of this (E2E K-1 tests). **Android Back** runs `goHome()` for any non-home view, so from all four screens it lands on Today and focus return is lost. Same pattern as the older Sync centre, Permissions and Diagnostics. The browser build has no Back event, so E2E cannot cover it | Minor | **Open → Jules.** Route Android Back through each screen's own back (AppManager exposes `back()`; Inbox and Export logs call `backFrom`), plus a `superapp:back` window event in the browser broker so E2E can test it. Until then the Pixel row P2-2-8 should record it. Anansi to confirm the Back column means Android Back too (K-1 note reads it that way) |
| J-2 | `Today.svelte`, `Apps.svelte` `.banner` (safe mode) | WCAG 2.1 AA 1.4.3; D03 §C.3 "Safe mode on" | Text ≥ 4.5:1 | `--color-warning` text on its own 12 % tint: **3.97:1** in the light theme (axe `color-contrast`). Pre-existing (R1, `4749df3`); found by the new axe scan of quick add with Open in EatWell blocked by safe mode | Minor | **Fixed `e0360b9`:** text uses `--color-text` on the same tint and border; scan added to `quickadd.spec.ts` "EatWell off: Open in EatWell explains why" |
| J-3 | E2E axe coverage | Russ mandate (axe in E2E); D03 §C.3 states | Every new screen and state scanned, both themes | No scan of: the link refusal toasts (incl. the "Open App manager" action), App detail with Roll back `aria-disabled` + reason, Export logs after upload (Share summary shown), quick add with Open in EatWell blocked, and **any new screen in the dark theme** (the Pixel 7 profile renders light) | Minor | **Fixed `93450d0`** (+ `e0360b9`): scans added in `links.spec.ts`, `updates.spec.ts` (offline detail; list and detail in dark), `diagnostics.spec.ts` (after upload, light and dark), `inbox.spec.ts` (dark), `quickadd.spec.ts` (blocked). Dark scans use reduced motion, as `today.spec.ts` does: without it axe reads mid-transition colours (seen in a probe; the settled pages have no violations) |
| J-4 | `updates.spec.ts` "roll back by hand from the App manager (M5-21)" | Russ: flaky tests are defects | Deterministic | 1 failure in 12 repeats (`--repeat-each 12`): `getByText('All subapps are up to date.')` matched two toasts (strict mode). The test was not changed by this review; it passed in every full run | Minor | ~~Open → Russ/Jules.~~ **Closed `d13cea4` (2026-12-03, sprint close):** root cause and fix in §F below |
| J-5 | EatWell `prefillSource` | D03 §C.1 source line by `openedBy`; T-68 | Copy says who filled the sheet | Every shell-originated open is `openedBy: 'shell'` (quick add, Today agenda item, notification tap, inbox row), so an EatWell notification or inbox row that links to its own `/add?…` shows "From Supra quick add." | Info | Open → Anansi: neutral copy for `shell` ("Filled in by Supra. Check, then tap Add to diary."), or a finer `openedBy`. Same app's own link, so no escalation (see threat review TR-12) |
| J-6 | `ExportLogs.svelte` upload error toast | D03 §C.3 copy | "Couldn't upload: <reason>. Nothing was shared." | `${message} Nothing was shared.` loses the full stop when the reason has none (server errors) | Info | Open → Jules (copy) |
| J-7 | Link arrives while Supra is starting | D03 §C.4 "Opens once Today is shown; no toast" | Tested | `Shell.receiveInbound` holds it until `linksReady()` (read in code: correct), but no automated test can time an event between Shell construction and boot | Info | Open → Pixel row P2-2-8 (cold start from an Android link). The signed-out row now has an E2E test (`93450d0`) |

**Checked and conforming** (code read at `a4fb01b`, each confirmed by an E2E run above):

- **Focus order (touch and D-pad):** DOM order equals D03 §C.2 on Settings (Sync centre → Inbox → App manager → Permissions → Diagnostics), Today header (Inbox button only while unread > 0, before the andon), App manager (Back → Check for updates → rows → Bridge test apps), App detail (Back → Roll back x / Roll back to built-in x → Turn off/on), Inbox (Back → Mark all read → rows newest first; day headings not focusable), Export logs (Back → Upload → Share summary after upload), quick add with calories (What → Open in EatWell → Type … → Cancel → Add to agenda) and the EatWell prefilled sheet (heading focused → Back → Meal → Calories → Description → Add to diary). Focus on open is the `h1` (`tabindex="-1"`) on each new screen; on-screen Back returns focus to the opener (`data-nav`, `data-manager-app`); after Roll back focus goes to Turn off/on, never `body`; after upload focus moves to Share summary; Mark all read keeps focus. Tests: `updates.spec.ts`, `inbox.spec.ts`, `diagnostics.spec.ts` keyboard-order tests (K-1), `quickadd.spec.ts` and `eatwell.spec.ts` focus tests.
- **`aria-disabled` with a visible reason:** Check for updates and Upload offline ("Needs your server."), Roll back offline (`#rollback-note`), Open in EatWell (reason below it, linked by `aria-describedby`), Mark all read (activating says "Nothing unread."). All stay focusable and explain themselves on activation by toast. Busy states set `aria-busy` and disable the sibling action.
- **Labels:** every control is a native `button`/`input`/`select` with a visible label or a label naming the visible text (WCAG 2.5.3): Back buttons ("Back to Settings", "Back to App manager", "Back to Diagnostics"), Today's "Inbox, n unread" (the count is visible), inbox rows "Unread. App, hh:mm. Title. Body." with the dot `aria-hidden`; SDK-unmet and last-error states carry words and an icon, not colour alone.
- **Contrast tokens:** no hard-coded colours or sizes in `AppManager.svelte`, `Inbox.svelte`, `ExportLogs.svelte`, the quick add calorie block or the `inbox` glyph (only `1px` hairlines, as elsewhere). No new tokens (D03 §C.6). Computed: accent text on surface 4.83:1 dark / 6.70:1 light; warning on surface 8.28:1 / 5.02:1; muted on surface 6.93:1 / 7.58:1. `aria-disabled` controls at 60 % opacity are inactive components (1.4.3 exception).
- **One primary action** in quick add when calories are found (`button.primary` is only Open in EatWell; the submit reads "Add to agenda"); the sheet closes only when the shell accepted the open.
- **Link toasts:** one toast per refusal, never a dialog; the turned-off toast's action opens the App manager list with the `h1` focused; a subapp's own `nav.open` refusal shows no shell toast.
- **Token versioning:** no token change, so no sign-off needed. Profile SA-U1 still says tokens v1.0.0 (D03 §C.6 note for Qz) — unchanged.

D03 audit (`2_DESIGN` exit item): the Input Model Contract is complete for every interactive element D03 introduces, has a focus-on-open, an order and a Back rule per screen, and its one departure from PRD §7 (static calorie chips not in the focus order) is reasoned and acceptable. **Audit passed**, with J-1 asking Anansi to state explicitly that "Back" includes Android Back.

From: Jane

---

## F. Sprint close addendum (2026-12-03): second look at the review fixes, J-4, and the Test checklist audit

[Peer Review / Architecture Auditor] - [Jane]
To: Janus (Workflow Manager)

> Prepared by Claude acting as Jane in a **different agent session** from the one that wrote §A–§E and the fix commits `40707ba`, `0d574ea`, `df03056`, `e0360b9`, `93450d0`. **Persona choice:** the request named Vinod "or whichever persona Core assigns for code review". Core assigns code review (D08) to Jane; Vinod is a board persona with no repository access (`core/personas/vinod.md`: `repo_access: none`, produces D17 only), so Jane does it. **Independence:** this session did not write those five commits, so §F.1 is an independent review of them. It did write the commits it lists as fixes in §F.1–§F.3 (`d13cea4`, `7e8944c`, `bebc241`); those are **self-authored** and need their own second look (Jane §2, ADR-002). All authors and reviewers are still the same model identity (Claude).
>
> **Evidence:** local runs only. The P2-2 commits are not in any PR yet (PR #57 was merged at `556c9b7` on 2026-12-03 00:57 UTC, before they were pushed), so no CI run exists for them; nothing here is claimed as passing in CI (CORE-01). Counts are in [D13](D13_Sprint_Review.md) §5.

### F.1 Second look at the review fix commits

Read at the head of `p2-2-reviews` (`218a0cc`), diff by diff, without relying on §A–§E.

| Commit | What it claims | Verdict |
| :-- | :-- | :-- |
| `40707ba` (TR-1) | `android` reserved as an app id; adversarial link-parser cases | **Conforms.** `RESERVED_APP_IDS` is the single list; `validateManifest` (shell install, `pack.mjs`, `publish-subapp.mjs`, `published-lib.mjs`) and `isAppId` (link parser) both use it. Phones on API 1.5 do not reserve it, but they have no link opener (T-71 is API 1.6), so nothing is exposed. The 14 new refusal cases and the no-second-decode case test real parser branches |
| `0d574ea` (TR-2..TR-4) | Export redaction: prefixed and JSON secrets, Basic auth, bare hosts and IPs, more phone forms | **Conforms on privacy**, with SL-2 (over-redaction) and SL-3 (cost) below. Probed locally: `access_token=…` → `[token]&x=1`; `Unable to resolve host "pc.tail1234.ts.net"` → `[host]`; `tokens: 5`, `took 1234 ms`, `Bridge 1.6` survive |
| `df03056` (TR-5) | `device.network` returns `connected` and `type` only | **Conforms.** The handler builds a new object from two fields; the test feeds a port that returns `vpn`, `up` and `iface`. SL-4 is cosmetic |
| `e0360b9` (J-2) | Safe-mode banner text meets AA in the light theme | **Incomplete:** the same warning-on-tint pattern remained in Sync centre's Tailscale hint (SL-1) |
| `93450d0` (J-3, TR-6) | axe on refusal toasts, offline App detail, Export logs after upload, dark theme; signed-out inbound link | **Conforms.** Scans run with reduced motion in dark (as `today.spec.ts`). SL-5 notes one weak negative check |

| ID | Component | Standard tested | Expected | Actual | Severity | Evidence / Status |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| SL-1 | `SyncCentre.svelte` `.hint` (offline "check Tailscale" hint) | WCAG 2.1 AA 1.4.3 (the J-2 pattern) | Text ≥ 4.5:1 | `--color-warning` text on its own 12 % tint, as J-2 before its fix; axe: `color-contrast: .hint` on the offline Sync centre, which no test scanned | Minor | **Fixed `7e8944c`** (self-authored): `--color-text` on the same tint; the offline test in `sync.spec.ts` now runs axe with the hint shown. No other `--color-warning` text sits on its own tint (searched `apps/shell/src`, `subapps/*/src`) |
| SL-2 | `export.ts` host patterns | T-73 "no over-redaction"; diagnostic value of the export | Source locations and versions survive | `App.svelte:12` (any `name.ext:line`) and four-part dotted versions such as `1.0.0.1` become `[host]` (host-with-port and IPv4 patterns). The over-redaction guard test does not cover them. Errors in the export lose their file and line | Minor | **Open → Jules, Mara decides.** Exclude source extensions (`js`, `mjs`, `ts`, `svelte`, `html`, `css`, `kt`, `java`) from the host:port pattern, with guard cases. Errs on the private side, so not blocking |
| SL-3 | `export.ts` secret-name pattern `[\w-]*(?:token\|…)` | Performance on the phone's UI thread | Linear in the input | Quadratic on long runs of word characters joined by `_` or `-`: measured locally 1 ms at 1 KB, 14 ms at 4 KB, 57 ms at 8 KB (`'a_'` repeated), about ×4 per doubling. Log text is written by the shell, but `reason` and rejection messages can carry subapp-supplied text | Low | **Open → Jules.** Bound the prefix (`[\w-]{0,40}`) or cap each string before scanning, with a timing test |
| SL-4 | `device-handlers.ts` `device.network` | T-76 | — | `String(n.type)` turns a missing `type` into the text `"undefined"` | Info | No change needed (the contract types it as a string; the port always sets it) |
| SL-5 | `links.spec.ts` "a link that arrives signed out … does not open after sign-in" | Test quality | Proves the link never opens | Checks for no frame 500 ms after sign-in; an open later than that would pass. A negative check cannot wait on an event, so this is the usual compromise | Info | Accept; P2-2-1 on the Pixel covers the real timing |

**§F.1 status: PASS with findings** (no BLOCKER, no Major). SL-1 fixed; SL-2 Minor and SL-3 Low open.

### F.2 J-4 flaky E2E: root cause and fix

- **Reproduced:** `updates.spec.ts -g "M5-21" --repeat-each=30` (local, port 4223): **16 of 30 failed** with the D08 symptom (two "All subapps are up to date." toasts; strict mode).
- **Root cause (from a failing trace):** after sign-in the shell runs its own update check at the end of `onResume` (`lastUpdateCheck` starts at 0). In the failing run it read the server's list **after** the test had published 1.2.0, and logged `bundles.update_installed 1.2.0` at 44 762 ms, before the test's first tap on **Check for updates** (44 818 ms). That tap then found nothing new and toasted "All subapps are up to date." (4 s toast). The test still passed its "Hello updated to 1.2.0." check, because the start-up check had shown that toast. The final tap of the test, about 0.4 s later, toasted "up to date" again: two toasts. The other ordering hides an **app defect**: a tap while the start-up check is still running joins it (`Shell.checkForUpdates` shares one promise) and answers from a list read **before** the tap, so it can say "up to date" while a newer version is already published.
- **Fix (`d13cea4`, self-authored):**
  - App: `UpdateCheckGate` (`apps/shell/src/host/update-gate.ts`). Background checks (resume, the six-hourly timer) share a running check. The owner's tap (`Shell.checkForUpdatesNow`, used by the App manager) waits for a running check, then reads the server again. Unit tests in `update-gate.test.ts`; two of the four fail against the old sharing behaviour (checked by reverting the wait).
  - Test synchronization: `updates.spec.ts` publishes only after the start-up check has read the list (`startupCheckRead` polls the mock server's request log for the subapps list request), in both `beforeEach` blocks. No assertion was changed, no retry or timeout added.
- **Proof (local):** the same 30-repeat run: **30 passed**. `updates.spec.ts --repeat-each=20`: **180 passed** (9 tests × 20).

### F.3 Test checklist subapp: Input Model Contract and accessibility audit

| Field | Value |
| :-- | :-- |
| Artifact under review | `subapps/uat` 0.1.0 at `60a10c3` (branch `p2-2-uat`, merged into `ccr-c5552c86-lcrp33`) against [D03_UAT_Design_Brief.md](D03_UAT_Design_Brief.md) §C–§D |
| Evidence | Code read; `uat.spec.ts` (Playwright + axe, port 4223, local): 3 tests before, 6 after the fixes, all passing; contrast computed from the token values in `subapps/uat/index.html` |

**Final status: PASS with follow-ups.** Three Minor defects fixed with tests (U-1..U-3, `bebc241`, published as uat **0.1.1**); three Info items for Anansi.

| ID | Component | Standard tested | Expected | Actual | Severity | Evidence / Status |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| U-1 | Item screen, measurement fields | WCAG 2.1 AA 3.3.1 Error identification | An entry that is not a number is named in text | Only `aria-invalid` and a red border; the value was then **saved as empty over the last good number** | Minor | **Fixed `bebc241`:** "Numbers only, e.g. 412 or 1.5. Not saved." linked by `aria-describedby`; the saved value is kept. E2E "a measurement that is not a number is explained and not saved" |
| U-2 | `--border` (light) | WCAG 2.1 AA 1.4.11 Non-text contrast | Input boundaries ≥ 3:1 against what is next to them | `#8a939e` on `--bg` `#f3f5f7`: **2.85:1** (Build under test, Note); 3.11:1 inside cards | Minor | **Fixed `bebc241`:** `#7c8591`: 3.42:1 on `--bg`, 3.74:1 on `--surface`, 3.30:1 on `--surface-2` |
| U-3 | `uat.spec.ts` coverage | D03 §C.2 (focus order per screen), §D (axe in both themes) | Every screen's order and both themes tested | Keyboard order tested on one item without numbers only; axe in the light theme only | Minor | **Fixed `bebc241`:** "keyboard order: Checklist, an item with numbers, and Report" (also checks focus return to the row and to Report, and that moving writes nothing); "every screen meets WCAG 2.1 AA in the dark theme" |
| U-4 | Item screen Previous / Next | D03 §C.2; shell convention (SA-2026-005 D03: unavailable controls stay focusable with a reason) | — | At the first and last item the button is natively `disabled`: it leaves the focus order with no reason given. D03 for this app allows native controls | Info | Open → Anansi: keep, or `aria-disabled` with "First item" / "Last item" |
| U-5 | Result radios | D03 §C.2 "arrow keys move within the group" | — | Native radios: each arrow press selects **and saves** a result (the last one wins; the status line says "Saved." each time). Expected native behaviour, but a D-pad user writes intermediate results | Info | Open → Anansi: accept, or save on leaving the group |
| U-6 | Theme | D03 §C.1 | — | The app reads the theme once at start; a theme change in Supra applies the next time the app opens | Info | Open → Anansi; the Pixel run uses one theme |

**Checked and conforming:** DOM order equals D03 §C.2 on all four screens (Checklists: heading → checklists, newest sprint first by `order`; Checklist: Back → heading → Build under test → Report → three filter chips with `aria-pressed` → items in section order → Start a new run, inline confirm with Start the new run / Cancel, no dialog; Item: Back → heading → every run field → Taken tick → Label → result radios → Note → Previous → Next; Report: Back → heading → Share as text → Save .md to my server → the preview, `tabindex="0"`). Focus moves to the `h1` on each new screen and returns to the opener on Back (item row, Report, the checklist). Android Back follows the same path (`app.onBack` and `handleBack`). Every control is a native element with a visible label; Back buttons' names contain their visible text (2.5.3). Targets are 48 px (radios and ticks are 28 px inside 48 px labelled rows). Results are always words (PASS, FAIL, BLOCKED, N/A, Not done). Progress is a `progress` element plus a text line. Steps are an `ol`. Status is `role="status"`, sync failures `role="alert"`. No `innerHTML`, no dialogs.

**Text contrast (computed, both themes):** body text 16.0–18.2:1; muted 5.52–8.34:1; PASS 4.74:1 (light, on `--surface-2`, the lowest) to 11.06:1; FAIL 5.77–11.15:1; BLOCKED 5.58–10.26:1; accent-text on accent 5.56:1 light / 8.14:1 dark; focus ring 6.13–10.44:1.

From: Jane
