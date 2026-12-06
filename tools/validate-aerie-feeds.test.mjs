import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { discoverFeeds, inspect, toMarkdown, UA, verdict, youtubeChannelId } from './validate-aerie-feeds.mjs';

// SA-2026-014 R0: the feed validator's checks run on saved samples, never on live sites (hermetic).
const RSS = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:calendarEvent="https://example.test/calendar" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel><title>Town News Flash</title>
<item><title>Water main flushing</title><link>https://www.milfordma.gov/CivicAlerts.aspx?AID=1</link><pubDate>Fri, 05 Dec 2026 14:00:00 EST</pubDate><description><![CDATA[<p>Hydrant flushing <img src="x.png"></p>]]></description><calendarEvent:EventDates>December 8, 2026</calendarEvent:EventDates></item>
<item><title>Snow parking ban</title><link>https://www.milfordma.gov/AlertCenter.aspx?AID=2</link><dc:date>2026-12-06T08:00:00-05:00</dc:date></item>
<item><title>No date</title><link>https://www.milfordma.gov/x</link></item>
</channel></rss>`;

const ATOM = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
<title>Milford TV</title>
<entry><title>Select Board 12/1</title><link rel="alternate" href="https://www.youtube.com/watch?v=abc"/><published>2026-12-02T01:00:00+00:00</published><media:group><media:thumbnail url="https://i.ytimg.com/x.jpg"/><media:description>Meeting</media:description></media:group></entry>
</feed>`;

const GNEWS = `<?xml version="1.0"?><rss version="2.0"><channel><title>"Milford MA" - Google News</title>
<item><title>Town meeting backs budget - Milford Daily News</title><link>https://news.google.com/rss/articles/CBMiabc?oc=5</link><pubDate>Sat, 06 Dec 2026 12:00:00 GMT</pubDate><description>&lt;a href="https://news.google.com/rss/articles/CBMiabc"&gt;Town meeting&lt;/a&gt;</description><source url="https://www.milforddailynews.com">Milford Daily News</source></item>
</channel></rss>`;

describe('aerie feed validator: inspect', () => {
  it('reads RSS 2.0: items, newest date, links, dates, descriptions, media and namespaced extensions', () => {
    const r = inspect(RSS, 'application/rss+xml');
    expect(r.format).toBe('RSS 2.0');
    expect(r.title).toBe('Town News Flash');
    expect(r.items).toBe(3);
    expect(r.withLink).toBe(3);
    expect(r.withDate).toBe(2);
    expect(r.withDesc).toBe(1);
    expect(r.media).toBe(1);
    expect(r.newest).toBe('2026-12-06T13:00:00.000Z');
    expect(r.extensions).toEqual(['calendarEvent:EventDates']);
    expect(verdict('feed', { status: 200, info: r })).toEqual(['CHECK', '1 item(s) without a usable date']);
  });

  it('reads Atom (YouTube) with alternate links and media thumbnails', () => {
    const r = inspect(ATOM);
    expect(r.format).toBe('Atom');
    expect(r.items).toBe(1);
    expect(r.withLink).toBe(1);
    expect(r.withDesc).toBe(1);
    expect(r.media).toBe(1);
    expect(verdict('youtube', { status: 200, info: r })).toEqual(['PASS', '']);
  });

  it('counts Google News redirect links and <source> tags (dedupe input)', () => {
    const r = inspect(GNEWS);
    expect(r.googleNewsLinks).toBe(1);
    expect(r.sourceTags).toBe(1);
    expect(verdict('feed', { status: 200, info: r })[0]).toBe('PASS');
  });

  it('refuses XML that declares a DTD or entities instead of expanding it', () => {
    const bomb = '<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;">]><rss version="2.0"><channel><item><title>&lol2;</title></item></channel></rss>';
    const r = inspect(bomb);
    expect(r.dtd).toBe(true);
    expect(r.items).toBe(0);
    expect(verdict('feed', { status: 200, info: r })).toEqual(['FAIL', 'DOCTYPE/ENTITY in XML']);
  });

  it('treats HTML as a page, not a feed, and fails it when a feed was expected', () => {
    const r = inspect('<!DOCTYPE html><html><head><title>x</title></head></html>', 'text/html; charset=utf-8');
    expect(r.format).toBe('HTML');
    expect(verdict('feed', { status: 200, info: r })).toEqual(['FAIL', 'HTML']);
  });

  it('fails on HTTP errors and network errors before looking at the body', () => {
    expect(verdict('feed', { status: 403, info: inspect('') })).toEqual(['FAIL', 'HTTP 403']);
    expect(verdict('feed', { error: 'timeout', info: inspect('') })).toEqual(['FAIL', 'timeout']);
  });
});

