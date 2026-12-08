import { describe, expect, it } from 'vitest';
import {
  activeAlert,
  alsoIn,
  apiAtLeast,
  DEFAULT_SETTINGS,
  emptyText,
  feedSourceId,
  groupByDay,
  headerStatus,
  hostOf,
  linkAction,
  normalizeSettings,
  parseRoute,
  sectionItems,
  sectionOf,
  shortHost,
  statusWord,
  toggleHidden,
  visibleItems,
  type AerieItem,
} from './model.ts';

const NOW = new Date(2026, 11, 8, 15, 0).getTime();
const at = (hoursAgo: number) => new Date(NOW - hoursAgo * 3_600_000).toISOString();
const item = (id: string, over: Partial<AerieItem> = {}): AerieItem => ({ id, source: 's1', source_name: 'Source', section: 'news', kind: 'article', title: id, published_at: at(1), ...over });
const settings = normalizeSettings(null);

describe('sections and filtering', () => {
  it('maps sections and falls back to the kind', () => {
    expect(sectionOf({ section: 'alerts', kind: 'alert' })).toBe('town');
    expect(sectionOf({ section: 'schools', kind: 'article' })).toBe('town');
    expect(sectionOf({ section: 'events', kind: 'event' })).toBe('meetings');
    expect(sectionOf({ section: 'jobs', kind: 'article' })).toBe('news');
    expect(sectionOf({ section: '?', kind: 'agenda' })).toBe('meetings');
    expect(sectionOf({ section: '?', kind: 'alert' })).toBe('town');
    expect(sectionOf({ section: '?', kind: 'x' })).toBe('news');
  });

  it('shows newest first, hides deleted, expired, hidden-source and switched-off items', () => {
    const items = [item('old', { published_at: at(5) }), item('new', { published_at: at(1) }), item('gone', { deleted: true }), item('exp', { expires_at: at(1) }), item('hid', { source: 'bad' }), item('mtg', { section: 'meetings', kind: 'meeting' })];
    const s = normalizeSettings({ hidden_sources: ['bad'], sections: { meetings: false } });
    expect(visibleItems(items, s, NOW).map((i) => i.id)).toEqual(['new', 'old']);
  });

  it('lists a section without the pinned alert', () => {
    const a = item('a', { section: 'alerts', kind: 'alert', alert_level: 'urgent' });
    const t = item('t', { section: 'town', kind: 'notice' });
    const v = visibleItems([a, t, item('n')], settings, NOW);
    expect(sectionItems(v, 'town', a).map((i) => i.id)).toEqual(['t']);
    expect(sectionItems(v, 'news', null).map((i) => i.id)).toEqual(['n']);
    expect(emptyText('meetings')).toBe('Nothing new in Meetings this week.');
  });
});

describe('feedSourceId', () => {
  it('prefers the digest source id over the projected feed record id', () => {
    expect(feedSourceId({ id: 'feedrec', source: 'src1' })).toBe('src1');
    expect(feedSourceId({ id: 'feedrec' })).toBe('feedrec');
    expect(feedSourceId({ id: 'feedrec', source: '' })).toBe('feedrec');
  });
});

describe('pinned TOWN ALERT', () => {
  it('pins the freshest alert, urgent first, and only within 24 h', () => {
    const v = (items: AerieItem[]) => visibleItems(items, settings, NOW);
    const info = item('i', { section: 'alerts', kind: 'alert', alert_level: 'info', published_at: at(1) });
    const urgent = item('u', { section: 'alerts', kind: 'alert', alert_level: 'urgent', published_at: at(10) });
    expect(activeAlert(v([info, urgent]), NOW)?.id).toBe('u');
    expect(activeAlert(v([info]), NOW)?.id).toBe('i');
    expect(activeAlert(v([item('stale', { section: 'alerts', kind: 'alert', published_at: at(30) })]), NOW)).toBeNull();
    expect(activeAlert(v([item('n')]), NOW)).toBeNull();
  });
});

describe('day grouping', () => {
  it('groups newest first by local day with Today and Yesterday labels', () => {
    const list = visibleItems([item('a', { published_at: at(1) }), item('b', { published_at: at(2) }), item('c', { published_at: at(24) }), item('d', { published_at: at(24 * 5) })], settings, NOW);
    const g = groupByDay(list, NOW);
    expect(g.map((x) => x.label)).toEqual(['Today', 'Yesterday', 'Thu 3 Dec']);
    expect(g[0]!.items.map((i) => i.id)).toEqual(['a', 'b']);
  });
});

