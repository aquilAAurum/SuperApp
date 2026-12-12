import { describe, expect, it } from 'vitest';
import {
  assetHealth,
  classifyTasks,
  completeOutsourceVisit,
  completeTask,
  dayCapacity,
  flagIssuePlan,
  flipTask,
  markOutsourceScheduled,
  needsSafetyDisclaimer,
  nextDueAfterCompletion,
  nextFixedDue,
  openPreUseWarnings,
  startOutsource,
} from './engine.ts';
import { sanitizeText, type HomeAsset, type HomeTask } from './model.ts';
import { consumableSearchUrl, pmRuleRow, rulesByTier, STARTER_RULES } from './starter-kit.ts';

const TODAY = '2026-12-09'; // Wednesday
let n = 0;
const id = () => `id${++n}`;
const task = (o: Partial<HomeTask> = {}): HomeTask => ({ id: id(), kind: 'task', title: 'T', status: 'open', ...o });
const asset: HomeAsset = { id: 'a1', name: 'Furnace', category: 'hvac', preferred_contractor_id: 'c1', preferred_contractor_name: 'Acme HVAC', make: 'Carrier', model_number: 'M1', serial_number: 'S1' };

describe('sanitizeText (T-110)', () => {
  it('strips C0/C1 control and bidi characters', () => {
    const dirty = `a${String.fromCharCode(0)}b${String.fromCharCode(0x85)}c${String.fromCharCode(0x202e)}d${String.fromCharCode(0x2067)}e${String.fromCharCode(0x7f)}`;
    expect(sanitizeText(dirty)).toBe('abcde');
  });
  it('flattens newlines unless multiline, trims and truncates', () => {
    expect(sanitizeText('a\nb')).toBe('a b');
    expect(sanitizeText('a\nb', { multiline: true })).toBe('a\nb');
    expect(sanitizeText('  abcdef ', { max: 3 })).toBe('abc');
    expect(sanitizeText(42)).toBe('');
  });
});

describe('soft-deadline triage (HD-1, HD-2)', () => {
  it('buckets today, carry-over and upcoming; done tasks vanish', () => {
    const t = classifyTasks(
      [
        task({ title: 'now', soft_window: 'today' }),
        task({ title: 'slid', soft_window: 'planned', planned_day: '2026-12-08' }),
        task({ title: 'later', soft_window: 'planned', planned_day: '2026-12-11' }),
        task({ title: 'loose', soft_window: 'this_week' }),
        task({ title: 'finished', soft_window: 'today', status: 'done' }),
      ],
      TODAY,
    );
    expect(t.today.map((x) => x.title)).toEqual(['now']);
    expect(t.carryOver.map((x) => x.title)).toEqual(['slid']);
    expect(t.upcoming.map((x) => x.title)).toEqual(['later', 'loose']);
    expect(t.hardWarnings).toEqual([]);
  });
  it('warns only when hard_due_on is strictly before today', () => {
    const t = classifyTasks([task({ title: 'due today', hard_due_on: TODAY }), task({ title: 'missed', hard_due_on: '2026-12-08', planned_day: '2026-12-08' }), task({ title: 'future', hard_due_on: '2026-12-20' })], TODAY);
    expect(t.hardWarnings.map((x) => x.title)).toEqual(['missed']);
  });
  it('flips with one tap and never alters the hard deadline', () => {
    const base = task({ hard_due_on: '2026-12-31' });
    expect(flipTask(base, 'tomorrow', TODAY)).toMatchObject({ planned_day: '2026-12-10', soft_window: 'planned', hard_due_on: '2026-12-31' });
    expect(flipTask(base, 'this_weekend', TODAY).planned_day).toBe('2026-12-12');
    expect(flipTask(base, 'this_weekend', '2026-12-13').planned_day).toBe('2026-12-13');
    expect(flipTask(base, 'next_week', TODAY).planned_day).toBe('2026-12-14');
    expect(flipTask(base, 'next_week', '2026-12-13').planned_day).toBe('2026-12-14');
    expect(flipTask(base, '2027-01-04', TODAY).planned_day).toBe('2027-01-04');
    expect(() => flipTask(base, '2026-13-40', TODAY)).toThrow(RangeError);
  });
});

describe('recurrence', () => {
  it('floating recurrence anchors to completion', () => {
    expect(nextDueAfterCompletion('2026-12-09', 90)).toBe('2027-03-09');
  });
  it('fixed recurrence skips missed slots without stacking', () => {
    expect(nextFixedDue('2026-12-01', 7, '2026-12-03')).toBe('2026-12-08');
    expect(nextFixedDue('2026-12-01', 7, '2026-12-20')).toBe('2026-12-22');
    expect(nextFixedDue('2026-12-01', 7, '2026-12-08')).toBe('2026-12-15');
  });
  it('completeTask yields exactly one next task', () => {
    const t = task({ kind: 'pm', recurrence_mode: 'after_completion', interval_days: 30, planned_day: '2026-11-01' });
    const r = completeTask(t, TODAY, id);
    expect(r.done).toMatchObject({ status: 'done', completed_on: TODAY });
    // 0.3.0 (HD-11): a 30-day interval is "Monthly" and steps one calendar month (Dec 9 → Jan 9).
    expect(r.next).toMatchObject({ status: 'open', planned_day: '2027-01-09', soft_window: 'planned' });
    expect(r.next?.id).not.toBe(t.id);
    expect(completeTask(task(), TODAY).next).toBeNull();
  });
});

