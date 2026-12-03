# Writing a subapp

A subapp is a static web bundle plus `app.json`, hosted by the shell in a sandboxed iframe. It reaches everything (data, device, other apps, integrations) through `@superapp/sdk`. See `subapps/hello` for a complete example, and `subapps/contacts` for a larger one (paged reads past the 500-row `subscribe` window, forms, a canvas view). For design notes, the method and scope reference, and a copy-ready template, see [`subapp-design-guide.md`](subapp-design-guide.md).

## Rules (lint- and shell-enforced)

- Import only `@superapp/sdk`; never the shell, `@capacitor/*`, `pocketbase` or `@superapp/contracts`.
- No network: `fetch`, XHR, WebSocket, forms, nested frames and workers are blocked by the shell's CSP. Ask the bridge instead.
- Ship **one self-contained `index.html`** (inline JS/CSS, data-URI images). With Vite use `vite-plugin-singlefile`, as `hello` does. Scripts loaded by URL must be classic scripts (see ADR-003).
- `app.json` must pass `validateManifest` (`packages/contracts/src/manifest.ts`): lowercase `id`; collections prefixed `<id>_`; emitted topics `<id>.<entity>.<verb>`; `car: null`; `background: { "tasks": [] }`.
- Declare every scope you call. Undeclared scopes return `SCOPE_DENIED` and are logged in Diagnostics.

## Minimal app

```ts
import { connect } from '@superapp/sdk';

const sa = connect({ appId: 'budget' });
const ctx = await sa.ready;              // welcome: user, device, formFactor, theme, grantedScopes
await sa.app.setTitle('Budget');
const caps = await sa.sys.capabilities(); // feature-detect, don't version-check
```

`sa.isHosted === false` when the page runs in a normal browser (`pnpm --filter <app> dev`); calls are answered by an in-memory dev mock.

## Pack

```bash
pnpm --filter <app> build            # vite build
node tools/pack.mjs subapps/<app>    # validates app.json, writes release/<id>-<version>.zip + .sha256
```

Upload to the server `subapps` collection arrives with the App manager (M5). Until then, reference apps are built into the shell with `--builtin apps/shell/public`.

## Android Back (bridge API 1.2)

An app with its own screens calls `sa.app.handleBack(true)` while it has somewhere to go back to and `sa.app.handleBack(false)` at its first screen; `sa.app.onBack(fn)` receives each press meanwhile. Without it, Back closes the app (SA-U4). Shells before 1.2 reject the call, so catch it. `subapps/contacts` shows the pattern.

## Notifications (bridge API 1.3, ADR-015)

Declare `notify.post` in `app.json` (and `notify.alerts` too, if you need the urgent channel). Then:

```ts
await sa.notify.post({ title: 'Log lunch', body: 'You usually eat around now.', id: 'lunch', deepLink: 'superapp://eatwell/log', actions: [{ id: 'log', label: 'Log it' }] });
sa.notify.onAction(({ id, action }) => { /* the owner tapped an action while the app was running */ });
```

How the shell treats every notification:
- **Title:** the shell adds your app's name.
- **Channels:** `nudges` is the default. `briefs` and `status` are quieter. `alerts` needs the `notify.alerts` consent.
- **Quiet hours:** nudges and briefs are held until quiet hours end, and the result says `held: true`.
- **Rate limit:** at most one new nudge per 3 hours. Reusing the same `id` updates the notification instead, which is not limited.
- **Lock screen:** the text is hidden until the phone is unlocked.
- **Deep links:** `deepLink` must point at your own app.
- **Timing:** `at` (local `YYYY-MM-DDTHH:MM`) schedules it for later.
- **Older shells:** before 1.3 these calls are rejected, so catch them.

## Files and sharing (bridge API 1.4)

**Files:** declare `files.read` and/or `files.write`.

```ts
const { files } = await sa.files.pick({ accept: ['image/*'] });          // Android's picker; [] if cancelled
const up = await sa.files.upload({ name: files[0].name, mime: files[0].mime, dataBase64: files[0].dataBase64 });
const back = await sa.files.get(up.id);                                    // bytes, e.g. for <img src="data:...">
```

- Each file is limited to 25 MB.
- Your app only ever sees files it uploaded itself.
- `files.getUrl` returns a link that expires in about 2 minutes. Use it for sharing or opening the file outside Supra; it can't be displayed inside the app.

**Share out:** declare `nav.open`, then call `sa.nav.share({ title, text, url })`. The `url` must be https.

**Share in:** declare `"intents": [{ "action": "share.receive", "types": ["image/*"] }]` and listen with `sa.onShare((s) => ...)`. The share arrives as `{ text?, subject?, files: [{ name, mime, size, dataBase64 }] }`.

## Publish an update (no APK, ADR-009)

1. Bump `version` in `app.json` and `package.json` (published versions are immutable and must increase).
2. `pnpm publish:subapp <id>`: builds and writes `published/<id>/<id>-<version>.zip`, `.zip.sha256`, `.json`.
3. Commit `published/` with the source change and open a PR. When Nick merges to `main`, the mini PC pulls it within 15 minutes and phones install it on their next check (Settings → *Check for updates* to pull now). It applies the next time the app starts; two crashes within 60 s roll it back.

Shell, bridge or Android changes still need a new APK.

## Migrating an existing vibe-coded app

1. Move its code under `subapps/<id>/`, add `app.json` and `@superapp/sdk`.
2. Replace direct `fetch`/storage with `sa.data.*` (M3) and other bridge methods.
3. Build as a single file; run it standalone first, then inside the shell (`pnpm dev` in `apps/shell`).
