// Weather (SA-2026-011 R1): changes first, then now, hourly 48 h and the 7-day outlook with rain and
// snow amounts; NWS alerts; the 7 pm brief; settings. Everything is read from weather_* records the
// mini PC writes (the app makes no network calls, WX-1). On open it reports the phone's rounded
// position and time zone (PRD §3.3). DOM via createElement/textContent only.
import { applyTheme } from './theme.ts';
import { connect, BridgeError } from '@superapp/sdk';
import {
  age,
  clock,
  COLLECTIONS,
  dayName,
  dayPrecip,
  DEFAULT_SETTINGS,
  hourLabel,
  isStale,
  latestBrief,
  orderAlerts,
  placeWrite,
  STALE,
  TYPE_WORD,
  validTime,
  type Alert,
  type Brief,
  type Place,
  type Settings,
  type Snapshot,
} from './model.ts';

const sa = connect({ appId: 'weather' });

type View = 'home' | 'brief' | 'settings';
const state: { view: View; snapshot: Snapshot | null; alerts: Alert[]; briefs: Brief[]; settings: Settings | null; places: Place[]; locating: boolean; locationNote: string; briefDate: string | null } = {
  view: 'home',
  snapshot: null,
  alerts: [],
  briefs: [],
  settings: null,
  places: [],
  locating: false,
  locationNote: '',
  briefDate: null,
};

// ---- tiny DOM helpers ---------------------------------------------------------------------------

type Child = Node | string | null | false | undefined;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string | boolean> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false) continue;
    if (k === 'class') n.className = String(v);
    else n.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== false && c !== undefined) n.append(c);
  return n;
}
const $ = (id: string) => document.getElementById(id)!;

function button(label: string, onClick: () => void, cls = '', attrs: Record<string, string> = {}): HTMLButtonElement {
  const b = el('button', { type: 'button', class: cls, ...attrs }, label);
  b.addEventListener('click', onClick);
  return b;
}

// ---- data ---------------------------------------------------------------------------------------

const now = () => Date.now();
const offset = () => state.snapshot?.grid?.offsetMin ?? -300;
const newest = <T extends { updated?: string; deleted?: boolean }>(items: T[]): T | null => items.filter((x) => !x.deleted).sort((a, b) => String(b.updated ?? '').localeCompare(String(a.updated ?? '')))[0] ?? null;
const currentPlace = () => newest(state.places.filter((p) => p.current));

/**
 * On first open the phone's mirror may not have caught up with the server yet, so "no record" can
 * be wrong. Before creating a place or the settings record, wait briefly and look again, so one
 * owner does not end up with duplicates. If duplicates still happen, the newest wins (here and on the server).
 */
async function stillMissing(collection: string, filter?: string): Promise<boolean> {
  await new Promise((r) => setTimeout(r, 2000));
  const res = await sa.data.list<{ deleted?: boolean }>(collection, filter ? { filter } : {});
  return !res.items.some((x) => !x.deleted);
}

async function locate(): Promise<void> {
  state.locating = true;
  render();
  let fix: { lat: number; lon: number; timestamp: string } | null = null;
  try {
    fix = await sa.call<{ lat: number; lon: number; timestamp: string }>('device.location', {});
    state.locationNote = '';
  } catch (err) {
    const code = err instanceof BridgeError ? err.code : 'UNKNOWN';
    state.locationNote = code === 'SCOPE_DENIED' ? 'Location is off for Weather.' : 'No location fix right now.';
  }
  const w = placeWrite(currentPlace(), fix, now());
  try {
    if (w && 'create' in w && !(await stillMissing(COLLECTIONS.places, 'current = true'))) {
      // The mirror caught up and a place exists: re-decide against it.
      const again = placeWrite(currentPlace(), fix, now());
      if (again && 'update' in again) await sa.data.update(COLLECTIONS.places, currentPlace()!.id, again.update);
    } else if (w && 'create' in w) await sa.data.create(COLLECTIONS.places, w.create);
    else if (w && 'update' in w) await sa.data.update(COLLECTIONS.places, currentPlace()!.id, w.update);
  } catch (err) {
    await sa.sys.log('warn', 'weather.place_write_failed', { error: (err as Error).message.slice(0, 120) });
  }
  state.locating = false;
  render();
}

