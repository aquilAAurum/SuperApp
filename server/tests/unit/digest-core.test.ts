import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
type Item = { title: string; link: string; at: number };
const lib = require('../../pb_hooks/lib/digest-core.js') as {
  STARTERS: { name: string; kind: string; input: string }[];
  safeUrl: (u: string) => string | null;
  parseFeed: (xml: string) => Item[];
  discoverFeed: (html: string, url: string) => string | null;
  youtubeChannelId: (html: string) => string | null;
  youtubePage: (s: string) => string | null;
  pickHeadlines: (sources: { name: string; items: Item[] }[], now: number) => { source: string; title: string; link: string; at: number }[];
  digestGlances: (h: { source: string; title: string; link: string }[], date: string) => Record<string, unknown>[];
  MAX_HOPS: number;
  checkUrl: (u: string) => { ok: true; url: string; host: string } | { ok: false; reason: string };
  deniedAddress: (a: string) => string | null;
  resolveLocation: (loc: string, base: string) => string;
  fetchChecked: (send: (url: string) => Res, url: string, opts?: { maxHops?: number; resolve?: (host: string) => string[] }) => { res: Res; hops: { status: number; host: string }[]; finalUrl: string };
  makeFetchText: (send: (url: string) => Res, toText: (b: number[]) => string, opts?: { resolve?: (host: string) => string[] }) => (url: string, o?: { maxBytes?: number }) => string;
  sizeError: (headers: Record<string, string[]>, length: number, max?: number) => string | null;
  MAX_BYTES: number;
  MAX_YOUTUBE_HTML_BYTES: number;
  declaresDtd: (xml: string) => boolean;
  resolveFeed: (src: { kind: string; input: string }, fetch: (url: string, o?: { maxBytes?: number }) => string) => { url: string | null; error?: string };
};
type Res = { statusCode: number; headers: Record<string, string[]>; body: number[] };

const RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>Milford Free Press</title>
<item><title><![CDATA[Select Board approves &amp; budgets <b>FY27</b>]]></title><link>https://www.milfordfreepress.com/articles/select-board/</link><pubDate>Sun, 29 Nov 2026 14:00:00 GMT</pubDate></item>
<item><title>Old news</title><link>https://www.milfordfreepress.com/articles/old/</link><pubDate>Mon, 02 Nov 2026 09:00:00 GMT</pubDate></item>
<item><title>Bad link</title><link>javascript:alert(1)</link><pubDate>Sun, 29 Nov 2026 15:00:00 GMT</pubDate></item>
</channel></rss>`;

const ATOM = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
<title>Milford TV</title>
<entry><title>School Committee &#8211; Nov 30</title><link rel="alternate" href="https://www.youtube.com/watch?v=abc123"/><published>2026-11-30T23:00:00+00:00</published></entry>
<entry><title>Finance Committee</title><link rel="alternate" href="https://www.youtube.com/watch?v=def456"/><published>2026-11-30T20:00:00+00:00</published></entry>
</feed>`;

