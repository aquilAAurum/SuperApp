# Eval case: Pre-flight credited to a persona that did not run it

| Field | Content |
| :--- | :--- |
| `persona` | qz |
| `state` | 1_PRD |
| `trigger` | Nick review 2026-12-02 (agent comparison approved) |
| `input` | Nick's prompt of 2026-12-02: review the redesign spec drafts and the Stride DevOps PRD, plan the next phase of sprints |
| `bad_output` | 07a6a1e: Sprint P2-1 D01 §1 'The pre-flight was run by Qz … Jules confirms' when one agent ran every check |
| `fixed_output` | Rule in reimagined-bassoon 915cdb9 (Qz 4.1.0): name who actually ran each check |
| `Human_Preference_Rating` | YES (Nick approved the change) |
| `lesson` | Never record a check, review or sign-off as done by a persona that did not do it; say when one agent plays several. |
