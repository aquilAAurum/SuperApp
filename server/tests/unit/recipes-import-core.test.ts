import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
/* eslint-disable @typescript-eslint/no-explicit-any */
const lib = require('../../pb_hooks/lib/recipes-import-core.js') as Record<string, any>;

type Req = { url: string; method: string; timeout: number; headers: Record<string, string> };

/** A fake $http.send: answers per URL, records every request. */
function io(pages: Record<string, { statusCode?: number; headers?: Record<string, string>; body: string }>) {
  const sent: Req[] = [];
  return {
    sent,
    send(req: Req) {
      sent.push(req);
      const p = pages[req.url];
      if (!p) return { statusCode: 404, headers: {}, body: [] };
      return { statusCode: p.statusCode ?? 200, headers: p.headers ?? { 'Content-Type': ['text/html; charset=utf-8'] }, body: p.body };
    },
    toText: (b: unknown) => String(b),
  };
}

// A real page must not close its own script block early, so "</" inside strings is written as "<\/".
const ld = (obj: unknown) => `<html><head><script type="application/ld+json">${JSON.stringify(obj).replace(/<\//g, '<\\/')}</script></head><body></body></html>`;

describe('validateImportUrl (RB-1, T-98)', () => {
  it('accepts a public https page and canonicalises YouTube', () => {
    expect(lib.validateImportUrl('https://example.com/recipe/pie')).toMatchObject({ ok: true, kind: 'web' });
    expect(lib.validateImportUrl('https://youtu.be/dQw4w9WgXcQ?t=5')).toMatchObject({ ok: true, kind: 'youtube', id: 'dQw4w9WgXcQ', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
    expect(lib.validateImportUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toMatchObject({ ok: true, kind: 'youtube' });
  });

  it.each([
    'http://example.com/a',
    'file:///etc/passwd',
    'ftp://example.com/a',
    'javascript:alert(1)',
    'https://127.0.0.1/a',
    'https://100.64.1.2/a',
    'https://10.0.0.5/a',
    'https://[::1]/a',
    'https://2130706433/a',
    'https://user:pw@example.com/a',
    'https://example.com:8443/a',
    'https://pi.local/a',
    'https://host.tailnet.ts.net/a',
    'https://localhost/a',
    'https://127.0.0.1.nip.io/a',
    '',
    `https://example.com/${'a'.repeat(2100)}`,
  ])('rejects %s', (u) => {
    expect(lib.validateImportUrl(u).ok).toBe(false);
  });

  it('rejects non-string input and YouTube addresses with a bad video id (T-100)', () => {
    expect(lib.validateImportUrl(null).ok).toBe(false);
    expect(lib.validateImportUrl({ url: 'https://example.com' }).ok).toBe(false);
    for (const u of ['https://www.youtube.com/watch?v=short', 'https://www.youtube.com/watch?v=dQw4w9WgXc"><', 'https://youtu.be/', 'https://www.youtube.com/']) {
      expect(lib.validateImportUrl(u).ok, u).toBe(false);
    }
  });

  it('a look-alike YouTube host is an ordinary web host, never trusted as YouTube', () => {
    expect(lib.validateImportUrl('https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ')).toMatchObject({ ok: true, kind: 'web' });
  });
});

describe('importUrl: request hygiene and SSRF (T-98)', () => {
  it('sends one generic, credential-free GET and returns a draft', () => {
    const page = ld({ '@type': 'Recipe', name: 'Pie', recipeIngredient: ['1 cup flour'], recipeInstructions: 'Bake.' });
    const t = io({ 'https://example.com/pie': { body: page } });
    const r = lib.importUrl('https://example.com/pie', t);
    expect(r.status).toBe(200);
    expect(t.sent).toHaveLength(1);
    const h = t.sent[0]!.headers;
    expect(t.sent[0]!.timeout).toBe(10);
    expect(h['User-Agent']).toBe('Supra-recipes/1.0 (self-hosted)');
    expect(Object.keys(h).map((k) => k.toLowerCase())).toEqual(['user-agent', 'accept']);
  });

  it('refuses SSRF targets before any request is sent', () => {
    for (const u of ['http://example.com/a', 'file:///etc/passwd', 'https://127.0.0.1/a', 'https://100.64.0.9/a', 'https://192.168.1.1/a', 'https://[fd00::1]/a']) {
      const t = io({});
      const r = lib.importUrl(u, t);
      expect(r.status, u).toBe(400);
      expect(r.body.code).toBe('INVALID_PARAMS');
      expect(t.sent, u).toHaveLength(0);
    }
  });

  it('re-checks every redirect hop and refuses one into the private network', () => {
    const t = io({ 'https://example.com/a': { statusCode: 302, headers: { Location: ['https://169.254.169.254/latest'] }, body: '' } });
    const r = lib.importUrl('https://example.com/a', t);
    expect(r.status).toBe(400);
    expect(t.sent.map((s) => s.url)).toEqual(['https://example.com/a']);
  });

  it('stops after three redirects', () => {
    const pages: Record<string, any> = {};
    for (let i = 0; i < 6; i++) pages[`https://example.com/${i}`] = { statusCode: 301, headers: { Location: [`https://example.com/${i + 1}`] }, body: '' };
    const r = lib.importUrl('https://example.com/0', io(pages));
    expect(r.status).toBe(400);
  });

  it('refuses a page over 1 MB and a non-HTML answer, and maps site errors', () => {
    const big = lib.importUrl('https://example.com/big', io({ 'https://example.com/big': { body: 'x'.repeat(1024 * 1024 + 1) } }));
    expect(big.status).toBe(502);
    const pdf = lib.importUrl('https://example.com/f', io({ 'https://example.com/f': { headers: { 'Content-Type': ['application/pdf'] }, body: '%PDF' } }));
    expect(pdf.status).toBe(422);
    expect(lib.importUrl('https://example.com/missing', io({})).status).toBe(502);
  });

  it('answers NO_RECIPE when a page has no recipe at all', () => {
    const r = lib.importUrl('https://example.com/blog', io({ 'https://example.com/blog': { body: '<html><h1>My trip</h1><p>We went to Paris.</p></html>' } }));
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('NO_RECIPE');
  });
});

describe('JSON-LD (tier 1, RB-1)', () => {
  const recipe = {
    '@type': 'Recipe',
    name: 'Banana Bread',
    author: { '@type': 'Person', name: 'Jo Cook' },
    recipeYield: ['8', '8 servings'],
    prepTime: 'PT15M',
    cookTime: 'PT1H5M',
    keywords: 'bread, Breakfast',
    recipeCategory: 'Baking',
    recipeIngredient: ['2 cups all-purpose flour', '1 1/2 tsp baking soda', '3 ripe bananas, mashed', '½ cup sugar', 'salt to taste'],
    recipeInstructions: [
      { '@type': 'HowToStep', text: 'Mix dry ingredients.' },
      { '@type': 'HowToSection', name: 'Finish', itemListElement: [{ '@type': 'HowToStep', text: 'Bake 60 minutes.' }] },
    ],
    nutrition: { '@type': 'NutritionInformation', calories: '250 kcal', proteinContent: '4 g' },
  };

  it('normalises a plain Recipe node', () => {
    const d = lib.parsePage(ld(recipe), 'web', 'https://example.com/b');
    expect(d).toMatchObject({ tier: 'json-ld', source_kind: 'web', title: 'Banana Bread', source_author: 'Jo Cook', yield_servings: 8, prep_min: 15, cook_min: 65 });
    expect(d.tags).toEqual(['baking', 'bread', 'breakfast']);
    expect(d.ingredients[0]).toEqual({ qty: 2, unit: 'cup', name: 'all-purpose flour' });
    expect(d.ingredients[1]).toEqual({ qty: 1.5, unit: 'tsp', name: 'baking soda' });
    expect(d.ingredients[2]).toEqual({ qty: 3, name: 'ripe bananas', note: 'mashed' });
    expect(d.ingredients[3]).toEqual({ qty: 0.5, unit: 'cup', name: 'sugar' });
    expect(d.ingredients[4]).toEqual({ name: 'salt to taste' });
    expect(d.steps.map((s: any) => s.text)).toEqual(['Mix dry ingredients.', 'Finish:', 'Bake 60 minutes.']);
    expect(d.nutrition).toEqual({ kcal: 250, protein_g: 4 });
  });

  it('finds the Recipe inside @graph and arrays, and in a later block', () => {
    const html = `<script type="application/ld+json">{"@graph":[{"@type":"WebSite"},{"@type":["Thing","Recipe"],"name":"Soup","recipeIngredient":["1 onion"],"recipeInstructions":"Chop.\\nSimmer."}]}</script><script type='application/ld+json'>[]</script>`;
    const d = lib.parsePage(html, 'web', 'https://example.com/s');
    expect(d.tier).toBe('json-ld');
    expect(d.title).toBe('Soup');
    expect(d.steps.map((s: any) => s.text)).toEqual(['Chop.', 'Simmer.']);
    const arr = lib.parsePage(`<script type="application/ld+json">[{"@type":"Article"},{"@type":"Recipe","name":"Tea","recipeIngredient":["1 tsp tea"]}]</script>`, 'web', 'https://example.com/t');
    expect(arr.title).toBe('Tea');
  });

  it('parses ISO-8601 durations', () => {
    expect(lib.parseDuration('PT1H30M')).toBe(90);
    expect(lib.parseDuration('PT45M')).toBe(45);
    expect(lib.parseDuration('P1DT2H')).toBe(1560);
    expect(lib.parseDuration('PT30S')).toBe(1);
    expect(lib.parseDuration('soon')).toBeNull();
    expect(lib.parseDuration('')).toBeNull();
    expect(lib.parseDuration(undefined)).toBeNull();
  });

  it('survives malformed JSON-LD by falling back to the page text', () => {
    const html = `<script type="application/ld+json">{ not json</script><h1>Toast</h1><h2>Ingredients</h2><ul><li>2 slices bread</li></ul><h2>Instructions</h2><ol><li>Toast it.</li></ol>`;
    expect(lib.parsePage(html, 'web', 'https://example.com/t')).toMatchObject({ tier: 'heuristic', title: 'Toast' });
  });
});

describe('heuristic HTML (tier 2, RB-1)', () => {
  const html = `<!doctype html><html><head><title>Site - Pancakes</title><script>var ingredients = "Ingredients";</script></head>
<body><nav><a>Ingredients</a></nav><h1>Fluffy Pancakes</h1>
<h2>Ingredients</h2><ul><li>1 cup flour</li><li>2 tbsp sugar</li><li>1 egg</li></ul>
<h2>Instructions</h2><ol><li>Mix everything.</li><li>Fry on a hot pan.</li></ol>
<h2>Notes</h2><p>Serve warm.</p><footer>Ingredients</footer></body></html>`;

  it('lifts the ingredient and instruction blocks and drops boilerplate', () => {
    const d = lib.parsePage(html, 'web', 'https://example.com/p');
    expect(d.tier).toBe('heuristic');
    expect(d.title).toBe('Fluffy Pancakes');
    expect(d.ingredients).toEqual([{ qty: 1, unit: 'cup', name: 'flour' }, { qty: 2, unit: 'tbsp', name: 'sugar' }, { qty: 1, name: 'egg' }]);
    expect(d.steps.map((s: any) => s.text)).toEqual(['Mix everything.', 'Fry on a hot pan.']);
  });
});

describe('hostile input is inert text (T-99)', () => {
  it('strips script, style, tags, entities-encoded tags, control and bidi characters from JSON-LD', () => {
    const evil = {
      '@type': 'Recipe',
      name: '<img src=x onerror=alert(1)>Evil &lt;script&gt;alert(2)&lt;/script&gt; Pie‮\u0007',
      author: '<b>Mallory</b>',
      recipeIngredient: ['<script>alert(3)</script>2 cups <i>flour</i>‎', '3 eggs<style>*{display:none}</style>'],
      recipeInstructions: ['<p onclick="x()">Bake</p><br>Serve <a href="javascript:alert(4)">now</a>⁦'],
    };
    const d = lib.parsePage(ld(evil), 'web', 'https://example.com/e');
    const all = JSON.stringify(d);
    expect(all).not.toMatch(/[<>]/);
    expect(all).not.toContain('onerror');
    // eslint-disable-next-line no-control-regex
    expect(all).not.toMatch(/[\u0000-\u001f\u007f‪-‮⁦-⁩‎‏]/);
    expect(d.title).toContain('Evil');
    expect(d.ingredients[0].name).toBe('flour');
    expect(d.steps.map((s: any) => s.text)).toEqual(['Bake', 'Serve now']);
  });

  it('removes script and style blocks without regular expressions, even unterminated or oddly cased', () => {
    expect(lib.stripBlock('a<SCRIPT >x</script >b<Script/>y</SCRIPT\n>c', 'script')).toBe('abc');
    expect(lib.stripBlock('a<script>never closed', 'script')).toBe('a');
    expect(lib.stripBlock('a<scripts>keep</scripts>b', 'script')).toBe('a<scripts>keep</scripts>b');
    expect(lib.stripComments('a<!-- <script>x</script> -->b')).toBe('ab');
    const lines = lib.htmlToLines('<p>Hi<script>alert(1)</script></p><style>p{}</style><p>There&lt;b&gt;</p>');
    expect(lines.join('|')).toBe('Hi|There');
  });

  it('bounds list sizes and line lengths', () => {
    const many = { '@type': 'Recipe', name: 'Big', recipeIngredient: Array.from({ length: 500 }, (_, i) => `${i + 1} g thing`), recipeInstructions: Array.from({ length: 150 }, () => 'x'.repeat(2500)) };
    const d = lib.parsePage(ld(many), 'web', 'https://example.com/big');
    expect(d.ingredients.length).toBe(100);
    expect(d.steps.length).toBe(100);
    expect(d.steps[0].text.length).toBeLessThanOrEqual(2000);
  });
});

describe('YouTube (RB-2, T-100, T-102)', () => {
  const id = 'dQw4w9WgXcQ';
  const description = ['Easy pasta!', 'Ingredients', '200 g spaghetti', '2 cloves garlic', 'Instructions', '0:00 Intro', '1:05 Boil the pasta', '01:02:03 Serve', '99:99 not a time', 'https://evil.example/?t=1 click'].join('\\n');
  const page = `<html><head><title>Easy Pasta - YouTube</title></head><body><script>var ytInitialPlayerResponse = {"videoDetails":{"title":"Easy Pasta","lengthSeconds":"4000","shortDescription":"${description}","author":"Chef <b>Ann</b>"}}</script></body></html>`;

  it('extracts title, channel, description ingredients and timestamped steps with server-built links', () => {
    const d = lib.parsePage(page, 'youtube', 'https://youtu.be/' + id, id);
    expect(d).toMatchObject({ tier: 'youtube', source_kind: 'youtube', source_url: 'https://youtu.be/' + id, title: 'Easy Pasta', source_author: 'Chef Ann' });
    expect(d.ingredients.map((i: any) => i.name)).toEqual(['spaghetti', 'garlic']);
    expect(d.steps).toEqual([
      { text: 'Intro', timestamp_s: 0, link: `https://youtu.be/${id}?t=0` },
      { text: 'Boil the pasta', timestamp_s: 65, link: `https://youtu.be/${id}?t=65` },
      { text: 'Serve', timestamp_s: 3723, link: `https://youtu.be/${id}?t=3723` },
    ]);
  });

  it('converts MM:SS and HH:MM:SS to seconds and refuses impossible times', () => {
    expect(lib.timestampSeconds('1:05')).toBe(65);
    expect(lib.timestampSeconds('01:02:03')).toBe(3723);
    expect(lib.timestampSeconds('0:60')).toBeNull();
    expect(lib.timestampSeconds('1:61:00')).toBeNull();
    expect(lib.timestampSeconds('13:00:00')).toBeNull();
    expect(lib.timestampSeconds('abc')).toBeNull();
  });

  it('never copies a link from page text and drops timestamps beyond the video length', () => {
    const p = `<script>x={"lengthSeconds":"100","shortDescription":"Ingredients\\n1 egg\\n0:10 https://evil.example/x\\n5:00 late"}</script>`;
    const d = lib.parsePage(p, 'youtube', 'https://youtu.be/' + id, id);
    for (const s of d.steps) expect(s.link).toBe(`https://youtu.be/${id}?t=${s.timestamp_s}`);
    expect(d.steps.map((s: any) => s.timestamp_s)).toEqual([10]);
    // the page's own text may appear as plain text, but no link field ever carries it
    expect(JSON.stringify(d.steps.map((s: any) => s.link))).not.toContain('evil.example');
  });

  it('fetches a canonical watch URL (extra parameters and other hosts never reach the request)', () => {
    const t = io({ [`https://www.youtube.com/watch?v=${id}`]: { body: page } });
    const r = lib.importUrl(`https://youtu.be/${id}?si=tracker&t=30`, t);
    expect(r.status).toBe(200);
    expect(r.body.draft.steps).toHaveLength(3);
    expect(t.sent.map((s) => s.url)).toEqual([`https://www.youtube.com/watch?v=${id}`]);
    expect(lib.parseYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=x')).toEqual({ id });
    expect(lib.parseYouTubeUrl('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
  });
});

describe('core_recipes projection and core_events rules (T-101, T-102)', () => {
  it('projects a recipe without notes or dietary notes and normalises bad values', () => {
    const p = lib.projectRecipe({ id: 'abc', title: 'T', notes: 'secret', dietary_notes: 'secret', fodmap: 'weird', allergen_ids: ['egg', 3], ingredients: [{ name: 'x' }], favorite: 1, deleted: false });
    expect(p).toMatchObject({ recipe_id: 'abc', title: 'T', fodmap: 'low', allergen_ids: ['egg'], favorite: true, deleted: false });
    expect(JSON.stringify(p)).not.toContain('secret');
    expect(lib.sameProjection(p, lib.projectRecipe({ id: 'abc', title: 'T', allergen_ids: ['egg'], ingredients: [{ name: 'x' }], favorite: true }))).toBe(true);
  });

  it('checks event topics against the source app and caps the payload', () => {
    expect(lib.eventError({ source_app: 'recipes', topic: 'recipes.menu.send', payload_json: { a: 1 } })).toBe('');
    expect(lib.eventError({ source_app: 'recipes', topic: 'eatwell.plan.add', payload_json: {} })).not.toBe('');
    expect(lib.eventError({ source_app: 'recipes', topic: 'recipesx.menu', payload_json: {} })).not.toBe('');
    expect(lib.eventError({ source_app: 'recipes', topic: 'recipes.menu.send', payload_json: { s: 'x'.repeat(17000) } })).toContain('payload');
  });

  it('expires events after 30 days', () => {
    const now = Date.UTC(2026, 11, 8);
    expect(lib.eventExpiry(now)).toBe('2027-01-07T00:00:00.000Z');
    expect(lib.purgeCutoff(now)).toBe('2026-11-08 00:00:00.000Z');
  });
});