describe('news digest (ADR-014)', () => {
  it('parses RSS and Atom, decoding entities and CDATA, dropping unsafe links', () => {
    const rss = lib.parseFeed(RSS);
    expect(rss.map((i) => i.title)).toEqual(['Select Board approves & budgets FY27', 'Old news']);
    expect(rss[0]).toMatchObject({ link: 'https://www.milfordfreepress.com/articles/select-board/', at: Date.parse('2026-11-29T14:00:00Z') });
    const atom = lib.parseFeed(ATOM);
    expect(atom[0]).toEqual({ title: 'School Committee – Nov 30', link: 'https://www.youtube.com/watch?v=abc123', at: Date.parse('2026-11-30T23:00:00Z') });
    expect(lib.parseFeed('<html>not a feed</html>')).toEqual([]);
    // Encoded or nested markup never comes back as a tag.
    const hostile = lib.parseFeed('<rss><channel><item><title>A &lt;script&gt;alert(1)&lt;/script&gt; B &lt;&lt;b&gt;img src=x onerror=y&gt; C</title><link>https://x.example/a</link></item></channel></rss>');
    expect(hostile[0]!.title).not.toMatch(/[<>]/);
    expect(hostile[0]!.title).toMatch(/^A alert\(1\) B/);
  });

  it('only fetches public https hosts (T-55)', () => {
    expect(lib.safeUrl('https://www.milforddailynews.com/section/feed')).toBeTruthy();
    for (const bad of ['http://www.milforddailynews.com/rss', 'https://127.0.0.1/feed', 'https://localhost/x', 'https://minipc.tail1234.ts.net/x', 'https://printer.local/', 'https://intranet/', 'https://user@evil.example/', 'https://a.example:8443/', 'file:///etc/passwd'])
      expect(lib.safeUrl(bad), bad).toBeNull();
  });

  it('discovers a homepage feed and a YouTube channel id', () => {
    const html = '<head><link rel="alternate" type="application/rss+xml" title="News" href="/categories/news/feed/"></head>';
    expect(lib.discoverFeed(html, 'https://www.milfordfreepress.com/')).toBe('https://www.milfordfreepress.com/categories/news/feed/');
    expect(lib.discoverFeed('<link rel="alternate" type="application/rss+xml" href="http://x.example/feed">', 'https://x.example/')).toBeNull();
    expect(lib.youtubeChannelId('..."externalId":"UCabcdefghijklmnopqrstuv",...')).toBe('UCabcdefghijklmnopqrstuv');
    expect(lib.youtubePage('@LocalRaydio')).toBe('https://www.youtube.com/@LocalRaydio');
    expect(lib.youtubePage('https://www.youtube.com/user/MyMilfordTV')).toBe('https://www.youtube.com/user/MyMilfordTV');
    expect(lib.youtubePage('https://evil.example/@x')).toBeNull();
  });

  it('picks two headlines, newest first, one per source, nothing older than 48 h', () => {
    const now = Date.parse('2026-12-01T00:00:00Z');
    const h = lib.pickHeadlines(
      [
        { name: 'Milford TV', items: lib.parseFeed(ATOM) },
        { name: 'Milford Free Press', items: lib.parseFeed(RSS) },
        { name: 'Stale Gazette', items: [{ title: 'Ancient', link: 'https://g.example/a', at: now - 3 * 86400_000 }] },
      ],
      now,
    );
    expect(h.map((x) => [x.source, x.title])).toEqual([
      ['Milford TV', 'School Committee – Nov 30'],
      ['Milford Free Press', 'Select Board approves & budgets FY27'],
    ]);
    expect(lib.pickHeadlines([], now)).toEqual([]);
  });

  it('writes one glance per headline, or a single "nothing new" card', () => {
    const g = lib.digestGlances([{ source: 'Milford TV', title: 'x'.repeat(200), link: 'https://www.youtube.com/watch?v=abc' }], '2026-12-01');
    expect(g[0]).toMatchObject({ key: 'headline_1', app_id: 'news', title: 'Milford TV', link: 'https://www.youtube.com/watch?v=abc' });
    expect(String(g[0]!.detail)).toHaveLength(120);
    expect(lib.digestGlances([], '2026-12-01')).toEqual([expect.objectContaining({ key: 'news_none', detail: 'No new local news', link: '' })]);
    expect(lib.STARTERS.map((s) => s.name)).toEqual(['Milford Daily News', 'Milford Free Press', 'Milford TV', 'Local Raydio', 'Town of Milford News']);
  });
});

// Q-8 / T-55 (Track S, 2026-12-06): redirects, the size cap and the DTD guard. `send` stands in for one
// request that does not follow redirects; a map of URL -> response plays a hostile server.
const bytes = (t: string) => [...Buffer.from(t, 'utf8')];
const text = (b: number[]) => Buffer.from(b).toString('utf8');
const ok = (body: string, headers: Record<string, string[]> = {}): Res => ({ statusCode: 200, headers, body: bytes(body) });
const to = (location: string, statusCode = 302): Res => ({ statusCode, headers: { Location: [location] }, body: [] });
function server(routes: Record<string, Res>) {
  const seen: string[] = [];
  const send = (url: string) => {
    seen.push(url);
    const r = routes[url];
    if (!r) throw new Error(`unexpected request to ${url}`);
    return r;
  };
  return { send, seen };
}
const FEED = 'https://feeds.example.com/rss';

