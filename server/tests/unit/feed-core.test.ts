import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
/* eslint-disable @typescript-eslint/no-explicit-any */
const lib = require('../../pb_hooks/lib/feed-core.js') as Record<string, any>;
const digest = require('../../pb_hooks/lib/digest-core.js') as Record<string, any>;

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const NOW = new Date(2026, 11, 8, 12, 0, 0).getTime(); // local noon
const H = 3600 * 1000;
const D = 24 * H;
const iso = (ms: number) => new Date(ms).toISOString();
const bytes = (s: string) => Array.from(Buffer.from(s, 'utf8'));
const toText = (b: number[]) => Buffer.from(b).toString('utf8');

const SRC = { id: 's1', name: 'Town of Milford News', kind: 'feed', input: 'https://www.milfordma.gov/RSSFeed.aspx?ModID=1', section: 'town', trust: 'official' };
const rss = (items: string) => `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${items}</channel></rss>`;
const item = (o: { title?: string; link?: string; guid?: string; desc?: string; date?: string; extra?: string }) =>
  `<item><title>${o.title ?? 'A title'}</title><link>${o.link ?? 'https://www.milfordma.gov/a'}</link>${o.guid ? `<guid>${o.guid}</guid>` : ''}<description>${o.desc ?? ''}</description><pubDate>${o.date ?? 'Mon, 07 Dec 2026 10:00:00 GMT'}</pubDate>${o.extra ?? ''}</item>`;
const norm = (raw: any, src: any = SRC, now = NOW) => lib.normalizeItem({ guid: '', title: 'T', link: 'https://www.milfordma.gov/a', at: now - H, summary: '', publisher: '', publisherHost: '', startDate: '', startTime: '', endTime: '', location: '', ...raw }, src, now, sha);

const res = (statusCode: number, body = '', headers: Record<string, string[]> = {}) => ({ statusCode, headers, body: bytes(body) });
const io = (send: (r: any) => any) => ({ send, toText, sha256: sha });
const FEED_SRC = { kind: 'feed', input: SRC.input, feed_url: 'https://www.milfordma.gov/feed.xml', etag: '', last_modified: '', body_hash: '' };

describe('AE-01 / T-78 conditional GET and body_hash skip', () => {
  it('sends If-None-Match / If-Modified-Since when validators are known', () => {
    const r = lib.buildRequest('https://x.example.com/f', { etag: '"abc"', last_modified: 'Mon, 07 Dec 2026 10:00:00 GMT' });
    expect(r.headers['If-None-Match']).toBe('"abc"');
    expect(r.headers['If-Modified-Since']).toBe('Mon, 07 Dec 2026 10:00:00 GMT');
  });
  it('a 304 changes nothing', () => {
    const out = lib.pollSource({ ...FEED_SRC, etag: '"abc"' }, io(() => res(304)), NOW);
    expect(out.outcome).toBe('not_modified');
  });
  it('a 200 whose body hash is unchanged is not parsed', () => {
    const body = rss(item({}));
    const out = lib.pollSource({ ...FEED_SRC, body_hash: sha(body) }, io(() => res(200, body)), NOW);
    expect(out.outcome).toBe('unchanged');
    expect(out.items).toBeUndefined();
  });
  it('a changed 200 parses and returns validators and hash', () => {
    const body = rss(item({}));
    const out = lib.pollSource(FEED_SRC, io(() => res(200, body, { ETag: ['"e1"'], 'Last-Modified': ['Mon, 07 Dec 2026 10:00:00 GMT'], 'Cache-Control': ['max-age=600'] })), NOW);
    expect(out.outcome).toBe('ok');
    expect(out.items).toHaveLength(1);
    expect(out.etag).toBe('"e1"');
    expect(out.lastModified).toContain('2026');
    expect(out.bodyHash).toBe(sha(body));
    expect(out.maxAgeMs).toBe(600000);
  });
});

