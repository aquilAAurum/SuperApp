[Peer Review / Architecture Auditor] - [Jane]
[[CONTEXT: core/personas/jane.md, project-profile.md, docs/features/SA-2026-014_The_Aerie.md §17, THREAT_MODEL.md T-55]]
To: Janus (Workflow Manager)

## Peer Review Report: Q-8 digest redirect fix and R0 validators, SA-2026-014 (Doc ID D08)

> Prepared by Claude acting as Jane (Core v4 persona, D08 producer). **Independence: this review was done in the same agent session that wrote the code** (acting as Mara, then Jules), on 2026-12-06. Under Jane §2 "Independence" and ADR-002 ("same agent session or identity") it is not an independent review. It is a second-persona pass that ADR-022 #b allows for check-offs; Nick (or a human reviewer) should still read the diff on the PR before merging. Board review is deferred to the Phase 2 milestone (ADR-022 #a).

### A. Context
| Field | Value |
| :-- | :-- |
| Project / Profile | [`project-profile.md`](../../../../project-profile.md), Core v4 |
| Item | SA-2026-014 The Aerie, R0 (Track S): Q-8 fix of the digest redirect gap (T-55, PRD F-4) and the R0 validators |
| Artifact under review | Branch `ccr-c5552c86-lcrp33`, commits `7af5876` (fix), `0712f60` (validators, live run) and the fix-up commit that carries this report |
| Files | `server/pb_hooks/lib/digest-core.js`; `server/tests/unit/digest-core.test.ts`; `server/tests/integration/server.test.ts` ("news digest"); `tools/validate-aerie-feeds.mjs`, `.ps1`, `.test.mjs`; `tools/pocketbase-ci.sh`; `THREAT_MODEL.md` T-55; PRD §6, §17 |
| Evidence | **Local runs only; no CI run exists for these commits, so nothing here is claimed as passing in CI (CORE-01).** `pnpm check` steps (Step 0; lint with `--ignore-pattern '.claude/**'` because agent worktrees under `.claude/` trip the TS parser; typecheck; unit **875 passed in 69 files**). E2E (Playwright + axe-core, `--trace off`, port 4237 via a config extending `apps/shell/playwright.config.ts`): **123 passed**. PocketBase integration (`tools/pocketbase-ci.sh` with `PB_PORT`, PocketBase 0.34.2): **46 passed**. JSVM probe with the pinned binary: `sizeError`, `makeFetchText`, `fetchChecked`, `checkUrl`, `deniedAddress` and `declaresDtd` behave in goja as in Node (real `$http.send` response headers and a 3 MB body) |

### B. Summary
**Final Status: PASS with follow-ups.** No BLOCKER. One Major is a platform limitation, documented and accepted as a residual for Nick's decision (J-1). One Minor was fixed during the review (J-2). The PowerShell validator has not run anywhere yet (J-3).
**Issues found:** 7 (1 fixed, 1 Major residual, 1 Minor open, 4 Info)

### C. Learning & Preference Signal (populated by Janus after Nick's decision)
| Field | Value |
| :-- | :-- |
| Human_Preference_Rating | Pending Nick |
| Eval case | — |

