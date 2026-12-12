import { connect, BridgeError } from '@superapp/sdk';
import { applyTheme } from './theme.ts';
import { runIsolationCheck } from './isolation.ts';

const sa = connect({ appId: 'hello' });
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function result(text: string, ok: boolean | null = null, testId?: string): void {
  const li = document.createElement('li');
  li.textContent = text;
  if (ok !== null) li.className = ok ? 'pass' : 'fail';
  if (testId) li.dataset.testid = testId;
  $('results').append(li);
}

function row(dl: HTMLElement, k: string, v: string): void {
  const dt = document.createElement('dt');
  dt.textContent = k;
  const dd = document.createElement('dd');
  dd.textContent = v;
  dl.append(dt, dd);
}

async function main(): Promise<void> {
  const ctx = await sa.ready;
  applyTheme(document.documentElement, ctx);
  $('status').textContent = sa.isHosted ? 'Connected to the shell.' : 'Standalone mode (no shell).';
  $('status').dataset.testid = 'hello-status';
  $('status').dataset.connected = 'true';
  const dl = $('context');
  row(dl, 'Hosted', String(sa.isHosted));
  row(dl, 'API', ctx.apiVersion);
  row(dl, 'Form factor', ctx.formFactor);
  row(dl, 'Device', ctx.device.name);
  row(dl, 'Granted scopes', ctx.grantedScopes.join(', ') || 'none');
  await sa.app.ready();
  await sa.data.subscribe<Note>(NOTES, renderNotes, { sort: '-n' });
  sa.data.onSyncFailed((e) => {
    const el = $('sync-failed');
    el.hidden = false;
    el.textContent = `A change to note ${e.recordId} needs attention (${e.status}). Open the Sync centre to resolve it.`;
  });
}

interface Note {
  id: string;
  text: string;
  n: number;
  version: number;
}

const NOTES = 'hello_notes';
let notes: Note[] = [];
let counter = Date.now();

function renderNotes(items: Note[]): void {
  notes = items;
  $('notes-count').textContent = String(items.length);
  const ul = $('notes');
  ul.replaceChildren(
    ...items.slice(0, 5).map((n) => {
      const li = document.createElement('li');
      li.textContent = `${n.text} (v${n.version})`;
      return li;
    }),
  );
}

$('note-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>('note-text');
  const text = input.value.trim();
  if (!text) return;
  await sa.data.create(NOTES, { text, n: counter++ });
  input.value = '';
});

$('btn-bulk').addEventListener('click', async () => {
  for (let i = 0; i < 100; i++) await sa.data.create(NOTES, { text: `Bulk note ${i + 1}`, n: counter++ });
  result('Wrote 100 notes.', true, 'result-bulk');
});

$('btn-edit-first').addEventListener('click', async () => {
  const first = notes[0];
  if (!first) return;
  await sa.data.update(NOTES, first.id, { text: `${first.text} (edited)` });
  result('Edited the first note.', true, 'result-edit');
});

$('btn-title').addEventListener('click', async () => {
  await sa.app.setTitle('Hello ✓');
  result('Title set.', true, 'result-title');
});

$('btn-caps').addEventListener('click', async () => {
  const caps = await sa.sys.capabilities();
  result(`Platform ${caps.platform}, methods: ${caps.methods.join(', ')}`, true, 'result-caps');
});

$('btn-isolation').addEventListener('click', async () => {
  const res = await runIsolationCheck();
  for (const r of res) result(`${r.name}: ${r.blocked ? 'blocked' : 'ALLOWED'} (${r.detail})`, r.blocked, `isolation-${r.name}`);
  await sa.sys.log(res.every((r) => r.blocked) ? 'info' : 'error', 'isolation_check', { allBlocked: res.every((r) => r.blocked) });
});

$('btn-denied').addEventListener('click', async () => {
  try {
    await sa.call('device.contacts.list', {});
    result('Contacts call was allowed (unexpected).', false, 'result-denied');
  } catch (err) {
    const code = err instanceof BridgeError ? err.code : 'UNKNOWN';
    result(`Contacts call rejected: ${code}`, code === 'SCOPE_DENIED', 'result-denied');
  }
});

