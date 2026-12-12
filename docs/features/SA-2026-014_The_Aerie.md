# Feature Name: The Aerie (`aerie`), a Milford, MA local hub built on RSS

- **Feature ID:** SA-2026-014
- **Doc ID:** D02 (PRD)   · **Producer:** Qz   · **Consumers:** Nick (decisions §15), Anansi (D03, Appendix B), Mara (D04 rows, Appendix C), Russ (D09 mapping, §9), Jules (R0 spike), Janus
- **Version:** 0.5   · **Status:** Approved (Nick, 2026-12-06: every §15 recommendation accepted)   · **Date:** 2026-12-06
- **Owner(s):** Qz (content), Nick (approval)   · **T-Shirt Size:** R0 S (no app code), R1 M (server slice plus subapp slice), R2 M
- **Requested by:** Nick, brief of 2026-12-06 (relayed to the agent): write a PRD for "The Aerie" that uses RSS feeds for news instead of Milford Scout's AI approach; use Scout as a reference without inheriting its decisions; prepare and validate the feeds, adding any credible ones the agent knows.
- **Scope confirmation:** the brief names the deliverables (this PRD, the feed catalogue, two validator scripts) and asks for the platform and the name to come back as questions. Nick gave the agent autonomy on 2026-12-06 to hand work to personas for check-offs, so no separate scope check was run (Qz §2), recorded here. **Only R0 is in scope.** On 2026-12-06 Nick approved every §15 recommendation (Q-1..Q-9, recorded in §15). That fixes the platform (a), the name and the R0 work, including the digest redirect fix as Track S (Q-8). R1 is decided at the P2-5 close (Q-3); this PRD does not change the approved Phase 2 plan.
- **How this was written:** one agent, acting in turn as Qz (this PRD), Anansi (Appendix B, a minimal D03), Mara (Appendix C, proposed threat rows), Russ (§9 test mapping) and Janus (log entry). The same agent checked every statement about Supra against the repository at `origin/main` `ba5b241` and read the Scout code in `/home/user/milford-scout`. No other session or persona has reviewed it. Board review (Priya's §D delta and the MRB) is deferred to the Phase 2 milestone review ([ADR-022](../adr/ADR-022_Sprint_Review_Workflow.md) #a).
- **Depends on:** [ADR-014](../adr/ADR-014_Digest_Sources.md) (digest sources and fetcher), [ADR-015](../adr/ADR-015_Notification_Policy.md) (channels, quiet hours, budget), [ADR-017](../adr/ADR-017_Packaged_Food_Lookup.md) (server proxy pattern), [ADR-003](../adr/ADR-003_Subapp_Isolation_Srcdoc_CSP.md) (sandbox, `connect-src 'none'`), [ADR-005](../adr/ADR-005_Restore_Op_And_14_Day_Purge.md) (purge), [ADR-009](../adr/ADR-009_Subapp_Updates_By_Pull.md) (publishing), [ADR-011](../adr/ADR-011_Today_Home_Agenda_Contract.md) / [ADR-012](../adr/ADR-012_Today_v2_Refresh.md) (glances and agenda), THREAT_MODEL T-44, T-48, T-55, T-60, T-75.

## 1. Executive summary

### 1.1 Problem

Nick wants one place to see what is happening in Milford: town notices and alerts (parking bans, road work, water notices), public meetings and their agendas, local news and community events. Today that means visiting the Town site, the library site, two newspapers and YouTube.

Two earlier attempts each cover part of it:

- **Milford Scout** (Google AI Studio app, §3) asks Gemini with Google Search to "find news and events in Milford" and stores the JSON it returns. The results can't be reproduced, items can be invented or misdated, and the API key and a second backend (Firebase) live outside Supra.
- **Supra's news digest** ([ADR-014](../adr/ADR-014_Digest_Sources.md)) already fetches owner-listed RSS feeds on the mini PC, but it keeps only the **two newest headlines** as Today glances. It stores no items, uses no conditional requests, and has no town, meeting or alert feeds.

### 1.2 Solution

**The Aerie** reads a curated set of public RSS and Atom feeds for Milford on the mini PC, keeps a short, deduplicated, text-only record of each item, and shows it in a Supra subapp. It has sections for Town, News and Meetings in R1, and Events in R2. Each item links out to its source. Town Alert Center items can push a notification. It reuses and extends the digest's fetcher instead of adding a second one, so Today's two headlines and The Aerie come from the same pipeline. AI chat and AI summaries are out of scope (Nick); Shop & Eat is Later (§5).

**Platform (Q-1, decided 2026-12-06): (a), a Supra subapp with server-side RSS ingestion.** A public web app is not planned; the stored items don't depend on the platform, so (c) stays possible later if R1's KPIs justify it.

### 1.3 KPIs

| ID | KPI | Target | Source |
| :-- | :-- | :-- | :-- |
| K1 | R1 sources `working` | ≥ 90 % of R1 sources over any 7 days | `aerie_feeds.status` history (server log counts) |
| K2 | Town alert freshness: Alert Center item published → stored on the server | Median ≤ 15 min, 24 h a day | `fetched_at − published_at` per alert (numbers only in logs) |
| K3 | Alert push delay outside quiet hours | ≤ 15 min after publication, 0 pushes for an item already pushed | Unit `aerie-core.test.js`; D10 on the Pixel |
| K4 | Duplicate stories shown (same story from a native feed and Google News, or twice in one feed) | < 2 % of items on a 7-day sample | Unit dedupe cases; R1 D10 sample review (Russ) |
| K5 | Polite polling: polls answered `304 Not Modified` for sources that send validators | ≥ 80 %; total feed traffic < 20 MB a day | Per-source counters on `aerie_feeds` |
| K6 | Open The Aerie to a readable list, cold, signed in | < 2 s (Profile magic moment), also offline | D10 on the Pixel (Diagnostics → Last start) |
| K7 | Outbound feed requests that carry owner identity (name, email, cookies, Referer, Contacts data, a personal query) | 0 | Unit request-builder test (T-83); Profile KPI 4 in spirit |
| K8 | Links opened that are not `https:` or that carry known tracking parameters | 0 | Unit link normaliser; E2E launcher spy |

### 1.4 Hypothesis

A few official and press feeds, polled politely and deduplicated, cover most of what a resident needs to know each day. They do it more reliably than an AI search, at no running cost, and with every item traceable to its source.

## 2. What exists in Supra (reuse map and findings)

Verified against `origin/main` `ba5b241` on 2026-12-06.

| Existing piece | Where | How The Aerie uses it | Finding |
| :-- | :-- | :-- | :-- |
| News digest: `digest_sources`, cron every 30 min 07:00–22:00, RSS/Atom parser, feed discovery, YouTube channel feeds, two headline glances | `server/pb_hooks/lib/digest-core.js`, `digest.pb.js`, migration `1766000000_digest_sources.js`, `apps/shell/src/ui/DigestSettings.svelte` | **One fetcher.** `digest_sources` becomes the single source table (new fields, §8.1); the fetch and parse code moves to a shared `lib/feed-core.js`; items are stored once in `aerie_items`; the digest picks its two headlines from stored items with the ADR-014 §4.2 rules unchanged | F-1 no conditional GET (every poll downloads the full feed); F-2 the 1 MB cap is checked after the whole body is in memory (still true: PocketBase reads the body before returning; §17 adds the `Content-Length` check); F-3 the parser does not refuse a DOCTYPE (regex parsing means no entity expansion, but nothing records it; fixed in §17: "DTD not allowed"); F-4 `safeUrl` checks the typed URL only, so **redirects are not re-checked** (gap in T-55; Q-8 fix 2026-12-06, §17, with a documented residual inside PocketBase); F-5 Milford TV and Local Raydio channel ids are resolved only at first run (verified by the R0 live run, §6); F-6 one shared 30-minute interval for every feed |
| Weather: NWS forecast and alerts, Milford fallback (42.14, −71.52), generic User-Agent `Supra-weather/1.0 (self-hosted)`, conditional `If-Modified-Since` | `server/pb_hooks/lib/weather-core.js` | NWS warnings stay Weather's (not duplicated). The Aerie copies the UA style and the conditional-request helper, and needs **no location**: the town is fixed in settings (`Milford, MA`) | Town Alert Center notices (parking bans, water) complement NWS warnings; they don't replace them |
| Contacts "Milford" professional context (`Email from Milford (Outlook)`) | `subapps/contacts/src/model.ts` | **Not used** in R1 or R2. No Contacts data ever reaches a feed query or the server pipeline | The owner has a professional Milford context, so The Aerie stays read-only (it never posts or comments) and its requests never identify him. Matching meeting agendas to Milford-context people is a Later idea, phone-only, and needs Nick and Priya (T-87) |
| EatWell packaged foods: server proxy, fixed host, normalised and bounded data, cache with retention, app-named UA, no content in logs | [ADR-017](../adr/ADR-017_Packaged_Food_Lookup.md), `lib/food-core.js` | Same pattern: the catalogue is the host allowlist, items are normalised to plain text with caps, and retention is explicit | None |
| Sandbox: subapps have no network, read data from the encrypted mirror, open links through `launcher.open` (`https:` allowlist, T-44) | ADR-003, `apps/shell/src/launcher/external.ts` | The subapp reads `aerie_*` from the mirror (works offline) and opens items through `launcher.open` | **F-7 `launcher.open` caps `target` at 128 characters** (`packages/contracts/src/methods.ts`, `str(128)`). Many article URLs, and every Google News redirect link, are longer. Today's shell-side news links aren't affected. See RAID I-3 and AE-12 |
| Notifications: ntfy push from the server, channels, quiet hours 22:00–07:00, nudge budget (one per app per 3 h) | ADR-015, `lib/notify-core.js` | Town alerts push through `pushToOwner` on the `nudges` channel with the quiet-hours hold (Q-4) | Only Weather is exempt from the nudge budget; an exemption for town alerts would need an ADR-015 amendment |
| Server-derived synced collections (hooks-only writes, owner-only reads, mirrored to the phone) | `weather_alerts`, `weather_snapshots` (T-60) | `aerie_items` and `aerie_feeds` follow the same pattern | Jules confirms in R0 that server-derived rows reach the mirror the way Weather's do |
| Deep links | SA-2026-005 (API 1.6) | `superapp://aerie/item/:id` (path only, so API 1.5 shells accept it); alert pushes and Today tiles use it (T-75: own app only) | None |

## 3. Milford Scout as a reference (keep, drop and why)

Scout is reference only (Nick). Read on 2026-12-06 from `/home/user/milford-scout`: React 19 + Vite, Firebase Auth/Firestore/Functions, `curateContent` and `chatWithScout` Cloud Functions calling Gemini (`@google/genai`), tabs for News, Events and Shop & Eat, an admin dashboard, `Hawk_Persona.md` ("Milford Aerie"), and Firebase project `milford-aerie`.

| Scout element | Verdict | Why |
| :-- | :-- | :-- |
| Tabs for News, Events and Shop & Eat | **Keep the idea**, reshaped | Becomes Town, News, Meetings (R1), Events (R2), Shop & Eat (Later). Town and Meetings are the highest-signal civic content, and Scout had neither |
| Source research in `resources.ts` (police news, Patch, chamber events, library calendar, schools, MyFM, restaurants) | **Keep as input** | Seeds the agent-proposed rows of the catalogue (§6). The restaurant list is a possible seed for Shop & Eat (Later, Q-6) |
| Item shapes (`NewsItem`: title, summary, source, date, url; `Event`: date, location, category) | **Keep, trimmed** | Map onto `aerie_items` (§8.2). Dropped: `interestedCount`, `price`, `rating`, `isOpen`, images |
| URL dedupe (`processedUrls`) | **Keep, extended** | Becomes a canonical-URL key plus a title key for aggregator items (§7.5) |
| Name and identity ("Milford Aerie", the Hawks) | **Decided** (Q-2) | "The Aerie", launcher label "Aerie", id `aerie`, subtitle "Milford, MA". "Scout" retires with the AI approach |
| Gemini curation (`curateContent`: search grounding, JSON from the model, random ids) | **Drop** | Not reproducible or attributable; items can be invented or misdated; costs a key and a cloud function. RSS is deterministic and every item has a source |
| AI chat (`chatWithScout`) | **Drop** (out of scope, Nick) | Also: the function has no `request.auth` check, so any client can spend the key. If AI returns later, it goes through M6's server-held Claude route, never a key in a client project |
| Firebase Auth, Firestore, Functions; Google sign-in | **Drop** | A second backend and login contradict SA-C5 (server is truth), SA-C6 (tailnet only) and the brand promise "one door". Supra has PocketBase and one login |
| Admin check by comparing the signed-in email in client code (`AuthContext.tsx`) | **Drop** | Client-side authorisation. Supra is single-owner with server rules. Owner controls (hide a source, push choice) replace an admin console |
| Geolocation (`requestFramePermissions: geolocation`) | **Drop** | Milford is fixed. Weather owns location. The Aerie asks for no permission |
| Hero carousel with images, auto-rotating every 6 s | **Drop** | The subapp CSP blocks remote images (`img-src data: blob:` plus assets). Fetching images would leak the phone's IP to trackers. Auto-rotation breaks reduced motion and D-pad use. Text first |
| Mock data (picsum images, 2024 dates, unsourced ratings) | **Drop** | Unsourced numbers |
| `Hawk_Persona.md` (Firebase Studio directives) | **Drop** | Core v4 personas govern this repo (Qz, Jules). Hawk is not adopted |
| Secrets | Note for Nick | `README.md` puts `GEMINI_API_KEY` in `.env.local`. That file is gitignored and not in the checkout, which is correct. `src/firebase.ts` carries the Firebase web config, and its API key is repeated in a code comment. Firebase web keys are identifiers, not secrets, but if Scout stays deployed, restrict that key in the Google Cloud console. Nothing from Scout is copied into Supra |

## 4. Platform decision (Q-1, decided: option (a))

| Option | What it is | Cost | Delays | For | Against |
| :-- | :-- | :-- | :-- | :-- | :-- |
| **(a) Supra subapp `aerie` with server-side RSS ingestion into PocketBase** (recommended starting point) | Shared fetcher on the mini PC (extends the digest), `aerie_items` in PocketBase and the phone mirror, subapp published by pull | R1 ≈ one sprint (two slices: server, subapp); one `deploy-server.ps1`; subapp via ADR-009; **no APK for R1** (the long-link fix F-7 rides the next APK, with a fallback until then); $0 a month; threat rows T-78..T-87; one ADR (provisional ADR-023, "Aerie ingestion", amends ADR-014) | Whatever R1 displaces in the "Next" slot (§12) | Reuses the digest, ntfy, mirror, sandbox and launcher; offline; private; one login | Only Nick can use it; phone-first UI |
| (b) Standalone public web app, like Scout | Public site and hosting with its own fetcher and pages | New hosting (the mini PC must stay tailnet-only, SA-C6), so a cloud host plus domain at ≈ $0–25 a month, plus a privacy notice (HB-LEG-02 starts to apply), accessibility for the public, abuse handling, and **publisher and Google News terms for public redistribution** (not cleared) | Everything else in Supra while it is built | Neighbours could use it | A second product with its own ops and legal exposure; none of Supra's platform is reused |
| (c) Both, staged | (a) now; (b) later reads the same normalised items through an export | (a) now; (b)'s full cost later | As (a), then (b) | Keeps the public option open | (b)'s cost is only deferred. Decide it on evidence from R1 (K1, K4) |
| (d) Digest only (smallest) | Add Town News Flash and Alert Center to the digest starter list; no subapp | ≈ half a day (Track S) | Nothing | Town notices appear in Today's two headlines | No meetings, no alerts push, no history; two headlines get crowded |
| (e) Defer or don't build | Keep the digest as it is | 0 | Nothing | Phase 2 stays as planned | Scout's approach is dropped with no replacement |

**Decision (Nick, 2026-12-06, Q-1):** (a), as the first stage of (c) only if R1's KPIs justify a public version, with no work on (b) planned. Qz recommended this. Start with **R0 only** (§5), which needs no app code. Schedule R1 when Nick chooses the "Next" work after P2-5 (§12), not before P2-1's D10 passes: in-flight work finishes first (Qz §2).

## 5. Scope and release slicing

| Release | Contents | Ships as | Exit |
| :-- | :-- | :-- | :-- |
| **R0 Feed spike** (in scope now) | This PRD; the catalogue as data (`tools/aerie-feeds.json`); validators `tools/validate-aerie-feeds.ps1` (mini PC) and `tools/validate-aerie-feeds.mjs` (CI or Linux) with unit tests on saved samples; Nick runs the PowerShell validator once and pastes the table; the agent records pass or fail per feed in §6 and saves the bodies (`-SaveDir`) as test fixtures. Jules spike questions: does `$http.send` expose or stop redirects (T-80; **answered 2026-12-06: no**, §17); do server-derived rows reach the mirror as Weather's do; how big are the CivicPlus calendar and agenda feeds | Docs and tools, plus the **Q-8 digest redirect fix (Track S, T-55)**: one server deploy, no app surface | Every R1 feed PASS, CHECK or FAIL with evidence in §6: **met by the live run of 2026-12-06 12:25 UTC** (§6). **Nick's validator run on the mini PC, pasted into chat, confirms it from the production network** and updates §6 where it differs. Q-1 and Q-2 are answered (2026-12-06) |
| **R1 Town, News, Meetings (read-only)** | **S1 server:** `lib/feed-core.js` shared by the digest and The Aerie (conditional GET, per-source interval and window, backoff, DTD refusal, size and item caps, dedupe, retention); `aerie_items`, `aerie_feeds`, `aerie_settings`; Aerie starter sources (R1 rows of §6); town alert push (Q-4); `aerie/alert` Today glance while an alert is active. **S2 subapp** `aerie` 0.1.0: Town, News and Meetings lists, item sheet with link-out, sources and health, settings (sections, hidden sources, push choice), offline reading | Server deploy plus subapp publish (ADR-009); no APK | AE-01..AE-18 green; D10 rows on the Pixel; K1..K8 measured for 7 days |
| **R2 Events and follow** | Events section (Town calendar, library events), meeting dates parsed (CivicPlus calendar fields as R0 shows them); **follow a board** (Select Board, Finance Committee, School Committee …) to put its meetings on Today as FYI agenda items; saved and read state; owner-added feeds (after T-80 is closed); Jobs and Bids; schools and police news if their feeds pass | Server, subapp, possibly an APK for the `launcher.open` long-link fix if not shipped earlier | AE-20..AE-24 |
| **Later** | Shop & Eat and a business directory (Q-6: deferred, not in R1 or R2); public web app (Q-1 (c), only on R1 evidence); on-phone matching of meeting text to Milford-context contacts (T-87, Nick and Priya); AI summaries only through M6's server route (Q-7); TV layout | — | Each needs its own decision |

**Out of scope:** AI chat or summaries (Nick); scraping pages that have no feed; storing full article text or images; posting, commenting or any write to outside sites; device location; accounts on outside services; a second backend.

## 6. Feed catalogue

**Validation status: live run on 2026-12-06 12:25 UTC** with `node tools/validate-aerie-feeds.mjs --save` (Node 22, generic User-Agent `Supra-aerie-check/1.0 (self-hosted)`, redirects followed by hand with the digest's policy, 60 s timeout) from the build environment, after Nick allowed the Milford hosts (`www.milfordma.gov`, `www.milfordtownlibrary.org`, `www.milfordfreepress.com`, `news.google.com`, `www.milforddailynews.com`, `www.youtube.com`). Other hosts stay blocked by the environment's proxy and are reported as **Not reached**. Result: **PASS 13 / CHECK 6 / FAIL 11 of 30** (5 of the FAILs are Not reached). An earlier run at 12:23 UTC timed out once on #1 and #14 (both passed on retry). Resolved addresses were not checked in this run (the proxy resolves names; the mini PC run checks them). Findings that change R1:

- **No feed sends `ETag` or `Last-Modified`** (column ETag / LM / 304 is empty for every PASS). Conditional GET (§7.3) never applies to this catalogue; the `body_hash` path is what saves work, so K5's 304 target cannot be met as written (RAID I-5).
- **Redirects:** every feed answered with **0 hops**; only the library News Flash page (#4) redirects (one 302, same host). No catalogue feed crosses hosts, so the T-55 residual (§17) does not touch R1's sources today.
- **Free Press (#6–#8, #11, #21) is behind a Cloudflare challenge** (403 "Just a moment...") for the generic UA. Fallback: **#30** (Google News `site:milfordfreepress.com`). **Daily News (#10) answers 402** (paywall). Fallback: **#22**, already approved (Q-5).
- **#1 and #2 carry the same story with the same link**; cross-feed dedupe (§7.5) is needed from day one. Fixtures: `server/tests/fixtures/aerie/` (five public Town and Library feeds).
- Discovery resolved: the Town index (#15) confirms ModIDs 1, 58, 63, 65 and 76 and shows **no Jobs feed** (#16 has 0 items); the library pages (#4, #5) link to the library index (#27), which gives #18, #19 and two new feeds (#28, #29).

**R0 exit** is met by this live run. Nick's run of `tools/validate-aerie-feeds.ps1` on the mini PC is the **confirmation from the production network**: it may differ (User-Agent, Cloudflare or geo blocks, the residential IP, DNS), and it also checks the resolved addresses. Its table, pasted into chat, updates this one.

Origin: **Nick** = supplied by Nick on 2026-12-06; **ADR-014** = the digest starter list (Nick's research, 2026-11-29); **agent-proposed, unverified** = added by the agent from known platform patterns (CivicPlus module ids, WordPress `/feed/`) or from Scout's `resources.ts`. Cadence is what the agent expects for the source type, to be replaced by the validator's newest-item dates. The machine-readable copy is `tools/aerie-feeds.json` (same ids).

| # | Id | Source | URL | Type | Category / section | Expected cadence · poll | Release | Origin | Validation | Licensing / attribution |
| --: | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| 1 | `town-news` | Town of Milford, News Flash (CivicPlus) | `https://www.milfordma.gov/RSSFeed.aspx?ModID=1&CID=All-newsflash.xml` (hub `milfordma.gov/CivicAlerts.aspx`) | RSS (CivicPlus) | Town | A few a week · 30 min, 07–22 | R1 | Nick | **PASS** · 200 `text/xml` RSS 2.0 · 1 item, newest 2026-12-04 16:29 · 0 hops · no ETag/LM | Municipal notices; show title, short excerpt, "Town of Milford"; link out |
| 2 | `town-alerts` | Town of Milford, Alert Center | `https://www.milfordma.gov/RSSFeed.aspx?ModID=63&CID=All-0` (hub `milfordma.gov/AlertCenter.aspx`) | RSS (CivicPlus) | Town alerts (push) | Irregular, bursts in storms · **10 min, all day** | R1 | Nick | **PASS** · 200 `text/xml` RSS 2.0 · 1 item, newest 2026-12-04 16:29 (the same Dilla Street notice as #1, same link: cross-feed dedupe needed) · 0 hops · no ETag/LM | As #1. The only source that may push (Q-4) |
| 3 | `town-calendar` | Town of Milford, Calendar and meetings | `https://www.milfordma.gov/RSSFeed.aspx?ModID=58&CID=All-calendar.xml` (hub `milfordma.gov/calendar.aspx`) | RSS (CivicPlus calendar) | Meetings (R1), Events (R2) | Several a week · 60 min, 06–22 | R1 | Nick | **PASS** · 200 RSS 2.0 · 6 items, newest 2026-12-04 16:10 · `calendarEvent:EventDates`, `EventTimes`, `Location` present (meeting dates are parseable) · 0 hops · 5 KB | As #1. Event dates may sit in namespaced fields or the description; the validator lists the extension elements |
| 4 | `library-news-page` | Milford Town Library, News Flash page | `https://www.milfordtownlibrary.org/CivicAlerts.aspx` | HTML page (finds the RSS link) | Library | Weekly | R0 discovery | Nick | **CHECK** · 200 HTML after **1 hop** (302, same host) · advertises no `<link rel=alternate>`; links to `rss.aspx#newsFlash` → resolved by #27 to #18 | Discovery only; the feed it advertises is #18 |
| 5 | `library-agenda-page` | Milford Town Library, Agenda Center page | `https://www.milfordtownlibrary.org/agendacenter` | HTML page (finds the RSS link) | Meetings | Monthly (trustees) | R0 discovery | Nick | **CHECK** · 200 HTML, 0 hops · advertises no feed; links to `rss.aspx#agendaCenter` → resolved by #27 to #19 | Discovery only; the feed it advertises is #19 |
| 6 | `mfp-news` | Milford Free Press, News | `https://www.milfordfreepress.com/categories/news/feed/` | RSS (WordPress) | News | Daily · 30 min, 07–22 | R1 if Nick's run passes; else #30 | Nick (also ADR-014 starter) | **FAIL** · 403 `text/html`, Cloudflare "Just a moment..." challenge to the generic UA · 0 hops · **fallback #30** (Google News `site:milfordfreepress.com`) | Copyrighted; headline, ≤ 280-char excerpt from the feed's own description, "Milford Free Press"; no full text (`content:encoded` not stored); link out |
| 7 | `mfp-community` | Milford Free Press, Community announcements | `https://www.milfordfreepress.com/categories/community-announcements/feed/` | RSS (WordPress) | Community (News section filter) | A few a week · 30 min, 07–22 | R1 if Nick's run passes; else #30 | Nick | **FAIL** · 403, Cloudflare challenge (as #6) · fallback #30 (no category filter there) | As #6 |
| 8 | `mfp-arts` | Milford Free Press, Arts and education | `https://www.milfordfreepress.com/categories/arts-and-education/feed/` | RSS (WordPress) | Community | Weekly · 60 min, 07–22 | R1 if Nick's run passes; else #30 | Nick | **FAIL** · 403, Cloudflare challenge (as #6) · fallback #30 | As #6 |
| 9 | `gnews-milford` | Google News search "Milford MA" | `https://news.google.com/rss/search?q=Milford+MA&hl=en-US&gl=US&ceid=US:en` | RSS (aggregator) | News | Many a day · 60 min, 07–22 | R1 (Q-5) | Nick | **PASS** · 200 `application/xml` RSS 2.0 · 100 items, newest 2026-12-05 14:59 · 100 Google News links, 100 `<source>` tags (top sources: Patch 38, Milford Daily News 17, legacy.com obituaries 12, tributearchive 6, NBC Boston 6, MaxPreps 6) · 0 hops | **Aggregator.** Headlines belong to the publishers; personal feed-reader use only; no republishing; link out through Google's redirect link (Google sees the click); attribute the original outlet from `<source>`; no excerpt stored (the description is a list of links). Check Google's current terms before any public use (Q-1 b). "Milford MA" also matches other Milfords: the 72-hour title dedupe and native-first ranking limit the noise, and K4 tracks it |
| 10 | `mdn` | Milford Daily News (Gannett) | `https://www.milforddailynews.com/section/feed` | RSS (Gannett) | News | Daily · 60 min, 07–22 | No; #22 instead | ADR-014 | **FAIL** · **402** (paywall; body "Access Restricted") · 0 hops · **fallback #22** (Google News `site:milforddailynews.com`, PASS) | Copyrighted, often metered; headline and link only. If it fails, #22 covers it through Google News |
| 11 | `mfp-sports` | Milford Free Press, Sports | `https://www.milfordfreepress.com/categories/sports/feed/` | RSS (WordPress) | News | A few a week · 60 min | R2 | ADR-014 | **FAIL** · 403, Cloudflare challenge (as #6) · fallback #30 | As #6 |
| 12 | `milford-tv` | Milford TV (YouTube `user/MyMilfordTV`) | `https://www.youtube.com/user/MyMilfordTV` → `…/feeds/videos.xml?channel_id=<UC…>` | Atom (YouTube), channel id resolved from the page | Meetings (recordings) | Several a week · 120 min | R1 | ADR-014 | **PASS** · YouTube page → channel id `UCDLGK0i4xf5qqHxdohy8Mng` → Atom, 15 entries, newest 2026-12-04 21:22 · 0 hops (F-5 closed) | Link out to YouTube; title only; thumbnails not fetched |
| 13 | `local-raydio` | Local Raydio (YouTube `@LocalRaydio`) | `https://www.youtube.com/@LocalRaydio` | Atom (YouTube) | Community | Irregular · 120 min | R2 | ADR-014 | **PASS** · channel id `UCTdvqBrWgImytR7wLZY8NtA` → Atom, 15 entries, newest 2026-12-03 23:43 · 0 hops | As #12 |
| 14 | `town-agendas` | Town of Milford, Agenda Center | `https://www.milfordma.gov/RSSFeed.aspx?ModID=65&CID=All-0` | RSS (CivicPlus) | Meetings | Several a week; the Open Meeting Law requires notice 48 h ahead (excluding weekends and holidays) · 60 min, 06–22 | R1 | **agent-proposed, unverified** | **PASS** · 200 RSS 2.0 · 12 items, newest 2026-12-04 16:10 · ModID 65 confirmed by #15 (also 48 per-board feeds, `CID=<Board>-<n>`) · 0 hops | As #1; links go to agenda PDFs (opened in the browser, never fetched by Supra) |
| 15 | `town-rss-index` | Town of Milford, RSS index page | `https://www.milfordma.gov/rss.aspx` | HTML page | Discovery | — · weekly re-check | R0 discovery | **agent-proposed, unverified** | **PASS** · 200 HTML · confirms module ids: 1 News Flash, 51 Blog, 53 Photo Gallery, 58 Calendar (+ `Main-Calendar-14`, `Town-Events-24`), 63 Alert Center (14 categories), 65 Agenda Center (49 feeds), 76 Bids. **No ModID 66 (Jobs)** · 0 hops | Lists the real CivicPlus module ids; it confirms or corrects #14, #16 and #17 |
| 16 | `town-jobs` | Town of Milford, Job postings | `https://www.milfordma.gov/RSSFeed.aspx?ModID=66&CID=All-0` | RSS (CivicPlus) | Town (jobs) | A few a month · daily 06:30 | Dropped unless Nick finds a Jobs feed | **agent-proposed, unverified** (module id from the CivicPlus pattern) | **CHECK** · 200 RSS 2.0, **0 items**; ModID 66 is not on the Town's RSS index (#15), so the module id is wrong or Jobs has no feed | As #1 |
| 17 | `town-bids` | Town of Milford, Bid postings | `https://www.milfordma.gov/RSSFeed.aspx?ModID=76&CID=All-0` | RSS (CivicPlus) | Town (bids) | A few a month · daily 06:30 | R2 | **agent-proposed, unverified** (module id uncertain) | **PASS** · 200 RSS 2.0 · 50 items, newest 2026-12-03 13:47 · ModID 76 confirmed by #15 · 0 hops | As #1 |
| 18 | `library-news` | Milford Town Library, News Flash | `https://www.milfordtownlibrary.org/RSSFeed.aspx?ModID=1&CID=All-newsflash.xml` | RSS (CivicPlus) | Library (Town section in R1, Events in R2) | Weekly · 120 min | R1 | **agent-proposed, unverified** (pattern from Nick's hub page #4) | **PASS** · 200 RSS 2.0 · 2 items, newest 2026-12-02 14:03 · confirmed by #27 · 0 hops | Library notices; link out |
| 19 | `library-agendas` | Milford Town Library, Agenda Center | `https://www.milfordtownlibrary.org/RSSFeed.aspx?ModID=65&CID=All-0` | RSS (CivicPlus) | Meetings | Monthly · 120 min | R1 | **agent-proposed, unverified** (pattern from Nick's hub page #5) | **CHECK** · 200 RSS 2.0, 0 items today (valid, empty); ModID 65 confirmed by #27 · 0 hops | As #14 |
| 20 | `library-events` | Milford Town Library events calendar (Assabet Interactive) | `https://milfordtownlibrary.assabetinteractive.com/calendar/` | HTML page (looks for a feed) | Events | Weekly · 120 min | R2 | **agent-proposed, unverified** (from Scout `resources.ts`) | **Not reached** · this host is still blocked by the build environment's proxy (request cancelled) · candidate replacement: #28 (library CivicPlus calendar) | Link out. If no feed is advertised, it stays out (no scraping) |
| 21 | `mfp-all` | Milford Free Press, all posts | `https://www.milfordfreepress.com/feed/` | RSS (WordPress) | News | Daily | Fallback only | **agent-proposed, unverified** | **FAIL** · 403, Cloudflare challenge (as #6) · fallback #30 | As #6; used only if the category feeds fail |
| 22 | `gnews-mdn` | Google News `site:milforddailynews.com` | `https://news.google.com/rss/search?q=site:milforddailynews.com&hl=en-US&gl=US&ceid=US:en` | RSS (aggregator) | News | Daily · 60 min, 07–22 | R1 (Q-5: both Google News queries, ranked below native feeds) | **agent-proposed, unverified** | **PASS** · 200 RSS 2.0 · 100 items, newest 2026-12-04 09:29 · sources: `data.milforddailynews.com` 67 (data pages), `www.milforddailynews.com` 31 · 0 hops · R1 filter: keep `www.` sources only | As #9 |
| 23 | `schools` | Milford Public Schools | `https://www.milfordpublicschools.com/` | HTML page (looks for a feed) | Schools | Weekly · 120 min | R2 | **agent-proposed, unverified** (from Scout) | **Not reached** · host still blocked by the build environment's proxy · Nick's run decides | Public notices; link out; out if no feed |
| 24 | `police` | Milford Police Department, News | `https://www.milfordpolice.org/news` | HTML page (looks for a feed) | Town alerts | Weekly · 60 min | R2 | **agent-proposed, unverified** (from Scout) | **Not reached** · host still blocked by the build environment's proxy · Nick's run decides | Link out; never pushes (only #2 pushes) |
| 25 | `patch` | Patch, Milford MA | `https://patch.com/massachusetts/milford-ma` | HTML page (looks for a feed) | News | Daily | R2 | **agent-proposed, unverified** (from Scout) | **Not reached** · host still blocked by the build environment's proxy · Patch already appears through #9 (38 of 100 items) | Copyrighted; headline and link only |
| 26 | `chamber` | Tri-County Regional Chamber, Events | `https://www.tricountychamberma.org/events` | HTML page (looks for a feed) | Events | Weekly | R2 | **agent-proposed, unverified** (from Scout) | **Not reached** · host still blocked by the build environment's proxy · Nick's run decides | Link out; out if no feed |
| 27 | `library-rss-index` | Milford Town Library, RSS index page | `https://www.milfordtownlibrary.org/rss.aspx` | HTML page | Discovery | — · weekly re-check | R0 discovery | **agent-proposed** (from the links on #4 and #5) | **PASS** · 200 HTML · lists ModID 1 News Flash (#18), 58 Calendar (#28), 63 Alert Center (#29), 65 Agenda Center (#19), 76 Bids · 0 hops | Discovery only |
| 28 | `library-calendar` | Milford Town Library, Calendar (CivicPlus) | `https://www.milfordtownlibrary.org/RSSFeed.aspx?ModID=58&CID=All-calendar.xml` | RSS (CivicPlus calendar) | Events | Weekly · 120 min | R2 | **agent-proposed** (resolved from #27) | **CHECK** · 200 RSS 2.0, 0 items today (valid, empty) · 0 hops | As #18 |
| 29 | `library-alerts` | Milford Town Library, Alert Center | `https://www.milfordtownlibrary.org/RSSFeed.aspx?ModID=63&CID=All-0` | RSS (CivicPlus) | Library | Irregular · 120 min | R2 | **agent-proposed** (resolved from #27) | **CHECK** · 200 RSS 2.0, 0 items today (valid, empty) · 0 hops | As #18; never pushes (only #2 pushes) |
| 30 | `gnews-mfp` | Google News `site:milfordfreepress.com` | `https://news.google.com/rss/search?q=site:milfordfreepress.com&hl=en-US&gl=US&ceid=US:en` | RSS (aggregator) | News | Daily · 60 min, 07–22 | R1 if #6–#8 still fail on Nick's run (fallback, Q-5 pattern) | **agent-proposed** (fallback for the Cloudflare block) | **PASS** · 200 RSS 2.0 · 100 items, newest 2026-12-05 02:51 (results are relevance-ordered: the newest-first window is small, 3 items in 7 days with `when:7d`) · 0 hops | As #9 |

Not in the catalogue, on purpose: NWS alerts (Weather owns them); Facebook pages (no public feed; scraping is out); third-party feed generators (rejected in ADR-014 §4.1); MetroWest Daily News (Gannett; Google News covers it if Nick wants it, as a `site:` query like #22).

## 7. Ingestion design (server, mini PC)

### 7.1 One pipeline

`lib/feed-core.js` (pure rules, unit-tested in Node) plus a thin PocketBase adapter replaces the fetch and parse half of `digest-core.js`. A cron every 5 minutes picks the sources that are due (`next_fetch_at ≤ now`), fetches each with a conditional GET, parses, normalises, dedupes and upserts `aerie_items`, then updates `aerie_feeds` and `digest_sources`. The digest's `pickHeadlines` then reads News-section items from `aerie_items` instead of fetching on its own; ADR-014 §4.2 (one per source, 48 h, two headlines) is unchanged. Sources the owner lists in Settings → Digest keep working and are digest-only unless marked for The Aerie (R2).

### 7.2 Poll schedule

| Class | Interval | Window (mini PC local time) | Notes |
| :-- | :-- | :-- | :-- |
| Town alerts (#2) | 10 min | All day | Pushes still respect quiet hours (§7.8) |
| Town news, Free Press (#1, #6–#8) | 30 min | 07:00–22:00 | Same cadence as the digest today |
| Meetings and calendar (#3, #14, #19) | 60 min | 06:00–22:00 | Agendas are posted at least 48 h ahead |
| Google News and Gannett (#9, #10, #22) | 60 min | 07:00–22:00 | Politeness toward Google; never faster |
| YouTube, library (#12, #13, #18, #20) | 120 min | 07:00–22:00 | |
| Jobs and bids (#16, #17) | Daily 06:30 | — | |
| Discovery pages (#4, #5, #15) | Resolved once; re-checked weekly or when the feed fails | — | They are never shown as items |

Each interval carries ±10 % jitter. `429` and `503` honour `Retry-After` (capped at 24 h); otherwise the interval doubles per failure up to 24 h. After 5 consecutive failures the source is `failing`, shown in Sources, and retried every 6 h. `Cache-Control: max-age` longer than the interval is honoured.

### 7.3 Conditional GET

Each source stores the `ETag` and `Last-Modified` from its last `200`. The next poll sends `If-None-Match` and `If-Modified-Since`. A `304` updates only `last_checked` and the 304 counter. If a server sends neither validator, the SHA-256 of the body is compared with `body_hash`, and an unchanged body is not parsed. The validator reports which feeds answer `304` (column "ETag / LM / 304").

### 7.4 Safe parsing

- **No DTD processing.** PocketBase's JSVM has no XML parser; extraction stays tokenizer/regex-based as in `digest-core.js`. A body whose prologue holds `<!DOCTYPE` or any `<!ENTITY` is **refused** (`failing`, "DTD not allowed"), never expanded: no XXE, no billion laughs. Only the five XML entities and bounded numeric references are decoded; references to control characters, surrogates or code points above U+10FFFF are dropped.
- **Size:** `Content-Length` above 1 MB is refused, and so is a body above 1 MB, before it is turned into text. PocketBase 0.34.2 reads the whole body before `$http.send` returns, so neither check stops the download itself; the 10 s timeout bounds it (RAID I-1, §17). Calendar feeds may get 2 MB if R0 shows they need it.
- **Count and length caps:** ≤ 200 items processed per response; title ≤ 300 characters; excerpt ≤ 280 characters of plain text from `description` or `summary` (never `content:encoded`); source names ≤ 60.
- **Plain text only:** entities decoded, then tags stripped until stable (the existing `decode` loop), then control characters and bidi overrides (U+202A–U+202E, U+2066–U+2069) removed. The subapp renders with `textContent` (HB-SEC-04).
- **Links:** only `https:` with a host and no credentials; `javascript:`, `data:`, `intent:` and plain `http:` are dropped (the item stays, without a link). Hosts are stored lowercase, and internationalised hosts are shown in `xn--` form. Known tracking parameters are removed (§7.5).
- Parse errors are logged as source id and error class, never content.

### 7.5 Dedupe

1. **Canonical URL:** lowercase the host, drop `www.`, drop the fragment and a trailing slash, sort the remaining query parameters, and remove tracking parameters: `utm_*`, `fbclid`, `gclid`, `dclid`, `msclkid`, `mc_cid`, `mc_eid`, `_hsenc`, `_hsmi`, `igshid`, `ref`, `ref_src`, `cmpid`, `ocid`, `itm_*`, `at_*`, and `oc` on Google links. CivicPlus ids (`AID`, `EID`, `ID`) are kept.
2. **Within a feed:** `guid` or Atom `id` first, then the canonical URL.
3. **Google News items** (`news.google.com/rss/articles/…`) are **never resolved**: following the link would contact Google per article, and newer links need JavaScript. Their key is `sha256(publisher host from <source url> | normalised title)`. The normalised title is lowercase, with the trailing " - <Source name>" removed and punctuation and spacing collapsed.
4. **Across feeds:** a native item computes the same title key with its own host. When an aggregator item matches a native item within 72 h, **the native item is kept** (ranking: official Town and library sources, then press, then aggregator), and the other is listed in `also_in`.
5. Different outlets covering the same story are not merged (different reporting).

### 7.6 Normalised item and section mapping

Town News Flash and the library feed go to **Town**; Alert Center goes to **Town** as an alert (pinned while active, `alert_level`); Agenda Center, Calendar and Milford TV go to **Meetings** (the meeting body is taken from the agenda category or title, for example "Select Board"); the press and Google News go to **News**; Community feeds show in News with a Community filter. Events arrive in R2.

### 7.7 Retention

| Item kind | Kept until |
| :-- | :-- |
| News, community, video | 30 days after `published_at` |
| Town alerts | 30 days after publication, or `expires_at` if the feed states one |
| Meetings and events | 14 days after `starts_at`; 30 days after publication when there is no date |
| Jobs and bids | 60 days |

Caps: 200 live items per source and 3,000 in all; the oldest go first. Removal is a soft delete followed by a purge after 14 days (ADR-005), so the phone mirror forgets the items too. Saved items (R2) are kept until unsaved.

### 7.8 Alerts to ntfy

A new Alert Center item (first seen, published within the last 6 h) is pushed once with `notify-core` `pushToOwner`: app prefix "The Aerie", title "Town alert", body = the alert title (≤ 80 characters, nothing more on the lock screen), click `superapp://aerie/item/<id>`. Channel: **`nudges`** (Q-4, decided). In quiet hours (default 22:00–07:00, `aerie_settings`) the push is held until they end, then sent as one push ("2 town alerts"). At most 3 alert pushes a day. An item id is never pushed twice. Only the Town Alert Center host may push; no other source can trigger a notification (T-84). The nudge budget (ADR-015 #4) applies; no ADR-015 amendment is needed (Q-4). Revisit after 30 days of real alerts.

### 7.9 Calendar items, Today and the agenda

- **R1:** while a town alert is active (≤ 24 h old), the server writes an `aerie/alert` glance (`core_glances`, `deep_link` `superapp://aerie/item/<id>`, own app only per T-75). The Today dock shows it like any server glance; nothing in the shell changes. Today's Local news keeps its two headlines (now read from stored items).
- **R2:** for boards the owner **follows** (default: none), each upcoming meeting becomes a `core_agenda` item written by a server hook: category FYI, commitment FYI, title "Select Board, 7 pm", `deep_link` to the item. It never becomes a hard commitment, and unfollowing removes future items.

### 7.10 Link-out

The item sheet's button reads "Open at milfordfreepress.com" (the host, so the owner sees where it goes) and calls `launcher.open` with the stored `https` link (`apps.launch` consent on first use, T-44). Google News items read "Open via Google News". Because of F-7, links longer than 128 characters use `launcher.open` only on a shell whose bridge accepts them (planned contract change, RAID I-3); on older shells the sheet offers "Share link" (`nav.share` with the URL as text, which the owner sends to the browser).

### 7.11 Offline reading

`aerie_items` and `aerie_feeds` are synced into the encrypted phone mirror (ADR-004). The subapp reads them with `data.list`, so it opens and reads with no network. The header shows "Updated 08:40" from the newest `fetched_at`, and "Offline · updated 3 h ago" when the shell reports Offline. Opening a link while offline still hands off to the browser, with a note that the page may not load.

### 7.12 Outbound request privacy

Every request carries `User-Agent: Supra-feeds/1.0 (self-hosted)` (generic, like `Supra-weather/1.0 (self-hosted)`), the `Accept` header, and conditional headers only: no cookies, no `Referer`, no `Authorization`. Queries come only from the catalogue (the fixed Google News queries), never from the owner's data. Polling follows the server schedule, so it reveals nothing about when the owner reads. Logs carry source id, status, item counts and durations; never titles, URLs or bodies (HB-DATA-03).

## 8. Data contract

### 8.1 `digest_sources` (existing, server-side; extended)

New fields: `use` (multi-select `digest`, `aerie`; existing rows get `digest`), `section` (select: `town`, `alerts`, `meetings`, `events`, `news`, `community`, `library`, `schools`, `jobs`), `trust` (select `official`, `press`, `aggregator`, `community`), `interval_min` (int 10–1440), `window` (text `HH-HH` or empty for all day), `etag` (text ≤ 200), `last_modified` (text ≤ 64), `body_hash` (text 64), `next_fetch_at` (ISO text), `fail_count` (int), `origin` (select `owner`, `starter`, `aerie_starter`), `kind` gains `page` (discovery only). Rules unchanged (owner-only); never synced to the phone.

### 8.2 `aerie_items` (new; server-derived, synced read-only)

Owner-only list and view; create, update and delete rules `null` (hooks only, like `weather_alerts`); synced markers `version`, `deleted`, `owner`.

| Field | Type | Notes |
| :-- | :-- | :-- |
| `id` | text 15 | Derived from owner and `dedupe_key` (like `projectedId`), so re-polls update rather than duplicate |
| `source`, `source_name` | text 15, text ≤ 60 | `digest_sources` id and display name |
| `section` | select | As §8.1 |
| `kind` | select `news`, `alert`, `meeting`, `agenda`, `event`, `job`, `bid`, `video` | |
| `title` | text ≤ 300 | Plain text |
| `excerpt` | text ≤ 280 | Plain text from the feed's own summary; empty for aggregators |
| `link` | text ≤ 2048, `^$|^https://` | Canonical, tracking parameters removed |
| `link_host` | text ≤ 253 | Shown on the Open button |
| `via` | text ≤ 60 | "Google News" for aggregator items |
| `published_at`, `fetched_at` | ISO text | |
| `starts_at`, `ends_at`, `location`, `body` | ISO text, ISO text, text ≤ 120, text ≤ 60 | Meetings and events, when the feed states them |
| `alert_level` | select `none`, `notice`, `urgent` | Alerts only; `urgent` only from the Alert Center's own priority flag, if R0 shows one |
| `dedupe_key` | text 64 | SHA-256 hex |
| `also_in` | json ≤ 1 KB | `[{ name, link }]` of merged duplicates |
| `expires_at` | ISO text | Retention (§7.7) |

### 8.3 `aerie_feeds` (new; server-derived, synced read-only)

One row per source with `use` containing `aerie`: `name`, `section`, `trust`, `status` (`pending`, `working`, `no_feed`, `failing`), `last_checked`, `last_ok`, `items`, `polls`, `not_modified` (304 count, for K5), `last_error` (a generic class such as "HTTP 403" or "DTD not allowed", ≤ 80 characters, never content). This is what the subapp's Sources view shows.

### 8.4 `aerie_settings` (new; synced, owner writes through ops)

`sections` (json: on or off per section), `hidden_sources` (json array of ids, ≤ 50), `alert_push` (select `off`, `nudge`; default `nudge`, Q-4. An `alert` value would need an ADR-015 amendment and is not offered), `quiet_start`, `quiet_end` (`HH:MM`, default 22:00 and 07:00), `followed_bodies` (json array ≤ 20, R2), `town` (text, `Milford, MA`). R2 adds `aerie_state` (saved and read flags per item).

### 8.5 Glances and agenda

`core_glances` `aerie:alert:<date>` (R1); `core_agenda` items with `source_app` `aerie` for followed meetings (R2). Both are written by hooks with links to the app itself (T-75).

### 8.6 Data inventory delta (for the Profile §5 at approval; Priya's review deferred to the milestone, ADR-022 #a)

Public feed items (titles, short excerpts, links, dates) from the catalogue sources; source health; the owner's section, source and push choices. Where: PocketBase on the mini PC plus the phone mirror. Retention: §7.7. Third parties receive only feed requests with a generic User-Agent and fixed queries. No personal data of the owner or of third parties is collected, except names that appear in public notices.

## 9. Requirements and acceptance criteria (Russ's mapping)

"Unit" means Vitest (`server/tests/unit`, `tools`, `subapps/aerie/src`); "integration" means the PocketBase job; "E2E" means `apps/shell/tests/e2e` (hermetic: fixture data, no live feeds); "D10" means a manual check on the Pixel. Russ mapped each criterion to one test or named check. The agent acted as Russ; the mapping has not been independently reviewed.

### 9.1 R0

| ID | Requirement | Acceptance criterion | Test |
| :-- | :-- | :-- | :-- |
| AE-00a | Validators check every catalogue row | Both scripts read `tools/aerie-feeds.json` and print one Markdown row per feed with status, redirect hops and final host (redirects followed by hand with the digest's policy, refused hops fail the feed), content type, format, items, newest date, link, date and description coverage, media, ETag/LM/304, size and notes. A DTD is refused; HTML is not a feed; Google News redirect links and `<source>` tags are counted | Unit `tools/validate-aerie-feeds.test.mjs` (fixtures; PowerShell column set and ASCII-only checked) |
| AE-00b | Every R1 feed has evidence | §6 shows PASS, CHECK or FAIL with the report line for each R1 row (live run 2026-12-06; Nick's mini PC run confirms) | Manual (Russ) at the R0 exit |

### 9.2 R1 S1 Server

| ID | Requirement | Acceptance criterion | Test |
| :-- | :-- | :-- | :-- |
| AE-01 | Conditional GET | A source with a stored ETag sends `If-None-Match`; a `304` leaves items untouched and updates `last_checked` and `not_modified`; a body equal to `body_hash` is not parsed | Unit `feed-core.test.js` with an injected `send` |
| AE-02 | Schedule and backoff | Sources run only when due and inside their window (alerts all day); `Retry-After` is honoured; the interval doubles per failure up to 24 h; after 5 failures the status is `failing` with a 6 h retry | Unit schedule cases |
| AE-03 | Safe parsing | Fixtures: billion laughs and `SYSTEM` entity (refused, "DTD not allowed"); 2 MB body (refused); 500 items (200 processed); 1,000-character title (cut to 300); bidi overrides and control characters (removed); `<script>` in a title (stored as inert text); `javascript:` and `http:` links (dropped) | Unit `feed-core.test.js` hostile fixtures |
| AE-04 | Dedupe | Free Press item plus the same story via Google News gives one item, native kept, `also_in` lists Google News; `utm_*` and `fbclid` removed; the same `guid` twice gives one item; two outlets on one story stay two | Unit dedupe cases |
| AE-05 | Retention | Items past §7.7 are soft-deleted, then purged after 14 days; per-source and total caps hold | Unit; integration "aerie retention" |
| AE-06 | Hooks-only writes | Direct create, update or delete on `aerie_items` and `aerie_feeds` through the API or ops is refused; another user cannot list them | Integration "aerie collections" |
| AE-07 | One fetcher | The digest's two headlines come from stored items; with every source answering 304, the headlines are unchanged; existing `digest-core` tests still pass | Unit `digest-core.test.js` (existing plus new) |
| AE-08 | Request privacy | Every built request has the generic UA and no `Cookie`, `Referer` or `Authorization`; logs hold ids and counts only | Unit request builder and log assertions (T-83) |
| AE-09 | Alert push | A new Alert Center item gives one push with the app prefix, title only and `superapp://aerie/item/<id>`; a second run gives none; in quiet hours it is held and then sent as one; at most 3 a day; an item from any other source never pushes | Unit `aerie-core.test.js` and `notify-core.test.js`; **D10:** push arrives on the Pixel and opens the item |
| AE-10 | Source health | `aerie_feeds` shows status, last check and counts per source; a failing source shows a generic error class | Integration "aerie collections" |

### 9.3 R1 S2 Subapp

| ID | Requirement | Acceptance criterion | Test |
| :-- | :-- | :-- | :-- |
| AE-11 | Sections | Town, News and Meetings list items newest first, grouped by day, each with source name and time; an active alert is pinned at the top of Town; a hidden source or section is not shown | E2E `aerie.spec.ts` (fixture mirror data) |
| AE-12 | Item sheet and link-out | The sheet shows title, source, date, excerpt and "Open at <host>"; tapping calls `launcher.open` with the stored `https` link; Google News items say "Open via Google News"; links over 128 characters use the long-link path on shells that support it and "Share link" on others | E2E (launcher spy); unit link-length branch |
| AE-13 | Offline | With the server unreachable, The Aerie opens from the mirror within K6, shows "Offline · updated …", and every list and sheet is readable | E2E offline; **D10** airplane mode |
| AE-14 | Empty and failing states | An empty section shows "Nothing new in Town this week"; a failing source shows in Sources with its status word | E2E |
| AE-15 | Settings | Hide a section or source; choose the alert push (Off or Quiet nudge; Q-4 offers no Urgent alert); stored in `aerie_settings` through ops; kept after a restart | E2E (reload); integration (ops write) |
| AE-16 | Input model | Focus order per Appendix B; arrow keys move through it; Back closes the sheet and then the app; visible focus everywhere; axe-clean | E2E keyboard and axe |
| AE-17 | Compatibility | The manifest passes the validator; `sdk` `>=1.5 <2.0`; only existing methods (`data.*`, `launcher.open`, `nav.share`, `app.*`, `sys.capabilities`); deep links `/item/:id` and `/section/:name` | Unit manifest test (like `tools/uat-manifest.test.mjs`); Step 0 |
| AE-18 | Today alert glance | While an alert ≤ 24 h old is active, Today shows the `aerie` glance; tapping it opens the item; it is gone after 24 h | Unit glance; E2E `today.spec.ts` |

### 9.4 R2 (outline; criteria finalised in the R2 revision)

AE-20 follow a board (opt-in per board, default none, Q-9) → FYI agenda items on Today and removal on unfollow; AE-21 Events section with dates from the calendar feeds; AE-22 owner-added feeds with the T-80 controls (redirects re-checked hop by hop, private addresses refused after DNS resolution; blocked until PocketBase's `$http.send` can stop redirects, see T-80 and §14 R-4); AE-23 saved and read state; AE-24 Jobs, Bids and school feeds.

## 10. Lo-fi wireframe

```text
The Aerie (Town)                  Item sheet                       Sources and settings
┌───────────────────────────┐     ┌───────────────────────────┐    ┌───────────────────────────┐
│ The Aerie   Updated 08:40 │     │ ← Back                    │    │ ← Back                    │
│ [Town] [News] [Meetings]  │     │ Snow emergency parking    │    │ Sections                  │
│ ┌───────────────────────┐ │     │ ban from 10 pm            │    │ [x] Town [x] News [x] Mtg │
│ │ TOWN ALERT            │ │     │ Town of Milford · Alert   │    │ Town alerts push          │
│ │ Snow emergency parking│ │     │ Today 2:14 pm             │    │ ( ) Off (o) Quiet nudge   │
│ │ ban from 10 pm      › │ │     │ No parking on any street  │    │                           │
│ └───────────────────────┘ │     │ from 10 pm until …        │    │ Sources                   │
│ Today                     │     │ [Open at milfordma.gov]   │    │ Town News Flash  working  │
│  Water main flushing   ›  │     │ Also in: Google News      │    │ Milford Daily News failing│
│  Town of Milford · 9:02   │     └───────────────────────────┘    │   [x] hide                │
│ Yesterday                 │                                      │ Google News      working  │
│  Library holiday hours ›  │                                      │ [Done]                    │
│ [Sources and settings]    │                                      └───────────────────────────┘
└───────────────────────────┘
```

## 11. Input model notes (Profile: touch first, D-pad ready)

DOM order is the focus order; every control is a native button, checkbox or radio with a visible `--color-focus` ring; no hover-only UI; no auto-rotation. Opening a view moves focus to its heading; Back (button, Android Back through `app.handleBack`) closes the topmost surface and returns focus to the control that opened it (SA-U4). Full contract: Appendix B.

## 12. Milestone fit (decided Q-3; the approved plan is unchanged)

Phase 2 is approved through P2-5 ([Phase 2 Plan](../sprints/phase-2/Phase_2_Plan.md) §2); the "Next" slot is Nick's choice after P2-5 (Q-3 of that plan). The Aerie does not enter P2-1..P2-5.

- **R0 now** (Q-3), as Track S: docs and tools, plus the Q-8 digest redirect fix (one server deploy, no app surface). It needs ten minutes of Nick's time on the mini PC and doesn't touch any sprint's scope. R0's exit is met by the live validator run recorded in §6 (2026-12-06); **Nick's validator run on the mini PC, pasted into chat, is the confirmation from the production network** and updates §6 where it differs.
- **R1** is decided at the **P2-5 close** (Q-3) among the candidates for "Next" (M6 integrations, Stride, Week lanes and transitions E-1, Weather UV and air quality E-2, the Later list). Prerequisites: P2-1 D10 PASS (the P2-2 "no publish" mitigation still applies to new subapps), ADR-023 accepted, threat rows T-78..T-86 accepted. Q-1 and Q-2 were answered on 2026-12-06.
- **Option (d)** (two town feeds in the digest) was not chosen; town notices reach Today with R1's alert glance.

## 13. Non-functional requirements

- **Cost:** $0 a month (mini PC, public feeds, no keys). Feed traffic < 20 MB a day (K5).
- **Performance:** a full poll cycle of all R1 sources < 60 s on the mini PC; The Aerie readable < 2 s cold (K6); list rendering of 500 items < 200 ms on the Pixel.
- **Reliability:** one failing source never blocks others (each in its own try); the subapp works fully offline from the mirror; stale data always shows its age (SA-U3, fail visibly).
- **Security:** Appendix C; imports only `@superapp/sdk`; DOM via `createElement` and `textContent`; no `innerHTML`, network or storage in the subapp; no new Android permission; no new npm dependency.
- **Privacy:** §7.12; no location; no Contacts data; no accounts at outside services.
- **Licensing:** link-out only; headline plus a ≤ 280-character excerpt of the feed's own summary; attribution on every item; no images or full text stored.
- **Accessibility:** WCAG 2.1 AA, axe-clean; alerts are marked with words, not colour alone; motion ≤ 0.2 s and reduced motion honoured (SA-U5).
- **Compatibility:** bridge API 1.5 and later for R1 (long links fall back, §7.10); PocketBase as pinned in `tools/pocketbase-ci.sh`.
- **Observability:** JSON logs with source id, status, counts and durations only (HB-OPS-01, HB-DATA-03).

## 14. RAID log

| ID | Type | Item | Owner | Response | Status |
| :-- | :-- | :-- | :-- | :-- | :-- |
| R-1 | Risk | Gannett (`mdn`) blocks or meters its feed; the Free Press blocks feed readers | Qz | **Happened (R0, 2026-12-06):** `mdn` answers 402, the Free Press 403 behind a Cloudflare challenge. Fallbacks #22 and #30 (Google News `site:` queries) pass; Nick's mini PC run decides whether the Free Press feeds work from a residential address | Open |
| R-2 | Risk | CivicPlus module ids differ from the pattern (#14, #16, #17) or the Town changes platform | Jules | `rss.aspx` index (#15) confirms the ids in R0; a failing source is visible in Sources | Open |
| R-3 | Risk | Google News changes its link format or terms; noise from other Milfords | Qz | Never resolve its links; native-first dedupe; K4; Q-5 (decided: both queries, labelled "via Google News") lets Nick drop #9 later | Open |
| R-4 | Risk | Redirect-based SSRF: a feed's redirect steers the mini PC at the LAN or tailnet (also live today in the digest, F-4) | Mara, Jules | R1 uses only catalogue hosts, and the validator reports every catalogue feed's redirect chain (hops, final host, refused hops); owner-added feeds wait for T-80's controls. Q-8 fix shipped as Track S (§17): hop-by-hop re-check where the runtime allows; inside PocketBase 0.34.2 redirects cannot be stopped (residual in T-55) | Open (residual) |
| R-5 | Risk | Alert fatigue, or a false town alert pushed at night | Qz | Only the Alert Center pushes; once per item; 3 a day; quiet-hours hold; `nudges` (Q-4, decided) | Open |
| R-6 | Risk | Mirror growth on the phone | Jules | 200 per source, 3,000 in all, retention purge | Open |
| R-7 | Risk | Today gets crowded | Anansi | R1 adds one alert glance only while an alert is active; meetings on Today are opt-in per board (R2) | Open |
| A-1 | Assumption | CivicPlus, WordPress and YouTube feeds are public, need no account and allow polling at these intervals | Qz | Checked by Nick's R0 run (status, 304 support, newest dates) | Open |
| A-2 | Assumption | `$http.send` exposes response headers (true: `weather-core.js` reads `Last-Modified`) and can send `If-None-Match` | Jules | v0.34.2 source read 2026-12-06: request headers are passed through as given and every response header is returned, so `If-None-Match` and `ETag` work. A live 304 check from PocketBase is still to do in R1 S1 | Mostly verified |
| A-3 | Assumption | Server-derived collections sync to the mirror as Weather's do | Jules | Confirm in R0 | Open |
| I-1 | Issue | `$http.send` reads the whole body before the size check (F-2) | Jules | Confirmed in the v0.34.2 source (`io.ReadAll`, no limit) and by a local probe (a 3 MB body came back whole). §17: the declared `Content-Length` and the body length are both checked before the body becomes text; the 10 s timeout bounds the download; residual accepted for catalogue hosts | Open (residual) |
| I-2 | Issue | No feed is verified: the build environment's proxy refuses every catalogue host (curl 000, `CONNECT` 403, 2026-12-06) | Nick | Nick allowed the Milford hosts; live run 12:25 UTC recorded in §6. Five agent-proposed hosts remain unreachable here; Nick's mini PC run (§16) covers them | Closed (R0 exit met) |
| I-3 | Issue | `launcher.open` caps `target` at 128 characters (F-7); many article links, and all Google News links, are longer | Jules | Contract change (raise the cap to 2048 for `https:` targets, an API minor version) with the next APK; until then the "Share link" fallback (§7.10) | Open |
| I-4 | Issue | Milford TV and Local Raydio channel ids are unknown (F-5) | Nick | Resolved by the live run: `UCDLGK0i4xf5qqHxdohy8Mng` and `UCTdvqBrWgImytR7wLZY8NtA` (§6 #12, #13) | Closed |
| I-5 | Issue | No catalogue feed sends `ETag` or `Last-Modified` (live run 2026-12-06), so K5's "≥ 80 % answered 304" cannot be met | Qz, Jules | R1 S1 relies on `body_hash` (§7.3); K5 to be restated at R1 planning as "unchanged bodies not parsed ≥ 80 %" with the same 20 MB/day cap | Open |
| D-1 | Dependency | P2-1 D10 PASS before any new subapp is published (P2-2 mitigation) | Nick, Russ | R1 cannot publish earlier | Open |
| D-2 | Dependency | ADR-023 (Aerie ingestion, amends ADR-014; number provisional, Arthur assigns) | Arthur | Not needed for R0 (docs, tools and a fix inside ADR-014's existing rules). Drafted at R1 planning, before R1 S1 | Open (R1) |
| D-3 | Dependency | ADR-015 amendment only if Q-4 picks the `alerts` channel or a budget exemption | Arthur | Q-4 decided `nudges`: no amendment | Closed |

## 15. Questions for Nick (decided 2026-12-06)

Nick approved every Qz recommendation on 2026-12-06. The last column records the decision.

| # | Question | Options (including defer) | Qz recommendation | Cost of a yes | Decision (Nick, 2026-12-06) |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q-1 | Which platform for The Aerie? | (a) Supra subapp with server RSS ingestion; (b) standalone public web app like Scout; (c) both, staged; (d) digest only (two town feeds in Today's headlines); (e) defer or don't build | **(a)**, keeping (c) open only if R1's KPIs justify a public version. Start with R0 now | R1 ≈ one sprint (server slice plus subapp slice), one server deploy, no APK, $0 a month, threat rows T-78..T-86, ADR-023. It takes one "Next" slot after P2-5 | **(a)** Supra subapp with server RSS ingestion |
| Q-2 | What is it called? | "The Aerie" (launcher label "Aerie", id `aerie`); "Milford Aerie"; "Milford Scout"; a plain name such as "Town"; decide later | **"The Aerie"**, launcher label "Aerie", id `aerie`, with "Milford, MA" as its subtitle. That keeps the hawk's nest (the Milford Hawks) without tying the code to one town, and retires "Scout" with the AI approach | None now. A later rename changes the manifest name only; the id stays | **"The Aerie"**, launcher label "Aerie", id `aerie` |
| Q-3 | When does it fit? | R0 now and R1 as a candidate for "Next" after P2-5; R1 now (displacing P2-3..P2-5); defer everything | **R0 now; decide R1 at the P2-5 close** with the other "Next" candidates | R0: ten minutes of Nick's time on the mini PC and about half a day of agent work | **R0 now; decide R1 at the P2-5 close** |
| Q-4 | How should town alerts notify? | Off; `nudges` (held in quiet hours, counts toward the nudge budget); `alerts` (interrupts quiet hours, needs a per-app grant and an ADR-015 amendment); defer pushes to R2 | **`nudges` with the quiet-hours hold**; revisit after 30 days of real alerts | One push path in `notify-core`; with `alerts`, an ADR-015 amendment and a consent grant | **`nudges`** with the quiet-hours hold |
| Q-5 | Use Google News? | Both queries (#9 and #22); only `site:` queries for outlets with no native feed; none | **Both in R1**, ranked below native feeds, deduped and labelled "via Google News"; drop #9 if K4 or the noise from other Milfords is poor | Google sees clicks on Google-only items (T-82 residual); personal use only | **Both** Google News queries (#9, #22), ranked below native feeds, labelled "via Google News" |
| Q-6 | Shop & Eat and businesses? | Later, as a curated list (link-out, no ratings, no scraping); drop; later from a public data source | **Defer.** Not in R1 or R2. Scout's restaurant list can seed it later; its ratings and opening hours are unsourced and dropped | Ongoing curation by Nick when built | **Deferred** (not in R1 or R2) |
| Q-7 | AI chat or summaries? | Out of scope; Later only through M6's server-held Claude route (never a key in a client project); never | **Out of scope now.** Record "Later, through M6 only" | None now | **Out of scope**; later only through M6 |
| Q-8 | Close the redirect gap in the existing digest (F-4, live today)? | Track S fix now (re-check each redirect hop and refuse private addresses, or turn redirects off if `$http.send` allows); with R1 S1; accept the residual | **With the R0 spike, as Track S** if `$http.send` supports it; otherwise with R1 S1 | Small server change and a deploy; T-55 amended | **Fix now as Track S with R0** (T-55) |
| Q-9 | Put followed boards' meetings on Today? | Opt-in per board as FYI agenda items (R2); never; all meetings | **Opt-in per board, R2**, default none | One server projection; Today unchanged | **Opt-in per board, R2**, default none |

## 16. R0 run: what Nick does (confirmation from the production network)

R0's exit is already met by the live run in §6. Nick's run confirms it from the mini PC, which may see different results (User-Agent, Cloudflare or geo blocks, the residential IP, DNS), and it checks every resolved address against the private, tailnet and metadata ranges, which the build environment's proxy hides. On the mini PC, from the SuperApp checkout of this branch:

```powershell
cd C:\path\to\SuperApp
git fetch origin
git checkout ccr-c5552c86-lcrp33
git pull
powershell -ExecutionPolicy Bypass -File tools\validate-aerie-feeds.ps1 -SaveDir C:\superapp\aerie-samples -Clip
```

It writes `aerie-feeds-report.md` in the current folder, prints the table (with **Hops** and **Final host** per feed) and copies it to the clipboard to **paste into chat**; the agent then updates §6 where the mini PC differs. `-Only town-news,town-alerts` checks a subset. The saved bodies in `C:\superapp\aerie-samples` are not needed unless a feed differs. On Linux or in CI: `node tools/validate-aerie-feeds.mjs --save /tmp/aerie-samples` (behind a proxy, add `NODE_USE_ENV_PROXY=1`).

## 17. Q-8: the digest redirect fix (Track S, T-55)

Decided by Nick on 2026-12-06 (Q-8): fix the redirect gap (F-4) in the live digest now, with R0. Built by the agent as Jules after Mara's threat amendment; code review in [D08](../sprints/phase-2/aerie-r0/D08_Peer_Review.md).

**What PocketBase allows (the R0 spike answer).** PocketBase 0.34.2's `$http.send` takes only `url`, `method`, `body`, `headers` and `timeout`. It sends through Go's `http.DefaultClient`, which follows up to 10 redirects itself, and returns only `statusCode`, `headers`, `cookies` and `body`. There is no option to stop redirects, no final URL and no DNS lookup in the JSVM. It also reads the whole body (`io.ReadAll`, no limit) before returning. Evidence: the v0.34.2 source (`plugins/jsvm/binds.go`, `httpClientBinds`; `master` is the same on 2026-12-06) and a local probe with the pinned binary: a `302` to a loopback target was followed and came back `200` with the target's body; 12 chained redirects failed with "stopped after 10 redirects"; a 3 MB body came back whole with its `Content-Length`.

**What changed in `server/pb_hooks/lib/digest-core.js`:**

| Control | Behaviour |
| :-- | :-- |
| `checkUrl` (`safeUrl` keeps its contract) | `https` on 443 only, no credentials. Refuses IP literals in every form a resolver accepts (dotted, decimal, hex, octal, short, bracketed IPv6), non-ASCII hosts (fullwidth digits normalise to an IP), trailing-dot, single-label and numeric-TLD names, the private suffixes (now also `.localdomain`, `.intranet`, `.corp`) and wildcard DNS services such as `nip.io` and `localtest.me` |
| `fetchChecked(send, url, { maxHops: 5, resolve })` | Follows redirects by hand. Every hop (the first URL too) passes `checkUrl`; with a `resolve` function every resolved address passes `deniedAddress` (loopback, RFC 1918, `100.64.0.0/10`, link-local, `169.254.169.254`, `fc00::/7` incl. `fd7a:115c:a1e0::/48`, `fe80::/10`, IPv4-mapped, NAT64, 6to4, reserved) **before** the hop is requested. Refuses a missing or malformed `Location` and more than 5 hops. Returns the hop list and the final URL |
| `sizeError` | A declared `Content-Length` over 1 MB, or a body over 1 MB, is refused before the bytes become text |
| `declaresDtd` / `feedBody` | A feed body with `<!DOCTYPE` or `<!ENTITY` outside CDATA is refused ("DTD not allowed"). HTML pages read for discovery are not treated as feeds, so their `<!DOCTYPE html>` is fine |

**Limitation (residual in T-55).** Inside PocketBase, `fetchChecked` sees only the first URL, because Go follows the redirects before the hook gets the response, and there is no resolver. A listed feed host that turns hostile can still steer one blind `GET` (generic User-Agent, no cookies, nothing returned to the attacker) at a LAN, tailnet or loopback address. The strongest mitigation available without changing PocketBase is in place: strict first-hop checks, no owner-added Aerie feeds (T-80), and the validator showing every catalogue feed's redirect chain with the same policy plus DNS checks. When PocketBase can stop redirects, `pbSend` changes and the policy applies as is. Options to close it before R2 are in T-80.

**Catalogue redirects (live run, §6):** every catalogue feed answered with 0 hops; only the library News Flash page redirects once on the same host. So the residual does not reach R1's sources as they stand today; the validator shows it if that changes.

**Behaviour for legitimate feeds** is unchanged: every catalogue URL and starter passes `checkUrl` (unit test), redirects to public `https` hosts are followed as before (by Go), and HTML discovery still works. Two narrow changes: a feed that declares a DTD (for example a legacy RSS 0.91 `<!DOCTYPE rss …>`) now fails with "DTD not allowed"; links with non-ASCII hosts are dropped (none in the catalogue).

**Deploy:** `tools\deploy-server.ps1` on the mini PC (hooks only, no migration). Commands in the PR body.

## 18. Addendum: The Aerie 0.2.0, item page, read and hidden items, swipe, filter (subapp only, zero APK, no migration)

Nick's requests of 2026-12-12. Built entirely in `subapps/aerie` (`0.2.0`), published with `pnpm publish:subapp aerie` (ADR-009). No shell, contract, SDK, server, hook or Android change and no PocketBase migration.

### 18.1 The item page, or straight to the article

What reaches the subapp: `aerie_items.excerpt` is plain text (≤ 280 characters) that `feed-core` cuts from RSS `description` or Atom `summary`; `content:encoded` is never read; YouTube's `media:description` is not read (YouTube Atom has no `summary`); and **every aggregator item (all of News today: Google News) is stored with an empty excerpt**. Town News, the Alert Center and the library feeds carry a summary; meetings may carry `starts_at` and `location`.

- A tap on an item **with** a summary, a meeting time or a place opens the item page: title, source, date, "When" and "Where" when known, the summary (set as text only; no markup, scripts or iframes), **Open article** (named "Open article at <host>" or "Open article via Google News" for screen readers, with "Opens at <host>." under it), Mark read / Mark unread, Hide, and Back.
- A tap on an item **without** any of these opens the article directly (`launcher.open`); there is no empty page. If this shell cannot open the link (long link on an older shell, refused), the page opens instead with Share link, as before.
- Links from Supra (`/item/:id`, the alert push and glance) always open the page.
- **Server option (not done, out of scope):** to give News and YouTube items a summary, `feed-core.normalizeItem` would keep a plain-text excerpt for aggregator items whose description is not just the headline and link list, and `parseFeed` would read `media:description` for YouTube. The app shows any excerpt it receives with no further change.

### 18.2 Read and hidden items

- Unread titles are bold; read titles are normal weight, and screen readers hear "Unread." on unread rows. Opening an item (page or article) marks it read.
- **Swipe left** hides an item; **swipe right** marks it read (or unread again). A short drag springs back and opens nothing. Every action has a Toast with **Undo** (8 s, kept while focused). Without a gesture: each row's **⋯** (Actions for <title>) button shows Mark read and Hide; on a focused row **Delete** (or Backspace) hides and **R** toggles read; the item page has the same two buttons (WCAG 2.5.1).
- **Where it is stored:** on the owner's `aerie_settings` record, in its JSON field `followed_bodies` (4 KB; reserved for R2's followed boards and unused until then), as `{ "aerie_state": 1, "read": "<keys>", "hidden": "<keys>" }`, each key an 8-character hash of the item id. It syncs through ops like the other settings, so it survives restarts and reaches other devices. Keys of items gone from the mirror are dropped on each save; at most 120 hidden keys, and read keys fill the rest of the budget newest first (about 480 items in all). Retention keeps far fewer live items in most sections; past the budget the oldest read items show as unread again.
- **R2 note:** R2's planned `aerie_state` collection (§8.4) is the proper home for this. When it lands (a PocketBase migration and a manifest line), the app moves the state there and clears `followed_bodies` before R2 uses it for followed boards.

### 18.3 The filter

A **Filter** button under the section tabs (it shows "Filter (n)" when n choices are active) opens a compact panel: **Date** (Any date, Today, Past 3 days, Past week), **Source** (All sources or one source in this section), **Show** (Read and unread, Unread, Read) and **Show hidden items**, plus Clear filter. Hidden items shown this way say "Hidden" in their row. The filter applies to the open section and is kept for the session. When it matches nothing the list says "No items match this filter." with Clear filter. The pinned TOWN ALERT is not filtered, except that a hidden alert is not pinned.

### 18.4 Also fixed

- The first settings save kept `data.create`'s `{ record, pending }` answer rather than the record, so a second quick save could create a second `aerie_settings` record. It now keeps the record.
- Background re-renders (sync, connectivity) wait while a finger is on a row, so a swipe is not dropped mid-gesture.

### 18.5 Acceptance (Russ's mapping)

| ID | Criterion | Test |
| :-- | :-- | :-- |
| AE-30 | A tap on an item with a summary opens the page with the summary, source, date and Open article; one without opens the article directly; deep links always open the page | E2E `aerie.spec.ts` "an item with a summary…", AE-13, AE-17, AE-18; unit `hasDetail` |
| AE-31 | Unread bold, read normal weight; opening marks read; the state is stored in `aerie_settings` and holds after the app is closed and opened again | E2E (computed font weight, ops record, reopen); unit state encode/parse |
| AE-32 | Swipe left hides, swipe right marks read, each with Undo; Actions buttons and Delete / R do the same; a short drag does nothing | E2E "swipe left hides…", "the item page can mark unread and hide…" |
| AE-33 | Filter by date, source, read state and show hidden; axe-clean with the panel open and on the item page | E2E "the compact filter…" (axe twice), "an item with a summary…" (axe); unit `filterItems` |
| AE-34 | State stays within 4 KB and survives junk or an R2 list in the field | Unit budget and parse cases |

**D10 (Nick, on the Pixel):** see the hand-off checks in the 0.2.0 change-log row.

## 19. Addendum: The Aerie 0.2.1, Veridian readiness

**The Aerie 0.2.1 (2026-12-12, subapp-only, zero APK):** Veridian readiness from Nick's request that Veridian carry through to subapps. The shell still sends `theme: 'dark'` for Veridian (V-5), so this release adds `src/theme.ts` (reads `palette` or `theme`; adds `data-palette="veridian"`) and a Veridian token block, with every text colour at least 4.5:1 and every control at least 3:1 on the Veridian surfaces. It paints Veridian as soon as the shell change CD-14 ships; until then nothing changes on the phone. Root cause, values and tests: [SA-2026-015 §5](SA-2026-015_Veridian_Dark_Mode.md). Tests: `theme.test.ts`; `aerie.spec.ts` runs its WCAG sweep (Home, News, Sources and settings) in Veridian too.

## Appendix A. Persona hand-offs (ADR-022 #b)

| Persona | Output | Status |
| :-- | :-- | :-- |
| Qz | This PRD (D02) | Draft by the agent as Qz; **approved by Nick 2026-12-06** (§15) |
| Anansi | Minimal D03 (Appendix B) | Draft by the agent as Anansi; Jane's token audit not done |
| Mara | Threat rows T-78..T-87 (Appendix C); T-55 amended in `THREAT_MODEL.md` for Q-8 (2026-12-06) | Draft by the agent as Mara; not yet added to `THREAT_MODEL.md`: Q-1 is (a), so they go in at R1's `2.5`; T-55 amended now for the Q-8 fix; independent review not done |
| Russ | Test mapping (§9) | Draft by the agent as Russ; D09 written at R1 planning |
| Jules | R0 tooling (validators, catalogue data, unit tests); Q-8 digest fix (§17) | Built by the agent as Jules; Node tests run locally (see the change log); the PowerShell script was **not run** (no PowerShell in the build environment) |
| Janus | Log entry | [Phase 2 Janus log](../sprints/phase-2/janus-log.md) |
| Priya, MRB | §8.6 delta | Deferred to the Phase 2 milestone review (ADR-022 #a) |

## Appendix B. Design brief, minimal (Doc ID D03), drafted by the agent as Anansi

### B.1 Surfaces

Home (section tabs plus list), Item sheet, Sources and settings. The subapp sets its title with `app.setTitle` ("The Aerie") and handles Back with `app.handleBack`.

### B.2 Input Model Contract (touch first, D-pad ready)

| Surface | Focus order (DOM order = focus order) | Keys and Back |
| :-- | :-- | :-- |
| Home | 1. Section buttons **Town**, **News**, **Meetings** (one row, `aria-pressed` on the active one) → 2. Active alert banner (one button, only when an alert is active) → 3. Items in list order, each a single button (title, then source and time as its text) → 4. **Sources and settings** | Left and Right move along the section row; Up and Down move through the single column in DOM order; Enter or OK activates; Back with nothing open closes the app (shell, SA-U4) |
| Item sheet | Heading (`tabindex="-1"`, focused on open) → **Open at <host>** (or **Share link**) → **Also in** links (R2) → **Back** | Back closes the sheet and returns focus to the item that opened it |
| Sources and settings | Heading → section checkboxes (Town, News, Meetings) → alert push radios (Off, Quiet nudge; Q-4 decided `nudges`, so there is no Urgent alert option) → per source: a row with name and status as text, and a **Hide** checkbox → **Done** | Back or Done returns to Home with focus on **Sources and settings**; choices save on change (toast "Saved.") |

Targets are at least 48 px tall; focus uses the `--color-focus` ring and is never hidden; there are no hover-only states and no auto-advancing content.

### B.3 States

| State | Shown as |
| :-- | :-- |
| Loading (first read from the mirror) | "Loading from your phone…" text, at most 1 s, no spinner animation under reduced motion |
| Empty section | "Nothing new in Town this week." and the date of the last check |
| Offline or stale | Header "Offline · updated 3 h ago" (stale means more than 2 polls missed); lists stay readable |
| Source failing | In Sources: the status word ("failing since Tue"), never only a colour |
| Error (a settings write fails) | Non-blocking message in the app's `role="status"` region ("Not saved: …"), as Weather does |
| Active alert | Banner with the word "TOWN ALERT" and the title, `--color-warning` border plus text, never colour alone |

### B.4 Tokens

From `apps/shell/src/styles/tokens.css` (token set v1.0.0): `--color-bg`, `--color-surface`, `--color-surface-raised`, `--color-text`, `--color-text-muted`, `--color-border`, `--color-focus`, `--color-accent`, `--color-warning`, `--color-domain-news`, `--color-domain-news-mark`, `--motion-duration`. No new tokens are proposed.

## Appendix C. Proposed threat rows (Doc ID D04 rows), drafted by the agent as Mara

Numbers continue `THREAT_MODEL.md` (last row T-77). Q-1 was answered (a) on 2026-12-06, so the rows go into `THREAT_MODEL.md` at R1's `2.5_THREAT_MODEL`. Every High row needs its control and test before the slice that introduces the surface.

| ID | Category | Threat | Likelihood | Impact | Severity | Control (HB-ID) | Verifying test |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-78 | Tampering | **Feed poisoning:** a compromised or spoofed source injects false items (a fake "boil water" notice), markup or script, or bidi-spoofed titles | L | M | Medium | Text-only storage, `textContent` rendering (HB-SEC-04); control and bidi characters stripped; source name and trust shown on every item; pushes only from the Town Alert Center host; `https` only | Unit hostile fixtures (AE-03); E2E "script in a title renders as text" |
| T-79 | Denial of service | **Entity expansion, XXE, oversized or endless feeds** exhaust the mini PC | L | M | Medium | DOCTYPE and ENTITY refused, never expanded; 1 MB cap with a `Content-Length` pre-check; 200 items; 10 s timeout; each source in its own try | Unit billion-laughs, `SYSTEM` entity, 2 MB and 500-item fixtures (AE-03) |
| T-80 | SSRF / Elevation | **Owner-added feeds (R2) or a redirect from any feed** steer the mini PC at itself, the LAN or the tailnet (also a DNS name that resolves to a private address). Applies today to the digest (F-4) | M | H | **High** | R1: catalogue hosts only, no owner-added Aerie feeds; the validator records each catalogue feed's redirect chain. **R0 spike result (2026-12-06):** PocketBase 0.34.2's `$http.send` cannot stop or report redirects and cannot resolve names (§17), so hop and DNS checks run only where the runtime allows (the validators; `fetchChecked` in `digest-core.js` is ready for PocketBase). Before R2 (owner-added feeds, AE-22) one of: a PocketBase version whose `$http.send` can stop redirects; a fetch path outside the JSVM with hop and DNS checks; or an egress rule for `pocketbase.exe` toward RFC 1918, `100.64.0.0/10`, link-local and ULA (Theo; Windows Firewall does not filter loopback, and ntfy at `127.0.0.1:8091` must keep working). Until then AE-22 is blocked | Unit `fetchChecked` redirect and DNS cases (`digest-core.test.ts`); integration "news digest" (hostile inputs and stored `feed_url` refused); R0 spike result recorded in §17 |
| T-81 | Spoofing / Elevation | **Malicious links:** a phishing page, a lookalike host, or `javascript:` and `intent:` schemes | M | M | Medium | `https` only at ingest and in `launcher.open` (T-44); the host is shown on the Open button; punycode shown as `xn--`; Google News links labelled | Unit link normaliser; E2E button label and launcher spy (AE-12) |
| T-82 | Information disclosure | **Tracking:** links carry `utm_*` and `fbclid`; Google News redirect links reveal clicks to Google | M | L | Low | Tracking parameters stripped at ingest; native items preferred over aggregator items; Google items labelled. **Residual** for Google-only items, owner decision (Q-5) | Unit canonical-URL cases (AE-04) |
| T-83 | Information disclosure | **Owner identity in outbound requests:** a personal User-Agent, cookies, `Referer`, queries built from the owner's data (Contacts names), or polling timed to his use | L | M | Low | Generic UA `Supra-feeds/1.0 (self-hosted)`; no cookies, `Referer` or `Authorization`; queries only from the catalogue; server-scheduled polling; Contacts never read | Unit request builder (AE-08) |
| T-84 | Spoofing / Denial of service | **Alert flooding or a false alert at night:** a feed or a bug pushes many notifications | L | M | Medium | Only the Alert Center host pushes; once per item id; 3 a day; quiet-hours hold; ADR-015 budget; app-name prefix (T-48) | Unit (AE-09) |
| T-85 | Denial of service | **Mirror growth** on the phone from high-volume feeds | L | L | Low | 200 per source, 3,000 in all, retention purge (§7.7) | Unit caps (AE-05) |
| T-86 | Tampering | **Phone-side writes to server-derived collections** (a subapp or a forged op writes fake items or source health) | L | M | Low | `null` create, update and delete rules; ops refuses server-derived collections; subapps get read access only | Integration "aerie collections" (AE-06) |
| T-87 | Information disclosure | **Contacts cross-reference (Later):** matching meeting text with Milford-context contacts could move names off the phone | — | H | Deferred | Not built. If proposed: phone-only matching, no queries, its own threat review and Priya's review | — |

## Gate Self-Check (Qz 4.1.0)

| Gate item | Section | Present |
| :--- | :--- | :--- |
| KPIs (measurable, with target and source) | §1.3 | ☑ |
| Data Contract | §8 | ☑ |
| Lo-Fi Wireframe | §10 | ☑ |
| Input Model notes (focus order for the Profile's primary input model) | §11; Appendix B.2 | ☑ |
| NFRs | §13 | ☑ |
| Scope confirmation recorded in the header | Header | ☑ (Nick's brief, 2026-12-06; §15 approved 2026-12-06; R0 only; R1 decided at the P2-5 close) |

## Change log

| Version | Date | Change |
| :-- | :-- | :-- |
| 0.6 | 2026-12-12 | §19: The Aerie 0.2.1, Veridian readiness (SA-2026-015 §5; shell part CD-14). Jules with Qz. |
| 0.5 | 2026-12-12 | **The Aerie 0.2.0 (§18, subapp only, zero APK, no migration):** tap opens the item page only when the feed gave a summary, meeting time or place, else the article directly (News and YouTube carry no excerpt from the server today; server option recorded in §18.1); "Open article"; unread bold and read normal weight, opening marks read; swipe left hides and swipe right marks read with Undo, plus Actions buttons and Delete / R keys; compact filter (date, source, read state, show hidden); read and hidden state stored in `aerie_settings.followed_bodies` until R2's `aerie_state`; fix for a second settings record on quick saves. D10 checks on the Pixel: swipe both ways and Undo, a Town item opens its page, a News item opens the browser, bold clears after opening, filter panel fits the phone width, state still there after closing the app |
| 0.4 | 2026-12-06 | **R0 live run recorded** (§6): 30 rows (4 added: #27 library RSS index, #28 library calendar, #29 library alerts, #30 Google News `site:milfordfreepress.com` as the Free Press fallback), PASS 13 / CHECK 6 / FAIL 11, hops and final hosts, findings (no ETag/LM anywhere, Free Press Cloudflare 403, Daily News 402, Town Jobs has no feed, #1 and #2 share a story). R0 exit met by the live run; Nick's mini PC run is the production-network confirmation (§5, §12, §16). Validators report hop count and final host and refuse hops with the digest's policy (AE-00a). RAID R-1, I-2, I-4 updated, I-5 added. Five public Town and Library samples committed as fixtures |
| 0.3 | 2026-12-06 | Q-8 fix recorded (§17): R0 spike answer on `$http.send` (cannot stop or report redirects, reads the whole body), hop-by-hop `fetchChecked`, address deny list, size and DTD checks, residual; §2 F-2..F-4, §5 R0 row, §7.4, §14 R-4, A-2, I-1, Appendix A and T-80 updated |
| 0.2 | 2026-12-06 | **Approved** by Nick: every §15 recommendation accepted (Q-1 (a), Q-2 "The Aerie"/`aerie`, Q-3 R0 now and R1 decided at the P2-5 close, Q-4 `nudges`, Q-5 both Google News queries, Q-6 deferred, Q-7 out of scope, Q-8 Track S fix with R0, Q-9 opt-in in R2). Body made consistent: §1.2, §3, §4, §5 (R0 exit is Nick's validator run pasted into chat), §7.8 and §8.4 (`nudges` only), §9 AE-15, §12, §14 (D-2 ADR-023 at R1 planning, D-3 closed), §15 decision column, Appendices A to C, wireframe |
| 0.1 | 2026-12-06 | First draft (Proposal) from Nick's brief: platform options, scope and slicing, the 26-row feed catalogue (all `pending`: build-environment curl attempts returned 000, proxy `CONNECT` 403), ingestion design, data contract, AE criteria with Russ's mapping, minimal D03, threat rows T-78..T-87, RAID, milestone fit, questions Q-1..Q-9. R0 tools added: `tools/aerie-feeds.json`, `tools/validate-aerie-feeds.ps1`, `tools/validate-aerie-feeds.mjs` with `tools/validate-aerie-feeds.test.mjs` (10 tests passing locally; no CI run yet, CORE-01) |
