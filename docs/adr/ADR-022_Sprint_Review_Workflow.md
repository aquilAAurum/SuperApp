---
id: ADR-022
title: Sprint review workflow: board review per milestone, persona check-offs by the agent, PR at sprint end, standard review package
status: Accepted
date: 2026-12-03
decided_by: nick
supersedes: []
---

# ADR-022: Sprint review workflow (Nick, 2026-12-03)

Recorded by Claude acting as Janus (process enforcer), from Nick's instructions of 2026-12-03. It is a process ADR: it changes how this repository runs Core v4's state machine (`core/workflow/state-machine.md` at the pinned Core commit), not Core itself. Arthur owns the D16 format; the content is Nick's decision.

Numbering: ADR-018 and ADR-019 are reserved for Stride and ADR-020 and ADR-021 for Sprints P2-4 and P2-5 ([Phase 2 Plan](../sprints/phase-2/Phase_2_Plan.md)), so this is ADR-022.

## 1. Context

Core v4 routes every handoff through Janus and has board personas (Priya, Vinod, Bob, Eleanor; the MRB at `6.5`) review as items reach their gates. In Sprint P2-2 that meant a sprint could not close while a board review (Priya's §D data-inventory confirmation) was outstanding, although the build and tests were done. Nick runs the Pixel checks himself and reconciles them with the agent in chat; until now each sprint's hand-off to him had a different shape.

Nick, 2026-12-03: personas slow development, but they give a different look at the work and keep the app well rounded as a tier-1 app. So keep them, and run them with less waiting.

## 2. Decision

| # | Rule | What it changes |
| :-- | :-- | :-- |
| a | **Board review per milestone.** Priya and the other board members (Vinod, Bob, Eleanor; the MRB) review at the end of each milestone (e.g. Phase 2), not at the end of each sprint. | A sprint's Definition of Ready and Done no longer wait for a board sign-off. Their reviews are collected and run once, at the milestone close, over everything the milestone delivered. A sprint item records "board review deferred to the <milestone> review" instead of a Pass/Fail. Hardening Baseline controls and tests are unchanged (AGENTS.md rule 10). |
| b | **The agent passes work to delivery personas on its own.** It may hand work to Qz, Anansi, Mara, Jules, Russ, Jane, Kumi Wai, Theo and Janus for their check-offs without asking Nick first. | Persona hand-offs need no per-step go-ahead. Honest attribution still applies: each document says which persona produced it, that an agent acted as that persona, and which checks actually ran (CORE-01, Qz §2 "Honest attribution"). |
| c | **PR at sprint end; Nick decides the merge.** At the end of each sprint the agent may push the sprint branch and open a PR. Merging needs Nick's approval, or Nick merges it himself once CI is done. | The agent pushes and opens the PR without asking. It never merges to `main` (unchanged). |
| d | **Every sprint review (D13) and deliverable includes a standard package:** 1. the PowerShell commands Nick needs to run (mini PC deploy, subapp sync, `adb` install), copy-ready; 2. the latest APK as a **download link** to the CI `superapp-debug-apk` artifact, not an attached zip (amended 2026-12-03, §4); 3. notes from Coach Bill (`core/personas/coach.md`) on improving the flow; 4. the UAT checklist results for reconciliation, as the Markdown report produced by the **Test checklist** subapp ([SA-2026-013](../features/SA-2026-013_Test_Checklist.md)). | D13 drafts (Janus) and sprint hand-offs carry these four parts. A part that does not apply says `N/A: <reason>`. |
| e | **Rationale (Nick):** personas slow development, but they give a different look and keep the app well rounded as a tier-1 app. | Personas stay; their timing changes. |

## 3. Consequences

- **P2-2 now:** the open "Priya §D" DoR items for the S2 inbox and log export are recorded as deferred to the Phase 2 milestone board review (as `p2-2-integration` already does), not as failures.
- **State machine:** `2.5_THREAT_MODEL`'s "Priya reviews the data-inventory delta" and `6.5_MRB_HARDENING` move to the milestone close for sprints inside a milestone; Mara's threat rows and each High threat's control and test are still required per sprint. Reviewer independence for D08 (Core ADR-002) is unchanged.
- **Publishing:** ADR-009 is unchanged (publishing a subapp is a PR; Nick's merge is the release). The one exception Nick allowed on 2026-12-03 is the test-only Test checklist subapp, which may be published while the P2-2 "no publish" mitigation is in force, so he can run the P2-1 checks with it; Contacts and EatWell stay unpublished until P2-1 D10 is PASS.
- **Risk:** board findings arrive later, when they cost more to fix. Mitigation: Mara's per-sprint threat rows and the automated checks still gate each sprint; the milestone review lists every deferred board item in one place (the sprint READMEs and Janus logs record each deferral).
- **Revisit** if a milestone review finds a problem that a per-sprint review would have caught cheaply, or when the app gains a second user.

## 4. Amendment (Nick, 2026-12-03)

Decision **d.2** said "a copy of the latest APK as a zip". Nick clarified the same day that the sprint deliverable gives the APK as a **download link**, not an attached file:

- D13 and the PR body link the `superapp-debug-apk` artifact of the latest CI run on the sprint PR (the PR's Checks tab, or the run's artifact URL once the run exists). GitHub serves it as a zip; Nick downloads it from the link, unzips it and installs it with `adb install -r` (D13 lists the commands).
- No APK or zip is committed to the repository or attached to a chat or review document.
- When an earlier sprint's Pixel run still needs its own build (P2-2: the P2-1 D10 runs on the P2-1 APK), D13 links both artifacts and says which one goes on the phone.

Recorded by Claude acting as Janus. The rest of ADR-022 is unchanged.