describe('dayCapacity (HD-3)', () => {
  it('computes free minutes in 08:00-21:00 net of merged meetings', () => {
    const cap = dayCapacity(
      TODAY,
      [
        { start: `${TODAY}T09:00:00`, end: `${TODAY}T10:00:00` },
        { start: `${TODAY}T09:30:00`, end: `${TODAY}T11:00:00` },
        { start: `${TODAY}T06:00:00`, end: `${TODAY}T08:30:00` },
        { start: `${TODAY}T00:00:00`, end: `${TODAY}T23:59:00`, allDay: true },
      ],
      [task({ estimated_min: 30 }), task({ estimated_min: 15 }), task()],
    );
    expect(cap.freeMin).toBe(13 * 60 - 120 - 30);
    expect(cap.taskMin).toBe(60);
    expect(cap.label).toBe('10h 30m free today · 3 tasks (~1h)');
  });
});

describe('starter kit (HD-5, T-111)', () => {
  it('covers all 8 categories and 3 tiers with sane intervals', () => {
    expect(new Set(STARTER_RULES.map((r) => r.category)).size).toBe(8);
    const tiers = rulesByTier();
    expect(tiers.protect.length && tiers.keep_running.length && tiers.nice.length).toBeTruthy();
    expect(new Set(STARTER_RULES.map((r) => r.key)).size).toBe(STARTER_RULES.length);
    expect(STARTER_RULES.find((r) => r.key === 'hvac-filter')).toMatchObject({ interval_days: 90, recurrence_mode: 'after_completion' });
    expect(pmRuleRow(STARTER_RULES[0]!, 'a1')).toMatchObject({ asset: 'a1', enabled: true });
  });
  it('encodes only the generic part into a fixed https template', () => {
    expect(consumableSearchUrl('20x25x1 MERV-11 filter')).toBe('https://www.amazon.com/s?k=20x25x1%20MERV-11%20filter');
    expect(consumableSearchUrl('a&b=c#x')).toBe('https://www.amazon.com/s?k=a%26b%3Dc%23x');
    expect(consumableSearchUrl('  ')).toBeNull();
    expect(consumableSearchUrl(`x${String.fromCharCode(0x202e)}y`)).toBe('https://www.amazon.com/s?k=xy');
  });
});

describe('PM → Issue (HD-6)', () => {
  const pm = task({ kind: 'pm', title: 'Replace filter', criticality: 'keep_running', asset: 'a1' });
  it('creates a linked specific issue and marks the asset issue_open', () => {
    const p = flagIssuePlan(pm, asset, [], { note: 'Rattling noise', impact: 'check_before_next_use', today: TODAY, makeId: id });
    expect(p.issue).toMatchObject({ kind: 'issue', parent_task: pm.id, asset: 'a1', issue_pattern: 'specific', soft_window: 'this_week', impact: 'check_before_next_use' });
    expect(p.assetStatus).toBe('issue_open');
    expect(p.offerOutsource).toBe(false);
  });
  it('auto-detects repetitive from a prior issue within 12 months only', () => {
    const recent = task({ kind: 'issue', asset: 'a1', status: 'done', created: '2026-06-01 10:00:00.000Z' });
    const old = task({ kind: 'issue', asset: 'a1', status: 'done', created: '2025-06-01 10:00:00.000Z' });
    expect(flagIssuePlan(null, asset, [recent], { note: 'x', impact: 'usable', today: TODAY }).pattern).toBe('repetitive');
    expect(flagIssuePlan(null, asset, [old], { note: 'x', impact: 'usable', today: TODAY }).repetitiveDetected).toBe(false);
    expect(flagIssuePlan(null, asset, [], { note: 'x', impact: 'usable', pattern: 'repetitive', today: TODAY }).pattern).toBe('repetitive');
  });
  it('out_of_service promotes to protect, sets health and offers the preferred contractor', () => {
    const p = flagIssuePlan(pm, asset, [], { note: 'No heat', impact: 'out_of_service', today: TODAY });
    expect(p.issue).toMatchObject({ criticality: 'protect', soft_window: 'today', assignee: 'outsource', contractor_id: 'c1', contractor_name: 'Acme HVAC' });
    expect(p.assetStatus).toBe('out_of_service');
    expect(p.offerOutsource).toBe(true);
  });
  it('sanitizes the note', () => {
    const p = flagIssuePlan(null, asset, [], { note: `bad${String.fromCharCode(0x202e)}note`, impact: 'usable', today: TODAY });
    expect(p.issue.notes).toBe('badnote');
  });
  it('surfaces pre-use warnings only for live check-before-use issues on that asset', () => {
    const live = task({ kind: 'issue', asset: 'a1', impact: 'check_before_next_use', notes: 'Rattling' });
    const tasks = [live, task({ kind: 'issue', asset: 'a1', impact: 'usable' }), task({ kind: 'issue', asset: 'a1', impact: 'check_before_next_use', status: 'done' }), task({ kind: 'issue', asset: 'zz', impact: 'check_before_next_use' })];
    expect(openPreUseWarnings('a1', tasks)).toEqual([{ issueId: live.id, text: '⚠ Open issue: Rattling' }]);
  });
  it('computes asset health', () => {
    expect(assetHealth('a1', [])).toBe('running');
    expect(assetHealth('a1', [task({ kind: 'issue', asset: 'a1', impact: 'usable' })])).toBe('issue_open');
    expect(assetHealth('a1', [task({ kind: 'issue', asset: 'a1', impact: 'usable' }), task({ kind: 'issue', asset: 'a1', impact: 'out_of_service' })])).toBe('out_of_service');
  });
  it('flags safety disclaimer cases', () => {
    expect(needsSafetyDisclaimer({ criticality: 'protect' })).toBe(true);
    expect(needsSafetyDisclaimer({ status: 'out_of_service' })).toBe(true);
    expect(needsSafetyDisclaimer({ category: 'electrical' })).toBe(true);
    expect(needsSafetyDisclaimer({ title: 'Check gas shutoff' })).toBe(true);
    expect(needsSafetyDisclaimer({ criticality: 'nice', category: 'lawn', title: 'Mow lawn' })).toBe(false);
  });
});