describe('AE-02 / T-79 schedule, window, Retry-After, backoff', () => {
  it('inWindow handles plain, wrapping and empty windows', () => {
    expect(lib.inWindow('07-22', 7)).toBe(true);
    expect(lib.inWindow('07-22', 22)).toBe(false);
    expect(lib.inWindow('07-22', 3)).toBe(false);
    expect(lib.inWindow('22-06', 23)).toBe(true);
    expect(lib.inWindow('22-06', 12)).toBe(false);
    expect(lib.inWindow('', 3)).toBe(true);
  });
  it('isDue honours next_fetch_at and the window', () => {
    expect(lib.isDue({ window: '', next_fetch_at: '' }, NOW)).toBe(true);
    expect(lib.isDue({ window: '', next_fetch_at: iso(NOW + H) }, NOW)).toBe(false);
    expect(lib.isDue({ window: '', next_fetch_at: iso(NOW - H) }, NOW)).toBe(true);
    expect(lib.isDue({ window: '13-14', next_fetch_at: '' }, NOW)).toBe(false);
    expect(lib.isDue({ window: '11-13', next_fetch_at: '' }, NOW)).toBe(true);
  });
  it('success: interval ±10% jitter, max-age longer than the interval wins, capped at 24 h', () => {
    const lo = lib.schedule({ interval_min: 60 }, { ok: true }, NOW, () => 0);
    const hi = lib.schedule({ interval_min: 60 }, { ok: true }, NOW, () => 0.999999);
    expect(Date.parse(lo.next_fetch_at) - NOW).toBe(Math.round(0.9 * H));
    expect(Date.parse(hi.next_fetch_at) - NOW).toBeLessThanOrEqual(1.1 * H);
    expect(lo.fail_count).toBe(0);
    const aged = lib.schedule({ interval_min: 10 }, { ok: true, maxAgeMs: 2 * H }, NOW, () => 0.5);
    expect(Date.parse(aged.next_fetch_at) - NOW).toBe(2 * H);
    const capped = lib.schedule({ interval_min: 10 }, { ok: true, maxAgeMs: 99 * D }, NOW, () => 0.5);
    expect(Date.parse(capped.next_fetch_at) - NOW).toBeLessThanOrEqual(D);
  });
  it('failures back off exponentially, up to 24 h, failing from the 5th, retried every 6 h', () => {
    const a = lib.schedule({ interval_min: 60, fail_count: 0 }, { ok: false }, NOW, () => 0.5);
    expect(a.fail_count).toBe(1);
    expect(Date.parse(a.next_fetch_at) - NOW).toBe(2 * H);
    const c = lib.schedule({ interval_min: 600, fail_count: 3 }, { ok: false }, NOW, () => 0.5);
    expect(Date.parse(c.next_fetch_at) - NOW).toBe(D);
    const f = lib.schedule({ interval_min: 60, fail_count: 4 }, { ok: false }, NOW, () => 0.5);
    expect(f.failing).toBe(true);
    expect(Date.parse(f.next_fetch_at) - NOW).toBe(6 * H);
  });
  it('Retry-After (seconds or HTTP date) is honoured and capped at 24 h', () => {
    expect(lib.parseRetryAfter('120', NOW)).toBe(120000);
    expect(lib.parseRetryAfter(new Date(NOW + H).toUTCString(), NOW)).toBeGreaterThan(H - 2000);
    expect(lib.parseRetryAfter('999999999', NOW)).toBe(D);
    expect(lib.parseRetryAfter('', NOW)).toBe(0);
    expect(lib.parseRetryAfter('nonsense', NOW)).toBe(0);
    const s = lib.schedule({ interval_min: 60 }, { ok: false, retryAfterMs: 5 * 60000 }, NOW, () => 0.5);
    expect(Date.parse(s.next_fetch_at) - NOW).toBe(5 * 60000);
  });
  it('a 429 or 503 carries Retry-After into the poll outcome', () => {
    const out = lib.pollSource(FEED_SRC, io(() => res(429, '', { 'Retry-After': ['90'] })), NOW);
    expect(out).toMatchObject({ outcome: 'error', error: 'HTTP 429', retryAfterMs: 90000 });
    const other = lib.pollSource(FEED_SRC, io(() => res(500)), NOW);
    expect(other).toMatchObject({ outcome: 'error', error: 'HTTP 500', retryAfterMs: 0 });
  });
});

