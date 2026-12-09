// Endurance running engine (SA-2026-012 §3.2, ST-10): 2-tap Quick-Log templates and run-form cues,
// cadence guidance, VDOT / marathon-pace equivalent against the Boston Marathon 2028 target, cardiac
// drift (Pa:Hr decoupling), the weekly 80/20 HR-zone split and shoe wear alerts. Pure and deterministic:
// no DOM, no clock, no SDK. Distances are metres, durations seconds, paces seconds per mile.
// All outputs are estimates and are labelled so by the UI (D18 §2); none is medical advice.

export const METERS_PER_MILE = 1609.344;
export const MARATHON_M = 42195;
export const BOSTON_EVENT = 'Boston Marathon 2028';

// ---------------------------------------------------------------- quick-log templates and form cues

export type RunType = 'easy' | 'long' | 'tempo' | 'intervals' | 'peloton-pz' | 'peloton-recovery' | 'core-mobility';

export interface QuickLogTemplate {
  id: RunType;
  label: string;
  sport: string;
  category: 'cardio' | 'strength' | 'mobility';
  /** Planned HR zone (1-5) the session should mostly sit in; null for non-aerobic work. */
  zone: number | null;
  indoor: boolean;
  /** One calm line of form guidance, offline text. */
  cue: string;
}

export const QUICK_LOG_TEMPLATES: readonly QuickLogTemplate[] = [
  { id: 'easy', label: 'Easy Run', sport: 'run', category: 'cardio', zone: 2, indoor: false, cue: 'Conversational pace, tall posture, quick light steps.' },
  { id: 'long', label: 'Long Run', sport: 'run', category: 'cardio', zone: 2, indoor: false, cue: 'Practice fueling every 35-40 min, relax shoulders late.' },
  { id: 'tempo', label: 'Tempo / Threshold', sport: 'run', category: 'cardio', zone: 4, indoor: false, cue: 'Comfortably hard, steady rhythm, relaxed hands and jaw.' },
  { id: 'intervals', label: 'Intervals', sport: 'run', category: 'cardio', zone: 5, indoor: false, cue: 'Run tall and spring off the ground; jog the recoveries easy.' },
  { id: 'peloton-pz', label: 'Peloton PZ Ride', sport: 'bike', category: 'cardio', zone: 2, indoor: true, cue: 'Smooth circles, loose shoulders, stay in your power zone.' },
  { id: 'peloton-recovery', label: 'Peloton Recovery Ride', sport: 'bike', category: 'cardio', zone: 1, indoor: true, cue: 'Spin light and easy; this ride should leave you fresher.' },
  { id: 'core-mobility', label: 'Core & Mobility', sport: 'mobility', category: 'mobility', zone: null, indoor: true, cue: 'Slow, controlled breathing; move through ranges you own.' },
];

export function runFormCue(type: RunType): string {
  return QUICK_LOG_TEMPLATES.find((t) => t.id === type)?.cue ?? QUICK_LOG_TEMPLATES[0]!.cue;
}

export interface PastActivity {
  sport: string;
  start: string;
  duration_s?: number | null;
  distance_m?: number | null;
  shoe_id?: string | null;
  /** Quick-Log template this was logged from, when known. */
  template?: RunType;
}

export interface QuickLogDraft {
  template: RunType;
  sport: string;
  category: QuickLogTemplate['category'];
  zone: number | null;
  indoor: boolean;
  cue: string;
  distance_m: number | null;
  duration_s: number | null;
  shoe_id: string | null;
}

/** Tap 1: pick a template. Pre-fills last-used distance, duration and shoe for that template (tap 2 is Save). */
export function quickLogDraft(id: RunType, history: readonly PastActivity[] = []): QuickLogDraft {
  const t = QUICK_LOG_TEMPLATES.find((x) => x.id === id) ?? QUICK_LOG_TEMPLATES[0]!;
  const last = [...history].filter((a) => a.template === t.id).sort((a, b) => (a.start < b.start ? 1 : -1))[0];
  return {
    template: t.id,
    sport: t.sport,
    category: t.category,
    zone: t.zone,
    indoor: t.indoor,
    cue: t.cue,
    distance_m: last?.distance_m ?? null,
    duration_s: last?.duration_s ?? null,
    shoe_id: t.sport === 'run' ? (last?.shoe_id ?? null) : null,
  };
}

// ---------------------------------------------------------------- cadence

export const CADENCE_BAND = { min: 170, max: 185 } as const;