### D. Findings
| ID | Component | Standard tested | Expected | Actual | Severity | Evidence / Status |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| J-1 | `digest-core.js` `pbSend` / `fetchChecked` | Q-8 brief: stop following redirects blindly; re-check every hop's scheme, host and resolved address | Each hop re-checked inside PocketBase | PocketBase 0.34.2 `$http.send` uses Go's `http.DefaultClient` (follows up to 10 redirects, no option, no final URL, no resolver, `io.ReadAll` with no limit). Confirmed from the v0.34.2 source and a probe. So in production only the first URL is checked; a listed host that turns hostile can steer one blind `GET` at the LAN, tailnet or loopback | **Major (residual)** | **Accepted residual, Nick to note** (T-55, PRD §17). Mitigations in place: strict first-hop `checkUrl` (all IP forms, non-ASCII, wildcard DNS, private suffixes), catalogue-only Aerie sources, the validator reporting every feed's redirect chain (live run: all feeds 0 hops), owner-added Aerie feeds blocked (T-80). Options to close before R2 listed in T-80 |
| J-2 | Integration "news digest" | Russ: a test must fail for the reason it names | A stored loopback `feed_url` is refused because it is an IP | The first version used `https://127.0.0.1:<port>/…`, refused for "port other than 443", so the IP rule was not what the test proved | Minor | **Fixed** in this commit: `https://127.0.0.1/api/health`, asserting `blocked url: IP address`; 46 passed |
| J-3 | `tools/validate-aerie-feeds.ps1` | CORE-01; the PS twin mirrors the Node policy | Run at least once | No PowerShell in the build environment; the script was read, kept ASCII-only (unit-checked) and its column set is unit-checked, but its redirect loop (`AllowAutoRedirect = $false`), `Get-HopProblem` and `Get-DeniedReason` have **never executed** | Minor | **Open → Nick's mini PC run** (PRD §16) is its first execution; paste the output or the error |
| J-4 | `checkUrl` on stored links | Behaviour unchanged for legitimate feeds | Same links kept | Links with non-ASCII hosts and trailing-dot hosts are now dropped (fullwidth digits normalise to IPs, so refusing non-ASCII is deliberate). None in the catalogue or the saved samples | Info | Accepted; PRD §17 records it |
| J-5 | `resolveFeed` / `feedBody` | DTD guard only on feeds | HTML discovery unaffected | Correct for HTML pages. Edge: an HTML page that contains a literal `<feed ` or `<rss ` tag and a `<!DOCTYPE html>` is now refused ("DTD not allowed") instead of being stored as a feed that never parses. Strictly better | Info | No action |
| J-6 | `deniedAddress` | Deny list completeness | Covers loopback, RFC 1918, CGNAT, link-local, metadata, ULA, mapped, NAT64, 6to4 | Also reserved/documentation and multicast. Not listed: `192.88.99.0/24` (deprecated 6to4 relay anycast) and `64:ff9b:1::/48` (local-use NAT64). Neither reaches the home network | Info | Optional follow-up for R1 S1 `feed-core.js` |
| J-7 | Validators behind a proxy | DNS check | Resolved addresses checked | In the build environment the proxy resolves names, so the live run skipped the address check and says so in the report header; the mini PC run does it | Info | Recorded in PRD §6 |

**Checked and conforming:**

- **Adversarial redirect cases** (unit, `fetchChecked` with an injected one-request `send`): hops to `127.0.0.1`, `169.254.169.254`, `10.x`, `192.168.x`, `100.64/10` (incl. `100.100.100.100`), `[::1]`, `[fd7a:115c:a1e0::1]`, `[::ffff:127.0.0.1]`, decimal `2130706433`, hex `0x7f000001`, octal `0177.0.0.1`, short `127.1`, fullwidth digits, `localhost`, `.ts.net`, `.lan`, `nip.io`, `localtest.me`, port 8090, credentials, protocol-relative `//10.0.0.1`, `file:`; each refused **before** the hop is requested (the fake server records only the first URL). Every redirect status (301, 302, 303, 307, 308). Names that resolve to private, metadata, tailnet (v4 and v6), loopback and IPv4-mapped private addresses, and a name that does not resolve. Five-hop cap; missing or malformed `Location`.
- **Legitimate behaviour:** relative, protocol-relative and cross-host public redirects followed with hops and final URL reported; every catalogue URL and digest starter passes `checkUrl`; the five real Milford samples parse with public `https` links and no DTD.
- **Size and DTD:** declared `Content-Length` over 1 MB and a body over 1 MB are refused before `toText` runs (spy); billion laughs, external `SYSTEM` entity and a legacy RSS 0.91 `DOCTYPE` are refused; a `<!DOCTYPE html>` inside CDATA passes; HTML discovery still works.
- **Logs and errors:** `last_error` carries a generic reason (`blocked url: IP address`, `redirect refused: …`, `DTD not allowed`), never a URL or content; the `digest.refreshed` log still carries counts only (HB-DATA-03).
- **Architecture:** JSVM code stays ES5-style CommonJS; pure rules are unit-tested in Node and the adapter is injectable (`makeFetchText`, `resolveFeed(src, fetch)`); the validators import the same policy (`createRequire`) instead of copying it; the PowerShell twin mirrors it.
- **CI impact:** `tools/pocketbase-ci.sh` defaults `PB_PORT` to 8090, so the CI job is unchanged. No new dependency, permission or bridge method.

### E. Coach Bill's notes on the flow (ADR-022)
- **Worked:** reading the pinned PocketBase source and probing the binary before designing turned a guessed design ("disable redirects") into a measured one and an honest residual. Sharing one policy module between the server and the validators avoided a second, drifting implementation.
- **Slowed us:** a stray `npx prettier --write` reformatted three files (the repo has no Prettier config); the edits were replayed onto clean files before committing. Rule for next time: no formatter the repo does not configure.
- **Watch:** the same session wrote and reviewed this; J-3 shows what that misses (nothing ran the PowerShell). Nick's mini PC run is the real check.