describe('digest fetch: redirects re-checked hop by hop (Q-8, T-55)', () => {
  const hostile: [string, string][] = [
    ['http://127.0.0.1:8090/api/health', 'not https'],
    ['https://127.0.0.1/', 'IP address'],
    ['https://169.254.169.254/latest/meta-data/', 'IP address'],
    ['https://10.0.0.1/admin', 'IP address'],
    ['https://192.168.1.1/', 'IP address'],
    ['https://100.100.100.100/', 'IP address'],
    ['https://100.64.0.1/', 'IP address'],
    ['https://[::1]/', 'IP address'],
    ['https://[fd7a:115c:a1e0::1]/', 'IP address'],
    ['https://[::ffff:127.0.0.1]/', 'IP address'],
    ['https://2130706433/', 'IP address'],
    ['https://0x7f000001/', 'IP address'],
    ['https://0177.0.0.1/', 'IP address'],
    ['https://127.1/', 'IP address'],
    ['https://localhost/', 'not a public host name'],
    ['https://minipc.tail1234.ts.net/', 'private host name'],
    ['https://nas.lan/', 'private host name'],
    ['https://127.0.0.1.nip.io/', 'wildcard DNS name'],
    ['https://localtest.me/', 'wildcard DNS name'],
    ['https://\uff11\uff12\uff17\uff0e\uff10\uff0e\uff10\uff0e\uff11/', 'non-ASCII or invalid host'],
    ['https://feeds.example.com:8090/', 'port other than 443'],
    ['https://user@feeds.example.com/', 'malformed address'],
    ['//10.0.0.1/feed', 'IP address'],
    ['file:///etc/passwd', 'not https'],
  ];
  for (const [location, reason] of hostile) {
    it(`refuses a redirect to ${location} before requesting it`, () => {
      const s = server({ [FEED]: to(location) });
      expect(() => lib.fetchChecked(s.send, FEED)).toThrow(`redirect refused: ${reason}`);
      expect(s.seen).toEqual([FEED]);
    });
  }

  it('refuses every redirect status (301, 303, 307, 308) the same way, and a hostile hop after a good one', () => {
    for (const code of [301, 303, 307, 308]) expect(() => lib.fetchChecked(server({ [FEED]: to('https://10.1.2.3/', code) }).send, FEED)).toThrow('redirect refused: IP address');
    const s = server({ [FEED]: to('https://www.example.com/rss'), 'https://www.example.com/rss': to('https://192.168.0.10/') });
    expect(() => lib.fetchChecked(s.send, FEED)).toThrow('redirect refused: IP address');
    expect(s.seen).toEqual([FEED, 'https://www.example.com/rss']);
  });

  it('refuses names that resolve to private, tailnet, metadata or loopback addresses where the runtime can resolve', () => {
    const dns: Record<string, string[]> = {
      'feeds.example.com': ['93.184.215.14'],
      'evil.example.net': ['10.0.0.5'],
      'meta.example.net': ['169.254.169.254'],
      'tail.example.net': ['100.101.102.103'],
      'v6.example.net': ['2606:4700::1', 'fd7a:115c:a1e0::5'],
      'loop.example.net': ['::1'],
      'mapped.example.net': ['::ffff:192.168.1.20'],
      'gone.example.net': [],
    };
    const resolve = (h: string) => dns[h] ?? [];
    const cases: [string, string][] = [
      ['https://evil.example.net/x', 'resolves to a private network address'],
      ['https://meta.example.net/x', 'resolves to a cloud metadata address'],
      ['https://tail.example.net/x', 'resolves to a tailnet or carrier NAT (100.64.0.0/10) address'],
      ['https://v6.example.net/x', 'resolves to a tailnet (fd7a:115c:a1e0::/48) address'],
      ['https://loop.example.net/x', 'resolves to a loopback address'],
      ['https://mapped.example.net/x', 'resolves to a private network address'],
      ['https://gone.example.net/x', 'name does not resolve'],
    ];
    for (const [location, reason] of cases) {
      const s = server({ [FEED]: to(location) });
      expect(() => lib.fetchChecked(s.send, FEED, { resolve }), location).toThrow(`redirect refused: ${reason}`);
      expect(s.seen).toEqual([FEED]);
    }
    // The first URL is checked the same way.
    expect(() => lib.fetchChecked(server({}).send, 'https://evil.example.net/rss', { resolve })).toThrow('blocked url: resolves to a private network address');
  });

  it('follows legitimate redirects (relative, protocol-relative, cross-host) and reports hops and the final URL', () => {
    const s = server({
      [FEED]: to('/feed/', 301),
      'https://feeds.example.com/feed/': to('//www.example.org/rss.xml'),
      'https://www.example.org/rss.xml': ok('<rss/>'),
    });
    const r = lib.fetchChecked(s.send, FEED);
    expect(r.finalUrl).toBe('https://www.example.org/rss.xml');
    expect(r.hops).toEqual([
      { status: 301, host: 'feeds.example.com' },
      { status: 302, host: 'feeds.example.com' },
    ]);
    expect(text(r.res.body)).toBe('<rss/>');
    expect(lib.fetchChecked(server({ [FEED]: ok('x') }).send, FEED).hops).toEqual([]);
  });

  it('stops after MAX_HOPS redirects, and on a redirect without a usable Location', () => {
    expect(lib.MAX_HOPS).toBe(5);
    const routes: Record<string, Res> = {};
    for (let i = 0; i < 7; i++) routes[`https://feeds.example.com/r${i}`] = to(`/r${i + 1}`);
    const s = server(routes);
    expect(() => lib.fetchChecked(s.send, 'https://feeds.example.com/r0')).toThrow('redirect refused: more than 5 redirects');
    expect(s.seen).toHaveLength(6);
    expect(() => lib.fetchChecked(server({ [FEED]: { statusCode: 302, headers: {}, body: [] } }).send, FEED)).toThrow('missing or malformed Location');
    expect(() => lib.fetchChecked(server({ [FEED]: to('/\\\\10.0.0.1/') }).send, FEED)).toThrow('missing or malformed Location');
  });

  it('resolves Location like a browser for the safe cases', () => {
    expect(lib.resolveLocation('/a?b=1', 'https://x.example.com/p/q?z')).toBe('https://x.example.com/a?b=1');
    expect(lib.resolveLocation('rss.xml', 'https://x.example.com/p/q')).toBe('https://x.example.com/p/rss.xml');
    expect(lib.resolveLocation('?page=2', 'https://x.example.com/feed/')).toBe('https://x.example.com/feed/?page=2');
    expect(lib.resolveLocation('HTTPS://Y.example.com/', 'https://x.example.com/')).toBe('HTTPS://Y.example.com/');
    expect(lib.resolveLocation('a b', 'https://x.example.com/')).toBe('');
  });

  it('classifies addresses: every deny range, and public addresses pass', () => {
    for (const a of ['127.0.0.1', '10.255.0.1', '172.16.0.1', '172.31.255.255', '192.168.0.1', '100.64.0.1', '100.127.255.254', '169.254.1.1', '169.254.169.254', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::', '::1', 'fd7a:115c:a1e0:ab12::1', 'fc00::1', 'fe80::1', 'ff02::1', '::ffff:10.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::1', '2130706433', '0x0a000001'])
      expect(lib.deniedAddress(a), a).not.toBeNull();
    for (const a of ['8.8.8.8', '93.184.215.14', '172.32.0.1', '100.128.0.1', '2606:4700::1111', '::ffff:1.1.1.1'])
      expect(lib.deniedAddress(a), a).toBeNull();
  });

  it('keeps the public catalogue and starter hosts working (behaviour unchanged for legitimate feeds)', () => {
    const feeds = JSON.parse(readFileSync(new URL('../../../tools/aerie-feeds.json', import.meta.url), 'utf8')).feeds as { url: string }[];
    for (const f of feeds) expect(lib.safeUrl(f.url), f.url).toBe(f.url);
    for (const s of lib.STARTERS) expect(lib.safeUrl(s.input), s.input).toBe(s.input);
  });
});

describe('digest URL policy: hosts are anchored, never substring-matched (CodeQL, PR #67)', () => {
  it('checkUrl refuses userinfo tricks and reports the same host a WHATWG parser connects to', () => {
    const tricks = [
      'https://evil.com/?x=milfordma.gov',
      'https://milfordma.gov.evil.com/',
      'https://evilmilfordma.gov/',
      'https://milfordma.gov@evil.com/',
      'https://www.milfordma.gov:443@evil.com/',
      'https://evil.com\\@milfordma.gov/',
      'https://evil.com%2F@milfordma.gov/',
      'https://www.milfordma.gov#@evil.com',
      'https://www.milfordma.gov?@evil.com',
      'https://www.milfordma.gov\t.evil.com/',
    ];
    for (const t of tricks) {
      const c = lib.checkUrl(t);
      if (c.ok) expect(c.host, t).toBe(new URL(t).hostname);
    }
    for (const t of ['https://milfordma.gov@evil.com/', 'https://www.milfordma.gov:443@evil.com/', 'https://evil.com\\@milfordma.gov/', 'https://evil.com%2F@milfordma.gov/']) expect(lib.checkUrl(t).ok, t).toBe(false);
  });

  it('resolveFeed guesses /feed/ and /rss on the checked host, not on a prefix of the raw string', () => {
    const asked: string[] = [];
    const r = lib.resolveFeed({ kind: 'feed', input: 'https://www.milfordfreepress.com?utm=1' }, (u) => {
      asked.push(u);
      if (u === 'https://www.milfordfreepress.com/feed/') return '<rss version="2.0"><channel></channel></rss>';
      return '<html><body>no feed</body></html>';
    });
    expect(r).toEqual({ url: 'https://www.milfordfreepress.com/feed/' });
    expect(asked).toEqual(['https://www.milfordfreepress.com?utm=1', 'https://www.milfordfreepress.com/feed/']);
  });

  it('discoverFeed resolves a root-relative feed against the page origin, not the query', () => {
    const page = '<html><head><link rel="alternate" type="application/rss+xml" href="/feed/"></head></html>';
    expect(lib.discoverFeed(page, 'https://www.milfordfreepress.com?utm=1')).toBe('https://www.milfordfreepress.com/feed/');
    expect(lib.discoverFeed(page, 'https://www.milfordfreepress.com#top')).toBe('https://www.milfordfreepress.com/feed/');
  });
});

describe('digest fetch: size cap and DTD guard (T-79 / F-2, F-3)', () => {
  it('refuses a declared Content-Length over 1 MB and a body over 1 MB before turning it into text', () => {
    const big = 'x'.repeat(1024 * 1024 + 1);
    const toText = vi.fn(text);
    const declared = lib.makeFetchText(server({ [FEED]: ok('<rss/>', { 'Content-Length': [String(3 * 1024 * 1024)] }) }).send, toText);
    expect(() => declared(FEED)).toThrow('response over 1 MB');
    const actual = lib.makeFetchText(server({ [FEED]: ok(big) }).send, toText);
    expect(() => actual(FEED)).toThrow('response over 1 MB');
    expect(toText).not.toHaveBeenCalled();
    expect(lib.sizeError({ 'content-length': ['1048576'] }, 1048576)).toBeNull();
    expect(lib.makeFetchText(server({ [FEED]: ok('<rss/>') }).send, toText)(FEED)).toBe('<rss/>');
  });

  it('all five starters are safe URLs and the YouTube ones resolve to their feed with no HTML fetch', () => {
    expect(lib.STARTERS).toHaveLength(5);
    for (const s of lib.STARTERS) {
      expect(lib.safeUrl(s.input), s.input).toBe(s.input);
      if (s.kind === 'youtube') expect(lib.youtubePage(s.input), s.input).toBe(s.input);
    }
    const asked: string[] = [];
    const get = (u: string) => {
      asked.push(u);
      return '';
    };
    const yt = lib.STARTERS.filter((s) => s.kind === 'youtube');
    expect(yt).toHaveLength(2);
    for (const s of yt) expect(lib.resolveFeed(s, get)).toEqual({ url: `https://www.youtube.com/feeds/videos.xml?channel_id=${s.input.split('/').pop()}` });
    expect(asked).toEqual([]);
  });

  it('YouTube channel-id discovery accepts a 1.5 MB page and refuses over 4 MB; feeds stay capped at 1 MB', () => {
    expect(lib.MAX_BYTES).toBe(1024 * 1024);
    expect(lib.MAX_YOUTUBE_HTML_BYTES).toBe(4 * 1024 * 1024);
    const PAGE = 'https://www.youtube.com/@LocalRaydio';
    const html = (n: number) => `<html>"channelId":"UCabcdefghijklmnopqrstuv"${' '.repeat(n)}</html>`;
    const fetchFor = (body: string) => lib.makeFetchText(server({ [PAGE]: ok(body) }).send, text);
    expect(lib.resolveFeed({ kind: 'youtube', input: '@LocalRaydio' }, fetchFor(html(1.5 * 1024 * 1024)))).toEqual({ url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCabcdefghijklmnopqrstuv' });
    expect(() => lib.resolveFeed({ kind: 'youtube', input: '@LocalRaydio' }, fetchFor(html(4 * 1024 * 1024 + 1)))).toThrow('response over 4 MB');
    const declared = lib.makeFetchText(server({ [PAGE]: ok('x', { 'Content-Length': [String(5 * 1024 * 1024)] }) }).send, text);
    expect(() => declared(PAGE, { maxBytes: lib.MAX_YOUTUBE_HTML_BYTES })).toThrow('response over 4 MB');
    // A normal feed or page keeps the 1 MB cap, even when the same size would pass for YouTube.
    const FEED_URL = 'https://www.milfordfreepress.com/feed/';
    const feed = lib.makeFetchText(server({ [FEED_URL]: ok(`<rss>${' '.repeat(1.5 * 1024 * 1024)}</rss>`) }).send, text);
    expect(() => lib.resolveFeed({ kind: 'feed', input: FEED_URL }, feed)).toThrow('response over 1 MB');
    expect(lib.sizeError({}, 1.5 * 1024 * 1024)).toBe('response over 1 MB');
    expect(lib.sizeError({}, 1.5 * 1024 * 1024, lib.MAX_YOUTUBE_HTML_BYTES)).toBeNull();
  });

  it('refuses non-2xx answers and redirects that end in a refused hop', () => {
    expect(() => lib.makeFetchText(server({ [FEED]: { statusCode: 403, headers: {}, body: [] } }).send, text)(FEED)).toThrow('HTTP 403');
    expect(() => lib.makeFetchText(server({ [FEED]: to('https://169.254.169.254/') }).send, text)(FEED)).toThrow('redirect refused');
  });

  it('flags a DOCTYPE or ENTITY (billion laughs, external SYSTEM entity) but not markup inside CDATA', () => {
    const laughs = '<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;">]><rss><channel><item><title>&lol2;</title></item></channel></rss>';
    const xxe = '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///C:/Windows/win.ini">]><rss><channel><item><title>&x;</title></item></channel></rss>';
    const netscape = '<?xml version="1.0"?><!DOCTYPE rss PUBLIC "-//Netscape Communications//DTD RSS 0.91//EN" "http://my.netscape.com/publish/formats/rss-0.91.dtd"><rss version="0.91"></rss>';
    for (const x of [laughs, xxe, netscape, '<rss><!ENTITY a "b"></rss>']) expect(lib.declaresDtd(x)).toBe(true);
    expect(lib.declaresDtd(RSS)).toBe(false);
    expect(lib.declaresDtd('<rss><channel><item><title>x</title><description><![CDATA[<!DOCTYPE html><p>quoted</p>]]></description></item></channel></rss>')).toBe(false);
  });

  it('resolveFeed refuses a feed that declares a DTD, and still discovers feeds from HTML pages (which have <!DOCTYPE html>)', () => {
    const laughs = '<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol">]><rss version="2.0"><channel></channel></rss>';
    expect(() => lib.resolveFeed({ kind: 'feed', input: FEED }, () => laughs)).toThrow('DTD not allowed');
    const page = '<!DOCTYPE html><html><head><link rel="alternate" type="application/rss+xml" href="/categories/news/feed/"></head></html>';
    expect(lib.resolveFeed({ kind: 'feed', input: 'https://www.milfordfreepress.com/' }, () => page)).toEqual({ url: 'https://www.milfordfreepress.com/categories/news/feed/' });
    expect(lib.resolveFeed({ kind: 'feed', input: FEED }, () => RSS)).toEqual({ url: FEED });
    expect(lib.resolveFeed({ kind: 'feed', input: 'https://10.0.0.1/rss' }, () => RSS)).toEqual({ url: null, error: 'Only public https addresses' });
  });
});

describe('digest parser on real Milford samples (SA-2026-014 R0, saved 2026-12-06)', () => {
  const sample = (name: string) => readFileSync(new URL(`../fixtures/aerie/${name}.xml`, import.meta.url), 'utf8');
  it('reads every saved town and library feed: no DTD, items with public https links and dates', () => {
    const want: Record<string, number> = { 'town-alerts': 1, 'town-news': 1, 'town-calendar': 6, 'town-agendas': 12, 'library-news': 2 };
    for (const [name, count] of Object.entries(want)) {
      const xml = sample(name);
      expect(lib.declaresDtd(xml), name).toBe(false);
      const items = lib.parseFeed(xml);
      expect(items, name).toHaveLength(count);
      for (const it of items) {
        expect(lib.safeUrl(it.link), `${name} ${it.link}`).toBe(it.link);
        expect(it.at, name).toBeGreaterThan(Date.parse('2026-11-01T00:00:00Z'));
        expect(it.title, name).not.toMatch(/[<>]/);
      }
    }
  });

  it('the Alert Center and News Flash carry the same story with the same link (cross-feed dedupe input, PRD section 7.5)', () => {
    const a = lib.parseFeed(sample('town-alerts'))[0]!;
    const n = lib.parseFeed(sample('town-news'))[0]!;
    expect(a.link).toBe(n.link);
    expect(a.title).not.toBe(n.title);
  });
});
