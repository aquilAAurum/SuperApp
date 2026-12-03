# Eval case: PRD missing sections its own gate requires

| Field | Content |
| :--- | :--- |
| `persona` | qz |
| `state` | 1_PRD |
| `trigger` | Self-review against Qz gate contract 2026-12-02 |
| `input` | Nick's prompt of 2026-12-02: review the redesign spec drafts and the Stride DevOps PRD, plan the next phase of sprints |
| `bad_output` | 07a6a1e: SA-2026-012 Stride has no KPI section and no Input Model section |
| `fixed_output` | Gate Self-Check table in reimagined-bassoon 915cdb9 (Qz 4.1.0). The Stride PRD itself is not fixed yet: Stride is deferred, so the sections are added when it is scheduled |
| `Human_Preference_Rating` | YES (Nick approved the change) |
| `lesson` | End every PRD with the Gate Self-Check table; a missing row blocks handoff. |
