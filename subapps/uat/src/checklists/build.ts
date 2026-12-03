import type { Item, Measure, Severity, ShotSpec } from '../model.ts';

/** Compact item builder for the checklist modules: section is set once per block. */
export function section(name: string) {
  return (
    id: string,
    title: string,
    severity: Severity,
    x: { standard?: string; pre: string[]; steps: string[]; expected: string; measures?: Measure[]; shots: ShotSpec[] },
  ): Item => ({ id, section: name, title, severity, standard: x.standard, pre: x.pre, steps: x.steps, expected: x.expected, measures: x.measures ?? [], shots: x.shots });
}

export const ms = (key: string, label: string, runs = 3): Measure => ({ key, label, unit: 'ms', runs });
export const sec = (key: string, label: string, runs = 3): Measure => ({ key, label, unit: 's', runs });
export const shot = (shows: string, suffix = ''): ShotSpec => ({ suffix, shows });
export const video = (shows: string, suffix = 'rec'): ShotSpec => ({ suffix, shows, video: true });
