[Workflow Manager] - [Janus]
[[CONTEXT: core/personas/jules.md, project-profile.md]]
To: Nick; Jules (S1 and S2 build)

## Definition of Ready validation: Sprint P2-2 (Janus)

> Prepared by Claude acting as Janus, 2026-12-03, at `556c9b7` plus this commit. Checks each [Sprint P2-2 Plan](../Sprint_P2-2_Plan.md) §2 item against the plan's §4 Definition of Ready and the V4 state-machine exits before `3_BUILD` (`2_DESIGN`: Jane audits the Input Model Contract; `2.5_THREAT_MODEL`: Priya reviews the data-inventory delta). Content and evidence are checked; formatting is not a reason to reject.

### A. Sprint-level gates

| Gate | Evidence | Result |
| :-- | :-- | :-- |
| D01 approved by Nick | Plan header: Approved 2026-12-02 | **Pass** |
| Step 0 CI green | CI run [47006056635](https://github.com/aquilAAurum/SuperApp/actions/runs/47006056635) on `556c9b7`: "Step 0, docs, lint, typecheck, unit, SDK size, audit" success (all six jobs success); CodeQL run [47006056592](https://github.com/aquilAAurum/SuperApp/actions/runs/47006056592) success | **Pass** |
| P1: Sprint P2-1 done (v0.1.0 released, M4 D10 PASS) | Plan §1 ☐; P2-1 D10 is a checklist not yet run; D12 draft | **Fail.** Deviation by Nick's instruction, logged in Plan §2 Scope changes with mitigation (no tag, no subapp publish to phones, no APK release until P2-1 D10 PASS) |
| P2: SA-2026-005 approved | PRD v0.2 header and §12 (Nick, 2026-12-03) | **Pass** |
| P6: Pixel on the P2-1 APK | Plan §1 ☐ (manual, Nick) | Open; protected by the mitigation (no P2-2 debug APK on the Pixel before P2-1 D10) |

### B. Per item

Columns: **PRD** = approved with testable criteria; **D03** = the item's surfaces are in [D03](D03_Design_Brief.md) with Input Model Contract, states and tokens; **D04** = THREAT_MODEL rows with a control and a test (as amended 2026-12-03); **D09** = every criterion mapped in [D09](D09_Test_Plan.md); **§D** = Priya's data-inventory confirmation, needed only where the item stores new data.

| Item (Plan §2) | PRD | D03 | D04 rows | D09 | §D (Priya) | DoR |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| S1 Cross-app `nav.open` | Pass (M5-03..M5-06) | Pass: link feedback §C.4 (no new screen) | Pass: T-66, T-68, T-69, T-70 | Pass | N/A | **Pass** |
| S1 Inbound Android links | Pass (M5-07..M5-10) | Pass: §C.4 toasts and copy | Pass: T-66, T-67, T-70, T-71 | Pass (+ Pixel P2-2-1, -2, -4, -9) | N/A | **Pass** |
| S1 Contract changes (query names, `openedBy`, one parser) | Pass (M5-01, M5-02) | N/A (no UI) | Pass: T-67, T-68 | Pass | N/A | **Pass** |
| S1 T-75 fix (agenda and glance links own app only) | Pass (M5-11) | N/A (behaviour unchanged for valid items) | Pass: T-75 | Pass | N/A | **Pass** |
| S1 Quick add → EatWell prefilled; route declarations | Pass (M5-12..M5-15) | Pass: §C.1 surfaces 5 and 6, §C.2, §C.3 | Pass: T-66, T-68 | Pass (+ P2-2-3); M5-12 republish deferred by the mitigation | N/A | **Pass** (republish waits for the gate) |
| S2 App manager (rollback, disable/enable) | Pass (M5-20..M5-23) | Pass: surfaces 1 and 2; A-1 decided (b) by Nick 2026-12-03, built | Pass: T-74 amended (M-1; A-1 built-in target 2026-12-03), T-71 | Pass (+ P2-2-4, -6) | N/A (local preference only) | **Pass** |
| S2 Notification inbox | Pass (M5-24..M5-27) | Pass: surface 3 | Pass: T-72 | Pass (+ P2-2-5) | **Pass (2026-12-03)**: Profile §5 row "Notification inbox" (`at`, `channel`, 30-day purge), Priya draft, base-agent review (method approved by Nick 2026-12-03); THREAT_MODEL §D updated | **Pass** |
| S2 Log export and share summary | Pass (M5-28..M5-31) | Pass: surface 4, §C.5 | Pass: T-73 amended (M-2) | Pass (+ P2-2-7) | **Pass (2026-12-03)**: Profile §5 row "Diagnostics export" (redacted zip, 30-day purge), Priya draft, base-agent review | **Pass** |

Cross-cutting conditions (not item failures, but `2_DESIGN` and `5_REVIEW` exits):
- **Jane** has not audited the D03 Input Model Contract (`2_DESIGN` exit). Needed before the S1 and S2 PRs leave `3_BUILD`.
- **Independent review** of T-66..T-77 at `5_REVIEW` (THREAT_MODEL §C.11) by a reviewer other than the author.
- D03, D09 and the D04 amendments were written by the same agent, in personas; none has had Nick's review.

### C. Result

**DoR: 6 of 8 items Pass; 2 Fail (S2 inbox, S2 log export) for want of Priya's §D confirmation.** Build of all items is already under way (gate deviation, logged). Janus does not move the two failing items past `3_BUILD` until the §D delta is confirmed, and no item past `3_BUILD` until Jane's audit is recorded.

**Re-check 2026-12-03 (after Nick's approvals): DoR 8 of 8 items Pass.** Priya's §D confirmation is recorded in `project-profile.md` §5 (rows "Notification inbox" and "Diagnostics export") as "Priya draft, base-agent review", the method Nick approved on 2026-12-03; it states the new `core_notifications` fields (`at`, `channel`), the 30-day purges (cron `owner_retention`) and the redacted export, which is what the DoR §D column asks for. The two S2 items therefore pass. Not a persona review by a separate reviewer. Jane's D03 audit is still open (cross-cutting condition above), and the independent threat review is still due at `5_REVIEW`; P1 is still a logged deviation.

**Earlier re-check 2026-12-03 (after the S1 and S2 build, branch `p2-2-integration`):** unchanged. Priya's §D sign-off is still pending, so S2 inbox and S2 log export still Fail and the counts stay 6 of 8 Pass; Jane's D03 audit is still open.

**Required of the build agents** (from D03 and the amended threat rows):
1. Export path: field allow-list **and** value-pattern redaction (URL of any scheme → `[url]`, email, phone in E.164 and national formats, bearer/JWT) over every zip entry, the `summary` and the share text; share sends text only, never the `url` field (T-73, M5-29 as tightened).
2. Manual rollback: fresh server list at tap time, SHA-256 equal to the one stored at install, not on the never-offered list, stored manifest re-validated; refused offline; reachable only from the App manager (T-74 as amended).
3. No `published/` change, no tag, no APK release until P2-1 D10 is PASS.
4. Unavailable actions use `aria-disabled` with a visible reason (D03 §C.2); one primary action in the quick add calorie block.

From: Janus
