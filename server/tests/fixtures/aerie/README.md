# The Aerie R0 feed samples

Public feed bodies saved by `node tools/validate-aerie-feeds.mjs --save` on 2026-12-06 at 12:25 UTC (SA-2026-014 R0), unchanged. They are municipal and library notices: no personal data, no article text from the press, no images. They keep the R1 parser tests hermetic (no live sites in CI). Google News, YouTube and press samples are not committed (third-party copyright, and Google News results include obituaries).

| File | Source |
| :-- | :-- |
| `town-alerts.xml` | Town of Milford Alert Center, `RSSFeed.aspx?ModID=63&CID=All-0` |
| `town-news.xml` | Town of Milford News Flash, `RSSFeed.aspx?ModID=1&CID=All-newsflash.xml` |
| `town-calendar.xml` | Town of Milford Calendar, `RSSFeed.aspx?ModID=58&CID=All-calendar.xml` (with `calendarEvent:*` fields) |
| `town-agendas.xml` | Town of Milford Agenda Center, `RSSFeed.aspx?ModID=65&CID=All-0` |
| `library-news.xml` | Milford Town Library News Flash, `RSSFeed.aspx?ModID=1&CID=All-newsflash.xml` |
