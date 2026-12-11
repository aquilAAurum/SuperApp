# Contacts subapp (`contacts`)

Supra Contacts on the phone (SA-2026-007; Supra---Contacts plan P2). Reads the `contacts_*`
collections from the shell's local mirror, so everything works offline.

| Screen | What it does |
| :-- | :-- |
| Today | Overdue and due within 7 days (due = next touch, else latest touch + cadence; the interaction log counts as a touch), then birthdays, anniversaries and dated events in the next 30 days. **Stale and at risk** (3–5 people in a daily seeded order; swipe, *Not today* or `Delete` hides one until tomorrow) and **Quick updates** (one-tap organizations, connections and Mini PC org facts, each dismissable). |
| People | Search names, aliases, titles, organisations, emails, phones and locations; filter people / organisations / roles, projects, events. **+ Add** a person, company, project or event; **Select to change cadence** moves many people at once (filter by current cadence). |
| Card | Reach (emails, phones, links), **Profile** (the migrated YAML fields in their order, live values for the ones the app keeps), details, relationships and backlinks, shared background (warm intros), timeline, notes. **Edit** (name, title, organisation, level, email, phone, every YAML field) and **Log a touch** for people; **+ Add linked…** on every card. A person can have several current organizations (*Also works at*), and the **Log** row logs a Meeting, Call, Message, Email or Note in one tap (Undo, optional note). |
| Graph | The Supra---Contacts graph viewer (vendored in `src/viewer/`, see its README) over the same records: shaded nodes with spacing, *Introductions* (people two steps away), *Open card*, *Edit* and *+ Add linked…*. |
| Settings | Sending accounts, contexts, **Reach-out cadence** (everyone Off in two taps), phone import, export, vault. |

Calendar (shell event sheet): attendees match by email, or by a name only one contact has; a name match's
*Card* offers to add the address (`/person/:id?add_email`), and *Add or update* (`/new?name&email`)
suggests existing people before making a new one.

Writes go through `sa.data.*` (outbox → `/api/sa/ops`). Until the vault is cut over, the next
`supra-contacts push` replaces edits made here; the app shows a banner while that is true.

```bash
pnpm --filter @superapp/subapp-contacts dev     # standalone (dev mock, empty data)
pnpm --filter @superapp/subapp-contacts build   # single-file build, packed into the shell's builtins
```

Tests: `src/model.test.ts` (reach-out math, dates, search incl. 5 000-person timing, links, graph
shape, edit validation), `src/viewer.test.ts` (vendored copy pinned), and
`apps/shell/tests/e2e/contacts.spec.ts` (inside the shell: Today, search, card, log a touch and edit
through the ops route, graph, axe-core).