describe('AE-03 / T-79 parsing limits and DTD refusal', () => {
  it('refuses a DTD or entity declaration', () => {
    const xml = '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY a "x">]><rss version="2.0"><channel></channel></rss>';
    expect(() => lib.parseFeed(xml)).toThrow('DTD not allowed');
    const out = lib.pollSource(FEED_SRC, io(() => res(200, xml)), NOW);
    expect(out).toMatchObject({ outcome: 'error', error: 'DTD not allowed' });
  });
  it('refuses a body that is not a feed', () => {
    expect(() => lib.parseFeed('<html></html>')).toThrow('not a feed');
    expect(lib.pollSource(FEED_SRC, io(() => res(200, '<html></html>')), NOW)).toMatchObject({ outcome: 'error', error: 'Not a feed' });
  });
  it('caps feed responses at 1 MB and YouTube discovery pages at 4 MB', () => {
    expect(lib.MAX_BYTES).toBe(1024 * 1024);
    expect(lib.MAX_YOUTUBE_HTML_BYTES).toBe(4 * 1024 * 1024);
    const big = lib.pollSource(FEED_SRC, io(() => res(200, rss(item({})), { 'Content-Length': [String(1024 * 1024 + 1)] })), NOW);
    expect(big).toMatchObject({ outcome: 'error', error: 'Response too large' });
    expect(digest.sizeError({}, 2 * 1024 * 1024, lib.MAX_YOUTUBE_HTML_BYTES)).toBeNull();
    expect(digest.sizeError({}, 5 * 1024 * 1024, lib.MAX_YOUTUBE_HTML_BYTES)).toMatch(/over 4 MB/);
  });
  it('reads at most 200 items', () => {
    const many = rss(Array.from({ length: 250 }, (_, i) => item({ title: `T${i}`, link: `https://www.milfordma.gov/${i}` })).join(''));
    expect(lib.parseFeed(many).items).toHaveLength(200);
  });
  it('parses Atom', () => {
    const atom = '<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>x1</id><title>Hi</title><link rel="alternate" href="https://a.example.com/p"/><published>2026-12-07T10:00:00Z</published><summary>Sum</summary></entry></feed>';
    const p = lib.parseFeed(atom);
    expect(p.format).toBe('atom');
    expect(p.items[0]).toMatchObject({ guid: 'x1', title: 'Hi', link: 'https://a.example.com/p', summary: 'Sum' });
  });
});

describe('AE-04 / T-80 text fields', () => {
  it('cuts titles at 300 characters', () => {
    expect(norm({ title: 'x'.repeat(500) }).title).toHaveLength(300);
  });
  it('excerpt is plain text of at most 280 characters and never reads content:encoded', () => {
    const p = lib.parseFeed(rss(item({ desc: '<p>Hello <b>world</b></p>', extra: '<content:encoded><![CDATA[<p>SECRET FULL BODY</p>]]></content:encoded>' })));
    expect(p.items[0].summary).toBe('Hello world');
    expect(JSON.stringify(p.items[0])).not.toContain('SECRET');
    expect(norm({ summary: 'y'.repeat(900) }).excerpt).toHaveLength(280);
  });
  it('excerpt is empty for aggregators and when it repeats the title', () => {
    expect(norm({ summary: 'some text' }, { ...SRC, trust: 'aggregator' }).excerpt).toBe('');
    expect(norm({ title: 'Same', summary: 'Same' }).excerpt).toBe('');
  });
  it('strips markup, bidi overrides and control characters', () => {
    expect(lib.plainText('<script>alert(1)</script>Hi')).not.toContain('<');
    const dirty = 'a‮b\u0000c⁦d‏e\u007Ff g';
    expect(lib.plainText(dirty)).toMatch(/^abcdef ?g$/);
    expect(lib.plainText('﻿hi')).toBe('hi');
    expect(lib.plainText('&#8238;x&#0;y&#x202e;z')).toBe('xyz');
    expect(lib.plainText('&lt;b&gt;bold&lt;/b&gt;')).toBe('bold');
  });
  it('never cuts a surrogate pair in half', () => {
    const t = lib.plainText('ab😀', 3);
    expect(t).toBe('ab');
  });
});