// M4 (SA-2026-004): a consent-gated capability, so bridge tests can exercise consent → revoke.
$('btn-launch').addEventListener('click', async () => {
  try {
    const r = await sa.call<{ launched: boolean }>('launcher.open', { target: 'https://www.netflix.com/' });
    result(`Launch: ${r.launched ? 'opened' : 'not opened'}`, r.launched, 'result-launch');
  } catch (err) {
    result(`Launch rejected: ${err instanceof BridgeError ? err.code : 'UNKNOWN'}`, false, 'result-launch');
  }
});

// M4 S2: location (coarse unless high accuracy is asked for).
$('btn-location').addEventListener('click', async () => {
  try {
    const r = await sa.call<{ lat: number; lon: number; precision: string }>('device.location', {});
    result(`Location: ${r.lat}, ${r.lon} (${r.precision})`, true, 'result-location');
  } catch (err) {
    result(`Location rejected: ${err instanceof BridgeError ? err.code : 'UNKNOWN'}`, false, 'result-location');
  }
});

// M4 S3 (ADR-015): a nudge that opens this app when tapped.
$('btn-notify').addEventListener('click', async () => {
  try {
    const r = await sa.call<{ id: string; held: boolean }>('notify.post', { title: 'Hello there', body: 'Tap to open Hello.', id: 'hello-test', deepLink: 'superapp://hello/' });
    result(`Notify: ${r.held ? 'held for quiet hours' : 'posted'} (${r.id})`, true, 'result-notify');
  } catch (err) {
    result(`Notify rejected: ${err instanceof BridgeError ? err.code : 'UNKNOWN'}`, false, 'result-notify');
  }
});

// M4 S4: pick → upload → read back; share out.
$('btn-file').addEventListener('click', async () => {
  try {
    const { files } = await sa.call<{ files: { name: string; mime: string; size: number; dataBase64: string }[] }>('files.pick', { accept: ['image/*', 'text/plain'] });
    if (!files.length) return result('File: none picked', true, 'result-file');
    const f = files[0]!;
    const up = await sa.call<{ id: string; size: number }>('files.upload', { name: f.name, mime: f.mime, dataBase64: f.dataBase64 });
    const back = await sa.call<{ name: string; dataBase64: string }>('files.get', { id: up.id });
    result(`File: ${back.name}, ${up.size} bytes, ${back.dataBase64 === f.dataBase64 ? 'read back intact' : 'MISMATCH'}`, back.dataBase64 === f.dataBase64, 'result-file');
  } catch (err) {
    result(`File rejected: ${err instanceof BridgeError ? err.code : 'UNKNOWN'}`, false, 'result-file');
  }
});

$('btn-share').addEventListener('click', async () => {
  try {
    const r = await sa.call<{ shared: boolean }>('nav.share', { title: 'Hello', text: 'Shared from Supra' });
    result(`Share: ${r.shared ? 'shared' : 'no share sheet here'}`, true, 'result-share');
  } catch (err) {
    result(`Share rejected: ${err instanceof BridgeError ? err.code : 'UNKNOWN'}`, false, 'result-share');
  }
});

$('btn-close').addEventListener('click', () => void sa.app.close());

// API 1.6 (SA-2026-005 S1): the bridge test app opens links and shows how it was opened.
function showRoute(route: string, openedBy: string | undefined): void {
  $('link-route').textContent = route;
  $('link-by').textContent = openedBy ?? 'nobody (plain launch)';
  const m = /^\/echo(?:\?(.*))?$/.exec(route);
  // Values are untrusted text: textContent only (T-67).
  $('link-echo').textContent = m ? (new URLSearchParams(m[1] ?? '').get('text') ?? '') : '';
}
sa.app.onNavigate((e) => showRoute(e.route, e.openedBy));
void sa.ready.then(() => sa.app.getContext()).then((c) => showRoute(c.route, c.openedBy)).catch(() => undefined);

$('link-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await sa.nav.open($<HTMLInputElement>('link-text').value.trim());
    result('Link: opened', true, 'result-link');
  } catch (err) {
    result(`Link refused: ${err instanceof BridgeError ? err.code : 'UNKNOWN'}`, false, 'result-link');
  }
});

main().catch((err: Error) => {
  $('status').textContent = `Could not connect: ${err.message}`;
});
