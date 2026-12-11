// Reusable 4-state Onset capture sheet (SA-2026-012 §3.3, D03 §A.5-A.6): kind, timing, Body Map and keyboard /
// screen-reader region list on one shared selection model, severity 0-10, Sharp / Joint flags and Priya's
// mandatory clinician disclaimer. Text via textContent only; every control is >= 48 px (CSS).

import { CLINICIAN_DISCLAIMER, NOT_DIAGNOSE, daysBetween, needsDisclaimer, type DatedOnset } from './acwr.ts';
import { clear, fill, h, svg } from './dom.ts';
import {
  LIST_ONLY,
  MAP_SHAPES,
  MIDLINE,
  ONSET_KINDS,
  REGION_GROUPS,
  TIMINGS,
  exerciseRegionHint,
  regionLabel,
  selectionSummary,
  titleCase,
  toggleRegion,
  type MapView,
  type Selection,
  type Side,
} from './regions.ts';
import type { Onset, OnsetKind } from './strength.ts';

export interface SheetOptions {
  /** Where the sheet was opened from; sets defaults and the marker unit. */
  context: 'checkin' | 'strength' | 'endurance';
  today: string;
  /** Past onsets, for the muted `Last:` line and nothing else. */
  recent: readonly DatedOnset[];
  /** Strength: the movement and the current set number; Endurance: nothing. */
  exercise?: string;
  marker?: number;
  /** Regions the movement loads: shown as a hint, never preselected. */
  regionHints?: readonly string[];
  /** Start on the list or the map (remembered in stride_settings.body_view). */
  view?: 'list' | 'map';
  onViewChange?: (v: 'list' | 'map') => void;
  /** Edit an existing onset. */
  initial?: Onset;
}

let activeClose: (() => void) | null = null;
/** Closes the open sheet (Android Back). Returns true when one was open. */
export function closeOnsetSheet(): boolean {
  if (!activeClose) return false;
  activeClose();
  return true;
}

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select, textarea, [tabindex="0"]';

/** Accessible radiogroup with roving tabindex and arrow keys. */
export function radioGroup<T extends string | number>(label: string, key: string, options: { value: T; text: string; aria?: string; description?: string }[], value: T | null, onPick: (v: T) => void): HTMLElement {
  const group = h('div', { role: 'radiogroup', 'aria-label': label, class: 'seg' });
  const buttons: HTMLButtonElement[] = [];
  options.forEach((o, i) => {
    const checked = o.value === value;
    const b = h(
      'button',
      {
        type: 'button',
        role: 'radio',
        'aria-checked': checked ? 'true' : 'false',
        'aria-label': o.aria,
        tabindex: checked || (value === null && i === 0) ? '0' : '-1',
        'data-k': `${key}:${o.value}`,
        onclick: () => onPick(o.value),
        onkeydown: (e: Event) => {
          const k = (e as KeyboardEvent).key;
          const step = k === 'ArrowRight' || k === 'ArrowDown' ? 1 : k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : k === 'Home' ? -i : k === 'End' ? options.length - 1 - i : 0;
          if (!step) return;
          e.preventDefault();
          const next = options[(i + step + options.length) % options.length]!;
          onPick(next.value);
        },
      },
      checked ? '✓ ' : '',
      o.text,
      o.description ? h('span', { class: 'small muted' }, ` ${o.description}`) : null,
    );
    buttons.push(b);
    group.append(b);
  });
  return group;
}

