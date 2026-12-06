import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkFeed, discoverFeeds, get, hopProblem, inspect, MAX_HOPS, toMarkdown, UA, verdict, youtubeChannelId } from './validate-aerie-feeds.mjs';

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
    expect(rows[0].split(' | ')).toHaveLength(16);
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
    expect(ps).toContain('| # | Feed | Origin | Result | HTTP | Hops | Final host | Content type | Format | Items | Newest (UTC) | Link / date / desc | Media items | ETag / LM / 304 | Size | Notes |');
    expect(ps).toContain('$MaxHops = 5');
    expect(ps).toContain(UA);
    expect([...ps].every((ch) => ch.charCodeAt(0) < 128)).toBe(true); // Windows PowerShell 5.1 reads BOM-less scripts as ANSI
  });
});

// Q-8 / T-55: redirects are followed by hand with the digest's policy; the report shows hops and the final host.
function fakeNet(routes, dns = {}) {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(url);
    const r = routes[url];
    if (!r) throw new Error(`unexpected request to ${url}`);
    const headers = new Headers(r.headers || {});
    return new Response(r.status === 304 || (r.status >= 300 && r.status < 400) ? null : r.body || '', { status: r.status, headers });
  };
  const resolve = async (host) => (host in dns ? dns[host] : ['93.184.215.14']);
  return { fetchImpl, resolve, seen, viaProxy: false };
}
const FEED_XML = '<?xml version="1.0"?><rss version="2.0"><channel><title>T</title><item><title>A</title><link>https://www.example.org/a</link><pubDate>Sat, 06 Dec 2026 12:00:00 GMT</pubDate></item></channel></rss>';

describe('aerie feed validator: redirects (Q-8)', () => {
  it('follows a legitimate chain by hand and reports hop count and final host', async () => {
    const net = fakeNet({
      'https://www.example.com/feed': { status: 301, headers: { Location: '/feed/' } },
      'https://www.example.com/feed/': { status: 302, headers: { Location: 'https://feeds.example.org/rss' } },
      'https://feeds.example.org/rss': { status: 200, headers: { 'Content-Type': 'application/rss+xml' }, body: FEED_XML },
    });
    const row = await checkFeed({ id: 'x', origin: 'nick', kind: 'feed', url: 'https://www.example.com/feed' }, net);
    expect(row.hops).toEqual([
      { status: 301, host: 'www.example.com' },
      { status: 302, host: 'www.example.com' },
    ]);
    expect(row.finalHost).toBe('feeds.example.org');
    expect(verdict('feed', row)).toEqual(['PASS', '']);
    const md = toMarkdown([row], { when: new Date('2026-12-06T12:00:00Z'), viaProxy: false });
    const cells = md.split('\n').find((l) => l.startsWith('| 1 |')).split(' | ');
    expect(cells[5]).toBe('2');
    expect(cells[6]).toBe('feeds.example.org');
    expect(md).toContain('via www.example.com (301) > www.example.com (302)');
    expect(md).toContain('including resolved addresses');
  });

  it('refuses a hop to a private, tailnet, metadata or loopback target before requesting it, and fails the feed', async () => {
    for (const target of ['https://127.0.0.1/', 'http://169.254.169.254/latest/meta-data/', 'https://10.0.0.8/', 'https://192.168.1.1/', 'https://100.100.100.100/', 'https://[::1]/', 'https://[fd7a:115c:a1e0::1]/', 'https://2130706433/', 'https://nas.tail1234.ts.net/']) {
      const net = fakeNet({ 'https://www.example.com/feed': { status: 302, headers: { Location: target } } });
      const row = await checkFeed({ id: 'x', origin: 'nick', kind: 'feed', url: 'https://www.example.com/feed' }, net);
      expect(row.refused, target).toMatch(/^redirect refused: /);
      expect(net.seen).toEqual(['https://www.example.com/feed']);
      expect(verdict('feed', row)[0]).toBe('FAIL');
      expect(row.hops).toEqual([{ status: 302, host: 'www.example.com' }]);
    }
  });

  it('refuses names that resolve to private or tailnet addresses, unless a resolving proxy hides DNS', async () => {
    const dns = { 'evil.example.net': ['10.1.1.1'], 'tail.example.net': ['fd7a:115c:a1e0::9'], 'unknown.example.net': null };
    expect(await hopProblem('https://evil.example.net/', async (h) => dns[h], false)).toBe('resolves to a private network address');
    expect(await hopProblem('https://tail.example.net/', async (h) => dns[h], false)).toBe('resolves to a tailnet (fd7a:115c:a1e0::/48) address');
    expect(await hopProblem('https://unknown.example.net/', async (h) => dns[h], false)).toBe('name does not resolve');
    expect(await hopProblem('https://unknown.example.net/', async (h) => dns[h], true)).toBe('');
    const net = fakeNet({ 'https://www.example.com/feed': { status: 307, headers: { Location: 'https://evil.example.net/rss' } } }, dns);
    const r = await get('https://www.example.com/feed', net);
    expect(r.refused).toBe('redirect refused: resolves to a private network address');
    expect(net.seen).toEqual(['https://www.example.com/feed']);
  });

  it('stops after MAX_HOPS redirects and on a missing Location', async () => {
    expect(MAX_HOPS).toBe(5);
    const routes = {};
    for (let i = 0; i < 8; i++) routes[`https://www.example.com/r${i}`] = { status: 302, headers: { Location: `/r${i + 1}` } };
    const net = fakeNet(routes);
    const r = await get('https://www.example.com/r0', net);
    expect(r.refused).toBe('redirect refused: more than 5 redirects');
    expect(r.hops).toHaveLength(5);
    expect((await get('https://www.example.com/x', fakeNet({ 'https://www.example.com/x': { status: 302 } }))).refused).toBe('redirect refused: missing or malformed Location');
  });
});

describe('aerie feed validator: real Milford samples (R0, 2026-12-06)', () => {
  const sample = (name) => readFileSync(new URL(`../server/tests/fixtures/aerie/${name}.xml`, import.meta.url), 'utf8');
  it('reports the CivicPlus calendar fields and passes the town feeds', () => {
    const cal = inspect(sample('town-calendar'), 'text/xml');
    expect(cal.format).toBe('RSS 2.0');
    expect(cal.items).toBe(6);
    expect(cal.extensions).toEqual(['calendarEvent:EventDates', 'calendarEvent:EventTimes', 'calendarEvent:Location']);
    for (const name of ['town-alerts', 'town-news', 'town-calendar', 'town-agendas', 'library-news']) expect(verdict('feed', { status: 200, info: inspect(sample(name), 'text/xml') }), name).toEqual(['PASS', '']);
  });
});