describe('AE-04 / T-81, T-82 links', () => {
  it('keeps https only and drops credentials and non-https schemes', () => {
    expect(lib.cleanLink('http://www.milfordma.gov/a')).toBe('');
    expect(lib.cleanLink('javascript:alert(1)')).toBe('');
    expect(lib.cleanLink('https://user:pw@www.milfordma.gov/a')).toBe('');
    expect(lib.cleanLink('https://www.milfordma.gov/a')).toBe('https://www.milfordma.gov/a');
    expect(norm({ link: 'http://www.milfordma.gov/a' }).link).toBe('');
  });
  it('removes tracking parameters and fragments, keeps real ones', () => {
    expect(lib.cleanLink('https://a.example.com/p?id=7&utm_source=x&fbclid=1&gclid=2#frag')).toBe('https://a.example.com/p?id=7');
    expect(lib.cleanLink('https://news.google.com/rss/articles/abc?oc=5&hl=en')).toBe('https://news.google.com/rss/articles/abc?hl=en');
    expect(lib.cleanLink('https://a.example.com/p?ref=x&utm_medium=y')).toBe('https://a.example.com/p');
  });
  it('urlKey ignores www, trailing slash, order and tracking', () => {
    expect(lib.urlKey('https://www.a.example.com/p/?b=2&a=1&utm_x=1')).toBe(lib.urlKey('https://a.example.com/p?a=1&b=2'));
  });
});

