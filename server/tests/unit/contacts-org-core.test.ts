import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
/* eslint-disable @typescript-eslint/no-explicit-any */
const lib = require('../../pb_hooks/lib/contacts-org-core.js') as Record<string, any>;

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const NOW = Date.UTC(2026, 11, 8, 12, 0, 0);
const NOW_ISO = new Date(NOW).toISOString();
const D = 24 * 3600 * 1000;
const bytes = (s: string) => Array.from(Buffer.from(s, 'utf8'));
const toText = (b: number[]) => Buffer.from(b).toString('utf8');
const res = (statusCode: number, body = '', headers: Record<string, string[]> = {}) => ({ statusCode, headers, body: bytes(body) });
const raw = (o: Record<string, unknown>) => ({ guid: '', title: 'Acme opens plant', link: 'https://news.example.com/a', at: NOW - D, summary: '', publisher: '', ...o });

// T-92
describe('validateOrgUrl (T-92)', () => {
  it('accepts a plain public https host', () => {
    expect(lib.validateOrgUrl('https://www.acme.com/about')).toMatchObject({ ok: true, host: 'www.acme.com' });
  });
  it.each([
    ['http scheme', 'http://acme.com'],
    ['javascript scheme', 'javascript:alert(1)'],
    ['file scheme', 'file:///etc/passwd'],
    ['IPv4 literal', 'https://8.8.8.8/'],
    ['loopback', 'https://127.0.0.1/'],
    ['loopback decimal', 'https://2130706433/'],
    ['localhost', 'https://localhost/'],
    ['private 10/8', 'https://10.0.0.5/'],
    ['private 192.168', 'https://192.168.1.1/'],
    ['tailscale CGNAT', 'https://100.64.1.2/'],
    ['.ts.net', 'https://mini-pc.tail1234.ts.net/'],
    ['.local', 'https://printer.local/'],
    ['IPv6 literal', 'https://[::1]/'],
    ['userinfo', 'https://user:pw@acme.com/'],
    ['non-standard port', 'https://acme.com:8443/'],
    ['wildcard DNS', 'https://127.0.0.1.nip.io/'],
  ])('rejects %s', (_n, url) => {
    expect(lib.validateOrgUrl(url).ok).toBe(false);
  });
});

