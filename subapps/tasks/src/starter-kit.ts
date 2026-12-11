// Opt-in New England / Milford starter PM kit (HD-5) and the privacy-safe consumable search link (T-111).
import { sanitizeText, type Assignee, type AssetCategory, type Criticality, type RecurrenceMode } from './model.ts';

export interface StarterRule {
  key: string;
  title: string;
  category: AssetCategory;
  criticality: Criticality;
  recurrence_mode: Exclude<RecurrenceMode, 'none'>;
  interval_days: number;
  /** Calendar months (1-12) a fixed/seasonal rule belongs to; empty for floating rules. */
  season_months: number[];
  default_assignee: Assignee;
  needs_dry: boolean;
  estimated_min: number;
  notes: string;
}

export const TIER_LABELS: Record<Criticality, string> = {
  protect: 'Protect the House',
  keep_running: 'Keep It Running',
  nice: 'Nice to Have',
};

const r = (
  key: string,
  title: string,
  category: AssetCategory,
  criticality: Criticality,
  interval_days: number,
  estimated_min: number,
  o: Partial<Pick<StarterRule, 'recurrence_mode' | 'season_months' | 'default_assignee' | 'needs_dry' | 'notes'>> = {},
): StarterRule => ({
  key,
  title,
  category,
  criticality,
  recurrence_mode: o.recurrence_mode ?? 'after_completion',
  interval_days,
  season_months: o.season_months ?? [],
  default_assignee: o.default_assignee ?? 'either',
  needs_dry: o.needs_dry ?? false,
  estimated_min,
  notes: o.notes ?? '',
});

export const STARTER_RULES: readonly StarterRule[] = [
  // Protect the House
  r('smoke-co-test', 'Test smoke & CO alarms', 'safety', 'protect', 180, 15, { notes: 'Replace batteries when daylight saving time changes.' }),
  r('smoke-co-dst', 'Smoke & CO batteries (clock change)', 'safety', 'protect', 182, 20, { recurrence_mode: 'fixed', season_months: [3, 11] }),
  r('sump-pump', 'Test sump pump', 'plumbing', 'protect', 180, 15, { notes: 'Pour a bucket of water into the pit and confirm it runs and drains.' }),
  r('winterize-spigots', 'Winterize exterior spigots & irrigation', 'plumbing', 'protect', 365, 30, { recurrence_mode: 'fixed', season_months: [10, 11], needs_dry: true }),
  r('dryer-vent', 'Clean dryer vent', 'appliances', 'protect', 182, 45, { notes: 'Lint in the duct is a fire risk.' }),
  r('chimney-sweep', 'Chimney sweep & inspection', 'exterior', 'protect', 365, 60, { recurrence_mode: 'fixed', season_months: [9, 10], default_assignee: 'outsource' }),
  r('gutters', 'Clean gutters', 'exterior', 'protect', 182, 90, { recurrence_mode: 'fixed', season_months: [5, 11], needs_dry: true }),
  r('electrical-panel', 'Check GFCI/AFCI buttons & panel labels', 'electrical', 'protect', 365, 20),
  // Keep It Running
  r('hvac-filter', 'Replace HVAC filter', 'hvac', 'keep_running', 90, 10),
  r('hvac-tuneup-heat', 'Furnace / heat tune-up', 'hvac', 'keep_running', 365, 60, { recurrence_mode: 'fixed', season_months: [9, 10], default_assignee: 'outsource' }),
  r('hvac-tuneup-cool', 'A/C tune-up', 'hvac', 'keep_running', 365, 60, { recurrence_mode: 'fixed', season_months: [4, 5], default_assignee: 'outsource' }),
  r('water-heater-flush', 'Flush water heater', 'plumbing', 'keep_running', 365, 45),
  r('fridge-filter', 'Fridge water filter & coil clean', 'appliances', 'keep_running', 182, 20),
  r('generator-test', 'Run & service generator', 'electrical', 'keep_running', 182, 30),
  r('snowblower', 'Service snowblower before first snow', 'exterior', 'keep_running', 365, 45, { recurrence_mode: 'fixed', season_months: [10, 11] }),
  r('car-seasonal', 'Seasonal tires & fluids check', 'vehicles', 'keep_running', 182, 60, { recurrence_mode: 'fixed', season_months: [4, 11] }),
  // Nice to Have
  r('lawn-mow', 'Mow lawn', 'lawn', 'nice', 7, 45, { needs_dry: true, default_assignee: 'kid1' }),
  r('lawn-aeration', 'Aerate & overseed lawn', 'lawn', 'nice', 365, 120, { recurrence_mode: 'fixed', season_months: [9], needs_dry: true }),
  r('dishwasher-clean', 'Run dishwasher cleaner & clean filter', 'appliances', 'nice', 90, 15),
  r('pressure-wash', 'Pressure-wash deck & siding', 'exterior', 'nice', 365, 120, { recurrence_mode: 'fixed', season_months: [5, 6], needs_dry: true }),
];

export function rulesByTier(): Record<Criticality, StarterRule[]> {
  const out: Record<Criticality, StarterRule[]> = { protect: [], keep_running: [], nice: [] };
  for (const rule of STARTER_RULES) out[rule.criticality].push(rule);
  return out;
}

/** A `tasks_pm_rules` row (without asset/owner markers) for a chosen starter rule. */
export function pmRuleRow(rule: StarterRule, asset = ''): Record<string, unknown> {
  return {
    asset,
    title: rule.title,
    category: rule.category,
    criticality: rule.criticality,
    recurrence_mode: rule.recurrence_mode,
    interval_days: rule.interval_days,
    season_months: [...rule.season_months],
    default_assignee: rule.default_assignee,
    needs_dry: rule.needs_dry,
    estimated_min: rule.estimated_min,
    enabled: true,
    notes: rule.notes,
  };
}

const SEARCH_BASE = 'https://www.amazon.com/s?k=';

/**
 * Retail search link for a generic consumable ("20x25x1 MERV-11 filter"). Only the part string is encoded into a
 * fixed https template: no serial number, address or owner data ever enters the URL (T-111).
 */
export function consumableSearchUrl(part: string): string | null {
  const clean = sanitizeText(part, { max: 80 }).replace(/\s+/g, ' ');
  if (!clean) return null;
  return `${SEARCH_BASE}${encodeURIComponent(clean)}`;
}