export interface CadenceAssessment {
  status: 'unknown' | 'below' | 'in-range' | 'above';
  /** Calm, neutral text; never framed as a fault. */
  note: string;
}

export function assessCadence(spm: number | null | undefined): CadenceAssessment {
  if (typeof spm !== 'number' || !isFinite(spm) || spm < 100 || spm > 260) return { status: 'unknown', note: 'No cadence recorded.' };
  const v = Math.round(spm);
  if (v < CADENCE_BAND.min) return { status: 'below', note: `${v} spm is under the usual 170-185 spm range. Slightly quicker, lighter steps may help.` };
  if (v > CADENCE_BAND.max) return { status: 'above', note: `${v} spm is above the usual 170-185 spm range, which is common at faster paces.` };
  return { status: 'in-range', note: `${v} spm is within the usual 170-185 spm range.` };
}

export interface CadenceDrop {
  detected: boolean;
  drop_spm: number;
  note: string;
}

/**
 * Late-run drop: mean of the last `tail` splits against the mean of the earlier ones. A drop of 4 spm or
 * more is noted ("Cadence eased about 6 spm in the last 3 mi"). Needs more splits than the tail.
 */
export function detectCadenceDrop(splitsSpm: readonly number[], tail = 3, threshold = 4): CadenceDrop {
  const s = splitsSpm.filter((x) => isFinite(x) && x > 0);
  if (s.length <= tail || tail < 1) return { detected: false, drop_spm: 0, note: '' };
  const mean = (a: readonly number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const drop = Math.round(mean(s.slice(0, s.length - tail)) - mean(s.slice(-tail)));
  if (drop >= threshold) return { detected: true, drop_spm: drop, note: `Cadence eased about ${drop} spm in the last ${tail} mi.` };
  return { detected: false, drop_spm: Math.max(0, drop), note: '' };
}

// ---------------------------------------------------------------- VDOT and marathon pace

/** Daniels/Gilbert oxygen-cost model: VDOT from a timed effort of at least a few minutes. */
export function vdotFromRace(distance_m: number, time_s: number): number | null {
  if (!(distance_m >= 1000) || !(time_s >= 180) || !isFinite(distance_m) || !isFinite(time_s)) return null;
  const vdot = vdotRaw(distance_m, time_s);
  return vdot > 15 && vdot < 90 ? Math.round(vdot * 10) / 10 : null;
}

function vdotRaw(distance_m: number, time_s: number): number {
  const t = time_s / 60;
  const v = distance_m / t;
  const pct = 0.8 + 0.1894393 * Math.exp(-0.012778 * t) + 0.2989558 * Math.exp(-0.1932605 * t);
  return (-4.6 + 0.182258 * v + 0.000104 * v * v) / pct;
}

/** Race time (s) a runner of this VDOT is predicted to run over `distance_m` (bisection on the same model). */
export function raceTimeFromVdot(vdot: number, distance_m: number): number | null {
  if (!(vdot > 15 && vdot < 90) || !(distance_m >= 1000)) return null;
  let lo = distance_m / 12; // 12 m/s: faster than any human, VDOT far above the target
  let hi = distance_m / 0.5; // 0.5 m/s walk, VDOT far below
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (vdotRaw(distance_m, mid) > vdot) lo = mid;
    else hi = mid;
  }
  return Math.round((lo + hi) / 2);
}

export const paceSecPerMile = (distance_m: number, time_s: number): number => (time_s / distance_m) * METERS_PER_MILE;

