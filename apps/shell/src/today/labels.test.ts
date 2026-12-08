import { describe, expect, it } from 'vitest';
import { DEFAULT_LABELS, LabelsService, PREF_LABELS, catLabel, cleanName, customNames, duplicateMessage, labelNames, validLabels } from './labels.ts';

describe('catLabel (P23-U7, D03 §C.5)', () => {
  it('uses the default name until the owner sets one; FYI is fixed', () => {
    expect(catLabel('kid1', {})).toBe('Kid 1');
    expect(catLabel('kid1', { kid1: 'Maya' })).toBe('Maya');
    expect(catLabel('fyi', { kid1: 'Maya' })).toBe('FYI');
    expect(catLabel('mystery', {})).toBe('mystery');
  });
});

describe('cleanName', () => {
  it('trims, collapses inner whitespace and caps at 20 characters', () => {
    expect(cleanName('kid1', '  Maya   Rose ', {})).toEqual({ ok: true, value: 'Maya Rose' });
    expect(cleanName('kid1', 'x'.repeat(30), {})).toEqual({ ok: true, value: 'x'.repeat(20) });
  });

  it('empty (or the default itself) reverts to the default', () => {
    expect(cleanName('kid1', '   ', { kid1: 'Maya' })).toEqual({ ok: true, value: '' });
    expect(cleanName('kid1', 'kid 1', {})).toEqual({ ok: true, value: 'kid 1' }); // different case is still a custom spelling
    expect(cleanName('kid1', 'Kid 1', { kid1: 'Maya' })).toEqual({ ok: true, value: '' });
  });

  it('rejects control characters', () => {
    expect(cleanName('kid1', 'Ma\u0000ya', {})).toEqual({ ok: false, reason: 'control' });
    expect(cleanName('kid1', 'Ma\u007fya', {})).toEqual({ ok: false, reason: 'control' });
  });

  it('rejects a case-insensitive duplicate of another category, by its effective name', () => {
    expect(cleanName('kid2', 'maya', { kid1: 'Maya' })).toEqual({ ok: false, reason: 'duplicate', usedBy: 'kid1' });
    expect(cleanName('kid2', 'PARTNER', {})).toEqual({ ok: false, reason: 'duplicate', usedBy: 'partner' });
    expect(cleanName('kid2', 'fyi', {})).toEqual({ ok: false, reason: 'duplicate', usedBy: 'fyi' });
    expect(duplicateMessage('kid1')).toBe('Already used by Kid 1.');
    expect(duplicateMessage('fyi')).toBe('Already used by FYI.');
    // Going back to a default someone else now uses is a clash too.
    expect(cleanName('kid1', '', { kid2: 'Kid 1' })).toEqual({ ok: false, reason: 'duplicate', usedBy: 'kid2' });
  });
});

describe('validLabels and customNames', () => {
  it('keeps only valid names for the five editable keys', () => {
    expect(validLabels({ kid1: 'Maya', fyi: 'Nope', bogus: 'x', partner: 7, kid2: 'maya', you: ' Me  ' })).toEqual({ kid1: 'Maya', you: 'Me' });
    expect(validLabels(null)).toEqual({});
    expect(customNames({ kid2: 'Theo', kid1: 'Maya', family: 'Clan' })).toEqual(['Maya', 'Theo', 'Clan']);
  });
});

describe('LabelsService', () => {
  const setup = (stored?: string) => {
    const prefs = new Map<string, string>(stored ? [[PREF_LABELS, stored]] : []);
    labelNames.set({});
    return { prefs, svc: new LabelsService({ getPref: async (k) => prefs.get(k) ?? null, setPref: async (k, v) => void prefs.set(k, v) }) };
  };

  it('loads, saves and resets names; internal keys are what is stored', async () => {
    const t = setup(JSON.stringify({ partner: 'Sam' }));
    await t.svc.init();
    expect(catLabel('partner')).toBe('Sam');
    expect(await t.svc.setName('kid1', ' Maya ')).toEqual({ ok: true, value: 'Maya' });
    expect(JSON.parse(t.prefs.get(PREF_LABELS)!)).toEqual({ partner: 'Sam', kid1: 'Maya' });
    expect(catLabel('kid1')).toBe('Maya');
    await t.svc.reset();
    expect(JSON.parse(t.prefs.get(PREF_LABELS)!)).toEqual({});
    expect(catLabel('kid1')).toBe(DEFAULT_LABELS.kid1);
  });

  it('keeps the previous value when a name is rejected, and clears one when emptied', async () => {
    const t = setup();
    await t.svc.init();
    await t.svc.setName('kid1', 'Maya');
    expect(await t.svc.setName('kid2', 'MAYA')).toMatchObject({ ok: false, reason: 'duplicate' });
    expect(catLabel('kid2')).toBe('Kid 2');
    expect(await t.svc.setName('kid1', '')).toEqual({ ok: true, value: '' });
    expect(JSON.parse(t.prefs.get(PREF_LABELS)!)).toEqual({});
  });

  it('survives a corrupt stored value', async () => {
    const t = setup('{not json');
    await t.svc.init();
    expect(catLabel('kid1')).toBe('Kid 1');
  });
});
