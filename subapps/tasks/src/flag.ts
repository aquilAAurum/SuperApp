// Flag Issue sheet (PM -> Issue, HD-6) and the Resolve sheet (D03 §B.4). Nothing is saved until `Save issue`.
import { plainNotes } from './family.ts';
import { flagIssuePlan, needsSafetyDisclaimer, priorIssueCount } from './engine.ts';
import { button, glyph, h } from './dom.ts';
import { sanitizeText, type HomeAsset, type HomeTask, type Impact, type IssuePattern } from './model.ts';
import { openOutsource } from './outsource.ts';
import { openSheet } from './sheet.ts';
import { S, addLog, assetById, assets, deleteRec, haptic, putTask, syncAssetStatus, tasks, ui } from './store.ts';
import { combobox, errorLine, labelled, radios, textArea, type ComboItem, type Opt } from './widgets.ts';

/** Mandatory reminder (D18 §2). Exact wording; never auto-dismissed, no close button. */
export const SAFETY_TEXT = 'Follow manufacturer safety instructions; contact a licensed technician for gas, electrical, or structural issues.';

export function safetyPanel(): HTMLElement {
  return h('div', { class: 'safety', role: 'note' }, h('span', { class: 'ring', 'aria-hidden': 'true' }, 'ⓘ'), h('p', {}, SAFETY_TEXT));
}

const PATTERNS: readonly Opt<IssuePattern>[] = [
  { value: 'specific', label: 'Specific', desc: 'A one-off problem', icon: '•' },
  { value: 'repetitive', label: 'Repetitive', desc: 'It keeps coming back', icon: '↻' },
];
const IMPACTS: readonly Opt<Impact>[] = [
  { value: 'usable', label: 'Usable', desc: "Keep using it. We'll add a follow-up this week.", icon: '✓' },
  { value: 'check_before_next_use', label: 'Check before next use', desc: "We'll remind you the next time this comes up.", icon: '⚠' },
  { value: 'out_of_service', label: 'Out of service', desc: 'Marks it out of service and moves it to Protect the House.', icon: '⛔' },
];

export interface FlagInit {
  assetId?: string;
  parent?: HomeTask;
}

export function openFlagIssue(init: FlagInit = {}): void {
  const f = { assetId: init.assetId ?? '', note: '', pattern: 'specific' as IssuePattern, impact: 'usable' as Impact, error: '', keepSpecific: false };
  let combo: ReturnType<typeof combobox> | null = null;

  const currentAsset = (): HomeAsset | null => assetById(f.assetId);
  const dyn1 = h('div', { class: 'dyn' });
  const dyn2 = h('div', { class: 'dyn', 'aria-live': 'polite' });
  const err = h('div', {});

  openSheet(currentAsset() ? `Flag an issue with ${currentAsset()!.name}` : 'Flag an issue', (api) => {
    const items = (): ComboItem[] => [{ id: '', label: 'No appliance' }, ...assets().map((a) => ({ id: a.id, label: a.name, ...(a.location ? { hint: a.location } : {}) }))];
    combo = combobox('Which appliance?', items, { id: f.assetId || null, text: currentAsset()?.name ?? '' }, (it) => {
      f.assetId = it.id;
      paint();
    }, { key: 'equip' });

    const paint = (): void => {
      const a = currentAsset();
      const issues = tasks().filter((t) => t.kind === 'issue');
      const prior = a ? priorIssueCount(a.id, issues, S.today) : 0;
      dyn1.replaceChildren(
        ...(prior >= 1 ? [h('p', { class: 'pill' }, glyph('⚠'), ` Same appliance: ${prior} issue${prior === 1 ? '' : 's'} in the last 12 months`)] : []),
        ...(prior >= 2 && f.pattern === 'specific' && !f.keepSpecific
          ? [
              h(
                'div',
                { class: 'suggest' },
                h('p', {}, 'This looks repeated. Mark as Repetitive?'),
                h('div', { class: 'row' }, button('Mark Repetitive', () => { f.pattern = 'repetitive'; api.redraw(); }, { class: 'secondary' }), button('Keep Specific', () => { f.keepSpecific = true; paint(); }, { class: 'secondary' })),
              ),
            ]
          : []),
      );
      const needs = needsSafetyDisclaimer({ ...(init.parent?.criticality ? { criticality: init.parent.criticality } : {}), impact: f.impact, ...(a?.category ? { category: a.category } : {}), title: `${a?.name ?? ''} ${f.note}` });
      dyn2.replaceChildren(...(needs ? [safetyPanel()] : []));
    };

    api.body.replaceChildren(
      ...(init.parent ? [h('p', { class: 'muted' }, `From: ${sanitizeText(init.parent.title, { max: 80 })}`)] : []),
      combo.el,
      labelled('What happened?', textArea(f.note, (v) => { f.note = v; paint(); }, { maxlength: '200', 'data-k': 'note' }), 'A short note is plenty.'),
      radios('Is it one-off or recurring?', PATTERNS, f.pattern, (v) => { f.pattern = v; paint(); }, { cards: true }),
      dyn1,
      radios('Can you still use it?', IMPACTS, f.impact, (v) => { f.impact = v; paint(); }, { cards: true }),
      dyn2,
      err,
    );
    paint();
    api.footer.replaceChildren(
      button('Save issue', () => {
        const typed = combo?.text() ?? '';
        const picked = combo?.picked();
        if (picked !== null && picked !== undefined) f.assetId = picked;
        else if (typed !== '' && typed !== 'No appliance') {
          const hit = assets().find((a) => a.name.toLowerCase() === typed.toLowerCase());
          if (hit) f.assetId = hit.id;
          else {
            err.replaceChildren(errorLine('Pick an appliance from the list, or choose No appliance.'));
            return;
          }
        } else f.assetId = '';
        if (sanitizeText(f.note, { max: 200 }) === '') {
          err.replaceChildren(errorLine('Add a short note about what happened.'));
          return;
        }
        err.replaceChildren();
        void save();
      }, { class: 'primary' }),
    );

    const save = async (): Promise<void> => {
      const asset: HomeAsset = currentAsset() ?? { id: '', name: 'Home', category: 'exterior' };
      const plan = flagIssuePlan(init.parent ?? null, asset, tasks().filter((t) => t.kind === 'issue'), { note: f.note, impact: f.impact, pattern: f.pattern, today: S.today });
      if (asset.id === '') delete plan.issue.asset;
      try {
        await putTask(plan.issue);
        if (asset.id) await syncAssetStatus(asset.id);
      } catch {
        ui.toast("The issue couldn't be saved. Your note is still here; try again.");
        return;
      }
      haptic();
      api.close();
      ui.render();
      const oos = f.impact === 'out_of_service';
      ui.toast(oos ? 'Issue saved. Marked out of service.' : 'Issue saved. Follow-up added for this week.', {
        ms: 10_000,
        ...(oos ? { actions: [{ label: 'Outsource', run: () => openOutsource(plan.issue) }] } : {}),
        undo: async () => {
          await deleteRec('tasks_items', plan.issue.id).catch(() => undefined);
          if (asset.id) await syncAssetStatus(asset.id);
          ui.render();
        },
      });
    };
  });
}

