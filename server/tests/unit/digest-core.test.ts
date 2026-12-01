import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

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
};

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

  it('only fetches public https hosts (T-52)', () => {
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
    expect(lib.STARTERS.map((s) => s.name)).toEqual(['Milford Daily News', 'Milford Free Press', 'Milford TV', 'Local Raydio']);
  });
});
