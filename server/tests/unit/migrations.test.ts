import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// PocketBase rejects these field names at migration time ("must not be in list"); catch it before CI boots a server.
const RESERVED = ['id', 'collectionId', 'collectionName', 'expand'];
const dir = join(__dirname, '../../pb_migrations');

describe('migrations', () => {
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    it(`${f} uses no reserved field names`, () => {
      const names = [...readFileSync(join(dir, f), 'utf8').matchAll(/\{\s*name:\s*"([^"]+)",\s*type:/g)].map((m) => m[1]);
      expect(names.filter((n) => RESERVED.includes(n!))).toEqual([]);
    });
  }
});

// SA-2026-007 §14 (P25-C7, T-94): contacts_org_news is server-derived; the org gains the enrichment fields.
describe('1766600000_contacts_org_news.js', () => {
  const src = readFileSync(join(dir, '1766600000_contacts_org_news.js'), 'utf8');
  it('adds the enrichment fields to contacts_organizations and removes them on down', () => {
    for (const f of ['description', 'rss_url', 'enriched_at', 'enrich_requested_at', 'news_enabled']) {
      expect(src, f).toContain(`name: "${f}"`);
      expect(src.slice(src.indexOf('(app) => {\n    app.delete')), f).toContain(`"${f}"`);
    }
  });
  it('makes contacts_org_news owner-read, null create/update/delete, https-only urls', () => {
    expect(src).toMatch(/createRule: null,\s*updateRule: null,\s*deleteRule: null/);
    expect(src).toContain('listRule: OWNER');
    expect(src).toContain('viewRule: OWNER');
    expect(src).toContain('pattern: "^$|^https://"');
    expect(src).toContain('values: ["rss", "google_news"]');
    for (const f of ['org_entity', 'title', 'url', 'source', 'via', 'published_at', 'fetched_at', 'body_hash', 'version', 'deleted', 'owner']) expect(src, f).toContain(`name: "${f}"`);
    expect(src).toContain('contacts_org_news (owner, org_entity, published_at)');
    expect(src).toContain('contacts_org_news (owner, updated)');
  });
});

// SA-2026-007 §15 (P2-5c, C21-2 / C21-4): additive prior_orgs and interests on contacts_people.
describe('1766650000_contacts_v2_1.js', () => {
  const src = readFileSync(join(dir, '1766650000_contacts_v2_1.js'), 'utf8');
  const split = src.indexOf('  (app) => {', src.indexOf('app.save(people);'));
  const up = src.slice(0, split);
  const down = src.slice(split);
  it('adds prior_orgs and interests as optional JSON fields on contacts_people', () => {
    expect(up).toContain('findCollectionByNameOrId("contacts_people")');
    expect(up).toContain('new JSONField({ name: "prior_orgs"');
    expect(up).toContain('new JSONField({ name: "interests"');
    expect(up).not.toContain('required: true');
  });
  it('is additive only: nothing is created, deleted or removed on up', () => {
    expect(up).not.toContain('removeByName');
    expect(src).not.toContain('new Collection');
    expect(src).not.toContain('app.delete');
  });
  it('removes both fields on down', () => {
    expect(down).toContain('removeByName("prior_orgs")');
    expect(down).toContain('removeByName("interests")');
  });
});

// SA-2026-014 §8, ADR-023: the Aerie migration (AE-06, AE-15, T-80, T-86). The shape is also exercised by the PocketBase integration job.
describe('1766500000_aerie.js', () => {
  const src = readFileSync(join(dir, '1766500000_aerie.js'), 'utf8');
  const block = (name: string) => {
    const start = src.indexOf(`"${name}",`);
    expect(start, name).toBeGreaterThan(-1);
    return src.slice(start, src.indexOf('app.save(', start));
  };
  const fieldNames = (b: string) => [...b.matchAll(/\{\s*name:\s*"([^"]+)",\s*type:/g)].map((m) => m[1]);

  it('extends digest_sources with the §8.1 fields, keeps existing rows on `digest`, and refuses the Aerie fields from the shell', () => {
    for (const f of ['use', 'section', 'trust', 'interval_min', 'window', 'etag', 'last_modified', 'body_hash', 'next_fetch_at', 'fail_count', 'origin']) {
      expect(src, f).toContain(`name: "${f}"`);
      expect(src.match(/const SERVER_ONLY = \[([^\]]*)\]/)![1], f).toContain(`"${f}"`);
    }
    // T-80: no owner-added Aerie feeds in R1: the shell may not set any of those fields on create or update.
    expect(src).toContain('@request.body.${f}:isset = false');
    expect(src).toMatch(/ds\.createRule = .*\+ unset/);
    expect(src).toMatch(/ds\.updateRule = .*\+ unset/);
    expect(src).toContain('values = ["feed", "youtube", "page"]');
    expect(src).toMatch(/UPDATE digest_sources SET .*digest.*WHERE/);
  });

  it('makes aerie_items and aerie_feeds server-derived: owner-only reads, null create/update/delete rules (the synced() helper)', () => {
    expect(src).toMatch(/createRule: null,\s*updateRule: null,\s*deleteRule: null/);
    expect(src).toContain('listRule: OWNER');
    expect(src).toContain('viewRule: OWNER');
    for (const name of ['aerie_items', 'aerie_feeds', 'aerie_settings']) {
      expect(src).toContain(`"${name}"`);
    }
    for (const marker of ['version', 'deleted', 'owner', 'origin_device', 'updated']) expect(src).toContain(`name: "${marker}"`);
  });

  it('carries the §8.2 item, §8.3 health and §8.4 settings fields', () => {
    expect(fieldNames(block('aerie_items'))).toEqual(
      expect.arrayContaining(['source', 'source_name', 'section', 'kind', 'title', 'excerpt', 'link', 'link_host', 'via', 'published_at', 'fetched_at', 'starts_at', 'ends_at', 'location', 'body', 'alert_level', 'dedupe_key', 'also_in', 'expires_at']),
    );
    expect(fieldNames(block('aerie_feeds'))).toEqual(expect.arrayContaining(['name', 'section', 'trust', 'status', 'last_checked', 'last_ok', 'items', 'polls', 'not_modified', 'last_error']));
    expect(fieldNames(block('aerie_settings'))).toEqual(expect.arrayContaining(['sections', 'hidden_sources', 'alert_push', 'quiet_start', 'quiet_end', 'town']));
    expect(block('aerie_settings')).toContain('values: ["off", "nudge"]'); // Q-4: no `alert` value
    expect(block('aerie_items')).toContain('pattern: "^$|^https://"'); // https links only
  });
});