const HOW: readonly Opt<'diy' | 'contractor'>[] = [
  { value: 'diy', label: 'DIY' },
  { value: 'contractor', label: 'Contractor' },
];

/** Resolve an open issue: dated Service Log entry (no cost, receipt or root-cause fields), badge clears. */
export function openResolve(issue: HomeTask): void {
  const f = { actor: 'diy' as 'diy' | 'contractor', note: '' };
  openSheet('Resolve issue', (api) => {
    api.body.replaceChildren(
      h('p', {}, sanitizeText(plainNotes(issue.notes) || issue.title, { max: 200 })),
      radios('How was it fixed?', HOW, f.actor, (v) => (f.actor = v)),
      labelled('Short note (optional)', textArea(f.note, (v) => (f.note = v), { maxlength: '200', rows: '2' })),
    );
    api.footer.replaceChildren(
      button('Save', () => {
        const done: HomeTask = { ...issue, status: 'done', completed_on: S.today };
        let logId: string | null = null;
        void (async () => {
          try {
            await putTask(done);
            if (issue.asset) {
              logId = await addLog({
                asset: issue.asset,
                task: issue.id,
                occurred_on: S.today,
                summary: sanitizeText(f.note, { max: 200 }) || sanitizeText(`Fixed: ${plainNotes(issue.notes) || issue.title}`, { max: 200 }),
                actor: f.actor,
                ...(issue.issue_pattern ? { issue_pattern: issue.issue_pattern } : {}),
                ...(f.actor === 'contractor' && issue.contractor_name ? { contractor_name: issue.contractor_name } : {}),
              });
              await syncAssetStatus(issue.asset);
            }
          } catch {
            ui.toast("That couldn't be saved. Try again.");
            return;
          }
          api.close();
          ui.render();
          ui.toast('Resolved. Added to the Service Log.', {
            ms: 10_000,
            undo: async () => {
              await putTask(issue).catch(() => undefined);
              if (logId) await deleteRec('tasks_service_logs', logId).catch(() => undefined);
              if (issue.asset) await syncAssetStatus(issue.asset);
              ui.render();
            },
          });
        })();
      }, { class: 'primary' }),
    );
  });
}
