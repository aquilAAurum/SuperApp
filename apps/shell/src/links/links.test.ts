import { describe, expect, it } from 'vitest';
import { appLink, parseLink } from './links.ts';
import { LOOP_GUARD_MS, LinkOpener } from './open.ts';
import { quietLogger } from '../test-helpers.ts';

const DECLARED: Record<string, string[]> = {
  contacts: ['/person/:id', '/new?name&email'],
  eatwell: ['/add?name&kcal&meal'],
  weather: [],
};
const lookup = (id: string) => DECLARED[id] ?? null;
const parse = (link: unknown) => parseLink(link, lookup);

// M5-02: one parser, table-driven (THREAT_MODEL T-67).
describe('parseLink', () => {
  it.each([
    ['declared path with :param', 'superapp://contacts/person/abc123', '/person/abc123', '/person/:id'],
    ['trailing slash', 'superapp://contacts/person/abc123/', '/person/abc123', '/person/:id'],
    ['root, undeclared (Q-7)', 'superapp://weather', '/', '/'],
    ['root with slash', 'superapp://weather/', '/', '/'],
    ['declared query, re-encoded in declaration order', 'superapp://eatwell/add?kcal=550&name=chicken%20%26%20rice', '/add?name=chicken+%26+rice&kcal=550', '/add?name&kcal&meal'],
    ['plus as a space', 'superapp://contacts/new?name=Ava+Torres', '/new?name=Ava+Torres', '/new?name&email'],
    ['declared names are optional', 'superapp://eatwell/add', '/add', '/add?name&kcal&meal'],
    ['64-char segment', `superapp://contacts/person/${'a'.repeat(64)}`, `/person/${'a'.repeat(64)}`, '/person/:id'],
  ])('accepts %s', (_name, link, route, pattern) => {
    const r = parse(link);
    expect(r).toMatchObject({ ok: true, target: { kind: 'app', route, pattern } });
  });

  it.each([
    ['oversized segment (65 chars)', `superapp://contacts/person/${'a'.repeat(65)}`, 'INVALID_PARAMS'],
    ['value of 201 chars', `superapp://eatwell/add?name=${'x'.repeat(201)}`, 'INVALID_PARAMS'],
    ['11 parameters', `superapp://eatwell/add?${Array.from({ length: 11 }, () => 'name=a').join('&')}`, 'INVALID_PARAMS'],
    ['control character', 'superapp://eatwell/add?name=a%0Ab', 'INVALID_PARAMS'],
    ['raw control character', 'superapp://eatwell/add?name=a\u0007b', 'INVALID_PARAMS'],
    ['..', 'superapp://contacts/person/..', 'INVALID_PARAMS'],
    ['.. as a path', 'superapp://contacts/../shell', 'INVALID_PARAMS'],
    ['%2e%2e', 'superapp://contacts/person/%2e%2e', 'INVALID_PARAMS'],
    ['encoded slash in a segment', 'superapp://contacts/person/a%2Fb', 'INVALID_PARAMS'],
    ['empty segment', 'superapp://contacts//person/abc', 'INVALID_PARAMS'],
    ['fragment', 'superapp://contacts/person/abc#x', 'INVALID_PARAMS'],
    ['undeclared query name', 'superapp://eatwell/add?kcal=1&admin=1', 'INVALID_PARAMS'],
    ['query on an undeclared root', 'superapp://weather/?x=1', 'INVALID_PARAMS'],
    ['duplicate name', 'superapp://eatwell/add?kcal=1&kcal=2', 'INVALID_PARAMS'],
    ['malformed encoding', 'superapp://eatwell/add?name=%E0%A4%A', 'INVALID_PARAMS'],
    ['513-char link', `superapp://contacts/person/${'a'.repeat(513 - 'superapp://contacts/person/'.length)}`, 'INVALID_PARAMS'],
    ['another scheme', 'https://contacts/person/abc', 'INVALID_PARAMS'],
    ['not a string', 42, 'INVALID_PARAMS'],
    ['unknown app', 'superapp://budget/expense/1', 'NOT_FOUND'],
    ['malformed app id', 'superapp://Contacts/person/abc', 'NOT_FOUND'],
    ['reserved app id', 'superapp://core/x', 'NOT_FOUND'],
    ['undeclared path', 'superapp://contacts/settings', 'NOT_FOUND'],
    ['too many segments', 'superapp://contacts/person/abc/edit', 'NOT_FOUND'],
    ['undeclared path on an app with none', 'superapp://weather/alerts', 'NOT_FOUND'],
    // P2-2 threat review (independent, adversarial cases for T-67 and T-71).
    ['NUL in a value', 'superapp://eatwell/add?name=a%00b', 'INVALID_PARAMS'],
    ['DEL in a value', 'superapp://eatwell/add?name=a%7Fb', 'INVALID_PARAMS'],
    ['C1 control (NEL) in a value', 'superapp://eatwell/add?name=a%C2%85b', 'INVALID_PARAMS'],
    ['encoded ? in a segment', 'superapp://contacts/person/abc%3Fx', 'INVALID_PARAMS'],
    ['space in a segment', 'superapp://contacts/person/a b', 'INVALID_PARAMS'],
    ['percent-encoded query name', 'superapp://eatwell/add?k%63al=1', 'INVALID_PARAMS'],
    ['__proto__ as a query name', 'superapp://eatwell/add?__proto__=1', 'INVALID_PARAMS'],
    ['query on a shell route', 'superapp://shell/person/abc?x=1', 'INVALID_PARAMS'],
    ['shell route not on the list', 'superapp://shell/settings', 'NOT_FOUND'],
    ['shell route with an extra segment', 'superapp://shell/person/abc/log', 'NOT_FOUND'],
    ['userinfo before the app id', 'superapp://x@contacts/person/abc', 'NOT_FOUND'],
    ['port after the app id', 'superapp://contacts:80/person/abc', 'NOT_FOUND'],
    ['backslashes instead of slashes', 'superapp://contacts\\person\\abc', 'NOT_FOUND'],
    ['uppercase scheme', 'SUPERAPP://contacts/person/abc', 'INVALID_PARAMS'],
  ])('refuses %s', (_name, link, code) => {
    const r = parse(link);
    expect(r).toMatchObject({ ok: false, refusal: { code } });
  });

  it('decodes once: a double-encoded %252F arrives as the text "%2F"', () => {
    const r = parse('superapp://eatwell/add?name=a%252Fb');
    if (!r.ok || r.target.kind !== 'app') throw new Error('expected ok');
    expect(r.target.params.name).toBe('a%2Fb');
    expect(new URLSearchParams(r.target.route.split('?')[1]).get('name')).toBe('a%2Fb');
  });

  it('decodes once: %2541 arrives as the text "%41", never "A" (no second decode)', () => {
    const r = parse('superapp://eatwell/add?name=%2541&kcal=1');
    if (!r.ok || r.target.kind !== 'app') throw new Error('expected ok');
    expect(r.target.params.name).toBe('%41');
    expect(new URLSearchParams(r.target.route.split('?')[1]).get('name')).toBe('%41');
  });

  it('a value of exactly 200 characters is accepted; empty query parts are ignored', () => {
    const r = parse(`superapp://eatwell/add?&&name=${'x'.repeat(200)}&&`);
    expect(r).toMatchObject({ ok: true, target: { params: { name: 'x'.repeat(200) } } });
  });

  it('the openedBy values shell and android can never name an installed app (TR-1)', () => {
    const everything = () => ['/'];
    expect(parseLink('superapp://android/', everything)).toMatchObject({ ok: false, refusal: { code: 'NOT_FOUND', appId: null } });
    expect(parseLink('superapp://hello/', everything)).toMatchObject({ ok: true });
  });

  it('query names that are Object.prototype members are plain declared names, each once', () => {
    const own = (id: string) => (id === 'notes' ? ['/p?constructor&tostring'] : null);
    expect(parseLink('superapp://notes/p?constructor=a', own)).toMatchObject({ ok: true, target: { params: { constructor: 'a' } } });
    expect(parseLink('superapp://notes/p?constructor=a&constructor=b', own)).toMatchObject({ ok: false, refusal: { code: 'INVALID_PARAMS' } });
    expect(parseLink('superapp://notes/p?hasOwnProperty=1', own)).toMatchObject({ ok: false, refusal: { code: 'INVALID_PARAMS' } });
  });

  it('delivers HTML in a value as text, unchanged', () => {
    const r = parse(`superapp://eatwell/add?name=${encodeURIComponent('<img src=x onerror=alert(1)>')}`);
    if (!r.ok || r.target.kind !== 'app') throw new Error('expected ok');
    expect(r.target.params.name).toBe('<img src=x onerror=alert(1)>');
    expect(new URLSearchParams(r.target.route.split('?')[1]).get('name')).toBe('<img src=x onerror=alert(1)>');
  });

  it('refusal reasons never echo a value from the link', () => {
    for (const link of ['superapp://eatwell/add?secret=hunter2', `superapp://eatwell/add?name=hunter2${'x'.repeat(200)}`, 'superapp://contacts/hunter2']) {
      const r = parse(link);
      expect(r.ok).toBe(false);
      expect(JSON.stringify(r)).not.toContain('hunter2');
    }
  });

  it('builds links the parser accepts', () => {
    const link = appLink('eatwell', '/add', { name: 'chicken & rice', kcal: '550', meal: null });
    expect(link).toBe('superapp://eatwell/add?name=chicken+%26+rice&kcal=550');
    expect(parse(link)).toMatchObject({ ok: true, target: { params: { name: 'chicken & rice', kcal: '550' } } });
  });
});

