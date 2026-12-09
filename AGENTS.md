# Agent Operating Instructions (SuperApp)

Thin adapter for AI coding agents of any vendor. It points to sources of truth and copies none of them.

**Governance:** this repo is an app built under **Core v4** from [`aquilAAurum/reimagined-bassoon`](https://github.com/aquilAAurum/reimagined-bassoon), pinned at commit `a1e54e3` (see [ADR-001](docs/adr/ADR-001_Adopt_Core_v4.md)). Core documents live there, not here.

1. **Identify your persona.** Read `core/personas/<you>.md` in reimagined-bassoon. Its `gate_contract` lists your outputs and how each one is verified. Don't act outside your persona.
2. **Load the Project Profile:** [`project-profile.md`](project-profile.md). It holds every product-specific value (brand, input model, platform, data, environments, hardening status).
3. **Read the product spec contracts before code:** `packages/contracts` is the source of truth for the bridge API. Change the schema first, then the SDK, then the shell handler.
4. **Find the current state** of the work item from its `state:*` PR label, then read Core's `core/workflow/state-machine.md`.
5. **Follow Core templates** (`core/governance/comm-templates.md`) and Doc IDs (`core/governance/doc-registry.md`). This repo's docs are in `docs/`.
6. **Evidence, not claims (CORE-01).** Link CI runs and commit SHAs. Never report a check as passing without the run link.
7. **Before pushing**, run the checks locally:
   ```bash
   corepack enable && pnpm install --frozen-lockfile
   pnpm check            # Step 0, lint, typecheck, unit tests
   pnpm test:e2e         # Playwright + axe-core (hermetic)
   ```
   The PocketBase integration test and the Android build run in CI (`.github/workflows/ci.yml`).
8. **Architecture rules are lint errors**, not suggestions: native plugins only in `apps/shell/src/native/CapabilityBroker.ts`; server calls only in `apps/shell/src/server/`; subapps import only `@superapp/sdk`; no `innerHTML`/`alert`.
9. **Shipping a subapp change** (ADR-009): bump its version, run `pnpm publish:subapp <id>`, commit `published/` with the source. No APK is needed unless the shell, bridge or Android project changed.
10. **Never** skip, disable or quarantine a test to get green, weaken a Hardening Baseline control, or add an Android permission ahead of its feature. **Merge & CLI policy (Nick, 2026-12-07 / Core ADR-005):** the orchestrator may rebase and merge **Dependabot** PRs autonomously once all required CI checks are green; any **agent-generated PR** requires Nick's explicit authorization in chat before merging (or Nick merges); CLI commands for updating PowerShell deploy scripts and APK files run with Nick's permission and direction.
11. **New-subapp & PocketBase pre-flight checklist (Phase 2 Close-Out `D15`):** whenever adding a subapp or server hook: (a) add `--filter @superapp/subapp-<id>` to `apps/shell/package.json` `build:builtins` and its collection prefix to `FakeOpsServer` (`apps/shell/tests/support/fake-ops-server.ts`); (b) list any server-derived collection in BOTH `SERVER_DERIVED` (`server/pb_hooks/lib/ops.js`) and `READ_ONLY_COLLECTIONS` (`apps/shell/src/sync/handlers.ts`); (c) decode PocketBase JSVM `json` fields via `rec.getString(name)` + `JSON.parse` (never raw `publicExport()`, see `server/pb_hooks/lib/pb-store.js:4-22`); (d) use dirty-collection-only `sa.data.subscribe` and defer startup writes when `openedBy !== 'shell'` (`T-66`); (e) never use HTML `<datalist>` in subapps (broken overlay in Android WebView `srcdoc`); (f) run `links.spec.ts` + `updates.spec.ts` alongside the new subapp's E2E spec before pushing.
