// Weigh-In: manual body composition (stride_body_comp) with an optional Fit Profile image.

import { BridgeError } from '@superapp/sdk';
import { isYmd } from './acwr.ts';
import { field, h } from './dom.ts';
import { S, createRec, haptic, logCount, parseLoad, sa, ui, unitLabel, maxLoadKg } from './store.ts';
import { errorText, sectionCard } from './widgets.ts';

const F = { date: '', weight: '', fat: '', muscle: '', bmr: '', error: '' };

const opt = (t: string, lo: number, hi: number): number | null | 'bad' => {
  if (t.trim() === '') return null;
  const n = Number(t);
  return isFinite(n) && n >= lo && n <= hi ? n : 'bad';
};

async function attach(): Promise<void> {
  try {
    const r = await sa.files.pick({ accept: ['image/*'], multiple: false });
    const f = r.files[0];
    if (!f) return;
    S.bodyImage = f.dataBase64;
    S.bodyImageName = f.name.replace(/[^\w. -]/g, '').slice(0, 80) || 'fit-profile.jpg';
    ui.render('attach');
  } catch (e) {
    if (e instanceof BridgeError && (e.code === 'SCOPE_DENIED' || e.code === 'NOT_IMPLEMENTED')) {
      S.noFilesWrite = true;
      ui.render();
    } else ui.toast('That picture could not be opened. Try again.');
  }
}

async function save(): Promise<void> {
  const date = F.date || S.today;
  const kg = parseLoad(F.weight);
  const fat = opt(F.fat, 0, 100);
  const muscle = opt(F.muscle, 0, 500);
  const bmr = opt(F.bmr, 0, 10000);
  if (!isYmd(date)) F.error = 'Use a date like 2026-12-09.';
  else if (kg === null || isNaN(kg) || kg < 20 || kg > Math.min(400, maxLoadKg())) F.error = `Enter a weight in ${unitLabel()}.`;
  else if ([fat, muscle, bmr].includes('bad')) F.error = 'Body fat, muscle and BMR must be sensible numbers.';
  else F.error = '';
  if (F.error) return ui.render('weigh-error');
  let image_file: string | undefined;
  if (S.bodyImage) {
    try {
      const up = await sa.files.upload({ name: S.bodyImageName, mime: /\.png$/i.test(S.bodyImageName) ? 'image/png' : 'image/jpeg', dataBase64: S.bodyImage, tags: ['stride', 'fit-profile'] });
      image_file = up.id;
    } catch {
      ui.toast('The picture could not be attached. The weigh-in is saved without it.');
    }
  }
  try {
    await createRec('stride_body_comp', S.bodyComp, {
      date,
      weight_kg: kg,
      source: 'manual',
      ...(typeof fat === 'number' ? { body_fat_pct: fat } : {}),
      ...(typeof muscle === 'number' ? { skeletal_muscle_kg: muscle } : {}),
      ...(typeof bmr === 'number' ? { bmr_kcal: bmr } : {}),
      ...(image_file ? { image_file } : {}),
    });
  } catch {
    ui.toast('The weigh-in could not be saved. Your numbers are kept. Try again.');
    return;
  }
  logCount('weigh-in saved');
  haptic();
  Object.assign(F, { date: '', weight: '', fat: '', muscle: '', bmr: '', error: '' });
  S.bodyImage = '';
  S.bodyImageName = '';
  ui.render();
  ui.toast("Saved. Today's weight feeds your trend.");
}

export function weighInView(): HTMLElement[] {
  return [
    sectionCard(
      'health',
      h('h2', {}, 'Weigh-In'),
      field('Date (YYYY-MM-DD)', F.date || S.today, (v) => (F.date = v), { inputmode: 'numeric' }),
      field(`Weight (${unitLabel()})`, F.weight, (v) => (F.weight = v)),
      field('Body fat % (optional)', F.fat, (v) => (F.fat = v)),
      field('Skeletal muscle kg (optional)', F.muscle, (v) => (F.muscle = v)),
      field('BMR kcal (optional)', F.bmr, (v) => (F.bmr = v)),
      S.noFilesWrite ? null : h('button', { type: 'button', 'data-k': 'attach', onclick: () => void attach() }, S.bodyImage ? `Attached: ${S.bodyImageName}` : 'Attach Fit Profile image'),
      errorText('weigh-error', F.error),
      h('button', { type: 'button', class: 'primary', onclick: () => void save() }, 'Save'),
      h('p', { class: 'small muted' }, 'Daily weigh-ins vary with water; the trend smooths them.'),
    ),
  ];
}