describe('AE-04 / T-82 dedupe and cross-feed merge', () => {
  const mk = (over: any, src: any = SRC) => norm(over, src);
  const ctx = (sources: any = { s1: { trust: 'official' }, s2: { trust: 'aggregator' }, s3: { trust: 'press' } }) => ({ now: NOW, sources, idOf: (k: string) => 'id_' + k.slice(0, 8) });

  it('uses guid, else URL, as the within-source identity', () => {
    expect(mk({ guid: 'g1' }).dedupe_key).toBe(mk({ guid: 'g1', link: 'https://www.milfordma.gov/other' }).dedupe_key);
    expect(mk({}).dedupe_key).toBe(mk({ link: 'https://milfordma.gov/a/?utm_x=1' }).dedupe_key);
    expect(mk({ guid: 'g1' }).dedupe_key).not.toBe(mk({ guid: 'g2' }).dedupe_key);
  });
  it('an update to a stored item patches it instead of creating one', () => {
    const first = mk({ guid: 'g1', title: 'Old' });
    const r1 = lib.reconcile([], [first], ctx());
    expect(r1.creates).toHaveLength(1);
    const stored = r1.creates.map((c: any) => ({ ...c }));
    const r2 = lib.reconcile(stored, [mk({ guid: 'g1', title: 'New' })], ctx());
    expect(r2.creates).toHaveLength(0);
    expect(r2.updates[0].patch.title).toBe('New');
  });
  it('a tombstone is never resurrected', () => {
    const first = mk({ guid: 'g1' });
    const stored = [{ ...first, id: 'id_' + first.dedupe_key.slice(0, 8), deleted: true }];
    const r = lib.reconcile(stored, [first], ctx());
    expect(r.creates).toHaveLength(0);
    expect(r.updates).toHaveLength(0);
  });
  it('Google News and native copy of one story: the native official copy wins, also_in notes the aggregator', () => {
    const gn = { ...SRC, id: 's2', name: 'Milford Daily News', input: 'https://news.google.com/rss/search?q=Milford+MA', trust: 'aggregator', section: 'news' };
    const nativeItem = mk({ guid: 'n1', title: 'Road closed on Main St', link: 'https://www.milfordma.gov/news/road' });
    const gItem = norm({ title: 'Road closed on Main St - Town of Milford', link: 'https://news.google.com/rss/articles/CBM123', publisher: 'Town of Milford', publisherHost: 'www.milfordma.gov', at: NOW - 2 * H }, gn);
    expect(gItem.via).toBe('Google News');
    expect(gItem.title_key).toBe(nativeItem.title_key);
    const r1 = lib.reconcile([], [nativeItem], ctx());
    const stored = r1.creates.map((c: any) => ({ ...c }));
    const r2 = lib.reconcile(stored, [gItem], ctx());
    expect(r2.creates).toHaveLength(0);
    expect(r2.updates[0].patch.also_in[0].name).toBe('Google News');
  });
  it('the aggregator copy stored first is superseded when the native copy arrives', () => {
    const gn = { ...SRC, id: 's2', trust: 'aggregator', section: 'news', input: 'https://news.google.com/rss/search?q=Milford+MA' };
    const gItem = norm({ title: 'Same story - Town of Milford', link: 'https://news.google.com/rss/articles/CBM9', publisher: 'Town of Milford', publisherHost: 'www.milfordma.gov' }, gn);
    const nativeItem = mk({ guid: 'n2', title: 'Same story' });
    const stored = lib.reconcile([], [gItem], ctx()).creates.map((c: any) => ({ ...c }));
    const r = lib.reconcile(stored, [nativeItem], ctx());
    expect(r.softDeletes).toEqual([stored[0].id]);
    expect(r.creates).toHaveLength(1);
    expect(r.creates[0].also_in[0].name).toBe('Google News');
  });
  it('the same canonical URL from two sources within 72 h is one story; beyond 72 h it is two', () => {
    const other = { ...SRC, id: 's3', name: 'Press', trust: 'press' };
    const a = mk({ guid: 'a', title: 'First headline', link: 'https://www.milfordma.gov/shared/story', at: NOW - H });
    const b = norm({ guid: 'b', title: 'Different headline', link: 'https://milfordma.gov/shared/story?utm_x=1', at: NOW - 2 * H }, other);
    const stored = lib.reconcile([], [a], ctx()).creates.map((c: any) => ({ ...c }));
    expect(lib.reconcile(stored, [b], ctx()).creates).toHaveLength(0);
    const late = norm({ guid: 'b', title: 'Different headline', link: 'https://milfordma.gov/shared/story', at: NOW - 100 * H }, other);
    expect(lib.reconcile(stored, [late], ctx()).creates).toHaveLength(1);
  });
  it('two outlets covering one event with different titles stay two items', () => {
    const other = { ...SRC, id: 's3', name: 'Press', trust: 'press' };
    const a = mk({ guid: 'a', title: 'Fire on Main', link: 'https://www.milfordma.gov/fire' });
    const b = norm({ guid: 'b', title: 'Blaze downtown', link: 'https://press.example.com/blaze' }, other);
    const stored = lib.reconcile([], [a], ctx()).creates.map((c: any) => ({ ...c }));
    expect(lib.reconcile(stored, [b], ctx()).creates).toHaveLength(1);
  });
  it('a site: Google News query keeps only that publisher', () => {
    const gn = { ...SRC, id: 's2', trust: 'aggregator', input: 'https://news.google.com/rss/search?q=site:milforddailynews.com&hl=en-US' };
    const link = 'https://news.google.com/rss/articles/Z1';
    expect(norm({ title: 'x - Daily', link, publisher: 'Daily', publisherHost: 'www.milforddailynews.com' }, gn)).not.toBeNull();
    expect(norm({ title: 'x - Other', link, publisher: 'Other', publisherHost: 'data.milforddailynews.com' }, gn)).toBeNull();
    expect(norm({ title: 'x - Other', link, publisher: 'Other', publisherHost: 'www.other.com' }, gn)).toBeNull();
  });
  it('drops items with no title', () => {
    expect(norm({ title: '' })).toBeNull();
  });
});

