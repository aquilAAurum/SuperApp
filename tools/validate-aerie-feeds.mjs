#!/usr/bin/env node
// The Aerie feed validator (SA-2026-014 R0). Node twin of tools/validate-aerie-feeds.ps1: same feed
// list (tools/aerie-feeds.json), same checks, same Markdown table. No dependencies.
//
//   node tools/validate-aerie-feeds.mjs                      all feeds, report to aerie-feeds-report.md
//   node tools/validate-aerie-feeds.mjs --only town-news,mdn --out report.md --save samples/
//
// For each feed: HTTP status, redirect hops and the final host, content type, size, format (RSS 2.0 /
// RSS 1.0 / Atom / HTML / other), item count, newest item date, share of items with a link, a date
// and a description, enclosures or images, namespaced extension elements (CivicPlus calendar
// fields), Google News redirect links and <source> tags, and whether the server answers a
// conditional GET (ETag / Last-Modified -> 304). XML carrying a DOCTYPE or ENTITY is reported and
// not parsed (the ingestion refuses DTDs, SA-2026-014 section 7.4).
//
// Redirects (Q-8, T-55): followed by hand, at most 5 hops, with the digest's own policy
// (server/pb_hooks/lib/digest-core.js: checkUrl, deniedAddress) applied to every hop before it is
// requested: https on 443, a public host name, and every address the name resolves to outside
// loopback, private, tailnet, link-local, metadata and ULA ranges. A refused hop fails the feed. Behind
// a proxy that resolves names itself (NODE_USE_ENV_PROXY with HTTPS_PROXY) local DNS may not answer;
// the address check is then skipped and the report header says so.
//
// Privacy: requests carry a generic User-Agent and no cookies, like the Weather and EatWell hooks.
// Node's fetch ignores HTTPS_PROXY before Node 24 (set NODE_USE_ENV_PROXY=1 there if you need one).
import { lookup } from 'node:dns/promises';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const UA = 'Supra-aerie-check/1.0 (self-hosted)';
export const ACCEPT = 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, text/html;q=0.5, */*;q=0.1';
export const MAX_BYTES = 2 * 1024 * 1024;

/** The digest's URL and address policy (one source of truth for the server and the validators). */
const policy = createRequire(import.meta.url)('../server/pb_hooks/lib/digest-core.js');
export const MAX_HOPS = policy.MAX_HOPS;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
export const VIA_PROXY = Boolean(process.env.NODE_USE_ENV_PROXY && (process.env.HTTPS_PROXY || process.env.https_proxy));

/** Every address a name resolves to, or null when local DNS cannot answer. */
export async function lookupAll(host) {
  try {
    return (await lookup(host, { all: true })).map((a) => a.address);
  } catch {
    return null;
  }
}

/**
 * Why a hop must not be requested ('' when it may): the digest's checkUrl, then deniedAddress for
 * every resolved address. `resolve` returns addresses, or null when DNS cannot answer (then the
 * address check is skipped only behind a resolving proxy).
 */
export async function hopProblem(url, resolve = lookupAll, viaProxy = VIA_PROXY) {
  const c = policy.checkUrl(url);
  if (!c.ok) return c.reason;
  const addrs = await resolve(c.host);
  if (addrs === null) return viaProxy ? '' : 'name does not resolve';
  if (!addrs.length) return 'name does not resolve';
  for (const a of addrs) {
    const d = policy.deniedAddress(a);
    if (d) return `resolves to a ${d} address`;
  }
  return '';
}

const RE_FLAGS = 'gi';
const CORE_TAGS = new Set(['title', 'link', 'description', 'pubdate', 'guid', 'category', 'author', 'comments', 'enclosure', 'source', 'id', 'updated', 'published', 'summary', 'content', 'contributor', 'rights']);
const KNOWN_PREFIXES = new Set(['dc', 'content', 'media', 'atom', 'itunes', 'slash', 'wfw', 'sy', 'yt', 'georss']);

/** First match of <name ...>inner</name> in a block, or ''. */
function tag(block, name) {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(block);
  return m ? m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim() : '';
}