/** Creates the settings record on first open and keeps the phone's time zone current (§3.3). */
async function syncSettings(): Promise<void> {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  const s = state.settings;
  try {
    if (!s) {
      if (await stillMissing(COLLECTIONS.settings)) await sa.data.create(COLLECTIONS.settings, { ...DEFAULT_SETTINGS, timezone: tz });
      else if (state.settings && tz && state.settings.timezone !== tz) await sa.data.update(COLLECTIONS.settings, state.settings.id, { timezone: tz });
    }
    else if (tz && s.timezone !== tz) await sa.data.update(COLLECTIONS.settings, s.id, { timezone: tz });
  } catch (err) {
    await sa.sys.log('warn', 'weather.settings_write_failed', { error: (err as Error).message.slice(0, 120) });
  }
}

async function saveSettings(patch: Partial<Settings>): Promise<void> {
  const s = state.settings;
  if (!s) return;
  try {
    await sa.data.update(COLLECTIONS.settings, s.id, patch as Record<string, unknown>);
    $('toast').textContent = 'Saved.';
  } catch (err) {
    $('toast').textContent = `Not saved: ${(err as Error).message.slice(0, 80)}`;
  }
}

// ---- views --------------------------------------------------------------------------------------

function header(): HTMLElement {
  const back = state.view !== 'home' ? button('‹', () => go('home'), 'icon', { 'aria-label': 'Back to weather' }) : null;
  const title = state.view === 'brief' ? 'Evening brief' : state.view === 'settings' ? 'Weather settings' : 'Weather';
  return el(
    'header',
    { class: 'bar' },
    back,
    el('h1', {}, title),
    state.view === 'home' ? button('Brief', () => go('brief'), 'ghost small-btn') : null,
    state.view === 'home' ? button('⚙', () => go('settings'), 'icon', { 'aria-label': 'Settings' }) : null,
  );
}

function sourceLine(s: Snapshot): HTMLElement {
  const fetched = Date.parse(s.fetched_at);
  const stale = isStale(fetched, now(), STALE.forecast);
  return el(
    'p',
    { class: 'source' + (stale ? ' stale' : ''), 'data-testid': 'weather-source' },
    stale ? el('strong', {}, 'Out of date. ') : null,
    `${s.place_name} · NWS forecast, updated ${Number.isFinite(fetched) ? age(fetched, now()) : 'never'}`,
  );
}

function alertsCard(alerts: Alert[]): HTMLElement | null {
  if (!alerts.length) return null;
  return el(
    'section',
    { class: 'card alerts', 'aria-labelledby': 'alerts-h' },
    el('h2', { id: 'alerts-h' }, alerts.length === 1 ? 'Alert' : `${alerts.length} alerts`),
    ...alerts.map((a) => {
      const ends = Date.parse(a.ends);
      return el(
        'details',
        { class: `alert alert-${a.kind}` },
        el('summary', {}, el('span', { class: 'badge' }, a.kind.toUpperCase()), ' ', el('strong', {}, a.event), Number.isFinite(ends) ? el('span', { class: 'muted small' }, ` until ${clock(ends, offset())}${new Date(ends).toDateString() !== new Date().toDateString() ? ' ' + new Date(ends).toLocaleDateString(undefined, { weekday: 'short' }) : ''}`) : null),
        el('p', {}, a.headline),
        a.description ? el('p', { class: 'pre small' }, a.description) : null,
        a.instruction ? el('p', { class: 'pre small' }, el('strong', {}, 'What to do: '), a.instruction) : null,
        el('p', { class: 'muted small' }, 'Source: National Weather Service'),
      );
    }),
  );
}

function changesCard(s: Snapshot): HTMLElement {
  const changes = s.changes ?? [];
  return el(
    'section',
    { class: 'card', 'aria-labelledby': 'changes-h', 'data-testid': 'weather-changes' },
    el('h2', { id: 'changes-h' }, 'Coming up'),
    changes.length ? el('ul', { class: 'plain changes' }, ...changes.map((c) => el('li', {}, c.text))) : el('p', { class: 'muted' }, 'Quiet: no changes in the next 12 hours.'),
  );
}