describe('AE-05 / T-85 retention', () => {
  it('computes expiry: 30 days news/alert/video, 14 days after meetings start, 60 days jobs and bids', () => {
    const pub = NOW - D;
    expect(Date.parse(lib.normalizeItem ? norm({ at: pub }).expires_at : '')).toBe(pub + 30 * D);
    expect(lib.expiresAt({ kind: 'alert', published_at: iso(pub) }, NOW)).toBe(pub + 30 * D);
    expect(lib.expiresAt({ kind: 'video', published_at: iso(pub) }, NOW)).toBe(pub + 30 * D);
    expect(lib.expiresAt({ kind: 'job', published_at: iso(pub) }, NOW)).toBe(pub + 60 * D);
    expect(lib.expiresAt({ kind: 'bid', published_at: iso(pub) }, NOW)).toBe(pub + 60 * D);
    const starts = new Date(2026, 11, 20, 18, 0).toISOString().slice(0, 16);
    expect(lib.expiresAt({ kind: 'meeting', published_at: iso(pub), starts_at: starts }, NOW)).toBe(Date.parse(starts) + 14 * D);
  });
  it('soft-deletes expired items', () => {
    const live = [
      { id: 'a', source: 's1', published_at: iso(NOW - 40 * D), expires_at: iso(NOW - 10 * D) },
      { id: 'b', source: 's1', published_at: iso(NOW - D), expires_at: iso(NOW + 29 * D) },
    ];
    expect(lib.retention(live, NOW)).toEqual(['a']);
  });
  it('keeps 200 per source (oldest go) and 3000 in total', () => {
    const live = Array.from({ length: 205 }, (_, i) => ({ id: 'i' + i, source: 's1', published_at: iso(NOW - i * 60000), expires_at: iso(NOW + D) }));
    const dropped = lib.retention(live, NOW).sort();
    expect(dropped).toHaveLength(5);
    expect(dropped).toEqual(['i200', 'i201', 'i202', 'i203', 'i204']);
    const total = Array.from({ length: 3010 }, (_, i) => ({ id: 't' + i, source: 'src' + (i % 30), published_at: iso(NOW - i * 1000), expires_at: iso(NOW + D) }));
    expect(lib.retention(total, NOW)).toHaveLength(10);
    expect(lib.PER_SOURCE_CAP).toBe(200);
    expect(lib.TOTAL_CAP).toBe(3000);
  });
  it('purges tombstones 14 days after they were deleted', () => {
    const t = [
      { id: 'old', deleted: true, updated: iso(NOW - 15 * D) },
      { id: 'new', deleted: true, updated: iso(NOW - 13 * D) },
      { id: 'live', deleted: false, updated: iso(NOW - 99 * D) },
    ];
    expect(lib.purgeable(t, NOW)).toEqual(['old']);
  });
});

describe('AE-08 / T-83 request privacy', () => {
  it('uses a generic UA and never sends Cookie, Referer or Authorization', () => {
    const r = lib.buildRequest('https://www.milfordma.gov/f', { etag: 'e' });
    expect(r.headers['User-Agent']).toBe(lib.UA);
    expect(lib.UA).not.toMatch(/superapp|nick|aquil|android|mozilla/i);
    const keys = Object.keys(r.headers).map((k) => k.toLowerCase());
    for (const bad of ['cookie', 'referer', 'authorization']) expect(keys).not.toContain(bad);
    expect(r.method).toBe('GET');
  });
  it('every request pollSource makes is clean', () => {
    const seen: any[] = [];
    lib.pollSource({ ...FEED_SRC, etag: 'x' }, io((r: any) => (seen.push(r), res(304))), NOW);
    expect(seen.length).toBeGreaterThan(0);
    for (const r of seen) {
      const keys = Object.keys(r.headers).map((k) => k.toLowerCase());
      expect(keys.some((k) => ['cookie', 'referer', 'authorization'].includes(k))).toBe(false);
    }
  });
  it('error classes carry no URL or content', () => {
    expect(lib.errorClass(new Error('blocked url: private host name'))).toBe('Address not allowed');
    expect(lib.errorClass(new Error('request timed out https://x.example.com/secret'))).toBe('Timeout');
    expect(lib.errorClass(new Error('weird https://x.example.com/secret'))).toBe('Fetch failed');
  });
});

