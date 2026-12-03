[UX/UI Design Architect] - [Anansi]
[[CONTEXT: core/personas/jules.md, project-profile.md]]
To: Jules (build), Russ (traversal tests)

## Design Brief: Test checklist subapp (Doc ID D03, minimal)

> Prepared by Claude acting as Anansi from [SA-2026-013](../../../features/SA-2026-013_Test_Checklist.md) v0.1 and the repository at `9710a5c`. Minimal by request (Nick, 2026-12-03): one small test-only subapp. Nick has not reviewed it; Jane's Input Model Contract audit is not done.

### A. Goal

Nick runs a build's checklist on the Pixel with one hand, between other apps: every step readable, nothing to remember, a report he can paste. Brand line **One door, no surprises**: the app says what it can't do (screenshots) and shows unsynced results as pending.

### B. Screens

| # | Screen | Purpose |
| :-- | :-- | :-- |
| 1 | Checklists | Pick a checklist; see each one's progress |
| 2 | Checklist | Build under test, progress, filter, item list by section, Report, Start a new run |
| 3 | Item | One item: preconditions, numbered steps, expected, measurements, screenshots, result, note, Previous/Next |
| 4 | Report | Summary, Share as text, Save .md to my server, the Markdown preview |

Wireframe: PRD §4.

### C. Contracts

#### C.1 Tokens

Subapps cannot import the shell's `apps/shell/src/styles/tokens.css` (token set v1.0.0); like Weather and EatWell, the app copies the values it needs into `:root` and `[data-theme='dark']` in `subapps/uat/index.html` (`--bg`, `--surface`, `--surface-2`, `--text`, `--muted`, `--border`, `--accent`, `--accent-text`, `--danger`, `--focus`, `--radius` 16px, `--tap` 48px). Result colours: PASS uses `--ok` (#1e7a3d / #7dd99a), FAIL `--danger`, BLOCKED `--warn` (#8a5300 / #f0b45a), N/A `--muted`; each is always written as a word too. Motion: none beyond focus; `prefers-reduced-motion` needs no change. No new shell token.

#### C.2 Input Model Contract (touch first, D-pad ready)

DOM order = focus order. Every interactive element is a native `button`, `input` (radio, checkbox, number, text) or `textarea`, at least 48 px tall, with the `:focus-visible` outline (3 px `--focus`). On opening a screen focus moves to its `h1` (`tabindex="-1"`); on Back it returns to the control that opened the screen.

| Screen | Focus order |
| :-- | :-- |
| 1 Checklists | heading → one button per checklist (newest sprint first; name, then "n of m done · f failed · b blocked") |
| 2 Checklist | Back to checklists → heading → Build under test (text) → Report → filter: All, Not done, Failed or blocked (`aria-pressed`) → item buttons in section order (id, title, result word) → Start a new run (then Start the new run / Cancel, inline; no dialog) |
| 3 Item | Back to the list → heading → per measurement, Run 1..n (number, `inputmode="decimal"`) → per screenshot, "Taken" checkbox → its Label (text) → Result radios PASS, FAIL, BLOCKED, N/A (arrow keys move within the group) → Note (textarea) → Previous → Next |
| 4 Report | Back to the list → heading → Share as text → Save .md to my server → the preview (`pre`, `tabindex="0"`, scrollable) |

Android Back (API 1.2 `handleBack`): Item and Report → Checklist; Checklist → Checklists; Checklists → leaves the app.

#### C.3 Copy

- Screenshot hint (Checklist and Item): "Supra can't take screenshots. Use the phone's (power + volume down) and rename the file to the name shown, e.g. P2-1_F-2.png."
- Save status: "Saved" / "Saved on this phone; waiting for your server" (pending) / "Couldn't save: <code>".
- Share: "Shared." / "Nothing shared." / "No share sheet here." Share text longer than 4,000 characters is cut, ending "Full report: <file>.md (Save .md to my server)".
- Upload: "Saved to your server as UAT_P2-1_2026-12-03.md." / "Supra needs your OK to save files (files.write)." / "Couldn't save the file: <code>".

#### C.4 States

| State | Behaviour |
| :-- | :-- |
| Loading | "Loading…" in the status line until the first local results arrive (from the phone's mirror, so offline works) |
| Empty | A checklist with no run shows every item as "Not done"; the run is created by the first change |
| Filter empty | "Nothing here: every item is done." / "No failed or blocked items." |
| Offline / pending | Writes save locally; the status line says waiting for the server; the Report still works; Save .md needs the server and says so |
| Error | Sync failures (`onSyncFailed`) show in a `role="alert"` line pointing to the Sync centre; never a dialog |

### D. Accessibility

WCAG 2.1 AA in both themes; axe-clean on every screen (E2E); results never by colour alone; radios and checkboxes have labels; progress is a `progress` element with a text equivalent; steps are an ordered list.

From: Anansi