describe('aerie feed validator: discovery', () => {
  it('finds advertised feeds and CivicPlus RSSFeed.aspx links on a page, resolved against the page', () => {
    const html = '<link rel="alternate" type="application/rss+xml" href="/feed/"><a href="RSSFeed.aspx?ModID=1&amp;CID=All-newsflash.xml">RSS</a>';
    expect(discoverFeeds(html, 'https://www.milfordtownlibrary.org/CivicAlerts.aspx')).toEqual([
      'https://www.milfordtownlibrary.org/feed/',
      'https://www.milfordtownlibrary.org/RSSFeed.aspx?ModID=1&CID=All-newsflash.xml',
    ]);
    expect(verdict('page', { status: 200, info: { ...inspect(html, 'text/html'), feedLinks: ['a'] } })[0]).toBe('PASS');
  });

  it('reads a YouTube channel id from a channel page', () => {
    expect(youtubeChannelId('{"externalId":"UCabcdefghijklmnopqrstuv"}')).toBe('UCabcdefghijklmnopqrstuv');
    expect(youtubeChannelId('<html></html>')).toBeNull();
  });
});

describe('aerie feed validator: report and catalogue', () => {
  it('writes one Markdown row per feed with no raw pipes from the data', () => {
    const md = toMarkdown([{ feed: { id: 'gnews-milford', origin: 'nick', kind: 'feed', url: 'https://news.google.com/rss' }, status: 200, contentType: 'application/rss+xml; charset=UTF-8', bytes: 2048, info: inspect(GNEWS), validators: '- / LM', conditional: '304', finalHost: 'news.google.com' }], { when: new Date('2026-12-06T12:00:00Z') });
    const rows = md.split('\n').filter((l) => l.startsWith('| 1 |'));
    expect(rows).toHaveLength(1);
    expect(rows[0].split(' | ')).toHaveLength(14);
    expect(md).toContain('PASS 1 / CHECK 0 / FAIL 0 of 1');
    expect(md).toContain(UA);
  });

  it('the catalogue is https only, ids are unique, and every agent-added feed is marked as such', () => {
    const list = JSON.parse(readFileSync(new URL('./aerie-feeds.json', import.meta.url), 'utf8')).feeds;
    const ids = list.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const f of list) {
      expect(f.url.startsWith('https://')).toBe(true);
      expect(['feed', 'page', 'youtube']).toContain(f.kind);
      expect(['nick', 'adr-014', 'agent-proposed']).toContain(f.origin);
    }
    // The PowerShell twin reads the same list and must keep the same column set.
    const ps = readFileSync(new URL('./validate-aerie-feeds.ps1', import.meta.url), 'utf8');
    expect(ps).toContain('| # | Feed | Origin | Result | HTTP | Content type | Format | Items | Newest (UTC) | Link / date / desc | Media items | ETag / LM / 304 | Size | Notes |');
    expect(ps).toContain(UA);
    expect([...ps].every((ch) => ch.charCodeAt(0) < 128)).toBe(true); // Windows PowerShell 5.1 reads BOM-less scripts as ANSI
  });
});