describe('AE-09 / T-84 Alert Center push', () => {
  const ALERT_SRC = { section: 'alerts', origin: 'aerie_starter', input: 'https://www.milfordma.gov/RSSFeed.aspx?ModID=63&CID=All-0' };
  const cand = (id: string, ageH: number, state = '', title = 'Water main break') => ({ id, title, published_at: iso(NOW - ageH * H), fetched_at: iso(NOW - ageH * H), alert_pushed_at: state });
  const ctx = (o: any = {}) => ({ now: NOW, push: 'nudge', quietStart: '22:00', quietEnd: '07:00', pushesToday: 0, ...o });

  it('only the Town Alert Center catalogue row on the allow-listed host may push', () => {
    expect(lib.mayPush(ALERT_SRC)).toBe(true);
    expect(lib.mayPush({ ...ALERT_SRC, origin: 'owner' })).toBe(false);
    expect(lib.mayPush({ ...ALERT_SRC, section: 'news' })).toBe(false);
    expect(lib.mayPush({ ...ALERT_SRC, input: 'https://evil.example.com/rss' })).toBe(false);
    expect(lib.mayPush(null)).toBe(false);
  });
  it('sends one fresh alert to the nudges channel with a host-only message', () => {
    const p = lib.planAlertPush([cand('a1', 1)], ctx());
    expect(p.send.ids).toEqual(['a1']);
    expect(p.send.message).toMatchObject({ app: 'aerie', channel: 'nudges', title: 'Town alert', body: 'Water main break', click: 'superapp://aerie/item/a1' });
  });
  it('batches several alerts into one push', () => {
    const p = lib.planAlertPush([cand('a1', 1), cand('a2', 2)], ctx());
    expect(p.send.ids).toHaveLength(2);
    expect(p.send.message.body).toBe('2 town alerts');
    expect(p.send.message.click).toBe('superapp://aerie/section/town');
  });
  it('truncates the body to 80 characters', () => {
    const p = lib.planAlertPush([cand('a1', 1, '', 'x'.repeat(200))], ctx());
    expect(p.send.message.body.length).toBeLessThanOrEqual(80);
  });
  it('holds during quiet hours and sends the hold after they end, unless older than 24 h', () => {
    const night = new Date(2026, 11, 8, 23, 0).getTime();
    const held = lib.planAlertPush([{ ...cand('a1', 0), published_at: iso(night - H), fetched_at: iso(night - H) }], ctx({ now: night }));
    expect(held.send).toBeNull();
    expect(held.mark).toEqual({ a1: 'held' });
    const morning = lib.planAlertPush([{ ...cand('a1', 8, 'held') }], ctx());
    expect(morning.send.ids).toEqual(['a1']);
    expect(lib.planAlertPush([cand('a1', 30, 'held')], ctx()).mark).toEqual({ a1: 'skipped' });
  });
  it('inQuiet wraps midnight and defaults to 22:00-07:00', () => {
    expect(lib.inQuiet(new Date(2026, 11, 8, 23, 0).getTime())).toBe(true);
    expect(lib.inQuiet(new Date(2026, 11, 8, 6, 59).getTime())).toBe(true);
    expect(lib.inQuiet(new Date(2026, 11, 8, 7, 0).getTime())).toBe(false);
    expect(lib.inQuiet(NOW, '12:00', '13:00')).toBe(true);
  });
  it('never pushes an old backlog item, a pushed item or when the push is off', () => {
    expect(lib.planAlertPush([cand('old', 20)], ctx())).toEqual({ mark: { old: 'skipped' }, send: null });
    expect(lib.planAlertPush([cand('done', 1, iso(NOW - H))], ctx())).toEqual({ mark: {}, send: null });
    expect(lib.planAlertPush([cand('s', 1, 'skipped')], ctx()).send).toBeNull();
    expect(lib.planAlertPush([cand('a1', 1)], ctx({ push: 'off' }))).toEqual({ mark: { a1: 'skipped' }, send: null });
  });
  it('allows at most 3 pushes a day', () => {
    expect(lib.ALERT_PUSHES_PER_DAY).toBe(3);
    const p = lib.planAlertPush([cand('a1', 1)], ctx({ pushesToday: 3 }));
    expect(p.send).toBeNull();
    expect(p.mark).toEqual({ a1: 'skipped' });
    expect(lib.planAlertPush([cand('a1', 1)], ctx({ pushesToday: 2 })).send).not.toBeNull();
  });
  it('allow-lists only the town host', () => {
    expect(lib.ALERT_HOSTS).toEqual(['www.milfordma.gov']);
  });
});

