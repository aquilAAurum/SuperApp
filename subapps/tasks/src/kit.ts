// New England Starter PM Kit (HD-5, D03 §B.2): a proposal list. Nothing is created until `Add selected`.
import { button, glyph, h } from './dom.ts';
import type { Criticality, HomeTask } from './model.ts';
import { cadenceText, firstDue } from './plan.ts';
import { openSheet } from './sheet.ts';
import { pmRuleRow, rulesByTier, TIER_LABELS, type StarterRule } from './starter-kit.ts';
import { S, assets, createRec, deleteRec, haptic, newId, putTask, str, ui } from './store.ts';
import { sanitizeText } from './model.ts';

const TIERS: readonly Criticality[] = ['protect', 'keep_running', 'nice'];
const CAT_LABEL: Record<string, string> = { hvac: 'HVAC', plumbing: 'Plumbing & Water', appliances: 'Kitchen & Laundry', electrical: 'Electrical & Power', exterior: 'Exterior & Roof', lawn: 'Lawn & Yard', vehicles: 'Vehicles', safety: 'Safety' };

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Bridge writes are capped (~50 req/s): retry a RATE_LIMITED write once after a short pause. */
async function paced<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (e) {
    const msg = e instanceof Error ? `${e.name} ${e.message}` : String(e);
    const code = (e as { code?: unknown } | null)?.code;
    if (code !== 'RATE_LIMITED' && !msg.includes('RATE_LIMITED')) throw e;
    await sleep(300);
    return write();
  }
}

const isAdded =(r: StarterRule): boolean => S.rules.some((x) => x.deleted !== true && str(x.title) === r.title);

export function openStarterKit(): void {
  const byTier = rulesByTier();
  const cats = new Set(assets().map((a) => a.category));
  const sel = new Set<string>();
  for (const r of byTier.protect) if (!isAdded(r)) sel.add(r.key);
  for (const r of byTier.keep_running) if (!isAdded(r) && cats.has(r.category)) sel.add(r.key);

  openSheet('Starter maintenance kit · New England', (api) => {
    const count = (): number => sel.size;
    const summary = h('p', { class: 'muted', 'aria-live': 'polite' }, `${count()} selected.`);
    const addBtn = h('button', { type: 'button', class: 'primary', onclick: () => void addSelected(api.close) }, `Add selected (${count()})`);
    const reason = h('p', { class: 'muted' }, count() === 0 ? 'Select at least one item to add.' : '');
    const refresh = (): void => {
      summary.textContent = `${count()} selected.`;
      addBtn.textContent = `Add selected (${count()})`;
      if (count() === 0) addBtn.setAttribute('disabled', '');
      else addBtn.removeAttribute('disabled');
      reason.textContent = count() === 0 ? 'Select at least one item to add.' : '';
    };

    const rowFor = (r: StarterRule): HTMLElement => {
      const added = isAdded(r);
      const b = h(
        'button',
        {
          type: 'button',
          role: 'checkbox',
          class: 'opt kit-row',
          'aria-checked': added || sel.has(r.key) ? 'true' : 'false',
          ...(added ? { 'aria-disabled': 'true' } : {}),
          'data-k': `kit:${r.key}`,
          onclick: () => {
            if (added) return;
            if (sel.has(r.key)) sel.delete(r.key);
            else sel.add(r.key);
            b.setAttribute('aria-checked', sel.has(r.key) ? 'true' : 'false');
            refresh();
          },
        },
        h('span', { class: 'tick', 'aria-hidden': 'true' }, '✓'),
        h(
          'span',
          { class: 'opt-text' },
          h('span', { class: 'opt-label' }, r.title),
          h('span', { class: 'muted' }, `${cadenceText(r)} · ${CAT_LABEL[r.category] ?? r.category}`),
          r.notes ? h('span', { class: 'muted' }, r.notes) : null,
          added ? h('span', { class: 'chip' }, glyph('✓'), 'Added') : null,
        ),
      );
      return b;
    };

    const tiers = TIERS.map((t) => {
      const rules = byTier[t];
      const boxes: HTMLElement[] = rules.map(rowFor);
      const setAll = (on: boolean): void => {
        rules.forEach((r, i) => {
          if (isAdded(r)) return;
          if (on) sel.add(r.key);
          else sel.delete(r.key);
          boxes[i]!.setAttribute('aria-checked', on ? 'true' : 'false');
        });
        refresh();
      };
      return h(
        'section',
        { class: 'tier' },
        h('h2', {}, TIER_LABELS[t]),
        h('div', { class: 'row' }, button('Select all', () => setAll(true), { class: 'ghost', 'aria-label': `Select all in ${TIER_LABELS[t]}` }), button('Clear', () => setAll(false), { class: 'ghost', 'aria-label': `Clear ${TIER_LABELS[t]}` })),
        h('div', { class: 'stack', role: 'group', 'aria-label': TIER_LABELS[t] }, ...boxes),
      );
    });

    api.body.replaceChildren(h('p', { role: 'note', class: 'note' }, 'General household reminders, tailored to a Milford, CT-area home. Not a substitute for a licensed technician.'), summary, ...tiers);
    api.footer.replaceChildren(h('div', { class: 'row' }, button('Not now', api.close, { class: 'secondary' }), addBtn), reason);
    refresh();

    async function addSelected(close: () => void): Promise<void> {
      const chosen = [...byTier.protect, ...byTier.keep_running, ...byTier.nice].filter((r) => sel.has(r.key) && !isAdded(r));
      if (chosen.length === 0) return;
      const ruleIds: string[] = [];
      const taskIds: string[] = [];
      try {
        for (const r of chosen) {
          const matches = assets().filter((a) => a.category === r.category);
          const assetId = matches.length === 1 ? matches[0]!.id : '';
          const ruleId = newId();
          if (ruleIds.length > 0 && ruleIds.length % 4 === 0) await sleep(40);
          await paced(() => createRec('tasks_pm_rules', pmRuleRow(r, assetId), ruleId));
          ruleIds.push(ruleId);
          const t: HomeTask = {
            id: newId(),
            kind: 'pm',
            title: sanitizeText(r.title, { max: 200 }),
            status: 'open',
            ...firstDue(r, S.today),
            assignee: r.default_assignee,
            criticality: r.criticality,
            estimated_min: r.estimated_min,
            pm_rule: ruleId,
            recurrence_mode: r.recurrence_mode,
            interval_days: r.interval_days,
            needs_dry: r.needs_dry,
            ...(r.notes ? { notes: r.notes } : {}),
            ...(assetId ? { asset: assetId } : {}),
          };
          await paced(() => putTask(t));
          taskIds.push(t.id);
        }
      } catch {
        ui.toast('Some items could not be added. Open the kit again to add the rest.');
        ui.render();
        return;
      }
      haptic();
      close();
      ui.render();
      ui.toast(`Added ${chosen.length} maintenance task${chosen.length === 1 ? '' : 's'}. They'll appear in Upcoming.`, {
        ms: 10_000,
        undo: async () => {
          for (const id of taskIds) await deleteRec('tasks_items', id).catch(() => undefined);
          for (const id of ruleIds) await deleteRec('tasks_pm_rules', id).catch(() => undefined);
          ui.render();
        },
      });
    }
  });
}