function nowCard(s: Snapshot): HTMLElement {
  const o = s.now;
  const h0 = s.hourly?.[0];
  const temp = o?.temp ?? h0?.temp ?? null;
  const obsStale = !o || isStale(o.t, now(), STALE.obs);
  const facts: [string, string][] = [];
  const feels = o?.feels ?? h0?.feels;
  if (feels !== null && feels !== undefined && feels !== temp) facts.push(['Feels like', `${feels}°`]);
  // Wind and gusts from one source, so a station's wind is never paired with a forecast gust.
  const windSrc = o && o.wind !== null ? o : h0;
  const wind = windSrc?.wind;
  const gust = windSrc?.gust;
  if (wind !== null && wind !== undefined) facts.push(['Wind', `${wind} mph${gust && gust > (wind ?? 0) ? `, gusts ${gust}` : ''}`]);
  const dew = o?.dew ?? h0?.dew;
  if (dew !== null && dew !== undefined) facts.push(['Dew point', `${dew}°${dew >= 65 ? ' (muggy)' : dew <= 35 ? ' (dry)' : ''}`]);
  const rh = o?.rh ?? h0?.rh;
  if (rh !== null && rh !== undefined) facts.push(['Humidity', `${rh} %`]);
  if (o?.pressure) facts.push(['Pressure', `${o.pressure} hPa`]);
  return el(
    'section',
    { class: 'card now', 'aria-labelledby': 'now-h', 'data-testid': 'weather-now' },
    el('h2', { id: 'now-h', class: 'sr-only' }, 'Now'),
    el('div', { class: 'now-top' }, el('span', { class: 'big' }, temp === null ? '–' : `${temp}°`), el('span', { class: 'cond' }, o?.text || h0?.short || '')),
    el('dl', { class: 'facts' }, ...facts.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])),
    el('p', { class: 'muted small' + (obsStale && o ? ' stale' : '') }, o ? `Station ${o.station}, ${age(o.t, now())}${obsStale ? ' (out of date)' : ''}` : 'No recent station report; showing the NWS forecast for this hour.'),
  );
}

function hourlyCard(s: Snapshot): HTMLElement {
  const off = offset();
  const rows = (s.hourly ?? []).filter((h) => h.t + 3600_000 > now()).slice(0, 48);
  return el(
    'section',
    { class: 'card', 'aria-labelledby': 'hourly-h' },
    el('h2', { id: 'hourly-h' }, 'Next 48 hours'),
    el(
      'ol',
      { class: 'hours', tabindex: '0', 'aria-label': 'Hourly forecast, scroll sideways' },
      ...rows.map((h) =>
        el(
          'li',
          { class: 'hour' + (h.pop >= 50 && h.type !== 'none' ? ' wet' : '') },
          el('span', { class: 'h-time' }, hourLabel(h.t, off)),
          el('span', { class: 'h-temp' }, h.temp === null ? '–' : `${h.temp}°`),
          el('span', { class: 'h-pop' }, h.pop >= 10 ? `${h.pop}%` : ''),
          el('span', { class: 'h-type small' }, h.pop >= 30 && h.type !== 'none' ? TYPE_WORD[h.type] : ''),
          el('span', { class: 'h-wind small muted' }, h.wind === null ? '' : `${h.wind} mph`),
        ),
      ),
    ),
  );
}

function dailyCard(s: Snapshot): HTMLElement {
  const off = offset();
  const days = (s.daily ?? []).filter((d) => !d.partial || d.date === s.daily?.[0]?.date).slice(0, 8);
  return el(
    'section',
    { class: 'card', 'aria-labelledby': 'daily-h', 'data-testid': 'weather-daily' },
    el('h2', { id: 'daily-h' }, '7 days'),
    el(
      'ul',
      { class: 'plain days' },
      ...days.map((d) =>
        el(
          'li',
          { class: 'day' },
          el('span', { class: 'd-name' }, dayName(d, now(), off)),
          el('span', { class: 'd-main' }, el('span', {}, d.short), el('span', { class: 'small precip' }, dayPrecip(d))),
          el('span', { class: 'd-temps' }, el('strong', {}, d.hi === null ? '–' : `${d.hi}°`), ' ', el('span', { class: 'muted' }, d.lo === null ? '' : `${d.lo}°`)),
        ),
      ),
    ),
  );
}

function home(): HTMLElement {
  const s = state.snapshot;
  const place = currentPlace();
  const view = el('main', { class: 'view', id: 'view' });
  const fallbackNote = s?.fallback ? el('p', { class: 'note', 'data-testid': 'weather-fallback' }, `Using Milford, MA (location unavailable). ${state.locationNote}`) : null;
  if (!s || !s.hourly?.length) {
    view.append(
      el(
        'section',
        { class: 'card', 'data-testid': 'weather-empty' },
        el('h2', {}, state.locating ? 'Finding your location…' : 'Waiting for the first forecast'),
        el('p', { class: 'muted' }, place ? 'Supra’s server fetches the NWS forecast for your area. It appears here within a minute when the server is reachable.' : 'Weather uses your phone’s approximate location (rounded to about 1 km). Without it, the forecast is for Milford, MA.'),
        s?.error ? el('p', { class: 'error' }, `Last error: ${s.error}`) : null,
        button(state.locating ? 'Locating…' : 'Use my location', () => void locate(), 'primary', state.locating ? { disabled: 'true' } : {}),
      ),
    );
    return view;
  }
  view.append(
    ...[sourceLine(s), fallbackNote, alertsCard(orderAlerts(state.alerts)), changesCard(s), nowCard(s), hourlyCard(s), dailyCard(s)].filter((x): x is HTMLElement => !!x),
    el('p', { class: 'muted small attribution' }, 'Data: National Weather Service (NOAA). Times are local to the forecast area.'),
    button(state.locating ? 'Locating…' : 'Update my location', () => void locate(), 'ghost wide', state.locating ? { disabled: 'true' } : {}),
  );
  return view;
}

