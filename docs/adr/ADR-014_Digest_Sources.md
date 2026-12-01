---
id: ADR-014
title: Digest sources for Today (News headlines and the Weather glance)
status: Accepted
date: 2026-11-29
decided_by: nick
supersedes: []
---

# ADR-014: Digest sources for Today

Source: SA-2026-010 decision 2 ("Weather is built separately and publishes a `core_glances` card; News is fetched on the mini PC and published the same way; sources chosen in ADR-014"), Refresh plan R2 S3.

## 1. Context

Zone 4 of Today shows a digest: at most two local headlines and the current weather. Today only reads `core_glances` (ADR-012 #7), and the phone never calls outside services. So the mini PC fetches and publishes, the same way EatWell's intake glance is projected.

## 2. Decisions

| # | Decision | Rationale |
| :-- | :-- | :-- |
| 1 | **Weather** comes from the Weather app (SA-2026-011 R1): its server refresh publishes `weather/now` (temperature, condition, active alert headline, source and time). Nothing extra is built for Today; the dock already shows a tile for any server glance. | One owner of weather data and NOAA rules. |
| 2 | **News** comes from **RSS/Atom feeds the owner lists** (Settings → Digest, stored on the server), fetched by a mini PC cron every 30 minutes, 07:00–22:00. The two newest items across the feeds become a `news/digest` glance: headline, source name and link only. No article text is stored. | No API key, no account, no tracking, and the owner picks the outlets. Every major local outlet publishes RSS. |
| 3 | Links open in the phone's browser through the `launcher.open` allowlist (`https:` only). | Same path as other hand-offs (T-44). |
| 2a | **Feed discovery:** the owner enters a site's homepage or a feed URL. The mini PC fetches the page once and takes its `<link rel="alternate" type="application/rss+xml|atom+xml">`; failing that it tries `/feed/` and `/rss`. The resolved feed URL is stored, and Settings → Digest shows each source as *working*, *no feed found* or *failing* (last error, no content). | The owner should not have to hunt for feed URLs; some outlets (e.g. Gannett papers) publish none, and that should be visible rather than silent. |
| 4 | Feed fetching (feeds, homepages and YouTube channel pages) is limited to `https:` URLs, 1 MB per response, 10 s timeout, with a redirect cap; a broken feed is skipped and logged without content. | The mini PC fetches URLs the owner typed; this keeps it from being steered at the tailnet or flooded. |

## 3. Options considered for News

| Option | For | Against |
| :-- | :-- | :-- |
| **A. Owner-listed RSS (proposed)** | Free, no key, any outlet, nothing leaves the mini PC but the feed request | Feeds differ in quality; the owner must list them |
| B. A news API (NewsAPI, GNews) | One query for "local news near X" | API key on the server, free tiers forbid production use or delay articles, and the query reveals location |
| C. No News; weather only | Least work | Leaves the spec's digest half empty |

## 4. Decision (Nick, 2026-11-29)

Option A, owner-listed feeds. Nick's research (2026-11-29) found two sources with native feeds and two that publish only on YouTube. Starting sources, offered in Settings → Digest and editable there:

| Source | Platform | Feed used | Notes |
| :-- | :-- | :-- | :-- |
| Milford Daily News | Gannett (USA TODAY Network) | `https://www.milforddailynews.com/section/feed` | Gannett often drops or rate-limits these; Settings shows *failing* if it stops answering with XML. The legacy `http://…/rss` fallback is **not** used (https only, #4). |
| Milford Free Press | WordPress | `https://www.milfordfreepress.com/categories/news/feed/` | Community (`/categories/community-announcements/feed/`) and Sports (`/categories/sports/feed/`) can be added in Settings. |
| Milford TV | Squarespace site; meetings and broadcasts on YouTube | YouTube channel `youtube.com/user/MyMilfordTV` → `https://www.youtube.com/feeds/videos.xml?channel_id=<UC…>` | Highest-signal source for town meetings (Select Board, School Committee, Finance Committee). |
| Local Raydio | GoDaddy site, no feed | YouTube handle `@LocalRaydio` → the same YouTube feed | Dropped if the channel has no recent uploads. |

### 4.1 Source kinds

| Kind | The owner enters | The mini PC stores |
| :-- | :-- | :-- |
| `feed` | An RSS or Atom URL, or a homepage (discovered per #2a) | The feed URL |
| `youtube` | A channel URL, `/user/…` URL or `@handle` | The `channel_id`, read once from the channel page (`"channelId"` / `externalId`), and YouTube's public Atom feed. No API key. |

Rejected: third-party feed generators (RSS.app, PolitePol) and homepage change-detection. They add an outside account or scraping fragile pages, against #2.

### 4.2 Digest rule

At most **one item per source** in the two headlines, newest first, so a run of meeting uploads cannot crowd out the papers. Items older than 48 hours are left out; if nothing is recent, the News tile shows "No new local news".

### 4.3 Verification

The build environment cannot reach these hosts, so every URL above is unverified. On first run the mini PC fetches each source and Settings → Digest shows *working* / *no feed found* / *failing*. Any source still not *working* at the R2 S3 device check (D10) is recorded there and replaced or removed.

### 4.4 Build notes (Refresh R2 S3, 2026-11-30)

- `digest_sources` (owner-only, server-side) holds each source's name, kind, what the owner typed, the resolved feed URL, status and last error. `core_glances` gains `link` (https only).
- `digest.pb.js`: cron every 30 minutes, run only 07:00–22:00 mini PC local time; `POST /api/sa/digest/refresh` (once a minute per owner) and `POST /api/sa/digest/starters`.
- Each headline is its own glance (`news/headline_1`, `news/headline_2`: source as title, headline as detail, link), or `news/news_none` ("No new local news"). Today shows them as **Local news** above the dock; a tap opens the story in the browser.

## 5. Consequences

- Server: `core_settings` (or a small `digest_feeds` collection), a cron hook with a feed parser in `lib/`, unit tests with saved feed samples, integration test for the glance.
- Shell: Settings → Digest (list of feed URLs); the News tile shows the two headlines; threat model entry for server-side fetching.
