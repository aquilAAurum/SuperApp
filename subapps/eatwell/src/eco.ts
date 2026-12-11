// Read-only ecosystem data for EatWell v2 (SA-2026-019): Stride training days, Open-Meteo air quality, the
// forecast and the agenda. Every collection is an optional scope: a missing scope, an older server or an empty
// table just means an empty list and calmer cards, never an error. Pure helpers are unit-tested in eco.test.ts.
import type { SuperApp } from '@superapp/sdk';
import type { AirQualityDay, TrainingDay } from './model.ts';

export const ECO_COLLECTIONS = { trainingDays: 'core_training_day', airQuality: 'core_air_quality', forecast: 'core_forecast', agenda: 'core_agenda' } as const;
export type EcoKey = keyof typeof ECO_COLLECTIONS;

/** core_forecast day: numeric °F fields only. */
export interface ForecastDay {
  date: string;
  hi?: number | null;
  lo?: number | null;
  temp_f?: number | null;
  humidity?: number | null;
  /** P3-2 7-day shape: a single core_forecast row carries `daily: [{ date, hi, lo }]`. */
  daily?: { date: string; hi?: number | null; lo?: number | null }[];
}

/** core_agenda row (only the fields EatWell reads). */
export interface AgendaItem {
  id?: string;
  title?: string;
  start?: string;
  end?: string;
  all_day?: boolean;
  status?: string;
  deleted?: boolean;
}

export interface Ecosystem {
  trainingDays: TrainingDay[];
  airQuality: AirQualityDay[];
  forecast: ForecastDay[];
  agenda: AgendaItem[];
}
export const emptyEco = (): Ecosystem => ({ trainingDays: [], airQuality: [], forecast: [], agenda: [] });

/**
 * Loads the four core_* collections read-only (best effort: `catch => []`) and keeps them current through
 * dirty-collection-only subscriptions. Never writes (T-66).
 */
export async function watchEcosystem(sa: SuperApp, onChange: (eco: Ecosystem) => void): Promise<() => void> {
  const eco = emptyEco();
  const keys = Object.keys(ECO_COLLECTIONS) as EcoKey[];
  const offs: (() => void)[] = [];
  const store = eco as unknown as Record<string, unknown[]>;
  const load = async (k: EcoKey): Promise<unknown[]> => {
    try {
      const res = await sa.data.list<Record<string, unknown>>(ECO_COLLECTIONS[k], { perPage: 500 });
      return res.items.filter((r) => r.deleted !== true);
    } catch {
      return [];
    }
  };

  // subscribe() fires a change signal (a DataEvent, not rows): mark the collection dirty and re-list it, debounced.
  const dirty = new Set<EcoKey>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let loading: Promise<void> = Promise.resolve();
  let disposed = false;
  /** Signals that fire while the initial subscriptions are still being set up are covered by the initial list. */
  let started = false;
  const flush = () => {
    timer = null;
    const which = [...dirty];
    dirty.clear();
    loading = loading
      .then(async () => {
        const results = await Promise.all(which.map(load));
        if (disposed) return;
        which.forEach((k, i) => (store[k] = results[i]!));
        onChange({ ...eco });
      })
      .catch(() => undefined);
  };

  // Subscribe BEFORE the initial list so a server pull that lands in between is never missed.
  await Promise.all(
    keys.map(async (k) => {
      try {
        offs.push(
          await sa.data.subscribe(
            ECO_COLLECTIONS[k],
            () => {
              if (!started) return;
              dirty.add(k);
              if (timer) clearTimeout(timer);
              timer = setTimeout(flush, 80);
            },
            {},
          ),
        );
      } catch {
        /* scope not granted: stays empty */
      }
    }),
  );
  started = true;
  const initial = await Promise.all(keys.map(load));
  keys.forEach((k, i) => {
    if (!dirty.has(k)) store[k] = initial[i]!;
  });
  onChange({ ...eco });
  return () => {
    disposed = true;
    if (timer) clearTimeout(timer);
    offs.forEach((off) => off());
  };
}

// ------------------------------------------------------------------ lookups

export const trainingOn = (eco: Ecosystem, date: string): TrainingDay | undefined => eco.trainingDays.find((t) => t.date === date);
export const airOn = (eco: Ecosystem, date: string): AirQualityDay | undefined => eco.airQuality.find((a) => a.date === date);
export const forecastOn = (eco: Ecosystem, date: string): ForecastDay | undefined => eco.forecast.find((f) => f.date === date);

/** Warm-day signal (°F) from the forecast; null when unknown. */
export function weatherHighF(eco: Ecosystem, date: string): number | null {
  const f = forecastOn(eco, date);
  const d = eco.forecast.flatMap((r) => r.daily ?? []).find((x) => x.date === date);
  const v = f?.hi ?? f?.temp_f ?? d?.hi;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

const liveAgenda = (eco: Ecosystem, date: string) => eco.agenda.filter((a) => !a.deleted && a.status !== 'done' && a.status !== 'skipped' && (a.start ?? '').slice(0, 10) === date);
const timed = (a: AgendaItem) => a.all_day !== true && /T\d{2}:\d{2}/.test(a.start ?? '');

/** Hours of timed agenda items on `date` (an untimed end counts as 30 minutes); null when there are none. */
export function meetingHoursOn(eco: Ecosystem, date: string): number | null {
  const items = liveAgenda(eco, date).filter(timed);
  if (!items.length) return null;
  let ms = 0;
  for (const a of items) {
    const s = Date.parse(a.start ?? '');
    const e = a.end ? Date.parse(a.end) : s + 30 * 60_000;
    if (Number.isFinite(s) && Number.isFinite(e) && e > s) ms += e - s;
  }
  return ms / 3_600_000;
}

const DINNER = /dinner|restaurant|gathering|party|supper/i;

/** An evening (17:00+) dinner or gathering on `date`, if the agenda has one. */
export function dinnerOutOn(eco: Ecosystem, date: string): AgendaItem | null {
  for (const a of liveAgenda(eco, date)) {
    if (!timed(a) || !DINNER.test(a.title ?? '')) continue;
    const d = new Date(a.start ?? '');
    if (!Number.isNaN(d.getTime()) && d.getHours() >= 17) return a;
  }
  return null;
}