// T-93
describe('outbound request building (T-93)', () => {
  it('builds the Wikipedia summary URL from the org name only', () => {
    expect(lib.buildWikipediaUrl('Acme Corp & Sons')).toBe('https://en.wikipedia.org/api/rest_v1/page/summary/Acme_Corp_%26_Sons');
    expect(lib.buildWikipediaUrl('  ')).toBe('');
    expect(lib.buildWikipediaUrl('../../etc/passwd')).not.toContain('/etc/');
  });
  it('builds the Google News query from name, or name OR domain', () => {
    const base = 'https://news.google.com/rss/search?q=';
    expect(lib.buildGoogleNewsUrl('Acme Corp')).toBe(`${base}${encodeURIComponent('"Acme Corp"')}&hl=en-US&gl=US&ceid=US:en`);
    expect(lib.buildGoogleNewsUrl('Acme Corp', 'acme.com')).toBe(`${base}${encodeURIComponent('"Acme Corp" OR acme.com')}&hl=en-US&gl=US&ceid=US:en`);
    expect(lib.buildGoogleNewsUrl('Acme', 'x.com/path?q=1')).not.toContain('path'); // a non-domain is ignored
    expect(lib.validateOrgUrl(lib.buildGoogleNewsUrl('Acme', 'acme.com')).ok).toBe(true);
    expect(lib.validateOrgUrl(lib.buildWikipediaUrl('Acme')).ok).toBe(true);
  });

  const fakeApp = (org: Record<string, any>) => {
    const saved: any[] = [];
    const orgRec = { id: 'org1', getString: (f: string) => org[f] ?? '', getBool: (f: string) => !!org[f], getInt: () => 1, set: vi.fn() };
    (globalThis as any).Record = class {
      f: Record<string, any> = {};
      constructor(public col: any) {}
      set(k: string, v: any) {
        this.f[k] = v;
      }
    };
    return {
      saved,
      app: {
        findRecordsByFilter: () => [],
        findCollectionByNameOrId: (n: string) => n,
        findRecordById: () => orgRec,
        save: (r: any) => saved.push(r),
      },
      orgRec,
    };
  };
  afterEach(() => {
    delete (globalThis as any).Record;
    vi.restoreAllMocks();
  });

  it('sends only org name/domain on generic, cookie-less requests, and logs counts only', () => {
    const org = { entity: 'ent1', owner: 'usr1', name: 'Acme Corp', domain: 'acme.com', website: 'https://www.acme.com', news_enabled: true };
    const { app } = fakeApp(org);
    const sent: any[] = [];
    const logs: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((m: string) => void logs.push(String(m)));
    const io = {
      send: (r: any) => {
        sent.push(r);
        return res(200, '<html><meta name="description" content="Acme makes anvils"></html>');
      },
      toText,
      sha256: sha,
    };
    lib.enrichOrgAndFetchNews(app, { ...fakeApp(org).orgRec }, io, NOW, {});
    expect(sent.length).toBeGreaterThanOrEqual(3);
    const hosts = sent.map((r) => new URL(r.url).host);
    expect(hosts.every((h) => ['www.acme.com', 'en.wikipedia.org', 'news.google.com'].includes(h))).toBe(true);
    for (const r of sent) {
      expect(Object.keys(r.headers).map((h) => h.toLowerCase())).not.toEqual(expect.arrayContaining(['cookie']));
      expect(Object.keys(r.headers).map((h) => h.toLowerCase())).not.toContain('authorization');
      expect(r.headers['User-Agent']).toBe('Supra-feeds/1.0 (self-hosted)');
      expect(r.timeout).toBe(10);
      expect(r.url).not.toMatch(/jane|@|555-|note/i);
    }
    const log = JSON.parse(logs[logs.length - 1]!);
    expect(Object.keys(log).sort()).toEqual(['level', 'msg', 'news_created', 'news_deleted', 'proposed', 'sources']);
    expect(logs.join('')).not.toMatch(/Acme|acme\.com|anvils/);
  });

  it('never fetches an unsafe stored website', () => {
    const org = { entity: 'e', owner: 'u', name: 'Evil', website: 'https://127.0.0.1/', news_enabled: false };
    const { app } = fakeApp(org);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const sent: string[] = [];
    lib.enrichOrgAndFetchNews(app, fakeApp(org).orgRec, { send: (r: any) => (sent.push(r.url), res(404)), toText, sha256: sha }, NOW, { news: false });
    expect(sent.every((u) => !u.includes('127.0.0.1'))).toBe(true);
  });

  it('refuses a redirect to a private host and bodies over 1 MB', () => {
    const redirect = lib.fetchText({ send: () => res(302, '', { Location: ['https://100.64.0.1/x'] }), toText }, 'https://acme.com/');
    expect(redirect).toBe('');
    const big = lib.fetchText({ send: () => res(200, 'x', { 'Content-Length': ['2000000'] }), toText }, 'https://acme.com/');
    expect(big).toBe('');
  });
});