export function formatPace(secPerMile: number): string {
  const s = Math.round(secPerMile);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.round(totalSeconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Heart-rate based VO2 max estimate (Uth et al.): 15.3 x HRmax / HRrest. Rough, labelled estimate. */
export function vo2maxFromHr(hrMax: number, hrRest: number): number | null {
  if (!(hrMax > 120 && hrMax < 230) || !(hrRest > 25 && hrRest < 110)) return null;
  return Math.round(((15.3 * hrMax) / hrRest) * 10) / 10;
}

export interface MarathonOutlook {
  event: string;
  vdot: number;
  predicted_marathon_s: number;
  predicted_pace_s_per_mi: number;
  /** Null when the owner has not set a target time. */
  target_marathon_s: number | null;
  target_pace_s_per_mi: number | null;
  /** Seconds per mile faster the target is than the current equivalent; <= 0 means the target is within reach now. */
  gap_s_per_mi: number | null;
  /** VDOT the target time needs. */
  required_vdot: number | null;
  summary: string;
}

/**
 * Marathon-pace equivalent of a VDOT against the Boston Marathon 2028 target (`stride_goals.target`).
 * Estimate only; shown with the word "Estimate".
 */
export function marathonOutlook(vdot: number | null | undefined, targetMarathonSeconds?: number | null): MarathonOutlook | null {
  if (typeof vdot !== 'number') return null;
  const predicted = raceTimeFromVdot(vdot, MARATHON_M);
  if (predicted === null) return null;
  const pace = paceSecPerMile(MARATHON_M, predicted);
  const target = typeof targetMarathonSeconds === 'number' && targetMarathonSeconds > 7200 ? targetMarathonSeconds : null;
  const targetPace = target === null ? null : paceSecPerMile(MARATHON_M, target);
  const gap = targetPace === null ? null : Math.round(pace - targetPace);
  const base = `VDOT ${vdot} - marathon pace equivalent ${formatDuration(predicted)} (${formatPace(pace)} per mi)`;
  return {
    event: BOSTON_EVENT,
    vdot,
    predicted_marathon_s: predicted,
    predicted_pace_s_per_mi: Math.round(pace),
    target_marathon_s: target,
    target_pace_s_per_mi: targetPace === null ? null : Math.round(targetPace),
    gap_s_per_mi: gap,
    required_vdot: target === null ? null : vdotFromRace(MARATHON_M, target),
    summary: gap === null ? `${base}.` : gap > 0 ? `${base}. Gap to ${BOSTON_EVENT} target pace: ${formatPace(gap)} per mi (estimate).` : `${base}. At or ahead of ${BOSTON_EVENT} target pace (estimate).`,
  };
}

/** Best VDOT across logged efforts (timed runs or races of 1 mile and longer), newest data wins ties. */
export function bestVdot(acts: readonly { distance_m?: number | null; duration_s?: number | null; vdot_est?: number | null }[]): number | null {
  let best: number | null = null;
  for (const a of acts) {
    const v = typeof a.vdot_est === 'number' && a.vdot_est > 15 ? a.vdot_est : a.distance_m && a.duration_s ? vdotFromRace(a.distance_m, a.duration_s) : null;
    if (v !== null && (best === null || v > best)) best = v;
  }
  return best;
}

// ---------------------------------------------------------------- aerobic efficiency (Pa:Hr)

export interface HalfSummary {
  distance_m: number;
  duration_s: number;
  hr_avg: number;
}

export interface Decoupling {
  /** Positive = pace per heartbeat faded in the second half. */
  pct: number;
  reading: 'strong' | 'building';
  note: string;
}

/** Pa:Hr decoupling: (EF first half - EF second half) / EF first half x 100, with EF = speed / HR. */
export function decoupling(first: HalfSummary, second: HalfSummary): Decoupling | null {
  const ef = (h: HalfSummary) => (h.duration_s > 0 && h.hr_avg > 0 ? h.distance_m / h.duration_s / h.hr_avg : NaN);
  const a = ef(first);
  const b = ef(second);
  if (!isFinite(a) || !isFinite(b) || a <= 0 || first.duration_s + second.duration_s < 3600) return null;
  const pct = Math.round(((a - b) / a) * 1000) / 10;
  return pct < 5
    ? { pct, reading: 'strong', note: 'Strong aerobic base: pace per heartbeat held steady.' }
    : { pct, reading: 'building', note: 'Building: pace per heartbeat faded in the second half.' };
}

export interface Sample {
  dt_s: number;
  dist_m: number;
  hr: number;
}

/** Splits samples into two equal-time halves and computes decoupling. Needs a run of 60 min or more. */
export function decouplingFromSamples(samples: readonly Sample[]): Decoupling | null {
  const valid = samples.filter((s) => s.dt_s > 0 && s.dist_m >= 0 && s.hr > 0);
  const total = valid.reduce((t, s) => t + s.dt_s, 0);
  if (total < 3600) return null;
  const halves = [
    { distance_m: 0, duration_s: 0, hrSum: 0 },
    { distance_m: 0, duration_s: 0, hrSum: 0 },
  ];
  let elapsed = 0;
  for (const s of valid) {
    const h = halves[elapsed + s.dt_s / 2 < total / 2 ? 0 : 1]!;
    h.distance_m += s.dist_m;
    h.duration_s += s.dt_s;
    h.hrSum += s.hr * s.dt_s;
    elapsed += s.dt_s;
  }
  const sum = (h: (typeof halves)[number]): HalfSummary => ({ distance_m: h.distance_m, duration_s: h.duration_s, hr_avg: h.duration_s ? h.hrSum / h.duration_s : 0 });
  return decoupling(sum(halves[0]!), sum(halves[1]!));
}

// ---------------------------------------------------------------- HR zones and 80/20

/** Zone 1-5 from % of max HR (50-60, 60-70, 70-80, 80-90, 90+). */
export function zoneOfHr(hr: number, hrMax: number): 1 | 2 | 3 | 4 | 5 {
  const p = hr / hrMax;
  return p < 0.6 ? 1 : p < 0.7 ? 2 : p < 0.8 ? 3 : p < 0.9 ? 4 : 5;
}

export interface ZonedActivity {
  start: string;
  /** Seconds in Z1..Z5. */
  hr_zones?: number[] | null;
}

export interface WeeklySplit {
  total_s: number;
  /** Seconds per zone Z1..Z5. */
  zones_s: [number, number, number, number, number];
  easy_pct: number;
  hard_pct: number;
  headline: string;
  note: string;
}

const addDays = (ymd: string, n: number): string => {
  const [y, m, d] = ymd.split('-').map(Number);
  const t = new Date(Date.UTC(y!, m! - 1, d! + n));
  return t.toISOString().slice(0, 10);
};

/** Easy (Z1-Z2) vs hard (Z3-Z5) share of the 7 days starting `weekStart` (YYYY-MM-DD). Null with no zone data. */
export function weeklySplit(acts: readonly ZonedActivity[], weekStart: string): WeeklySplit | null {
  const end = addDays(weekStart, 7);
  const zones: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  for (const a of acts) {
    const day = a.start.slice(0, 10);
    if (day < weekStart || day >= end || !Array.isArray(a.hr_zones)) continue;
    for (let i = 0; i < 5; i++) {
      const v = a.hr_zones[i];
      if (typeof v === 'number' && isFinite(v) && v > 0) zones[i] = zones[i]! + v;
    }
  }
  const total = zones.reduce((t, z) => t + z, 0);
  if (total <= 0) return null;
  const easy = Math.round(((zones[0]! + zones[1]!) / total) * 100);
  const hard = 100 - easy;
  return {
    total_s: total,
    zones_s: zones,
    easy_pct: easy,
    hard_pct: hard,
    headline: `${easy}% easy / ${hard}% hard`,
    note: hard > 25 ? 'A bit more easy running would protect your base. (Suggestion)' : '',
  };
}

// ---------------------------------------------------------------- shoes

export interface Shoe {
  id: string;
  name: string;
  /** Miles already on the shoe before Stride started counting. */
  miles: number;
  maxMiles?: number;
  retired?: boolean;
}

export const SHOE_ALERT_MILES = 350;
export const SHOE_MAX_MILES = 450;

export interface ShoeWear {
  id: string;
  name: string;
  miles: number;
  maxMiles: number;
  status: 'ok' | 'approaching' | 'replace';
  note: string;
}

/** Base miles plus the distance of every run logged against the shoe. */
export function shoeMiles(shoe: Shoe, acts: readonly { shoe_id?: string | null; distance_m?: number | null }[]): number {
  const logged = acts.reduce((t, a) => (a.shoe_id === shoe.id && typeof a.distance_m === 'number' && a.distance_m > 0 ? t + a.distance_m : t), 0);
  return Math.round(((shoe.miles || 0) + logged / METERS_PER_MILE) * 10) / 10;
}

/** Calm wear note from about 350 mi, replace around 450 mi (or the owner's own limit). Never an error state. */
export function shoeWear(shoe: Shoe, acts: readonly { shoe_id?: string | null; distance_m?: number | null }[]): ShoeWear {
  const miles = shoeMiles(shoe, acts);
  const maxMiles = shoe.maxMiles && shoe.maxMiles > 0 ? shoe.maxMiles : SHOE_MAX_MILES;
  const alertAt = Math.min(SHOE_ALERT_MILES, maxMiles);
  const base = { id: shoe.id, name: shoe.name, miles, maxMiles };
  if (miles >= maxMiles) return { ...base, status: 'replace', note: 'At typical wear limit. Consider replacing this pair.' };
  if (miles >= alertAt) return { ...base, status: 'approaching', note: 'Approaching typical wear. Consider rotating a new pair.' };
  return { ...base, status: 'ok', note: '' };
}

export function shoeAlerts(shoes: readonly Shoe[], acts: readonly { shoe_id?: string | null; distance_m?: number | null }[]): ShoeWear[] {
  return shoes.filter((s) => !s.retired).map((s) => shoeWear(s, acts));
}
