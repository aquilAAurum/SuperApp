# Janus log: Sprint P2-2

> Kept by Claude acting as Janus (workflow manager). State storage per CORE-02 is the `state:*` label on each item's PR; no P2-2 PR exists yet, so states are recorded here until the PRs are opened.

| When (UTC) | Item | Transition / event | Gate evidence | Note |
| :-- | :-- | :-- | :-- | :-- |
| 2026-12-02 | Sprint P2-2 | D01 approved | Plan header (Nick, 2026-12-02: scope, D-1..D-4) | T-66..T-75 accepted for `2.5` (Plan Appendix D) |
| 2026-12-03 | SA-2026-005 | `1_PRD` exit | PRD v0.2 approved by Nick (§12 Q-1..Q-9); ADR-009 accepted | Plan P2 ☑ |
| 2026-12-03 | Sprint P2-2 | **Gate deviation: build started before P1** | Plan §1 P1 ☐ (P2-1 not done: v0.1.0 not released, M4 D10 not run); Step 0 green on `556c9b7` ([CI 47006056635](https://github.com/aquilAAurum/SuperApp/actions/runs/47006056635)) | Nick instructed on 2026-12-03 to start P2-2. S1 (`p2-2-s1-links`) and S2 (`p2-2-s2-owner`) build agents started in parallel, also before D03, D09 and Priya's §D existed. Recorded in Plan §2 "Scope changes" (no retroactive edit of §2's scope table, ADR-002). **Mitigation until P2-1 D10 PASS:** no tag; no subapp publish to phones (`published/` unchanged); no APK release; Janus adds no P2-2 debug APK on the Pixel (keeps P6 and the P2-1 run clean) |
| 2026-12-03 | SA-2026-005 S1, S2 | `2_DESIGN` content | [D03](D03_Design_Brief.md) (Anansi) | Jane's contract audit pending; decision A-1 (rollback to built-in) for Nick |
| 2026-12-03 | SA-2026-005 | `2.5_THREAT_MODEL` re-check | THREAT_MODEL §C.11 re-check (M-1..M-5, BR-1..BR-4); T-73, T-74 amended; §C.12 T-76, T-77 added | Mara draft, base-agent review. Priya's §D confirmation still open |
| 2026-12-03 | SA-2026-005 | D09 | [D09](D09_Test_Plan.md) (Russ): 28 criteria mapped; Pixel rows P2-2-1..9 for the next D10 | |
| 2026-12-03 | Sprint P2-2 | **DoR validation** | [Janus DoR validation](Janus_DoR_Validation.md) | 6 of 8 items Pass; S2 inbox and S2 log export **Fail** (Priya §D). Not moved past `3_BUILD` until confirmed |
| next | S1, S2 PRs | `3_BUILD` → `4_INTEGRATION` | Required checks green on the PR head | Label `state:3_BUILD` when each PR opens |
| next | Sprint | Lift the mitigation | P2-1 D10 PASS (Russ) and v0.1.0 D12 | Then: subapp publish (M5-12), Pixel rows P2-2-1..9 |
