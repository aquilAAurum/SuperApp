/**
 * Astronomical & environmental events for Today (SA-2026-017 CA-19, D03 §D.3). A pure, offline,
 * deterministic ephemeris for 2026–2030: meteor-shower peaks, eclipses and solstices/equinoxes.
 * No network, no clock, no storage. Outside the table nothing renders. Dates are the calendar day
 * (US Eastern, the owner's home zone); a few entries carry a peak clock time in minutes after midnight.
 */

export type AstroKind = 'meteor' | 'eclipse' | 'season';

export interface AstroEvent {
  /** Local calendar day, `YYYY-MM-DD`. */
  day: string;
  name: string;
  kind: AstroKind;
  /** Peak time in minutes after local midnight, or null for an all-day entry. */
  min: number | null;
  /** Short owner-facing visibility note (eclipses), never rendered as a link. */
  note?: string;
}

export const EPHEMERIS_FROM = 2026;
export const EPHEMERIS_TO = 2030;

const SHOWERS = [
  { name: 'Quadrantid Meteor Shower Peak', md: ['01-03', '01-04', '01-04', '01-03', '01-04'] },
  { name: 'Lyrid Meteor Shower Peak', md: ['04-22', '04-22', '04-22', '04-22', '04-22'] },
  { name: 'Eta Aquariid Meteor Shower Peak', md: ['05-06', '05-06', '05-06', '05-06', '05-06'] },
  { name: 'Perseid Meteor Shower Peak', md: ['08-12', '08-12', '08-12', '08-12', '08-12'] },
  { name: 'Orionid Meteor Shower Peak', md: ['10-21', '10-21', '10-21', '10-21', '10-21'] },
  { name: 'Leonid Meteor Shower Peak', md: ['11-17', '11-17', '11-17', '11-17', '11-17'] },
  { name: 'Geminid Meteor Shower Peak', md: ['12-14', '12-14', '12-14', '12-14', '12-14'] },
] as const;

/** Solstices and equinoxes (US Eastern calendar day). */
const SEASONS: readonly (readonly [string, string])[] = [
  ['2026-03-20', 'March Equinox'],
  ['2026-06-21', 'June Solstice'],
  ['2026-09-22', 'September Equinox'],
  ['2026-12-21', 'December Solstice'],
  ['2027-03-20', 'March Equinox'],
  ['2027-06-21', 'June Solstice'],
  ['2027-09-23', 'September Equinox'],
  ['2027-12-21', 'December Solstice'],
  ['2028-03-20', 'March Equinox'],
  ['2028-06-20', 'June Solstice'],
  ['2028-09-22', 'September Equinox'],
  ['2028-12-21', 'December Solstice'],
  ['2029-03-20', 'March Equinox'],
  ['2029-06-21', 'June Solstice'],
  ['2029-09-22', 'September Equinox'],
  ['2029-12-21', 'December Solstice'],
  ['2030-03-20', 'March Equinox'],
  ['2030-06-21', 'June Solstice'],
  ['2030-09-22', 'September Equinox'],
  ['2030-12-21', 'December Solstice'],
];

/** Eclipses: [day, name, local peak minute | null, visibility note from the Northeast US]. */
const ECLIPSES: readonly (readonly [string, string, number | null, string])[] = [
  ['2026-02-17', 'Annular Solar Eclipse', null, 'Not visible from New England'],
  ['2026-03-03', 'Total Lunar Eclipse', 6 * 60 + 33, 'Visible near moonset before dawn'],
  ['2026-08-12', 'Total Solar Eclipse', null, 'Partial from New England, near sunset'],
  ['2026-08-28', 'Partial Lunar Eclipse', 0 * 60 + 13, 'Visible after midnight'],
  ['2027-02-06', 'Annular Solar Eclipse', null, 'Not visible from New England'],
  ['2027-02-20', 'Penumbral Lunar Eclipse', 18 * 60 + 13, 'Subtle; visible after moonrise'],
  ['2027-07-18', 'Penumbral Lunar Eclipse', null, 'Not visible from New England'],
  ['2027-08-02', 'Total Solar Eclipse', null, 'Not visible from New England'],
  ['2027-08-17', 'Penumbral Lunar Eclipse', null, 'Not visible from New England'],
  ['2028-01-11', 'Partial Lunar Eclipse', 23 * 60 + 13, 'Visible late evening'],
  ['2028-01-26', 'Annular Solar Eclipse', null, 'Not visible from New England'],
  ['2028-07-06', 'Partial Lunar Eclipse', null, 'Not visible from New England'],
  ['2028-07-22', 'Total Solar Eclipse', null, 'Not visible from New England'],
  ['2028-12-31', 'Total Lunar Eclipse', 11 * 60 + 52, 'Not visible from New England'],
  ['2029-01-14', 'Partial Solar Eclipse', null, 'Not visible from New England'],
  ['2029-06-12', 'Partial Solar Eclipse', null, 'Not visible from New England'],
  ['2029-06-25', 'Total Lunar Eclipse', 23 * 60 + 22, 'Visible late evening'],
  ['2029-07-11', 'Partial Solar Eclipse', null, 'Not visible from New England'],
  ['2029-12-05', 'Partial Solar Eclipse', null, 'Not visible from New England'],
  ['2029-12-20', 'Total Lunar Eclipse', 17 * 60 + 42, 'Visible in the evening'],
  ['2030-06-01', 'Annular Solar Eclipse', null, 'Not visible from New England'],
  ['2030-06-15', 'Partial Lunar Eclipse', null, 'Not visible from New England'],
  ['2030-11-25', 'Total Solar Eclipse', null, 'Not visible from New England'],
  ['2030-12-09', 'Penumbral Lunar Eclipse', null, 'Not visible from New England'],
];

function build(): Map<string, AstroEvent[]> {
  const by = new Map<string, AstroEvent[]>();
  const add = (e: AstroEvent) => by.set(e.day, [...(by.get(e.day) ?? []), e]);
  for (let y = EPHEMERIS_FROM; y <= EPHEMERIS_TO; y++) {
    for (const s of SHOWERS) add({ day: `${y}-${s.md[y - EPHEMERIS_FROM]}`, name: s.name, kind: 'meteor', min: null });
  }
  for (const [day, name] of SEASONS) add({ day, name, kind: 'season', min: null });
  for (const [day, name, min, note] of ECLIPSES) add({ day, name, kind: 'eclipse', min, note });
  return by;
}

const TABLE = build();

/** The events on one local day (empty outside 2026–2030 and on most days). Timed events sort by time. */
export function astroEventsOn(day: string): AstroEvent[] {
  const list = TABLE.get(day);
  if (!list) return [];
  return [...list].sort((a, b) => (a.min ?? -1) - (b.min ?? -1));
}
