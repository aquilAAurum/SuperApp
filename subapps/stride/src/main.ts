import { connect } from '@superapp/sdk';

// S1 scaffold: the engines (strength.ts, endurance.ts, importer.ts) are pure and tested; the screens
// arrive in S2. Text is set with textContent only.
const sa = connect({ appId: 'stride' });

async function main(): Promise<void> {
  const ctx = await sa.ready;
  document.documentElement.dataset.theme = ctx.theme;
  const status = document.getElementById('status');
  if (status) status.textContent = 'Stride is getting ready.';
}

void main();
