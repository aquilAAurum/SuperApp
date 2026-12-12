import { describe, expect, it } from 'vitest';
import {
  activeAlert,
  alsoIn,
  apiAtLeast,
  DEFAULT_FILTER,
  DEFAULT_SETTINGS,
  emptyState,
  emptyText,
  encodeItemState,
  filterCount,
  filterItems,
  hasDetail,
  HIDDEN_MAX,
  isHiddenItem,
  isRead,
  parseItemState,
  sourceOptions,
  startsAt,
  stateKey,
  STATE_MAX_BYTES,
  withHidden,
  withRead,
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

describe('0.2.0 item page or straight to the article (§18.1)', () => {
  it('has a page only with a summary, a meeting time or a place', () => {
    expect(hasDetail({ title: 'A', excerpt: 'Avoid the area.' })).toBe(true);
    expect(hasDetail({ title: 'A', excerpt: '' })).toBe(false); // Google News and YouTube items today
    expect(hasDetail({ title: 'A', excerpt: '   ' })).toBe(false);
    expect(hasDetail({ title: 'Same', excerpt: 'Same' })).toBe(false);
    expect(hasDetail({ title: 'A', starts_at: '2026-12-09T19:00' })).toBe(true);
    expect(hasDetail({ title: 'A', starts_at: 'soon' })).toBe(false);
    expect(hasDetail({ title: 'A', location: 'Town Hall' })).toBe(true);
  });

  it('reads a meeting start as local time', () => {
    expect(startsAt({ starts_at: '2026-12-09T19:00' })).toBe(new Date(2026, 11, 9, 19, 0).getTime());
    expect(startsAt({ starts_at: '' })).toBe(0);
  });

  it('says where Open article goes', () => {
    expect(linkAction({ link: 'https://www.milfordma.gov/a' }, '1.7')).toMatchObject({ kind: 'open', where: 'at milfordma.gov' });
    expect(linkAction({ link: 'https://news.google.com/rss/articles/x' }, '1.7')).toMatchObject({ kind: 'open', where: 'via Google News' });
  });
});

describe('0.2.0 read and hidden state (§18.2)', () => {
  it('keys are 8 base-36 characters, stable and distinct', () => {
    const keys = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const k = stateKey(`item${String(i).padStart(11, '0')}`);
      expect(k).toMatch(/^[0-9a-z]{8}$/);
      keys.add(k);
    }
    expect(keys.size).toBe(2000);
    expect(stateKey('abc')).toBe(stateKey('abc'));
  });

  it('marks and unmarks without touching the original', () => {
    const a = emptyState();
    const b = withRead(a, 'x', true);
    expect(isRead(a, 'x')).toBe(false);
    expect(isRead(b, 'x')).toBe(true);
    expect(isRead(withRead(b, 'x', false), 'x')).toBe(false);
    const c = withHidden(b, 'y', true);
    expect(isHiddenItem(c, 'y')).toBe(true);
    expect(isRead(c, 'x')).toBe(true);
    expect(isHiddenItem(withHidden(c, 'y', false), 'y')).toBe(false);
  });

  it('round-trips through the stored value, also as JSON text', () => {
    const items = [item('a'), item('b'), item('c')];
    const st = withHidden(withRead(withRead(emptyState(), 'a', true), 'b', true), 'c', true);
    const stored = encodeItemState(st, items);
    expect(stored.aerie_state).toBe(1);
    for (const back of [parseItemState(stored), parseItemState(JSON.stringify(stored))]) {
      expect(isRead(back, 'a') && isRead(back, 'b') && !isRead(back, 'c')).toBe(true);
      expect(isHiddenItem(back, 'c')).toBe(true);
    }
  });

  it('treats anything else in the field as no state', () => {
    for (const raw of [null, undefined, '', '[]', ['Select Board'], { aerie_state: 2, read: '' }, { aerie_state: 1, read: 'short' }, { aerie_state: 1, read: 'ABCDEFGH' }, 'not json']) {
      const st = parseItemState(raw);
      expect(st.read.size + st.hidden.size).toBe(0);
    }
  });

  it('drops items gone from the mirror, but never on an empty mirror', () => {
    const st = withRead(withRead(emptyState(), 'a', true), 'gone', true);
    expect(parseItemState(encodeItemState(st, [item('a'), item('del', { deleted: true })])).read.size).toBe(1);
    expect(parseItemState(encodeItemState(st, [])).read.size).toBe(2);
  });

  it('stays within the 4 KB field: hidden capped, then the newest reads kept', () => {
    const items = Array.from({ length: 900 }, (_, i) => item(`i${i}`, { published_at: at(i) }));
    let st = emptyState();
    for (const it of items) st = withRead(st, it.id, true);
    for (const it of items.slice(0, 200)) st = withHidden(st, it.id, true);
    const stored = encodeItemState(st, items);
    expect(JSON.stringify(stored).length).toBeLessThanOrEqual(STATE_MAX_BYTES);
    const back = parseItemState(stored);
    expect(back.hidden.size).toBe(HIDDEN_MAX);
    expect(isHiddenItem(back, 'i0')).toBe(true); // newest kept
    expect(isRead(back, 'i0')).toBe(true);
    expect(isRead(back, 'i899')).toBe(false); // oldest read forgotten first
    expect(back.read.size).toBeGreaterThan(350);
  });
});

