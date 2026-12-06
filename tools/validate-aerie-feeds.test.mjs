import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkFeed, checkUrlStrict, discoverFeeds, get, hopProblem, hostIs, inspect, isGoogleNewsLink, loadCatalogue, MAX_HOPS, MAX_SAVE_BYTES, saveSample, toMarkdown, UA, verdict, youtubeChannelId } from './validate-aerie-feeds.mjs';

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

// CodeQL js/regex/missing-regexp-anchor (PR #67): hosts are compared after parsing, never by substring.
describe('aerie feed validator: host matching is parsed and exact (CodeQL, PR #67)', () => {
  const tricks = [
    'https://evil.com/?x=milfordma.gov',
    'https://evil.com/milfordma.gov/',
    'https://evil.com/#milfordma.gov',
    'https://milfordma.gov.evil.com/',
    'https://evilmilfordma.gov/',
    'https://milfordma.gov@evil.com/',
    'https://www.milfordma.gov:x@evil.com/',
    'https://evil.com\\@milfordma.gov/',
    'https://evil.com%2F@milfordma.gov/',
    'javascript://milfordma.gov/%0aalert(1)',
    'not a url milfordma.gov',
  ];

  it('hostIs matches the exact host or a dot-boundary subdomain only', () => {
    expect(hostIs('https://milfordma.gov/x', 'milfordma.gov')).toBe(true);
    expect(hostIs('https://MILFORDMA.GOV/x', 'milfordma.gov')).toBe(true);
    expect(hostIs('https://www.milfordma.gov/x', 'milfordma.gov')).toBe(false);
    expect(hostIs('https://www.milfordma.gov/x', 'milfordma.gov', { subdomains: true })).toBe(true);
    for (const t of tricks) {
      expect(hostIs(t, 'milfordma.gov'), t).toBe(false);
      expect(hostIs(t, 'milfordma.gov', { subdomains: true }), t).toBe(false);
    }
  });

  it('counts only real news.google.com article links as Google News redirects', () => {
    expect(isGoogleNewsLink('https://news.google.com/rss/articles/CBMiabc?oc=5')).toBe(true);
    expect(isGoogleNewsLink('https://news.google.com/articles/CBMiabc')).toBe(true);
    const fakes = [
      'https://evil.com/?x=news.google.com/articles/abc',
      'https://evil.com/news.google.com/rss/articles/abc',
      'https://news.google.com.evil.com/rss/articles/abc',
      'https://evilnews.google.com/rss/articles/abc',
      'https://notnews.google.com/articles/abc',
      'https://news.google.com@evil.com/rss/articles/abc',
      'https://news.google.com/search?q=/articles/',
      'https://news.google.com/topics/articles/abc',
    ];
    for (const f of fakes) expect(isGoogleNewsLink(f), f).toBe(false);
    const xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>T</title>${fakes.map((l) => `<item><title>x</title><link>${l.replace(/&/g, '&amp;')}</link></item>`).join('')}</channel></rss>`;
    expect(inspect(xml).googleNewsLinks).toBe(0);
  });

  it('checkUrlStrict refuses userinfo and parser tricks, and the host it reports is the host fetch would use', () => {
    for (const t of tricks) {
      const c = checkUrlStrict(t);
      if (c.ok) expect(c.host, t).toBe(new URL(t).hostname);
    }
    for (const t of ['https://milfordma.gov@evil.com/', 'https://www.milfordma.gov:x@evil.com/', 'https://evil.com\\@milfordma.gov/', 'https://evil.com%2F@milfordma.gov/', 'https://user:pw@www.milfordma.gov/']) expect(checkUrlStrict(t).ok, t).toBe(false);
    expect(checkUrlStrict('https://milfordma.gov.evil.com/')).toEqual({ ok: true, url: 'https://milfordma.gov.evil.com/', host: 'milfordma.gov.evil.com' });
    expect(checkUrlStrict('https://www.milfordma.gov#@evil.com').host).toBe('www.milfordma.gov');
    expect(checkUrlStrict('https://www.milfordma.gov?@evil.com').host).toBe('www.milfordma.gov');
  });
});

// CodeQL js/file-access-to-http (PR #67): every catalogue URL passes the digest's policy before any request.
describe('aerie feed validator: catalogue URLs are vetted before fetching (CodeQL, PR #67)', () => {
  it('the shipped catalogue loads, and every entry passes checkUrlStrict', () => {
    const feeds = loadCatalogue(readFileSync(new URL('./aerie-feeds.json', import.meta.url), 'utf8'));
    expect(feeds.length).toBeGreaterThan(0);
    for (const f of feeds) expect(checkUrlStrict(f.url).ok, f.id).toBe(true);
  });

  it('refuses a catalogue with an unsafe URL or id, naming every bad entry', () => {
    const cat = (feeds) => JSON.stringify({ feeds });
    const ok = { id: 'town-news', kind: 'feed', url: 'https://www.milfordma.gov/rss' };
    expect(() => loadCatalogue(cat([ok, { ...ok, id: 'a', url: 'https://127.0.0.1/' }]))).toThrow(/entry 2: url refused \(IP address\)/);
    expect(() => loadCatalogue(cat([{ ...ok, url: 'https://www.milfordma.gov@evil.com/' }]))).toThrow(/url refused/);
    expect(() => loadCatalogue(cat([{ ...ok, url: 'http://www.milfordma.gov/' }]))).toThrow(/not https/);
    expect(() => loadCatalogue(cat([{ ...ok, id: '../../etc/x' }]))).toThrow(/id must match/);
    expect(() => loadCatalogue(cat([ok, ok]))).toThrow(/duplicate id/);
    expect(() => loadCatalogue(cat([{ ...ok, kind: 'ftp' }]))).toThrow(/unknown kind/);
  });

  it('never sends a request for a refused first URL', async () => {
    const net = fakeNet({});
    for (const u of ['https://www.milfordma.gov@127.0.0.1/', 'https://evil.com\\@www.milfordma.gov/', 'http://www.milfordma.gov/']) {
      const row = await checkFeed({ id: 'x', origin: 'nick', kind: 'feed', url: u }, net);
      expect(row.refused, u).toMatch(/^blocked url: /);
    }
    expect(net.seen).toEqual([]);
  });
});

// CodeQL js/http-to-file-access (PR #67): --save names files from the catalogue id only, inside the save dir, capped.
describe('aerie feed validator: --save (CodeQL, PR #67)', () => {
  it('names the file from the sanitised id, stays inside the directory and caps the size', () => {
    const root = mkdtempSync(join(tmpdir(), 'aerie-save-'));
    const dir = join(root, 'samples');
    try {
      expect(saveSample(dir, 'town-news', false, '<rss/>')).toBe(join(dir, 'town-news.xml'));
      expect(saveSample(dir, 'Mdn', true, '<html>')).toBe(join(dir, 'mdn.html'));
      expect(saveSample(dir, '../../escape', false, 'x')).toBe(join(dir, 'escape.xml'));
      expect(saveSample(dir, '/etc/passwd', false, 'x')).toBe(join(dir, 'etc-passwd.xml'));
      expect(saveSample(dir, 'a\\..\\b\0c', false, 'x')).toBe(join(dir, 'a-b-c.xml'));
      expect(() => saveSample(dir, '../..', false, 'x')).toThrow('save refused: empty feed id');
      expect(() => saveSample(dir, '', false, 'x')).toThrow('save refused: empty feed id');
      saveSample(dir, 'big', false, 'a'.repeat(MAX_SAVE_BYTES + 1000));
      expect(statSync(join(dir, 'big.xml')).size).toBe(MAX_SAVE_BYTES);
      expect(readdirSync(root)).toEqual(['samples']);
      expect(readdirSync(dir).every((n) => /^[a-z0-9-]+\.(xml|html)$/.test(n))).toBe(true);
      expect(existsSync(join(root, 'escape.xml'))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('checkFeed saves under the catalogue id, whatever the response says', async () => {
    const root = mkdtempSync(join(tmpdir(), 'aerie-save-'));
    try {
      const net = fakeNet({ 'https://www.example.com/feed': { status: 200, headers: { 'Content-Type': 'application/rss+xml', 'Content-Disposition': 'attachment; filename="../../evil.sh"' }, body: FEED_XML } });
      await checkFeed({ id: 'example-feed', origin: 'nick', kind: 'feed', url: 'https://www.example.com/feed' }, { ...net, saveDir: root });
      expect(readdirSync(root)).toEqual(['example-feed.xml']);
      expect(readFileSync(join(root, 'example-feed.xml'), 'utf8')).toBe(FEED_XML);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
