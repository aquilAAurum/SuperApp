---
id: ADR-014
title: Digest sources for Today (News headlines and the Weather glance)
status: Proposed
date: 2026-11-29
decided_by: pending (nick)
supersedes: []
---

# ADR-014: Digest sources for Today

Source: SA-2026-010 decision 2 ("Weather is built separately and publishes a `core_glances` card; News is fetched on the mini PC and published the same way; sources chosen in ADR-014"), Refresh plan R2 S3.

## 1. Context

Zone 4 of Today shows a digest: at most two local headlines and the current weather. Today only reads `core_glances` (ADR-012 #7), and the phone never calls outside services. So the mini PC fetches and publishes, the same way EatWell's intake glance is projected.

## 2. Proposed decisions

| # | Decision | Rationale |
| :-- | :-- | :-- |
| 1 | **Weather** comes from the Weather app (SA-2026-011 R1): its server refresh publishes `weather/now` (temperature, condition, active alert headline, source and time). Nothing extra is built for Today; the dock already shows a tile for any server glance. | One owner of weather data and NOAA rules. |
| 2 | **News** comes from **RSS/Atom feeds the owner lists** (Settings → Digest, stored on the server), fetched by a mini PC cron every 30 minutes, 07:00–22:00. The two newest items across the feeds become a `news/digest` glance: headline, source name and link only. No article text is stored. | No API key, no account, no tracking, and the owner picks the outlets. Every major local outlet publishes RSS. |
| 3 | Links open in the phone's browser through the `launcher.open` allowlist (`https:` only). | Same path as other hand-offs (T-44). |
| 4 | Feed fetching is limited to `https:` URLs, 1 MB per response, 10 s timeout, with a redirect cap; a broken feed is skipped and logged without content. | The mini PC fetches URLs the owner typed; this keeps it from being steered at the tailnet or flooded. |

## 3. Options considered for News

| Option | For | Against |
| :-- | :-- | :-- |
| **A. Owner-listed RSS (proposed)** | Free, no key, any outlet, nothing leaves the mini PC but the feed request | Feeds differ in quality; the owner must list them |
| B. A news API (NewsAPI, GNews) | One query for "local news near X" | API key on the server, free tiers forbid production use or delay articles, and the query reveals location |
| C. No News; weather only | Least work | Leaves the spec's digest half empty |

## 4. Open for Nick

1. Approve option A (or choose B/C).
2. Which outlets? A starting list of 2–4 local sources (town paper, local TV station, regional public radio) is enough; it can be changed in Settings later.

## 5. Consequences

- Server: `core_settings` (or a small `digest_feeds` collection), a cron hook with a feed parser in `lib/`, unit tests with saved feed samples, integration test for the glance.
- Shell: Settings → Digest (list of feed URLs); the News tile shows the two headlines; threat model entry for server-side fetching.