function briefView(): HTMLElement {
  const view = el('main', { class: 'view', id: 'view' });
  const sorted = [...state.briefs].filter((b) => !(b as { deleted?: boolean }).deleted).sort((a, b) => b.date.localeCompare(a.date));
  const b = (state.briefDate && sorted.find((x) => x.date === state.briefDate)) || latestBrief(sorted);
  if (!b || !b.content) {
    view.append(el('section', { class: 'card' }, el('h2', {}, 'No brief yet'), el('p', { class: 'muted' }, `The brief arrives at ${state.settings?.brief_time || '19:00'} each evening${state.settings?.brief_enabled === false ? ' once you turn it on in Settings' : ''}.`)));
    return view;
  }
  const c = b.content;
  const t = c.tomorrow;
  view.append(
    el('p', { class: 'source' }, `${c.place}${c.fallback ? ' (location unavailable)' : ''} · sent ${new Date(b.sent_at).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`),
    el('section', { class: 'card', 'data-testid': 'weather-brief' }, el('h2', {}, b.title), el('p', {}, b.body)),
  );
  if (t) {
    view.append(
      el(
        'section',
        { class: 'card', 'aria-labelledby': 'tm-h' },
        el('h2', { id: 'tm-h' }, `Tomorrow, ${t.wd}`),
        el('p', {}, el('strong', {}, `${t.hi}° / ${t.lo}°`), ` · ${t.short}${t.window ? ` · ${t.window}` : ''}`),
        el('ol', { class: 'hours', tabindex: '0', 'aria-label': 'Tomorrow by hour, scroll sideways' }, ...t.hourly.map((h) => el('li', { class: 'hour' + (h.pop >= 50 && h.type !== 'none' ? ' wet' : '') }, el('span', { class: 'h-time' }, hourLabel(h.t, h.off)), el('span', { class: 'h-temp' }, `${h.temp}°`), el('span', { class: 'h-pop' }, h.pop >= 10 ? `${h.pop}%` : ''), el('span', { class: 'h-wind small muted' }, `${h.wind} mph`)))),
      ),
    );
  }
  view.append(
    el(
      'section',
      { class: 'card', 'aria-labelledby': 'wk-h' },
      el('h2', { id: 'wk-h' }, 'Week ahead: rain and snow'),
      el(
        'ul',
        { class: 'plain days' },
        ...c.week.map((d) =>
          el(
            'li',
            { class: 'day' },
            el('span', { class: 'd-name' }, d.wd),
            el('span', { class: 'd-main' }, el('span', {}, dayPrecip(d) || 'Dry'), d.change ? el('span', { class: 'small change' + (d.change.up ? ' up' : '') }, `${d.change.up ? '↑' : '↓'} ${d.change.text}`) : null),
            el('span', { class: 'd-temps' }, el('strong', {}, `${d.hi}°`), ' ', el('span', { class: 'muted' }, `${d.lo}°`)),
          ),
        ),
      ),
    ),
  );
  if (c.alerts.length) view.append(el('section', { class: 'card' }, el('h2', {}, 'Alerts'), el('ul', { class: 'plain' }, ...c.alerts.map((a) => el('li', {}, el('strong', {}, a.event), ` ${a.headline}`)))));
  if (sorted.length > 1) {
    const sel = el('select', { id: 'brief-pick', 'aria-label': 'Earlier briefs' }, ...sorted.slice(0, 14).map((x) => el('option', { value: x.date, selected: x.date === b.date }, x.date)));
    sel.addEventListener('change', () => {
      state.briefDate = sel.value;
      render();
    });
    view.append(el('div', { class: 'field' }, el('label', { for: 'brief-pick' }, 'Earlier briefs'), sel));
  }
  return view;
}