describe('2-step outsource (HD-8)', () => {
  const pm = task({ kind: 'pm', title: 'Furnace tune-up', asset: 'a1', criticality: 'keep_running', recurrence_mode: 'after_completion', interval_days: 365 });
  it('step 1 creates a call task linked to the contractor', () => {
    const { parent, call } = startOutsource(pm, { id: 'c1', name: 'Acme HVAC' }, id);
    expect(call).toMatchObject({ kind: 'outsource_call', title: 'Call Acme HVAC — Schedule Furnace tune-up', parent_task: pm.id, contractor_id: 'c1', asset: 'a1', status: 'open' });
    expect(parent).toMatchObject({ assignee: 'outsource', contractor_name: 'Acme HVAC' });
    expect(() => startOutsource(pm, { name: '  ' })).toThrow(RangeError);
  });
  it('mark scheduled yields an agenda event and a scheduled task, closing step 1', () => {
    const { parent, call } = startOutsource(pm, { id: 'c1', name: 'Acme HVAC' }, id);
    const s = markOutsourceScheduled(parent, '2026-12-15T14:00:00.000Z', { call, today: TODAY, durationMin: 90 });
    expect(s.task).toMatchObject({ status: 'scheduled', scheduled_start: '2026-12-15T14:00:00.000Z' });
    expect(s.event).toMatchObject({ start: '2026-12-15T14:00:00.000Z', end: '2026-12-15T15:30:00.000Z', contractor_id: 'c1', source: 'tasks', task_id: pm.id });
    expect(s.call).toMatchObject({ status: 'done', completed_on: TODAY });
    expect(() => markOutsourceScheduled(parent, 'nope')).toThrow(RangeError);
  });
  it('close-out writes a cost-free service log, closes issues and queues one next PM', () => {
    const { parent } = startOutsource(pm, { id: 'c1', name: 'Acme HVAC' }, id);
    const issue = task({ kind: 'issue', asset: 'a1', issue_pattern: 'repetitive', impact: 'usable' });
    const other = task({ kind: 'issue', asset: 'zz' });
    const r = completeOutsourceVisit(parent, 'Replaced igniter', TODAY, { issues: [issue, other], makeId: id });
    expect(r.task).toMatchObject({ status: 'done', completed_on: TODAY });
    expect(r.log).toEqual({ asset: 'a1', task: pm.id, occurred_on: TODAY, summary: 'Replaced igniter', actor: 'contractor', contractor_name: 'Acme HVAC', issue_pattern: 'repetitive' });
    expect(Object.keys(r.log).join()).not.toMatch(/cost|receipt|cause/);
    expect(r.closedIssues.map((i) => i.id)).toEqual([issue.id]);
    expect(r.closedIssues[0]).toMatchObject({ status: 'done', completed_on: TODAY });
    expect(r.next).toMatchObject({ status: 'open', planned_day: '2027-12-09' });
    expect(r.next?.scheduled_start).toBeUndefined();
    expect(r.assetStatus).toBe('running');
  });
});