function opener(opts: { unavailable?: (id: string) => string | null; now?: () => number } = {}) {
  const { logger, lines } = quietLogger();
  const opened: unknown[] = [];
  const shell: unknown[] = [];
  const links = new LinkOpener({
    logger,
    now: opts.now,
    deepLinksOf: lookup,
    unavailable: opts.unavailable ?? (() => null),
    openApp: (appId, route, openedBy) => opened.push({ appId, route, openedBy }),
    openShell: (t) => shell.push(t),
  });
  return { links, lines, opened, shell };
}

// M5-08 (T-71): inbound links reach only navigation-only shell routes.
describe('inbound router: shell routes', () => {
  it('superapp://shell/ opens Today; superapp://shell/person/<id> opens the contact sheet', () => {
    const o = opener();
    expect(o.links.open('superapp://shell/', 'android')).toMatchObject({ ok: true });
    expect(o.links.open('superapp://shell', 'android')).toMatchObject({ ok: true });
    expect(o.links.open('superapp://shell/person/abc123', 'android')).toMatchObject({ ok: true });
    expect(o.shell).toEqual([
      { kind: 'shell', route: 'today', pattern: '/' },
      { kind: 'shell', route: 'today', pattern: '/' },
      { kind: 'shell', route: 'person', pattern: '/person/:id', personId: 'abc123' },
    ]);
    expect(o.opened).toEqual([]);
  });

  it.each(['superapp://shell/person/abc/logged', 'superapp://shell/settings', 'superapp://shell/person/abc?action=logged', 'superapp://shell/diagnostics', 'superapp://shell/person'])('refuses and logs %s', (link) => {
    const o = opener();
    const r = o.links.open(link, 'android');
    expect(r.ok).toBe(false);
    expect(o.shell).toEqual([]);
    expect(o.lines.find((l) => l.msg === 'nav.refused')).toMatchObject({ caller: 'android', target: 'shell' });
  });

  it('subapps cannot open shell routes with nav.open', () => {
    const o = opener();
    expect(o.links.open('superapp://shell/person/abc123', 'hello')).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(o.shell).toEqual([]);
  });
});