// T-94 + metadata
describe('extractWebsiteMetadata (T-94)', () => {
  const page = (head: string) => `<html><head>${head}</head><body></body></html>`;
  it('prefers meta description, then og:description, then JSON-LD', () => {
    expect(lib.extractWebsiteMetadata(page('<meta property="og:description" content="OG text"><meta name="description" content="Meta text">'), 'https://acme.com').description).toBe('Meta text');
    expect(lib.extractWebsiteMetadata(page('<meta property="og:description" content="OG text">'), 'https://acme.com').description).toBe('OG text');
    const ld = '<script type="application/ld+json">{"@type":"Organization","description":"LD text"}</script>';
    expect(lib.extractWebsiteMetadata(page(ld), 'https://acme.com').description).toBe('LD text');
  });
  it('reads HQ and industry from JSON-LD, including @graph', () => {
    const ld = '<script type="application/ld+json">{"@graph":[{"@type":"WebSite"},{"@type":"Organization","industry":"Manufacturing","address":{"addressLocality":"Boston","addressRegion":"MA","addressCountry":"US"}}]}</script>';
    expect(lib.extractWebsiteMetadata(page(ld), 'https://acme.com')).toMatchObject({ hq_location: 'Boston, MA, US', industry: 'Manufacturing' });
  });
  it('discovers an advertised RSS link and rejects unsafe ones', () => {
    const ok = '<link rel="alternate" type="application/rss+xml" href="/feed.xml">';
    expect(lib.extractWebsiteMetadata(page(ok), 'https://acme.com/').rss_url).toBe('https://acme.com/feed.xml');
    const bad = '<link rel="alternate" type="application/rss+xml" href="https://127.0.0.1/feed.xml">';
    expect(lib.extractWebsiteMetadata(page(bad), 'https://acme.com/').rss_url).toBe('');
  });
  it('strips tags, scripts, control and bidi characters', () => {
    const hostile = 'Hello <script>alert(1)</script><b>world</b>‮\u0007 &lt;img src=x onerror=alert(1)&gt;⁦!';
    const meta = lib.extractWebsiteMetadata(page(`<meta name="description" content="${hostile.replace(/"/g, '&quot;')}">`), 'https://acme.com');
    // eslint-disable-next-line no-control-regex
    expect(meta.description).not.toMatch(/[<>\u0000-\u001f‪-‮⁦-⁩]/);
    expect(meta.description.toLowerCase()).not.toContain('script');
    expect(meta.description.toLowerCase()).not.toContain('onerror');
    expect(meta.description).toContain('Hello');
    const ld = '<script type="application/ld+json">{"@type":"Organization","description":"<script>evil()<\\/script><img src=x onerror=evil()>Safe\\u202e"}</script>';
    expect(lib.extractWebsiteMetadata(page(ld), 'https://acme.com').description).toBe('Safe');
  });
  it('strips uppercase and malformed script/style blocks', () => {
    expect(lib.cleanText('A<SCRIPT>evil()</SCRIPT>B')).toBe('A B');
    expect(lib.cleanText('A<script>evil()</script\t\n bar>B')).toBe('A B');
    expect(lib.cleanText('A<STYLE>p{}</Style x>B')).toBe('A B');
    expect(lib.cleanText('A<script>unterminated()').toLowerCase()).not.toContain('unterminated');
    const ld = '<SCRIPT TYPE="application/ld+json">{"@type":"Organization","description":"Upper LD"}</SCRIPT\t\n bar>';
    expect(lib.extractWebsiteMetadata(page(ld), 'https://acme.com').description).toBe('Upper LD');
  });
  it('caps the description at 2000 characters', () => {
    expect(lib.extractWebsiteMetadata(page(`<meta name="description" content="${'a'.repeat(5000)}">`), 'https://acme.com').description).toHaveLength(2000);
  });
  it('parses a Wikipedia summary and skips disambiguation pages', () => {
    expect(lib.parseWikipediaSummary(JSON.stringify({ type: 'standard', extract: 'Acme is <b>a</b> firm.' }))).toBe('Acme is a firm.');
    expect(lib.parseWikipediaSummary({ type: 'disambiguation', extract: 'may refer to' })).toBe('');
    expect(lib.parseWikipediaSummary('not json')).toBe('');
  });
});

describe('proposeFacts', () => {
  const org = { entity: 'e1', owner: 'u1', description: '', hq_location: 'Boston, MA', industry: '', rss_url: '' };
  const ex = { description: 'Anvils', hq_location: 'Boston, MA', industry: 'Manufacturing', rss_url: 'https://acme.com/feed.xml', source: 'website', observed_at: NOW_ISO };
  it('proposes only new facts that differ from the org, as proposed set rows', () => {
    const rows = lib.proposeFacts(org, [], ex);
    expect(rows.map((r: any) => r.field)).toEqual(['description', 'industry', 'rss_url']); // hq_location equals the org's own
    for (const r of rows) expect(r).toMatchObject({ entity: 'e1', owner: 'u1', mode: 'set', status: 'proposed', source: 'website' });
  });
  it('never re-proposes an accepted, rejected or pending identical field and value', () => {
    const existing = [
      { field: 'description', value: 'Anvils', status: 'rejected' },
      { field: 'industry', value: 'Manufacturing', status: 'accepted' },
    ];
    expect(lib.proposeFacts(org, existing, ex).map((r: any) => r.field)).toEqual(['rss_url']);
    expect(lib.proposeFacts(org, [...existing, { field: 'rss_url', value: 'https://acme.com/feed.xml' }], ex)).toEqual([]);
  });
  it('proposes a changed value for a field that had a different earlier proposal', () => {
    expect(lib.proposeFacts(org, [{ field: 'description', value: 'Old' }], { description: 'New' }).map((r: any) => r.value)).toEqual(['New']);
  });
});