describe('0.2.0 filter (§18.3)', () => {
  const list = [
    item('today', { source: 's1', source_name: 'Town', published_at: at(1) }),
    item('two', { source: 's2', source_name: 'Free Press', published_at: at(50) }),
    item('six', { source: 's1', source_name: 'Town', published_at: at(24 * 6) }),
    item('old', { source: 's2', source_name: 'Free Press', published_at: at(24 * 10) }),
  ];
  const ids = (xs: AerieItem[]) => xs.map((x) => x.id);

  it('filters by date', () => {
    const st = emptyState();
    expect(ids(filterItems(list, DEFAULT_FILTER, st, NOW))).toEqual(['today', 'two', 'six', 'old']);
    expect(ids(filterItems(list, { ...DEFAULT_FILTER, date: 'today' }, st, NOW))).toEqual(['today']);
    expect(ids(filterItems(list, { ...DEFAULT_FILTER, date: '3d' }, st, NOW))).toEqual(['today', 'two']);
    expect(ids(filterItems(list, { ...DEFAULT_FILTER, date: 'week' }, st, NOW))).toEqual(['today', 'two', 'six']);
  });

  it('filters by source and read state, and leaves hidden items out unless asked', () => {
    const st = withHidden(withRead(emptyState(), 'two', true), 'six', true);
    expect(ids(filterItems(list, DEFAULT_FILTER, st, NOW))).toEqual(['today', 'two', 'old']);
    expect(ids(filterItems(list, { ...DEFAULT_FILTER, showHidden: true }, st, NOW))).toEqual(['today', 'two', 'six', 'old']);
    expect(ids(filterItems(list, { ...DEFAULT_FILTER, source: 's2' }, st, NOW))).toEqual(['two', 'old']);
    expect(ids(filterItems(list, { ...DEFAULT_FILTER, read: 'unread' }, st, NOW))).toEqual(['today', 'old']);
    expect(ids(filterItems(list, { ...DEFAULT_FILTER, read: 'read' }, st, NOW))).toEqual(['two']);
  });

  it('counts active choices and lists sources by name', () => {
    expect(filterCount(DEFAULT_FILTER)).toBe(0);
    expect(filterCount({ date: 'today', source: 's1', read: 'unread', showHidden: true })).toBe(4);
    expect(sourceOptions(list)).toEqual([
      { id: 's2', name: 'Free Press' },
      { id: 's1', name: 'Town' },
    ]);
  });
});
