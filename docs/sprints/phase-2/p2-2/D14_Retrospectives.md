# Retrospective Feedback: Sprints P2-1 and P2-2 (Doc ID D14, one report per delivery persona)

> Prepared by Claude acting as each delivery persona at the P2-2 close (2026-12-03), from the repository, the [Janus log](janus-log.md) and the review reports. P2-1 had no D14 of its own (its Pixel run, D12 and D14 were still open when P2-2 started; see the gate deviation in the Janus log), so these cover both sprints. Evidence is commits, files and CI runs in this repository. Only one CI run exists for this work: [47006056635](https://github.com/aquilAAurum/SuperApp/actions/runs/47006056635) on `556c9b7` (P2-1); every P2-2 figure is a local run.

---

## Retrospective Feedback Report (Doc ID D14)
**Reporting persona:** Qz, Product Manager   **Scope:** Sprints P2-1, P2-2
### A. Successes
- SA-2026-005 (M5) went from proposal to an approved PRD with every open question answered by Nick on one day (PRD v0.2 §12 Q-1..Q-9, then v0.3 Q-10 for A-1), so S1 and S2 were built against decisions, not guesses.
### B. Challenges & Blockers
- Scope moved three times in one day: P2-2 started before P2-1 was done (gate deviation), A-1 and K-1 were added after the build, and the Test checklist subapp (SA-2026-013) was added at the end of the sprint. Each is recorded, but the sprint's "done" kept moving ([Janus log](janus-log.md) rows of 2026-12-03).
### C. Proposed Improvements
- A late addition gets a one-line D01 scope row **and** its own mini Definition of Ready (PRD stub, D03, audit) before build, not after (see D15 RC-5).

## Retrospective Feedback Report (Doc ID D14)
**Reporting persona:** Anansi, UX/UI Design Architect   **Scope:** Sprints P2-1, P2-2
### A. Successes
- The S1/S2 Input Model Contract passed Jane's audit with one clarification (J-1), and the K-1 keyboard tests built from it found a real defect (Mark all read before the mirror loaded).
### B. Challenges & Blockers
- The Test checklist brief was written after the app was built and audited after that: Jane found three Minor defects (U-1 error text, U-2 input borders, U-3 coverage) that a brief-first audit would have caught before code ([D08](D08_Peer_Review.md) §F.3).
### C. Proposed Improvements
- Add two lines to the D03 template's Input Model Contract: "how an invalid entry is announced" and "what an unavailable control says". Both were missing in this sprint's two briefs (U-1, U-4).

## Retrospective Feedback Report (Doc ID D14)
**Reporting persona:** Mara, Security Engineer   **Scope:** Sprints P2-1, P2-2
### A. Successes
- The independent threat review of T-66..T-77 found six real gaps (TR-1..TR-6: a reservable `android` app id, unredacted prefixed secrets, tailnet host names and Basic credentials in exports, a missing T-76 guard test), all fixed with tests (`40707ba`, `0d574ea`, `df03056`, `93450d0`).
### B. Challenges & Blockers
- The export redaction is a growing pile of regular expressions; the second look found it now over-redacts source locations (SL-2) and runs in quadratic time on some inputs (SL-3). Each fix added a pattern without a cost or over-redaction budget.
### C. Proposed Improvements
- T-73's verifying tests include a timing case (a 64 KB string under a fixed budget) and an over-redaction corpus of real log lines (stack frames, versions, durations). Mara owns the corpus.

## Retrospective Feedback Report (Doc ID D14)
**Reporting persona:** Jules, Autonomous Coder & System Integrator   **Scope:** Sprints P2-1, P2-2
### A. Successes
- S1 and S2 were built in parallel worktrees and integrated with one trial merge (`p2-2-s1-s2-merge-trial`); the end-of-sprint merges of `p2-2-reviews` and `p2-2-uat` applied with no conflicts.
### B. Challenges & Blockers
- A build session stopped at its usage limit mid-build; the work was picked up by another session, and nothing in the repository records where it stopped. Parallel worktrees each needed their own E2E port (4173, 4193, 4213, 4223 in the [Janus log](janus-log.md)), and `pnpm lint` in the main checkout fails on the other worktrees' files under `.claude/worktrees` (PR #57 description), so checks had to run from a clean worktree.
### C. Proposed Improvements
- Commit at every green step with a one-line resume note in the Janus log; read the E2E port from an environment variable in `playwright.config.ts`; ignore `.claude/**` in `eslint.config.js` (drafted in D15).

## Retrospective Feedback Report (Doc ID D14)
**Reporting persona:** Russ, QA Lead / Test Strategist   **Scope:** Sprints P2-1, P2-2
### A. Successes
- J-4 was root-caused, not retried: a trace showed the start-up update check racing the test's publish, and the fix (`d13cea4`) also closed an app defect (a tap could answer from a list read before the tap). 16 of 30 failing before, 30 of 30 and 180 of 180 (`--repeat-each=20`) after, locally.
### B. Challenges & Blockers
- The P2-1 D10 Pixel run, the sprint's main exit criterion, has not happened yet; P2-2's Pixel rows (D09 §E) wait behind it. The flake showed 1 in 12 at default settings but 16 in 30 under parallel load of the same test, so short repeat runs hide races.
### C. Proposed Improvements
- New or changed E2E specs run once with `--repeat-each=10` under default parallelism before hand-off, and the count goes in the hand-off note.

## Retrospective Feedback Report (Doc ID D14)
**Reporting persona:** Jane, Peer Review / Architecture Auditor   **Scope:** Sprints P2-1, P2-2
### A. Successes
- Reviews found defects, not just formatting: J-2 contrast, J-3 missing scans, SL-1 (the J-2 pattern left in Sync centre), U-1..U-3 in the Test checklist ([D08](D08_Peer_Review.md)).
### B. Challenges & Blockers
- Independence is weak: every author and reviewer is a Claude session. A different session did the second look this time, but it also had to fix things, so its own fixes again need a second look (D08 §F header).
### C. Proposed Improvements
- When a review fixes a defect, the fix includes a repository-wide search for the same pattern and says so in the commit (SL-1 would have been caught by `e0360b9`).

## Retrospective Feedback Report (Doc ID D14)
**Reporting persona:** Kumi Wai, Integration & CI Gatekeeper   **Scope:** Sprints P2-1, P2-2
### A. Successes
- P2-1 went green in CI on its PR head ([47006056635](https://github.com/aquilAAurum/SuperApp/actions/runs/47006056635), CodeQL 47006056592) before Nick merged PR #57.
### B. Challenges & Blockers
- CI runs on `pull_request` only (plus `main`). PR #57 was merged at `556c9b7` at 00:57 UTC, and the P2-2 commits pushed to the same branch afterwards belonged to no PR, so **no CI ran on any P2-2 commit** during the sprint. Every P2-2 report says "local only", and the sprint-close task still assumed PR #57 was open.
### C. Proposed Improvements
- Open the sprint PR as a draft at kickoff and check `gh pr view --json state` before any "update the PR" step; never push new sprint work to the head branch of a merged PR.

## Retrospective Feedback Report (Doc ID D14)
**Reporting persona:** Theo, Release & SRE   **Scope:** Sprints P2-1, P2-2
### A. Successes
- D12 for v0.1.0 is complete wherever the repository can answer; the deploy and subapp-sync scripts let Nick deploy with three commands ([D13](D13_Sprint_Review.md) §6).
### B. Challenges & Blockers
- v0.1.0 is not tagged: it waits for P2-1 D10, the signing secrets and decisions D-1/D-2. Once the P2-2 PR merges, `main`'s tip carries API 1.6, so the v0.1.0 tag must go on `cc69c1a` (the PR #57 merge), not on the tip.
### C. Proposed Improvements
- D12 names the exact SHA to tag as soon as the release scope is merged, not "a SHA on `main`".

From: Janus (assembled; each section by the named persona)