describe('LinkOpener', () => {
  it('opens the target with openedBy and logs caller, target and pattern only (T-69)', () => {
    const o = opener();
    expect(o.links.open('superapp://eatwell/add?name=Secret+Snack&kcal=550', 'hello')).toMatchObject({ ok: true });
    expect(o.opened).toEqual([{ appId: 'eatwell', route: '/add?name=Secret+Snack&kcal=550', openedBy: 'hello' }]);
    expect(o.lines).toEqual([expect.objectContaining({ msg: 'nav.opened', caller: 'hello', target: 'eatwell', pattern: '/add?name&kcal&meal' })]);
    expect(JSON.stringify(o.lines)).not.toMatch(/Secret|550/);
  });

  it('M5-05: safe mode or a disabled target → UNAVAILABLE, nothing opens', () => {
    const o = opener({ unavailable: (id) => (id === 'contacts' ? 'disabled' : null) });
    expect(o.links.open('superapp://contacts/person/abc', 'android')).toMatchObject({ ok: false, code: 'UNAVAILABLE' });
    expect(o.opened).toEqual([]);
    expect(o.lines.at(-1)).toMatchObject({ msg: 'nav.refused', caller: 'android', target: 'contacts', pattern: '/person/:id', code: 'UNAVAILABLE' });
  });

  // M5-06 (T-70).
  it('loop guard: the same caller → target within 2 s is RATE_LIMITED; other pairs and later calls pass', () => {
    let t = 1_000_000;
    const o = opener({ now: () => t });
    expect(o.links.open('superapp://contacts/person/a', 'hello')).toMatchObject({ ok: true });
    t += LOOP_GUARD_MS - 1;
    expect(o.links.open('superapp://contacts/person/b', 'hello')).toMatchObject({ ok: false, code: 'RATE_LIMITED' });
    expect(o.links.open('superapp://eatwell/add', 'hello')).toMatchObject({ ok: true });
    expect(o.links.open('superapp://contacts/person/b', 'android')).toMatchObject({ ok: true });
    t += 1;
    expect(o.links.open('superapp://contacts/person/b', 'hello')).toMatchObject({ ok: true });
    expect(o.opened).toHaveLength(4);
  });

  it('the owner’s own taps (shell) are not throttled', () => {
    const o = opener({ now: () => 5 });
    expect(o.links.open('superapp://contacts/person/a', 'shell')).toMatchObject({ ok: true });
    expect(o.links.open('superapp://contacts/person/a', 'shell')).toMatchObject({ ok: true });
  });

  it('K1: every refusal is logged with caller, target, pattern and code, and no value or raw link', () => {
    const o = opener();
    o.links.open('superapp://eatwell/add?name=Private&admin=1', 'hello');
    o.links.open('superapp://nowhere/x?name=Private', 'android');
    o.links.open('superapp://contacts/private-path', 'shell');
    const refused = o.lines.filter((l) => l.msg === 'nav.refused');
    expect(refused).toHaveLength(3);
    for (const l of refused) expect(Object.keys(l).sort()).toEqual(['caller', 'code', 'level', 'msg', 'pattern', 'target', 'ts']);
    expect(refused.map((l) => [l.caller, l.target, l.pattern, l.code])).toEqual([
      ['hello', 'eatwell', '/add?name&kcal&meal', 'INVALID_PARAMS'],
      ['android', 'nowhere', null, 'NOT_FOUND'],
      ['shell', 'contacts', null, 'NOT_FOUND'],
    ]);
    expect(JSON.stringify(o.lines)).not.toMatch(/Private|private-path|superapp:/);
  });
});

// T-71 / T-74 (amended): manual rollback and the App manager's actions are owner taps only.
describe('no shell route reaches the App manager actions', () => {
  it.each(['superapp://shell/apps', 'superapp://shell/apps/eatwell', 'superapp://shell/apps/eatwell/rollback', 'superapp://shell/settings/apps/eatwell/rollback', 'superapp://shell/rollback?app=eatwell', 'superapp://shell/disable/eatwell'])('refuses %s', (link) => {
    const o = opener();
    expect(o.links.open(link, 'android').ok).toBe(false);
    expect(o.links.open(link, 'shell').ok).toBe(false);
    expect(o.shell).toEqual([]);
  });

  it('no bridge method can roll back, install, disable or enable an app', async () => {
    const { METHODS } = await import('@superapp/contracts');
    expect(Object.keys(METHODS).filter((m) => /rollback|roll_back|bundle|subapp|install|disable|enable|apps\./i.test(m))).toEqual([]);
  });
});
