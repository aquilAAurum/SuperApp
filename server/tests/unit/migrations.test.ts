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

// SA-2026-012 §4.2 (P2-7 S1, T-105, T-106b): Stride collections are owner-only synced; core_nutrition_day is server-derived.
describe('1766800000_stride.js', () => {
  const src = readFileSync(join(dir, '1766800000_stride.js'), 'utf8');
  // Fields are written as `{ name: "x", type: ... }` literals or through the num("x", ..) / json("x", ..) / date() helpers.
  const fieldNames = (b: string) => [...b.matchAll(/\{\s*name:\s*"([^"]+)",\s*type:|\b(?:num|json)\("([^"]+)"/g)].map((m) => m[1] ?? m[2]).concat(b.includes('date()') ? ['date'] : []);
  const block = (name: string) => {
    const start = src.indexOf(`"${name}",`);
    expect(start, name).toBeGreaterThan(-1);
    return src.slice(start, src.indexOf('app.save(', start));
  };

  it('creates the eight stride_ collections and core_nutrition_day with the synced conventions, and deletes them on down', () => {
    const down = src.slice(src.indexOf('(app) => {\n    for'));
    for (const name of ['stride_activities', 'stride_workouts', 'stride_readiness', 'stride_recovery', 'stride_body_comp', 'stride_physiology', 'stride_goals', 'stride_settings', 'core_nutrition_day']) {
      expect(src, name).toContain(`"${name}"`);
      expect(down, name).toContain(`"${name}"`);
    }
    for (const marker of ['version', 'deleted', 'owner', 'origin_device', 'updated']) expect(src).toContain(`name: "${marker}"`);
  });

  it('is owner-only to read and null for create/update/delete (writes only through ops, T-105)', () => {
    expect(src).toMatch(/createRule: null,\s*updateRule: null,\s*deleteRule: null/);
    expect(src).toContain('listRule: OWNER');
    expect(src).toContain('viewRule: OWNER');
    expect(src).not.toMatch(/(?:list|view|create|update|delete)Rule: ""/);
  });

  it('carries the ST-10 activity fields and the onset, zone and shoe JSON', () => {
    const f = fieldNames(block('stride_activities'));
    expect(f).toEqual(
      expect.arrayContaining(['sport', 'category', 'start', 'duration_s', 'distance_m', 'hr_avg', 'hr_max', 'cadence_avg', 'vo2max_est', 'vdot_est', 'decoupling_pct', 'shoe_id', 'external_id']),
    );
    for (const j of ['hr_zones', 'dynamics', 'onsets', 'sources', 'merged_from']) expect(block('stride_activities')).toContain(`json("${j}"`);
    expect(block('stride_activities')).toContain('values: ["cardio", "strength", "mobility"]');
  });

  it('keeps core_nutrition_day to numeric totals: no meal name, note or symptom field (T-105)', () => {
    const f = fieldNames(block('core_nutrition_day'));
    expect(f).toEqual(expect.arrayContaining(['date', 'intake_kcal', 'budget_kcal', 'protein_g', 'carbs_g', 'logged_meals', 'weight_kg', 'goal_weight_kg']));
    expect(f.filter((n) => /name|note|meal$|symptom|text/i.test(n!))).toEqual([]);
    expect(src).toContain('UNIQUE INDEX idx_core_nutrition_day_owner_date');
  });
});

// SA-2026-018 (P3-1 S1, T-109): Home Director collections are owner-only synced, ops-only writes, no cost/root-cause fields (HD-Q6).
describe('1766900000_home_director.js', () => {
  const src = readFileSync(join(dir, '1766900000_home_director.js'), 'utf8');
  const names = ['tasks_assets', 'tasks_pm_rules', 'tasks_items', 'tasks_service_logs', 'tasks_weather_state'];
  const block = (name: string) => {
    const start = src.indexOf(`"${name}",`);
    expect(start, name).toBeGreaterThan(-1);
    const end = src.indexOf('app.save(', start);
    return src.slice(start, end === -1 ? undefined : end);
  };

  it('creates the five home_ collections with the synced conventions and deletes them on down', () => {
    const down = src.slice(src.indexOf('(app) => {\n    for'));
    for (const n of names) {
      expect(src, n).toContain(`"${n}"`);
      expect(down, n).toContain(`"${n}"`);
    }
    for (const marker of ['version', 'deleted', 'owner', 'origin_device', 'updated']) expect(src).toContain(`name: "${marker}"`);
  });

  it('is owner-only to read and null for create/update/delete (T-109)', () => {
    expect(src).toMatch(/createRule: null,\s*updateRule: null,\s*deleteRule: null/);
    expect(src).toContain('listRule: OWNER');
    expect(src).toContain('viewRule: OWNER');
    expect(src).not.toMatch(/(?:list|view|create|update|delete)Rule: ""/);
  });

  it('carries the issue, asset and recurrence enums', () => {
    expect(src).toContain('const CATEGORY = ["hvac", "plumbing", "appliances", "electrical", "exterior", "lawn", "vehicles", "safety"]');
    expect(src).toContain('const CRIT = ["protect", "keep_running", "nice"]');
    expect(src).toContain('const WHO = ["nick", "partner", "either", "kid1", "kid2", "outsource"]');
    expect(block('tasks_assets')).toContain('"running", "issue_open", "out_of_service"');
    expect(block('tasks_items')).toContain('"task", "chore", "pm", "issue", "outsource_call"');
    expect(block('tasks_items')).toContain('"none", "after_completion", "fixed"');
    expect(block('tasks_items')).toContain('"usable", "check_before_next_use", "out_of_service"');
  });

  it('keeps tasks_service_logs free of root-cause, receipt and cost fields (HD-Q6)', () => {
    const b = block('tasks_service_logs');
    for (const f of ['asset', 'task', 'occurred_on', 'summary', 'actor', 'contractor_name', 'issue_pattern']) expect(b, f).toContain(`"${f}"`);
    expect(b).not.toMatch(/root|cause|cost|receipt|price|amount/i);
  });
});

// SA-2026-018 (P3-2 S1, HD-7 / HD-9, T-112): additive daily + alerts on core_forecast and widened status enums.
describe('1767000000_home_director_p32.js', () => {
  const src = readFileSync(join(dir, '1767000000_home_director_p32.js'), 'utf8');
  const split = src.indexOf('  (app) => {', src.indexOf('app.save(state);'));
  const up = src.slice(0, split);
  const down = src.slice(split);
  it('adds optional daily and alerts JSON fields to core_forecast', () => {
    expect(up).toContain('findCollectionByNameOrId("core_forecast")');
    expect(up).toContain('new JSONField({ name: "daily", maxSize: 16384 })');
    expect(up).toContain('new JSONField({ name: "alerts", maxSize: 16384 })');
    expect(up).not.toContain('required: true');
  });
  it('widens tasks_items.status with pending_check and tasks_weather_state.status with enabled', () => {
    expect(up).toContain('["open", "scheduled", "pending_check", "done", "skipped"]');
    expect(up).toContain('["suppressed", "dismissed", "enabled"]');
  });
  it('is additive: creates and deletes nothing', () => {
    expect(src).not.toContain('new Collection');
    expect(src).not.toContain('app.delete');
  });
  it('reverses every change on down', () => {
    expect(down).toContain('removeByName("daily")');
    expect(down).toContain('removeByName("alerts")');
    expect(down).toContain('["open", "scheduled", "done", "skipped"]');
    expect(down).toContain('["suppressed", "dismissed"]');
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

// SA-2026-016, ADR-024: Recipe Book data, the durable bus and the read-only core_recipes (RB-6, RB-8, T-100..T-102).
describe('1766700000_recipes_and_bus.js', () => {
  const src = readFileSync(join(dir, '1766700000_recipes_and_bus.js'), 'utf8');
  const block = (name: string) => {
    const start = src.indexOf(`"${name}",`);
    expect(start, name).toBeGreaterThan(-1);
    return src.slice(start, src.indexOf('app.save(', start) > start ? src.indexOf('app.save(', start) : undefined);
  };
  const fieldNames = (b: string) => [...b.matchAll(/\{\s*name:\s*"([^"]+)",\s*type:/g)].map((m) => m[1]);

  it('creates every collection of ADR-024 as an owner-only synced collection with null write rules', () => {
    for (const name of ['core_events', 'core_dietary_profile', 'recipes_recipes', 'recipes_events', 'recipes_event_items', 'recipes_event_guests', 'core_recipes']) {
      expect(src, name).toContain(`"${name}",`);
    }
    expect(src).toContain('const OWNER = "@request.auth.id != \'\' && owner = @request.auth.id"');
    expect(src).toContain('listRule: OWNER');
    expect(src).toContain('viewRule: OWNER');
    expect(src).toMatch(/createRule: null,\s*updateRule: null,\s*deleteRule: null/);
    expect(src).not.toMatch(/createRule: OWNER|updateRule: OWNER|deleteRule: OWNER/);
    for (const marker of ['version', 'deleted', 'owner', 'origin_device', 'updated']) expect(src).toContain(`name: "${marker}"`);
  });

  it('gives core_events the bus fields, a 16 KB payload cap and a transfer-id unique index', () => {
    const b = block('core_events');
    expect(fieldNames(b)).toEqual(expect.arrayContaining(['topic', 'source_app', 'target_app', 'transfer_id', 'payload_json', 'acked_at', 'created_at', 'expires_at']));
    expect(b).toContain('maxSize: 16384');
    expect(b).toContain('CREATE UNIQUE INDEX idx_core_events_owner_transfer ON core_events (owner, source_app, topic, transfer_id)');
  });

  it('carries the shared dietary profile, recipe, event and projected core_recipes fields', () => {
    expect(fieldNames(block('core_dietary_profile'))).toEqual(expect.arrayContaining(['avoid_ids', 'updated_by']));
    expect(fieldNames(block('recipes_recipes'))).toEqual(expect.arrayContaining(['title', 'yield_servings', 'ingredients', 'steps', 'nutrition', 'fodmap', 'allergen_ids', 'flare_safe', 'source_kind', 'source_url', 'favorite']));
    expect(fieldNames(block('recipes_events'))).toEqual(expect.arrayContaining(['title', 'date', 'headcount', 'status']));
    expect(fieldNames(block('recipes_event_items'))).toEqual(expect.arrayContaining(['event_id', 'status', 'recipe_id', 'title', 'servings']));
    expect(fieldNames(block('recipes_event_guests'))).toEqual(expect.arrayContaining(['event_id', 'name', 'avoid_ids']));
    expect(fieldNames(block('core_recipes'))).toEqual(expect.arrayContaining(['recipe_id', 'title', 'yield_servings', 'ingredients', 'nutrition', 'fodmap', 'allergen_ids', 'flare_safe', 'tags', 'favorite', 'source_url']));
    expect(block('core_recipes')).toContain('pattern: "^$|^https://"'); // https links only
  });

  it('is refused by ops as server-derived (T-102)', () => {
    const ops = readFileSync(join(__dirname, '../../pb_hooks/lib/ops.js'), 'utf8');
    expect(ops).toMatch(/SERVER_DERIVED = \[[^\]]*"core_recipes"/);
  });
});

// SA-2026-019 (P3-3 S1, T-113, T-114): EatWell v2. Two server-derived collections plus additive EatWell fields.
describe('1767100000_eatwell_v2.js', () => {
  const src = readFileSync(join(dir, '1767100000_eatwell_v2.js'), 'utf8');
  const split = src.indexOf('(app) => {\n    const drop');
  const up = src.slice(0, split);
  const down = src.slice(split);
  const names = (b: string, re: RegExp) => [...b.matchAll(re)].map((m) => m[1]);

  it('creates core_training_day and core_air_quality as owner-read, null-write, unique (owner, date), and deletes them on down', () => {
    expect(split).toBeGreaterThan(-1);
    for (const n of ['core_training_day', 'core_air_quality']) {
      expect(up, n).toContain(`derived("${n}"`);
      expect(down, n).toContain(`"${n}"`);
    }
    expect(src).toMatch(/createRule: null,\s*updateRule: null,\s*deleteRule: null/);
    expect(src).toContain('listRule: OWNER');
    expect(src).toContain('viewRule: OWNER');
    expect(src).toContain('CREATE UNIQUE INDEX idx_${name}_owner_date ON ${name} (owner, date)');
    for (const marker of ['version', 'deleted', 'owner', 'origin_device', 'updated']) expect(src).toContain(`name: "${marker}"`);
    expect(src).not.toMatch(/(?:list|view|create|update|delete)Rule: ""/);
  });

  it('carries the training-day and air-quality fields, numeric and enum only (T-113, T-114)', () => {
    const td = up.slice(up.indexOf('derived("core_training_day"'), up.indexOf('derived("core_air_quality"'));
    for (const f of ['active_kcal', 'run_minutes', 'run_distance_m', 'strength_minutes', 'session_kind', 'recovery_state', 'protein_g_per_kg', 'sleep_q', 'sleep_min', 'fatigue', 'tomorrow_long_run_min']) expect(td, f).toContain(`"${f}"`);
    expect(td).toContain('values: ["rest", "cardio", "strength", "mixed"]');
    expect(td).toContain('values: ["normal", "elevated_protein", "maintenance", "repair"]');
    expect(td).not.toMatch(/note|region|image|json/i);
    const aq = up.slice(up.indexOf('derived("core_air_quality"'), up.indexOf('const extend'));
    for (const f of ['us_aqi', 'pm2_5', 'pollen_tree', 'pollen_grass', 'pollen_weed', 'mold', 'pressure_hpa', 'pressure_delta_24h', 'fetched_at']) expect(aq, f).toContain(`"${f}"`);
    expect(aq).toContain('num("pressure_hpa", 800, 1150)');
    expect(aq).toContain('num("pressure_delta_24h", -200, 200)');
    expect(aq).not.toMatch(/json|description/i);
  });

  it('adds the EatWell v2 fields and removes every one of them on down', () => {
    const added: Record<string, string[]> = {
      eatwell_symptoms: ['context', 'env'],
      eatwell_entries: ['added_sugar_g', 'potassium_mg', 'sat_fat_g', 'caffeine_mg', 'intra_run', 'fluid_ml', 'drink_kind', 'polyol_flag'],
      eatwell_foods: ['added_sugar_g', 'potassium_mg', 'sat_fat_g', 'caffeine_mg', 'polyol_flag'],
      eatwell_water: ['drink_kind', 'sodium_mg', 'potassium_mg', 'sugar_g', 'kcal', 'polyol_flag'],
      eatwell_settings: ['spotlight', 'sugar_cap_g', 'sodium_cap_mg', 'fiber_goal_g', 'potassium_goal_mg', 'sat_fat_cap_g', 'caffeine_cap_mg', 'caffeine_cutoff', 'sweat_profile'],
    };
    for (const [c, fields] of Object.entries(added)) {
      const from = up.slice(up.indexOf(`extend("${c}"`));
      expect(names(from.slice(0, from.indexOf(']);')), /name: "([^"]+)"/g), c).toEqual(fields);
      const dropLine = down.split('\n').find((l) => l.includes(`drop("${c}"`)) ?? '';
      expect(names(dropLine, /"([a-z_0-9]+)"/g).slice(1), c).toEqual(fields);
    }
    expect(up).toContain('values: ["low", "average", "salty"]');
  });
});