export function openOnsetSheet(root: HTMLElement, opts: SheetOptions): Promise<Onset | null> {
  closeOnsetSheet();
  const invoker = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const init = opts.initial;
  let kind: OnsetKind = init?.kind ?? 'soreness';
  let timing: string = init?.timing ?? (opts.context === 'checkin' ? 'next-morning' : opts.context === 'strength' || opts.context === 'endurance' ? 'mid-session' : 'before');
  let marker: string = init?.marker !== undefined ? String(init.marker) : opts.marker !== undefined ? String(opts.marker) : '';
  let selection: Selection | null = init ? { region: init.region, side: init.side ?? null } : null;
  let severity: number | null = init?.severity ?? null;
  let sharp = init?.sharp === true;
  let joint = init?.joint === true;
  let view: 'list' | 'map' = opts.view ?? 'list';
  let mapView: MapView = 'front';
  let error = '';
  let announced = false;

  const overlay = h('div', { class: 'overlay', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'onset-title' });
  const live = h('div', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });
  const unit = opts.context === 'strength' ? 'Set #' : 'Mile #';

  return new Promise<Onset | null>((resolve) => {
    const finish = (result: Onset | null): void => {
      activeClose = null;
      overlay.remove();
      if (invoker && document.contains(invoker)) invoker.focus();
      resolve(result);
    };
    activeClose = () => finish(null);

    const lastLine = (): string => {
      if (!selection) return '';
      const past = opts.recent
        .filter((o) => o.region.toLowerCase() === selection!.region && o.date <= opts.today)
        .sort((a, b) => (a.date < b.date ? 1 : -1))[0];
      if (!past) return '';
      const ago = daysBetween(past.date, opts.today);
      return `Last: ${regionLabel(past.region, past.side)}, ${titleCase(past.kind)} ${past.severity}, ${ago === 0 ? 'today' : `${ago} day${ago === 1 ? '' : 's'} ago`}`;
    };

    const save = (): void => {
      if (!selection) {
        error = 'Choose where it is, from the list or the map.';
        return render('save');
      }
      if (severity === null) {
        error = 'Choose how strong it is, 0 to 10.';
        return render('save');
      }
      const m = marker.trim() === '' ? undefined : Math.round(Number(marker));
      if (m !== undefined && (!isFinite(m) || m < 0 || m > 999)) {
        error = `${unit.replace(' #', '')} number should be 0 to 999.`;
        return render('save');
      }
      finish({
        kind,
        timing,
        ...(m !== undefined ? { marker: m } : {}),
        region: selection.region,
        ...(selection.side ? { side: selection.side } : {}),
        severity,
        sharp,
        joint,
        ...(opts.exercise ? { exercise: opts.exercise } : {}),
      });
    };

    function regionList(): HTMLElement {
      const fs = h('fieldset', {}, h('legend', {}, 'Where?'));
      for (const g of REGION_GROUPS) {
        fs.append(h('h3', {}, g.title));
        for (const r of g.regions) {
          const checked = selection?.region === r;
          const id = `rg-${r.replace(/ /g, '-')}`;
          fs.append(
            h(
              'div',
              { class: 'stack' },
              h(
                'label',
                { class: 'region inline', for: id },
                h('input', { type: 'checkbox', id, checked: checked, 'aria-checked': checked ? 'true' : 'false', 'data-k': `region:${r}`, onchange: () => { selection = toggleRegion(selection, r); render(`region:${r}`); } }),
                `${titleCase(r)}${checked ? ' ✓' : ''}`,
              ),
              checked && !MIDLINE.has(r) ? radioGroup<Side>(`${titleCase(r)} side`, 'side', [{ value: 'left', text: 'Left' }, { value: 'right', text: 'Right' }, { value: 'both', text: 'Both' }], selection!.side ?? 'both', (s) => { selection = toggleRegion(selection, r, s); render(`side:${s}`); }) : null,
            ),
          );
        }
      }
      return fs;
    }

    function bodyMap(): HTMLElement {
      const wrap = h('div', { class: 'stack' });
      wrap.append(radioGroupToggle());
      const root = svg('svg', { class: 'map', viewBox: '0 0 200 420', role: 'group', 'aria-label': 'Body map. Use the region list for keyboard and screen reader access.' });
      root.append(
        svg('defs', {}, svg('pattern', { id: 'hatch', width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, svg('rect', { width: 6, height: 6, fill: 'none' }), svg('line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: 'currentColor', 'stroke-width': 2.5 }))),
        svg('ellipse', { cx: 100, cy: 22, rx: 18, ry: 20, fill: 'none', stroke: 'currentColor', 'stroke-width': 1 }),
      );
      for (const s of MAP_SHAPES[mapView]) {
        const checked = selection?.region === s.region && (s.side === null || selection.side === s.side || selection.side === 'both');
        const name = regionLabel(s.region, s.side ?? undefined);
        const toggle = (): void => {
          selection = checked ? null : { region: s.region, side: s.side };
          render(`map:${s.region}:${s.side}`);
        };
        root.append(
          svg(
            'g',
            { tabindex: '0', role: 'checkbox', 'aria-checked': checked ? 'true' : 'false', 'aria-label': name, 'data-k': `map:${s.region}:${s.side}`, onclick: toggle, onkeydown: (e: Event) => { const k = (e as KeyboardEvent).key; if (k === 'Enter' || k === ' ') { e.preventDefault(); toggle(); } } },
            svg('rect', { class: 'shape', x: s.x, y: s.y, width: s.w, height: s.h, rx: 8, 'aria-checked': checked ? 'true' : 'false' }),
          ),
        );
      }
      // Printed side letters: the figure's right is the owner's right (front view: viewer's left).
      root.append(svg('text', { x: 6, y: 14 }, mapView === 'front' ? 'R' : 'L'), svg('text', { x: 186, y: 14 }, mapView === 'front' ? 'L' : 'R'));
      wrap.append(root, h('p', { class: 'small muted' }, `More regions in `, h('button', { type: 'button', class: 'link', onclick: () => { view = 'list'; opts.onViewChange?.('list'); render('view:list'); } }, 'List'), `: ${LIST_ONLY.map(titleCase).join(', ')}.`));
      return wrap;
    }

    function radioGroupToggle(): HTMLElement {
      return h(
        'div',
        { class: 'seg', role: 'group', 'aria-label': 'Body side view' },
        h('button', { type: 'button', 'aria-pressed': mapView === 'front' ? 'true' : 'false', 'data-k': 'mv:front', onclick: () => { mapView = 'front'; render('mv:front'); } }, 'Front'),
        h('button', { type: 'button', 'aria-pressed': mapView === 'back' ? 'true' : 'false', 'data-k': 'mv:back', onclick: () => { mapView = 'back'; render('mv:back'); } }, 'Back'),
      );
    }

    function render(focusKey?: string): void {
      const prev = focusKey ?? document.activeElement?.getAttribute('data-k') ?? '';
      const scroll = overlay.scrollTop;
      const flagged = needsDisclaimer({ kind, severity: severity ?? 0, sharp, joint });
      const sheet = h('div', { class: 'sheet' });
      fill(
        sheet,
        h('div', { class: 'between' }, h('h1', { id: 'onset-title', tabindex: '-1' }, init ? 'Edit onset' : 'Anything off?'), h('button', { type: 'button', 'data-k': 'close', onclick: () => finish(null) }, 'Close')),
        h('fieldset', {}, h('legend', {}, 'What does it feel like?'), radioGroup<OnsetKind>('Kind', 'kind', ONSET_KINDS.map((k) => ({ value: k.kind, text: `${k.glyph} ${k.label}`, description: `· ${k.definition}` })), kind, (v) => { kind = v; render(`kind:${v}`); })),
        h('fieldset', {}, h('legend', {}, 'When did it start?'), radioGroup<string>('Timing', 'timing', TIMINGS.map((t) => ({ value: t.id, text: t.label })), timing, (v) => { timing = v; render(`timing:${v}`); })),
        timing === 'mid-session' && opts.context !== 'checkin' ? h('label', {}, unit, h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 999, value: marker, 'data-k': 'marker', oninput: (e: Event) => { marker = (e.target as HTMLInputElement).value; } })) : null,
        h('div', { class: 'seg', role: 'group', 'aria-label': 'Region picker view' }, h('button', { type: 'button', 'aria-pressed': view === 'list' ? 'true' : 'false', 'data-k': 'view:list', onclick: () => { view = 'list'; opts.onViewChange?.('list'); render('view:list'); } }, 'List'), h('button', { type: 'button', 'aria-pressed': view === 'map' ? 'true' : 'false', 'data-k': 'view:map', onclick: () => { view = 'map'; opts.onViewChange?.('map'); render('view:map'); } }, 'Map')),
        opts.regionHints?.length ? h('p', { class: 'small muted' }, exerciseRegionHint(opts.regionHints)) : null,
        view === 'list' ? regionList() : bodyMap(),
        h('p', { class: 'small', 'aria-live': 'polite' }, selectionSummary(selection)),
        lastLine() ? h('p', { class: 'small muted' }, lastLine()) : null,
        h('fieldset', {}, h('legend', {}, 'How strong?'), radioGroup<number>('Severity 0 to 10', 'sev', Array.from({ length: 11 }, (_, i) => ({ value: i, text: String(i), aria: `Severity ${i} of 10` })), severity, (v) => { severity = v; render(`sev:${v}`); }), severity === null ? null : h('p', { class: 'small muted' }, `${severity}/10 · ${severity <= 3 ? 'Mild' : severity <= 6 ? 'Moderate' : 'High'}`)),
        h('fieldset', {}, h('legend', {}, 'Flags'),
          h('label', { class: 'inline' }, h('input', { type: 'checkbox', checked: sharp, 'data-k': 'sharp', onchange: (e: Event) => { sharp = (e.target as HTMLInputElement).checked; render('sharp'); } }), 'Sharp (sharp or stabbing)'),
          h('label', { class: 'inline' }, h('input', { type: 'checkbox', checked: joint, 'data-k': 'joint', onchange: (e: Event) => { joint = (e.target as HTMLInputElement).checked; render('joint'); } }), 'Joint (in or near a joint)')),
        flagged ? h('div', { class: 'note', role: 'note' }, h('div', { class: 'between' }, h('span', { class: 'ring', 'aria-hidden': 'true' }, 'i'), h('strong', {}, CLINICIAN_DISCLAIMER)), h('p', { class: 'small' }, NOT_DIAGNOSE)) : null,
        error ? h('p', { class: 'err', role: 'alert' }, error) : null,
        h('div', { class: 'wrap' }, h('button', { type: 'button', class: 'primary', 'data-k': 'save', onclick: save }, 'Save onset')),
        live,
      );
      if (flagged && !announced) {
        announced = true;
        live.textContent = `${CLINICIAN_DISCLAIMER} ${NOT_DIAGNOSE}`;
      }
      if (!flagged) announced = false;
      clear(overlay);
      overlay.append(sheet);
      error = '';
      overlay.scrollTop = scroll;
      const target = prev === 'init' ? null : overlay.querySelector<HTMLElement>(`[data-k="${CSS.escape(prev)}"]`);
      (target ?? overlay.querySelector<HTMLElement>('#onset-title'))?.focus({ preventScroll: true });
    }

    overlay.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finish(null);
        return;
      }
      if (e.key !== 'Tab') return;
      const items = [...overlay.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.tabIndex >= 0);
      if (!items.length) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && (document.activeElement === first || document.activeElement === overlay.querySelector('#onset-title'))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });

    root.append(overlay);
    render('init');
  });
}