describe('AE-18 aerie/alert Today glance', () => {
  const alert = (id: string, ageH: number, extra: any = {}) => ({ id, kind: 'alert', title: 'Boil water order', published_at: iso(NOW - ageH * H), fetched_at: iso(NOW - ageH * H), ...extra });
  it('shows the newest alert at most 24 h old, own app only', () => {
    const g = lib.alertGlance([alert('a', 10), alert('b', 2)], NOW, '2026-12-08');
    expect(g).toMatchObject({ key: 'alert', app_id: 'aerie', date: '2026-12-08', title: 'Town alert', detail: 'Boil water order', deep_link: 'superapp://aerie/item/b' });
  });
  it('is cleared (null) after 24 h, for deleted items and for non-alerts', () => {
    expect(lib.alertGlance([alert('a', 25)], NOW, '2026-12-08')).toBeNull();
    expect(lib.alertGlance([alert('a', 1, { deleted: true })], NOW, '2026-12-08')).toBeNull();
    expect(lib.alertGlance([alert('a', 1, { kind: 'news' })], NOW, '2026-12-08')).toBeNull();
    expect(lib.alertGlance([], NOW, '2026-12-08')).toBeNull();
  });
});

describe('AE-07 Digest reads the archive', () => {
  const stored = [
    { source: 's1', title: 'One', link: 'https://a.example.com/1', published_at: iso(NOW - H) },
    { source: 's1', title: 'Gone', link: 'https://a.example.com/2', published_at: iso(NOW - H), deleted: true },
    { source: 's1', title: 'NoLink', link: '', published_at: iso(NOW - H) },
    { source: 's2', title: 'Other', link: 'https://b.example.com/1', published_at: iso(NOW - H) },
  ];
  it('returns live linked items of one source as { title, link, at }', () => {
    expect(lib.digestItems(stored, 's1')).toEqual([{ title: 'One', link: 'https://a.example.com/1', at: NOW - H }]);
  });
  it('usesAerie reads arrays and strings', () => {
    expect(lib.usesAerie(['digest', 'aerie'])).toBe(true);
    expect(lib.usesAerie('digest,aerie')).toBe(true);
    expect(lib.usesAerie(['digest'])).toBe(false);
    expect(lib.usesAerie(undefined)).toBe(false);
  });
  it('planStarters adds missing catalogue rows and marks existing ones for The Aerie without duplicating', () => {
    const first = lib.AERIE_STARTERS[0];
    const plan = lib.planStarters([{ id: 'x', input: first.input, use: ['digest'], origin: 'starter' }]);
    expect(plan.mark).toEqual([{ id: 'x', starter: first }]);
    expect(plan.add).toHaveLength(lib.AERIE_STARTERS.length - 1);
    expect(lib.planStarters([{ id: 'x', input: first.input, use: ['digest', 'aerie'] }]).mark).toEqual([]);
  });
  it('the catalogue is https-only and only the Alert Center is an alerts section', () => {
    for (const s of lib.AERIE_STARTERS) expect(s.input.startsWith('https://')).toBe(true);
    expect(lib.AERIE_STARTERS.filter((s: any) => s.section === 'alerts')).toHaveLength(1);
  });
});

describe('aerie adapter owners() (CA-16)', () => {
  it('discovers a user with no aerie_settings rows, plus settings and source owners, without duplicates', () => {
    (globalThis as Record<string, unknown>).__hooks = new URL('../../pb_hooks', import.meta.url).pathname;
    const adapter = require('../../pb_hooks/lib/aerie-adapter.js') as Record<string, any>;
    const rec = (owner: string) => ({ id: owner, getString: (k: string) => (k === 'owner' ? owner : '') });
    const tables: Record<string, unknown[]> = {
      users: [rec('userNew'), rec('userOld')],
      aerie_settings: [rec('userOld')],
      digest_sources: [rec('userOld'), rec('userSrcOnly')],
    };
    const app = { findRecordsByFilter: (c: string) => tables[c] ?? [] };
    expect(adapter.owners(app).sort()).toEqual(['userNew', 'userOld', 'userSrcOnly']);
  });
});
