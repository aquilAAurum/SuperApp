---
id: ADR-023
title: The Aerie ingestion and shared Digest archive (amends ADR-014)
status: Accepted
date: 2026-12-07
decided_by: nick
supersedes: []
---

# ADR-023: The Aerie ingestion and shared Digest archive

Amends ADR-014 (§2 #2 and #4, §4 starting sources, §4.4 build notes). Source: [SA-2026-014](../features/SA-2026-014_The_Aerie.md) §7, §8, §14 (RAID D-2, I-3, I-5) and §15 (Q-1, Q-4, Q-5, Q-8), pulled into [Sprint P2-3](../sprints/phase-2/Sprint_P2-3_Plan.md) on 2026-12-07. Drafted by Claude acting as Arthur; status stays **Proposed** until Nick accepts it (Sprint P2-3 plan, item 6). Nothing here supersedes an ADR, so ADR-014 stays Accepted with the changes below.

## 1. Context

Today's Digest (ADR-014) fetches owner-listed RSS/Atom feeds and publishes two headlines. The Aerie (SA-2026-014, Q-1 option a) needs the same kind of fetching, plus a browsable archive of every item. Two pipelines would double the outbound requests and the parsing code. So both share one mini PC pipeline, `server/pb_hooks/lib/feed-core.js` (pure rules, unit-tested in Node) with a thin PocketBase adapter, and one source table, `digest_sources`, extended per SA-2026-014 §8.1 (`use`, `section`, `trust`, `interval_min`, `window`, `etag`, `last_modified`, `body_hash`, `next_fetch_at`, `fail_count`, `origin`; kind `page`).

## 2. Decisions

| # | Decision | Rationale |
| :-- | :-- | :-- |
| 1 | **One pipeline, one source table.** A 5-minute cron picks sources with `next_fetch_at ≤ now`, fetches, parses, normalises, dedupes and upserts `aerie_items`. `digest-core.js` keeps its Digest rules but no longer fetches on its own. Sources stay owner-only and are never synced to the phone. | One set of safety rules (ADR-014 #4, T-55) and one request per source. |
| 2 | **Archive:** items live in `aerie_items`, a server-derived, owner-readable collection. Writes come from hooks only (create, update and delete rules `null`). It syncs read-only to the encrypted phone mirror (ADR-004), so the `aerie` subapp reads it offline with `data.list`. | Same pattern as `weather_alerts`; the phone never calls outside services (ADR-014 §1). |
| 3 | **Retention:** 30 days after `published_at` (alerts: or `expires_at`); meetings and events 14 days after `starts_at`; jobs and bids 60 days. Caps: 200 live items per source, 3,000 in all, oldest first. Removal is a soft delete, then a purge after 14 days (ADR-005), so the mirror forgets the items too. | Bounded phone storage (RAID R-6) with a month of history. |
| 4 | **Today's Digest is unchanged in behaviour.** `pickHeadlines` reads News-section items from stored `aerie_items` instead of fetching; ADR-014 §4.2 stays: at most one item per source, newest first, 48 h, two headlines, "No new local news" when empty. Digest-only sources stay digest-only unless marked for The Aerie. | The home screen does not change; only its data source does. |
| 5 | **Starter sources updated** (see §3). Feeds stay capped at `1 MB`; only YouTube channel-page HTML for channel-id discovery may reach `4 MB`. | Verified in R0 live validation (2026-12-06); ADR-014 §4's unverified URLs are replaced. |
| 6 | **Polite polling, K5 restated** (see §4). | R0 showed 0 of 30 catalogue feeds send validators. |
| 7 | **Alerts:** the Town Alert Center pushes on `nudges`, with a quiet-hours hold, at most 3 a day, deduped (see §5). An active alert (≤ 24 h) writes an `aerie/alert` Today glance. | Q-4 (Nick, 2026-12-06): no ADR-015 amendment. |
| 8 | **Link-out:** `launcher.open` accepts `https:` targets up to `2048` characters (see §6). | Google News and many article links exceed `128` characters (I-3). |

## 3. Starter sources (PR #81)

The five verified starters now shipped in `digest-core.js` replace the four in ADR-014 §4:

| Source | Kind | Input |
| :-- | :-- | :-- |
| Milford Daily News | `feed` | Google News `site:milforddailynews.com` RSS (the Gannett feed answers `402`) |
| Milford Free Press | `feed` | Google News `site:milfordfreepress.com` RSS (the native feed answers `403` behind a Cloudflare challenge) |
| Milford TV | `youtube` | `https://www.youtube.com/channel/UCDLGK0i4xf5qqHxdohy8Mng` |
| Local Raydio | `youtube` | `https://www.youtube.com/channel/UCTdvqBrWgImytR7wLZY8NtA` |
| Town of Milford News | `feed` | Town News Flash (CivicPlus `RSSFeed.aspx?ModID=1&CID=All-newsflash.xml`) |

Direct `channel/UC…` URLs need no discovery fetch. For an owner-entered `@handle` or `/user/…` URL, the channel page is fetched once to read the channel id; that one page may be up to `4 MB` (`MAX_YOUTUBE_HTML_BYTES`) because channel pages exceed 1 MB. Every RSS/Atom response, including YouTube's Atom feed, keeps the strict `1 MB` cap (ADR-014 #4 otherwise unchanged: `https:` only, 10 s timeout, redirect cap). Google News links are never resolved (SA-2026-014 §7.5).

## 4. Polite polling and K5 (`I-5`)

R0 live validation (2026-12-06) found that 0 of 30 catalogue feeds return `ETag` or `Last-Modified`. So:

- The poller still stores validators and sends `If-None-Match` and `If-Modified-Since` whenever a server provides them. A `304` updates `last_checked` and the 304 counter only.
- Without validators, the SHA-256 of the body is compared with `body_hash`; an unchanged body is not parsed.
- Class intervals, ±10 % jitter, `Retry-After` and doubling back-off follow SA-2026-014 §7.2. Google is never polled faster than 60 minutes.
- **K5 is restated** from "≥ 80 % of polls answered 304" to: **≥ 80 % unchanged bodies skipped (304 or `body_hash` match), with < 20 MB/day feed traffic.**

## 5. Notifications and the Today alert glance

- A new Town Alert Center item (first seen, published within 6 h) is pushed once through `notify-core` `pushToOwner` on `nudges`. Quiet hours (default 22:00–07:00) hold the push, then send one summary. Maximum 3 alert pushes a day; an item id is never pushed twice; only the Alert Center host may push (T-84). The title is "Town alert" and the body is the alert title (≤ 80 characters).
- This uses the existing nudge budget (ADR-015 #4). **No ADR-015 amendment** (Q-4).
- While an alert is ≤ 24 h old, the server writes an `aerie/alert` glance in `core_glances` whose `deep_link` is `superapp://aerie/item/<id>` (own app only, T-75). Today shows it like any server glance; the shell does not change (ADR-012 #7).

## 6. Link-out and the `launcher.open` cap (`I-3`, API 1.7)

`launcher.open` currently caps `target` at `128` characters (`packages/contracts/src/methods.ts`), which refuses Google News and many article links. Decision:

| Target | Cap |
| :-- | :-- |
| `https:` URL | **`2048`** characters (was `128`) |
| Any other scheme or target | `128` (unchanged) |

This is an API minor version (1.7) shipped in the Sprint P2-3 APK. The `https:`-only allowlist and the `apps.launch` consent on first use (T-44, T-81) are unchanged. Until a phone runs the new shell, the item sheet offers "Share link" (`nav.share`) for links over `128` characters (SA-2026-014 §7.10).

## 7. Security and privacy

- Threat rows: `T-55` (redirect-based SSRF in server fetching, residual accepted for catalogue hosts) and `T-78..T-86` (promoted from SA-2026-014 Appendix C into `THREAT_MODEL.md` by Mara).
- **R1 fetches catalogue hosts only.** Owner-added Aerie feeds (R2) stay blocked until the `T-80` controls exist (redirects re-checked hop by hop, private addresses refused after DNS resolution).
- Parsing stays tokenizer-based, with no DTD or entity expansion, plain text only, `https:` links only (SA-2026-014 §7.4). Requests carry a generic `User-Agent`, no cookies, no `Referer`; logs never hold titles, URLs or bodies (§7.12).
- Data inventory delta: public feed items, source health and the owner's section and push choices, kept per §2 #3 (SA-2026-014 §8.6). Priya's review is deferred to the milestone (ADR-022 #a).

## 8. Options considered

| Option | Verdict |
| :-- | :-- |
| **A. One shared pipeline and archive (chosen)** | One fetch per source; the Digest and the Aerie always agree. |
| B. A separate Aerie fetcher beside `digest-core.js` | Double requests, two parsers to harden, the two views can disagree. |
| C. Raise the cap for all `launcher.open` targets | Widens the bridge input surface for non-web schemes, with no need. |
| D. Resolve Google News links to the publisher | One Google request per article, and newer links need JavaScript. |

## 9. Consequences

- Server: `lib/feed-core.js`, `aerie_items`, `aerie_feeds`, `aerie_settings` migrations, hook tests with saved feed samples, a deploy to the mini PC.
- Contracts and shell: `methods.ts` schema and docs for API 1.7, with tests that `https:` 2048 passes, `https:` 2049 fails, and non-`https:` over 128 fails.
- Docs: SA-2026-014 §14 D-2 closes on acceptance; K5 in SA-2026-014 §1.3 is updated to the restated wording; ADR-014 gains a pointer to this ADR.
- **Revisit** after 30 days of real alerts (Q-4), or if K4 or K5 miss their targets.