describe('link-out', () => {
  const long = `https://news.google.com/rss/articles/${'x'.repeat(320)}`;
  it('labels hosts and Google News', () => {
    expect(hostOf('https://www.milfordma.gov/a')).toBe('milfordma.gov');
    expect(hostOf('', 'www.x.org')).toBe('x.org');
    expect(shortHost('a'.repeat(60)).length).toBe(28);
    expect(linkAction({ link: long }, '1.7')).toMatchObject({ kind: 'open', label: 'Open via Google News' });
    expect(linkAction({ link: 'https://www.milfordma.gov/a' }, '1.7')).toMatchObject({ kind: 'open', label: 'Open at milfordma.gov', name: 'Open at milfordma.gov' });
  });
  it('opens long links with launcher.open on 1.7 and offers Share link before it', () => {
    expect(apiAtLeast('1.7.0', '1.7')).toBe(true);
    expect(apiAtLeast('1.6.2', '1.7')).toBe(false);
    expect(apiAtLeast(undefined, '1.7')).toBe(false);
    expect(linkAction({ link: long }, '1.7').kind).toBe('open');
    expect(linkAction({ link: long }, '1.6')).toMatchObject({ kind: 'share', label: 'Share link' });
    expect(linkAction({ link: 'https://a.example/x' }, '1.6').kind).toBe('open');
    expect(linkAction({ link: long }, '1.7', true).kind).toBe('share');
  });
  it('refuses non-https and over-long links', () => {
    expect(linkAction({ link: 'http://a.example/x' }, '1.7').kind).toBe('none');
    expect(linkAction({}, '1.7').kind).toBe('none');
    expect(linkAction({ link: `https://a.example/${'x'.repeat(2100)}` }, '1.7').kind).toBe('too-long');
  });
  it('reads also_in as JSON or a list', () => {
    expect(alsoIn({ also_in: [{ name: 'A' }, { name: 'B' }] })).toEqual(['A', 'B']);
    expect(alsoIn({ also_in: '[{"name":"C"}]' })).toEqual(['C']);
    expect(alsoIn({ also_in: 'junk' })).toEqual([]);
  });
});

describe('settings', () => {
  it('normalizes missing and malformed values to the defaults', () => {
    expect(normalizeSettings(undefined)).toMatchObject({ ...DEFAULT_SETTINGS, id: '' });
    const s = normalizeSettings({ id: 'r1', sections: '{"news":false,"town":"x"}', hidden_sources: '["a","a","",5]', alert_push: 'alert', quiet_start: '25:00', quiet_end: '06:30', town: '' });
    expect(s).toMatchObject({ id: 'r1', sections: { town: true, news: false, meetings: true }, hidden_sources: ['a'], alert_push: 'nudge', quiet_start: '22:00', quiet_end: '06:30', town: 'Milford, MA' });
    expect(normalizeSettings({ alert_push: 'off' }).alert_push).toBe('off');
  });
  it('toggles hidden sources', () => {
    expect(toggleHidden(['a'], 'b', true)).toEqual(['a', 'b']);
    expect(toggleHidden(['a', 'b'], 'a', false)).toEqual(['b']);
    expect(toggleHidden(['a'], 'a', true)).toEqual(['a']);
  });
});

describe('status and routes', () => {
  it('words the header and sources', () => {
    expect(headerStatus(0, NOW, false).text).toBe('Not updated yet');
    expect(headerStatus(NOW - 600_000, NOW, false)).toEqual({ text: 'Updated 2:50 PM', offline: false });
    expect(headerStatus(NOW - 4 * 3_600_000, NOW, false)).toEqual({ text: 'Offline · updated 4 h ago', offline: true });
    expect(headerStatus(NOW - 600_000, NOW, true).offline).toBe(true);
    expect(statusWord({ status: 'working' }, NOW)).toBe('working');
    expect(statusWord({ status: 'no_feed' }, NOW)).toBe('no feed found');
    expect(statusWord({ status: 'failing', last_error: 'HTTP 403' }, NOW)).toBe('failing (HTTP 403)');
  });
  it('parses deep-link routes', () => {
    expect(parseRoute('/item/abc_1')).toEqual({ kind: 'item', id: 'abc_1' });
    expect(parseRoute('/section/news?x=1')).toEqual({ kind: 'section', section: 'news' });
    expect(parseRoute('/section/nope')).toBeNull();
    expect(parseRoute('/')).toBeNull();
  });
});