describe('normalizeOrgNews', () => {
  it('keeps https links only, strips tracking and markup, and computes a stable body_hash', () => {
    const out = lib.normalizeOrgNews(
      [
        raw({ title: '<b>Plant</b> opens‮', link: 'https://news.example.com/a?utm_source=x&id=7' }),
        raw({ title: 'HTTP link', link: 'http://news.example.com/b' }),
        raw({ title: 'JS link', link: 'javascript:alert(1)' }),
        raw({ title: 'Private', link: 'https://192.168.0.1/x' }),
        raw({ title: '<script>x</script>', link: 'https://news.example.com/c' }),
      ],
      'rss',
      NOW_ISO,
      sha,
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ title: 'Plant opens', url: 'https://news.example.com/a?id=7', via: 'rss', deleted: false, fetched_at: NOW_ISO });
    expect(out[0].body_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(lib.normalizeOrgNews([raw({ title: 'Plant opens', link: 'https://news.example.com/a?id=7' })], 'rss', NOW_ISO, sha)[0].body_hash).toBe(out[0].body_hash);
  });
  it('dedupes by link and by title, and strips a trailing " - Publisher"', () => {
    const out = lib.normalizeOrgNews(
      [raw({ title: 'Big news - Daily', publisher: 'Daily', link: 'https://news.google.com/rss/articles/1' }), raw({ title: 'Big news', link: 'https://other.example.com/x' }), raw({ title: 'Other', link: 'https://news.google.com/rss/articles/1?oc=5' })],
      'google_news',
      NOW_ISO,
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ title: 'Big news', source: 'Daily', via: 'google_news' });
  });
  it('caps live items at 50 per org and soft-deletes anything older than 90 days', () => {
    const many = Array.from({ length: 70 }, (_, i) => raw({ title: `Story ${i}`, link: `https://news.example.com/${i}`, at: NOW - (i + 1) * 3600 * 1000 }));
    const old = [raw({ title: 'Ancient', link: 'https://news.example.com/old', at: NOW - 91 * D }), raw({ title: 'Recent enough', link: 'https://news.example.com/ok', at: NOW - 89 * D })];
    const out = lib.normalizeOrgNews([...many, ...old], 'rss', NOW_ISO);
    const live = out.filter((x: any) => !x.deleted);
    expect(live).toHaveLength(50);
    expect(out.find((x: any) => x.title === 'Ancient').deleted).toBe(true);
    expect(live.map((x: any) => x.title)).not.toContain('Story 69'); // oldest of the over-cap items drop
    expect(live[0].title).toBe('Story 0'); // newest first
  });
});

describe('shouldRun (trigger rules)', () => {
  const at = (ms: number) => new Date(ms).toISOString();
  it('runs when a request is newer than the last enrichment and outside the 60 s cooldown', () => {
    expect(lib.shouldRun({ enrich_requested_at: at(NOW), enriched_at: '' }, {}, NOW).enrich).toBe(true);
    expect(lib.shouldRun({ enrich_requested_at: at(NOW), enriched_at: at(NOW - 3600000) }, {}, NOW).enrich).toBe(true);
  });
  it('does not loop: an enrichment that follows the request, or one inside the cooldown, does not re-run', () => {
    expect(lib.shouldRun({ enrich_requested_at: at(NOW - 5000), enriched_at: at(NOW) }, {}, NOW).enrich).toBe(false);
    expect(lib.shouldRun({ enrich_requested_at: at(NOW), enriched_at: at(NOW - 30000) }, {}, NOW).enrich).toBe(false);
    expect(lib.shouldRun({ enrich_requested_at: '', enriched_at: '' }, {}, NOW)).toEqual({ enrich: false, news: false });
  });
  it('fetches news when news_enabled flips on, not while it stays on', () => {
    expect(lib.shouldRun({ news_enabled: true }, { news_enabled: false }, NOW).news).toBe(true);
    expect(lib.shouldRun({ news_enabled: true }, { news_enabled: true }, NOW).news).toBe(false);
    expect(lib.shouldRun({ news_enabled: false }, { news_enabled: true }, NOW).news).toBe(false);
  });
});