/** Parses an RSS/Atom date; NaN when unparseable. */
export function parseDate(s) {
  const t = String(s || '').trim();
  if (!t) return NaN;
  return Date.parse(t);
}

/** Feed URLs a page advertises: <link rel="alternate" type="application/(rss|atom)+xml"> and CivicPlus RSSFeed.aspx links. */
export function discoverFeeds(html, pageUrl) {
  const out = new Set();
  const s = String(html || '');
  for (const m of s.matchAll(/<link\b[^>]*>/gi)) {
    const t = m[0];
    if (!/rel=["']?alternate/i.test(t) || !/type=["']application\/(rss|atom)\+xml["']/i.test(t)) continue;
    const h = /href=["']([^"']+)["']/i.exec(t);
    if (h) out.add(resolve(h[1], pageUrl));
  }
  for (const m of s.matchAll(/href=["']([^"']*RSSFeed\.aspx[^"']*)["']/gi)) out.add(resolve(m[1], pageUrl));
  return [...out].filter(Boolean).slice(0, 25);
}

function resolve(href, base) {
  try {
    return new URL(href.replace(/&amp;/g, '&'), base).href;
  } catch {
    return '';
  }
}

/** YouTube channel id from a channel page. */
export function youtubeChannelId(html) {
  const s = String(html || '');
  const m = /"(?:channelId|externalId)"\s*:\s*"(UC[0-9A-Za-z_-]{22})"/.exec(s) || /channel\/(UC[0-9A-Za-z_-]{22})/.exec(s);
  return m ? m[1] : null;
}

/**
 * Inspects a response body. Pure; no network. Returns the format and per-item statistics.
 * @param {string} body
 * @param {string} [contentType]
 */
export function inspect(body, contentType = '') {
  const s = String(body || '').replace(/^\uFEFF/, '');
  const head = s.slice(0, 4096);
  const r = { format: 'other', dtd: false, items: 0, newest: null, withLink: 0, withDate: 0, unparsedDates: 0, withDesc: 0, media: 0, googleNewsLinks: 0, sourceTags: 0, extensions: [], feedLinks: [], title: '' };
  const looksXml = /^\s*<\?xml/i.test(s) || /<(rss|feed|rdf:RDF)[\s>]/i.test(head);
  if (!looksXml && (/<!DOCTYPE\s+html/i.test(head) || /<html[\s>]/i.test(head) || /text\/html/i.test(contentType))) {
    r.format = 'HTML';
    return r;
  }
  if (/<!DOCTYPE/i.test(head) || /<!ENTITY/i.test(s)) {
    r.dtd = true;
    r.format = 'XML with DTD (refused)';
    return r;
  }
  let itemRe;
  if (/<rss[\s>]/i.test(head)) {
    const v = /<rss[^>]*\bversion=["']([^"']+)["']/i.exec(head);
    r.format = `RSS ${v ? v[1] : '(no version)'}`;
    itemRe = /<item[\s>][\s\S]*?<\/item>/gi;
  } else if (/<rdf:RDF[\s>]/i.test(head)) {
    r.format = 'RSS 1.0 (RDF)';
    itemRe = /<item[\s>][\s\S]*?<\/item>/gi;
  } else if (/<feed[\s>]/i.test(head)) {
    r.format = /xmlns=["']http:\/\/www\.w3\.org\/2005\/Atom["']/i.test(head) ? 'Atom' : 'Atom (no namespace)';
    itemRe = /<entry[\s>][\s\S]*?<\/entry>/gi;
  } else {
    r.format = looksXml ? 'XML, not a feed' : 'not a feed';
    return r;
  }
  const atom = r.format.startsWith('Atom');
  const channelHead = s.split(atom ? /<entry[\s>]/i : /<item[\s>]/i)[0];
  r.title = tag(channelHead, 'title').replace(/\s+/g, ' ').slice(0, 80);
  const ext = new Set();
  let newest = NaN;
  for (const m of s.matchAll(new RegExp(itemRe.source, RE_FLAGS))) {
    const b = m[0];
    r.items++;
    let link;
    if (atom) {
      const lm = /<link\b[^>]*rel=["']alternate["'][^>]*>/i.exec(b) || /<link\b[^>]*>/i.exec(b);
      const hm = lm && /href=["']([^"']+)["']/i.exec(lm[0]);
      link = hm ? hm[1] : '';
    } else {
      link = tag(b, 'link') || (/<guid[^>]*isPermaLink=["']true["']/i.test(b) ? tag(b, 'guid') : '');
    }
    if (/^https?:\/\//i.test(link)) r.withLink++;
    if (/news\.google\.com\/(rss\/)?articles\//i.test(link)) r.googleNewsLinks++;
    if (/<source\b[^>]*url=/i.test(b)) r.sourceTags++;
    const when = atom ? tag(b, 'published') || tag(b, 'updated') : tag(b, 'pubDate') || tag(b, 'dc:date');
    if (when) {
      const at = parseDate(when);
      if (Number.isNaN(at)) r.unparsedDates++;
      else {
        r.withDate++;
        if (Number.isNaN(newest) || at > newest) newest = at;
      }
    }
    if (tag(b, 'description') || tag(b, 'content:encoded') || tag(b, 'summary') || tag(b, 'content') || tag(b, 'media:description')) r.withDesc++;
    if (/<enclosure\b|<media:(content|thumbnail)\b|<itunes:image\b|<img\b|&lt;img\b/i.test(b)) r.media++;
    for (const t of b.matchAll(/<([A-Za-z][\w.-]*):([A-Za-z][\w.-]*)[\s>/]/g)) {
      const name = `${t[1]}:${t[2]}`;
      if (!KNOWN_PREFIXES.has(t[1].toLowerCase()) && !CORE_TAGS.has(t[2].toLowerCase())) ext.add(name);
    }
  }
  r.newest = Number.isNaN(newest) ? null : new Date(newest).toISOString();
  r.extensions = [...ext].slice(0, 8);
  return r;
}

/** PASS / FAIL / CHECK verdict and a short reason, from the fetch and inspect results. */
export function verdict(kind, res) {
  if (res.error) return ['FAIL', res.error];
  if (res.refused) return ['FAIL', res.refused];
  if (res.status < 200 || res.status >= 300) return ['FAIL', `HTTP ${res.status}`];
  if (res.overCap) return ['FAIL', `over ${MAX_BYTES / 1048576} MB`];
  const i = res.info;
  if (kind === 'page') return i.feedLinks.length ? ['PASS', `${i.feedLinks.length} feed link(s) advertised`] : ['CHECK', 'page answers; no feed advertised'];
  if (i.dtd) return ['FAIL', 'DOCTYPE/ENTITY in XML'];
  if (!/^(RSS|Atom)/.test(i.format)) return ['FAIL', i.format];
  if (!i.items) return ['CHECK', 'feed parses, 0 items'];
  if (i.withLink < i.items) return ['CHECK', `${i.items - i.withLink} item(s) without a link`];
  if (i.withDate < i.items) return ['CHECK', `${i.items - i.withDate} item(s) without a usable date`];
  return ['PASS', ''];
}

/**
 * One GET with redirects followed by hand (Q-8) and a byte cap. Returns status, the hops
 * ([{ status, host }]), the final URL, headers of interest and the body; `refused` names a hop the
 * policy refused (nothing was sent to it). `fetchImpl` and `resolve` are injectable for tests.
 */
export async function get(url, { timeoutMs = 20000, headers = {}, resolve = lookupAll, viaProxy = VIA_PROXY, fetchImpl = fetch } = {}) {
  const hops = [];
  let cur = url;
  for (;;) {
    const out = { status: 0, hops, finalUrl: cur, refused: '', contentType: '', etag: '', lastModified: '', bytes: 0, overCap: false, body: '' };
    const why = await hopProblem(cur, resolve, viaProxy);
    if (why) return { ...out, refused: `${hops.length ? 'redirect refused' : 'blocked url'}: ${why}` };
    const res = await fetchImpl(cur, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { 'User-Agent': UA, Accept: ACCEPT, ...headers } });
    if (REDIRECTS.has(res.status)) {
      const next = policy.resolveLocation(res.headers.get('location') || '', cur);
      if (res.body) await res.body.cancel().catch(() => {});
      if (!next) return { ...out, status: res.status, refused: 'redirect refused: missing or malformed Location' };
      if (hops.length >= MAX_HOPS) return { ...out, status: res.status, refused: `redirect refused: more than ${MAX_HOPS} redirects` };
      hops.push({ status: res.status, host: hostOf(cur) });
      cur = next;
      continue;
    }
    Object.assign(out, { status: res.status, contentType: res.headers.get('content-type') || '', etag: res.headers.get('etag') || '', lastModified: res.headers.get('last-modified') || '' });
    if (!res.body) return out;
    const reader = res.body.getReader();
    const chunks = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      out.bytes += value.byteLength;
      if (out.bytes > MAX_BYTES) {
        out.overCap = true;
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
    out.body = Buffer.concat(chunks).toString('utf8');
    return out;
  }
}

/** Fetches and inspects one catalogue entry. */
export async function checkFeed(feed, { timeoutMs = 20000, saveDir = '', ...net } = {}) {
  const row = { feed, status: 0, contentType: '', finalHost: '', hops: [], refused: '', bytes: 0, info: inspect(''), conditional: '', error: '', overCap: false, resolved: '' };
  try {
    let url = feed.url;
    if (feed.kind === 'youtube') {
      const page = await get(url, { timeoutMs, ...net });
      const id = page.status === 200 ? youtubeChannelId(page.body) : null;
      if (!id) {
        Object.assign(row, { status: page.status, contentType: page.contentType, hops: page.hops, refused: page.refused, finalHost: hostOf(page.finalUrl), error: page.status === 200 ? 'channel id not found on the page' : '' });
        return row;
      }
      url = `https://www.youtube.com/feeds/videos.xml?channel_id=${id}`;
      row.resolved = url;
    }
    const r = await get(url, { timeoutMs, ...net });
    Object.assign(row, { status: r.status, contentType: r.contentType, bytes: r.bytes, overCap: r.overCap, finalHost: hostOf(r.finalUrl), hops: r.hops, refused: r.refused });
    if (r.refused) return row;
    row.info = inspect(r.body, r.contentType);
    if (feed.kind === 'page') row.info.feedLinks = discoverFeeds(r.body, r.finalUrl);
    if (saveDir && r.body) {
      mkdirSync(saveDir, { recursive: true });
      writeFileSync(join(saveDir, `${feed.id}.${row.info.format === 'HTML' ? 'html' : 'xml'}`), r.body);
    }
    if (r.status === 200 && (r.etag || r.lastModified)) {
      const h = {};
      if (r.etag) h['If-None-Match'] = r.etag;
      if (r.lastModified) h['If-Modified-Since'] = r.lastModified;
      try {
        const c = await get(url, { timeoutMs, headers: h, ...net });
        row.conditional = c.status === 304 ? '304' : `no (${c.status})`;
      } catch (e) {
        row.conditional = `error (${shortError(e)})`;
      }
    }
    row.validators = `${r.etag ? 'ETag' : '-'} / ${r.lastModified ? 'LM' : '-'}`;
  } catch (e) {
    row.error = shortError(e);
  }
  return row;
}

function hostOf(u) {
  try {
    return new URL(u).host;
  } catch {
    return '';
  }
}

function shortError(e) {
  const c = e && e.cause ? ` ${e.cause.code || e.cause.message || ''}` : '';
  return `${e && e.name === 'TimeoutError' ? 'timeout' : String((e && e.message) || e)}${c}`.replace(/\|/g, '/').slice(0, 80);
}

const cell = (v) => String(v === undefined || v === null || v === '' ? '-' : v).replace(/\|/g, '/').replace(/\r?\n/g, ' ');
const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : '-');

/** The Markdown report Nick pastes into chat. */
export function toMarkdown(rows, { when = new Date(), runner = 'node', viaProxy = VIA_PROXY } = {}) {
  const lines = [];
  const counts = { PASS: 0, CHECK: 0, FAIL: 0 };
  const body = rows.map((row, n) => {
    const [v, why] = verdict(row.feed.kind, row);
    counts[v]++;
    const i = row.info;
    const isFeed = /^(RSS|Atom)/.test(i.format);
    const notes = [why];
    const hops = row.hops || [];
    if (hops.length) notes.push(`via ${hops.map((h) => `${h.host} (${h.status})`).join(' > ')}`);
    if (row.resolved) notes.push(`feed ${row.resolved.replace(/^https:\/\/www\.youtube\.com\/feeds\/videos\.xml\?channel_id=/, 'channel_id=')}`);
    if (i.googleNewsLinks) notes.push(`${i.googleNewsLinks} Google News redirect link(s), ${i.sourceTags} <source> tag(s)`);
    if (i.extensions.length) notes.push(`ext: ${i.extensions.join(', ')}`);
    if (i.unparsedDates) notes.push(`${i.unparsedDates} unparsed date(s)`);
    if (row.feed.kind === 'page' && i.feedLinks.length) notes.push(`feeds: ${i.feedLinks.join(' ; ')}`);
    return [
      n + 1,
      `${row.feed.id}`,
      row.feed.origin,
      v,
      row.status || '-',
      hops.length,
      row.finalHost || '-',
      (row.contentType || '').split(';')[0],
      i.format,
      isFeed ? i.items : '-',
      isFeed && i.newest ? i.newest.slice(0, 16).replace('T', ' ') : '-',
      isFeed ? `${pct(i.withLink, i.items)} / ${pct(i.withDate, i.items)} / ${pct(i.withDesc, i.items)}` : '-',
      isFeed ? i.media : '-',
      row.validators ? `${row.validators} / ${row.conditional || '-'}` : '-',
      row.bytes ? `${Math.round(row.bytes / 1024)} KB` : '-',
      notes.filter(Boolean).join('; '),
    ]
      .map(cell)
      .join(' | ');
  });
  lines.push(`### Aerie feed check (${runner}, ${when.toISOString().slice(0, 16).replace('T', ' ')} UTC)`);
  lines.push('');
  lines.push(`PASS ${counts.PASS} / CHECK ${counts.CHECK} / FAIL ${counts.FAIL} of ${rows.length}. User-Agent "${UA}". Links/dates/descriptions are the share of items that have each. Redirects followed by hand (at most ${MAX_HOPS}), every hop checked with the digest's policy${viaProxy ? '; resolved addresses not checked (names resolved by the proxy)' : ' including resolved addresses'}.`);
  lines.push('');
  lines.push('| # | Feed | Origin | Result | HTTP | Hops | Final host | Content type | Format | Items | Newest (UTC) | Link / date / desc | Media items | ETag / LM / 304 | Size | Notes |');
  lines.push('| --: | :-- | :-- | :-- | --: | --: | :-- | :-- | :-- | --: | :-- | :-- | --: | :-- | --: | :-- |');
  for (const b of body) lines.push(`| ${b} |`);
  return lines.join('\n') + '\n';
}

function parseArgs(argv) {
  const a = { out: 'aerie-feeds-report.md', only: [], save: '', list: new URL('./aerie-feeds.json', import.meta.url).pathname, timeoutMs: 20000 };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = argv[i + 1];
    if (k === '--help' || k === '-h') {
      a.help = true;
      continue;
    }
    if (k === '--out') a.out = v;
    else if (k === '--only') a.only = v.split(',').map((x) => x.trim());
    else if (k === '--save') a.save = v;
    else if (k === '--list') a.list = v;
    else if (k === '--timeout') a.timeoutMs = Number(v) * 1000;
    else continue;
    i++;
  }
  return a;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.help) {
    console.log('usage: node tools/validate-aerie-feeds.mjs [--only id,id] [--out file.md] [--save dir] [--list feeds.json] [--timeout seconds]');
    return;
  }
  const feeds = JSON.parse(readFileSync(a.list, 'utf8')).feeds.filter((f) => !a.only.length || a.only.includes(f.id));
  const rows = [];
  for (const f of feeds) {
    process.stderr.write(`checking ${f.id} ...\n`);
    rows.push(await checkFeed(f, { timeoutMs: a.timeoutMs, saveDir: a.save }));
  }
  const md = toMarkdown(rows);
  writeFileSync(a.out, md);
  process.stdout.write(md);
  process.stderr.write(`report written to ${a.out}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}