function settingsView(): HTMLElement {
  const view = el('main', { class: 'view', id: 'view' });
  const s = state.settings;
  if (!s) {
    view.append(el('p', { class: 'muted' }, 'Loading…'));
    return view;
  }
  const toggle = (key: keyof Settings, label: string, hint: string) => {
    const id = `set-${key}`;
    const box = el('input', { type: 'checkbox', id, checked: s[key] !== false });
    box.addEventListener('change', () => void saveSettings({ [key]: box.checked } as Partial<Settings>));
    return el('div', { class: 'check' }, box, el('label', { for: id }, label, el('span', { class: 'hint block' }, hint)));
  };
  const time = (key: 'brief_time' | 'quiet_start' | 'quiet_end', label: string) => {
    const id = `set-${key}`;
    const input = el('input', { type: 'time', id, value: s[key] || DEFAULT_SETTINGS[key] });
    input.addEventListener('change', () => {
      if (!validTime(input.value)) {
        input.setAttribute('aria-invalid', 'true');
        return;
      }
      input.removeAttribute('aria-invalid');
      void saveSettings({ [key]: input.value } as Partial<Settings>);
    });
    return el('div', { class: 'row' }, el('label', { for: id }, label), input);
  };
  view.append(
    el('section', { class: 'card form' }, el('h2', {}, 'Evening brief'), toggle('brief_enabled', 'Send the evening brief', 'Tomorrow, the week’s rain and snow, and alerts.'), time('brief_time', 'Time')),
    el(
      'section',
      { class: 'card form' },
      el('h2', {}, 'Notifications'),
      toggle('notify_warnings', 'NWS warnings', 'Sent at once, even during quiet hours (urgent).'),
      toggle('notify_watches', 'Watches and advisories', 'Held until quiet hours end.'),
      toggle('notify_outlook', 'Forecast changes', 'When the next two days turn wetter or snowier. Other changes wait for the brief.'),
      time('quiet_start', 'Quiet hours start'),
      time('quiet_end', 'Quiet hours end'),
      el('p', { class: 'hint' }, 'Pushes come from Supra’s server through ntfy. Subscribe in Supra Settings → Notifications.'),
    ),
    el('section', { class: 'card' }, el('h2', {}, 'Location'), el('p', { class: 'muted' }, currentPlace()?.source === 'gps' ? `Using your phone’s approximate location, updated ${age(Date.parse(currentPlace()!.located_at), now())}. It is rounded to about 1 km before it is stored.` : 'Using Milford, MA. Turn on location for Weather to follow your phone.'), button('Update my location', () => void locate(), 'ghost')),
  );
  return view;
}

// ---- navigation and render ------------------------------------------------------------------------

function go(v: View): void {
  state.view = v;
  void sa.app.handleBack(v !== 'home').catch(() => undefined);
  render();
  $('app').scrollTop = 0;
}

function render(): void {
  const body = state.view === 'brief' ? briefView() : state.view === 'settings' ? settingsView() : home();
  $('app').replaceChildren(header(), body, el('p', { id: 'toast', role: 'status', class: 'toast' }));
}

async function main(): Promise<void> {
  const ctx = await sa.ready;
  applyTheme(document.documentElement, ctx);
  await sa.app.setTitle('Weather');
  try {
    sa.app.onBack(() => go('home'));
  } catch {
    // shells before API 1.2: Back closes the app
  }
  let placesLoaded = false;
  let settingsLoaded = false;
  await sa.data.subscribe<Snapshot>(COLLECTIONS.snapshots, (items) => {
    state.snapshot = items.filter((x) => !(x as { deleted?: boolean }).deleted).sort((a, b) => b.fetched_at.localeCompare(a.fetched_at))[0] ?? null;
    render();
  });
  await sa.data.subscribe<Alert>(COLLECTIONS.alerts, (items) => {
    state.alerts = items;
    render();
  });
  await sa.data.subscribe<Brief>(COLLECTIONS.briefs, (items) => {
    state.briefs = items;
    if (state.view === 'brief') render();
  });
  await sa.data.subscribe<Settings>(COLLECTIONS.settings, (items) => {
    state.settings = newest(items as (Settings & { updated?: string; deleted?: boolean })[]);
    settingsLoaded = true;
    if (state.view === 'settings') render();
  });
  await sa.data.subscribe<Place>(COLLECTIONS.places, (items) => {
    state.places = items;
    placesLoaded = true;
  });
  render();
  await sa.app.ready();
  if (settingsLoaded) await syncSettings();
  if (placesLoaded) await locate();
}

void main();
