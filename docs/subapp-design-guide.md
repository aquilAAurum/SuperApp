# Subapp design guide and template

How to design, build and ship a subapp for the SuperApp shell: what the platform gives you, what it forbids, and a copy-ready template. The short rules are in [`subapp-authoring.md`](subapp-authoring.md); this guide explains them and goes further.

Sources of truth win over this guide if they disagree: `packages/contracts/src/` (methods, scopes, manifest, errors, limits), `apps/shell/src/host/sandbox.ts` (isolation), [ADR-003](adr/ADR-003_Subapp_Isolation_Srcdoc_CSP.md) and [ADR-004](adr/ADR-004_Local_Store_And_Conflict_Policy.md).

## 1. Mental model

```text
┌──────────── Shell (trusted) ─────────────┐
│ launcher · bridge router · sync engine   │──HTTPS (Tailscale)──▶ PocketBase on the mini PC
│ CapabilityBroker (Android)               │                        └─▶ Jellyfin / Home Assistant / Claude (M6)
└──────────────▲───────────────────────────┘
               │ private MessagePort: requests checked for token, JSON Schema, scope, rate
┌──────────────┴───────────────────────────┐
│ Your subapp (untrusted)                  │
│ one index.html in a sandboxed iframe     │
│ no network, no storage, no cookies       │
└──────────────────────────────────────────┘
```

- **A subapp is a static web page that asks the shell for everything.** Data, device features, other apps and integrations all go through `@superapp/sdk`.
- **The shell treats every subapp as untrusted**, including the ones you write. That's what lets you run code you didn't write (or ported) without risking the rest.
- **Design for offline first.** Writes land locally and sync later; your UI must show "pending" honestly.
- **Feature-detect, don't version-check.** Ask `sa.sys.capabilities()` what this shell build implements.

### What can and can't be a subapp

| Thing | Fits as | Why |
| :-- | :-- | :-- |
| Small tool, tracker, dashboard, list, form, viewer | **Subapp** | Static UI + `data.*` |
| Existing web app (your own, or MIT/Apache/BSD) | **Subapp**, after porting (§9.4) | Replace its `fetch`/storage with the bridge |
| UI over Jellyfin, Home Assistant, Claude | **Subapp** + M6 bridge methods | Server holds secrets; subapp never sees them |
| UI over another self-hosted service (e.g. a YouTube extractor) | **Subapp** + a new server route + new contract methods | Needs an ADR first (new trust boundary) |
| Native Android app (NewPipe, Metrolist, Netflix) | **External launcher tile**, not a subapp | Can't run in an iframe; see `core_external_apps` (M4) |
| GPL/AGPL code | **Not in this repo** | CI licence policy (HB-LEG-01); run it as a separate service or app |

## 2. What's available today

Methods come from `packages/contracts/src/methods.ts`. `since` is the milestone that implements the handler; before it ships the shell answers `NOT_IMPLEMENTED`, so your code must handle that.

| Namespace | Methods | Scope | Since | Status | SDK helper |
| :-- | :-- | :-- | :-- | :-- | :-- |
| `app` | `ready`, `setTitle`, `close`, `getContext`, `handleBack` | none | M2/M4 | **Implemented** | `sa.app.*` |
| `sys` | `capabilities`, `log` | none | M2 | **Implemented** | `sa.sys.*` |
| `data` | `list`, `get`, `create`, `update`, `delete`, `subscribe`, `unsubscribe` | `data.own` or `core.<x>.read\|write` | M3 | **Implemented** | `sa.data.*` |
| `files` | `pick`, `upload`, `get`, `getUrl` | `files.read`/`files.write` (consent) | M4 | **Implemented** | `sa.files.*` |
| `nav` | `share` | `nav.open` | M4 | **Implemented** | `sa.nav.share`; share-in via `sa.onShare` |
| `notify` | `post`, `cancel`, `badge` (channels, actions, quiet hours per ADR-015) | `notify.post` (consent); `notify.alerts` for the `alerts` channel | M4 | **Implemented** | `sa.notify.*` |
| `launcher` | `open` (allowlisted links and packages) | `apps.launch` (consent) | M4 | **Implemented** | `sa.call` |
| `device` | `info`, `battery`, `network`, `location`, `contacts.list`, `haptics` | `device.<x>`; location and contacts need consent | M4 | **Implemented** | `sa.device.haptics`, else `sa.call` |
| `device.health` | `status`, `request`, `read` (daily aggregates), `write`, `delete` | `device.health.read`/`.write` (consent, ADR-010) | M4 | **Implemented** | `sa.device.health.*` |
| `nav` | `open` (another app's `superapp://` link), `back` | `nav.open` / none | M5 | Planned | `sa.call` |
| `bus` | `emit`, `on`, `off`, `request` | `bus.emit:<topic>`, `bus.listen:<topic>` | M5 | Planned | `sa.call`, `sa.on` |
| `ha` | `states`, `call`, `subscribe` | `home.read`, `home.control` (consent) | M6 | Planned | `sa.call` |
| `media` | `search`, `item`, `streamUrl`, `playOn` | `media.read`, `media.play` | M6 | Planned | `sa.call` |
| `ai` | `chat` | `ai.chat` (consent) | M6 | Planned | `sa.call` |

The bridge API is at **1.4** on `main` (`packages/contracts/src/version.ts`); check `sys.capabilities().methods` rather than this table at runtime. `hello` is deprecated (ADR-012) and kept only as a bridge test fixture; `subapps/contacts` and `subapps/eatwell` are the fuller real examples.

Pushed events (subscribe with `sa.on(topic, fn)`): `data.changed` (used by `sa.data.subscribe`) and `data.sync_failed` (wrapped by `sa.data.onSyncFailed`). Bus topics arrive the same way from M5.

The welcome you get from `await sa.ready` carries: `apiVersion`, `grantedScopes`, `user` (`id`, `name`), `device` (`id`, `kind`, `name`), `formFactor`, `theme` (`light`/`dark`) and `locale`.

## 3. Scopes and permissions

- **Declare every scope you call** in `app.json` (`scopes.required` or `scopes.optional`). An undeclared call returns `SCOPE_DENIED` and is logged against your app id in Diagnostics.
- **Consent scopes** need the owner's yes on a consent sheet before first use: `device.location`, `device.contacts.read`, `files.read`, `files.write`, `notify.post`, `home.control`, `apps.launch`, `ai.chat`. The shell shows its consent sheet on first use (Allow / Allow once / Don't allow); the owner can reset decisions in Settings → Permissions, which ends the app's session. `device.health.read`/`.write` (ADR-010) and `notify.alerts` (ADR-015) are consent scopes too.
- **Data scopes are worked out per call from the collection name:**
  - `<yourid>_*` → `data.own`, and the collection must also be listed in `app.json` `collections`.
  - `core_<x>` → `core.<x>.read` or `core.<x>.write` (shared collections like `core_people`).
  - Anything else, including another app's collection, is always denied. Share data through the bus (M5), not by reading each other's tables.
- **Bus scopes** come from `events.emits`/`events.listens`. You may only emit topics prefixed with your own id.
- **Reserved scopes** (`gdrive.*`, `device.calllog.read`, `device.sms.read`, `device.usage.read`, `device.health.read`) are rejected by the manifest validator in v1.
- **Ask for the least you need.** Put nice-to-have scopes in `optional` and degrade gracefully when they're missing from `ctx.grantedScopes`.

## 4. The sandbox: what your page can't do

The shell loads your `index.html` with `sandbox="allow-scripts allow-forms"` (opaque origin) and prepends this CSP (`apps/shell/src/host/sandbox.ts`):

| Directive | Value | What it means for you |
| :-- | :-- | :-- |
| `default-src` | `'none'` | Everything not listed below is blocked |
| `script-src` | shell nonce + your bundle dir | Inline scripts work (the shell nonces them); no `eval`, no CDN scripts |
| `style-src` | `'unsafe-inline'` + bundle dir | Inline styles fine; no Google Fonts or CDN CSS |
| `img-src`, `media-src` | `data:` `blob:` + bundle dir | Inline images, blobs, bundled files. Remote media URLs are blocked until M6 widens `media-src` to the server origin |
| `font-src` | `data:` + bundle dir | Embed fonts as data URIs or use `system-ui` |
| `connect-src` | `'none'` | **No `fetch`, XHR, WebSocket, EventSource.** Use the bridge |
| `frame-src`, `worker-src`, `object-src` | `'none'` | No nested iframes, no Web Workers or service workers, no plugins |
| `form-action` | `'none'` | Forms can't submit anywhere: always `preventDefault()` in `submit` handlers |
| `base-uri` | `'none'` | Don't add `<base>`; the shell sets it |

Also blocked by the opaque origin and Permissions Policy: `localStorage`, `sessionStorage`, IndexedDB and cookies (they throw or return nothing); camera, microphone, geolocation, USB, Bluetooth, clipboard read, screen capture; popups and top-level navigation. The `hello` app's isolation check (`subapps/hello/src/isolation.ts`) proves these in E2E.

WebAssembly is also unavailable: `script-src` has no `'wasm-unsafe-eval'`, and `worker-src 'none'` blocks the workers most WASM libraries (for example OCR or audio codecs) rely on. Heavy processing belongs in the shell (a native plugin) or on the mini PC.

Code-level rules (ESLint, CI-enforced): import only `@superapp/sdk`; no `innerHTML`, `outerHTML`, `insertAdjacentHTML` or `{@html}`; no `alert`/`confirm`/`prompt`.

**Consequences for design:**
- **State:** keep UI state in memory; persist anything that matters with `sa.data.*` (it survives restarts and syncs across devices).
- **Assets:** ship one self-contained `index.html` (inline JS/CSS, data-URI images, system fonts). Keep it small: it loads on every cold start.
- **Rendering:** set text with `textContent`, build nodes with `document.createElement`. Treat every string from data or integrations as untrusted.

## 5. UX design notes

These mirror the shell's UX constraints (`project-profile.md` §3) so subapps feel like one product.

- **Theme.** Read `ctx.theme` and set `document.documentElement.dataset.theme`. Declare `color-scheme: light dark`. Define colours as CSS custom properties on `:root` with a `[data-theme='dark']` override (see `hello`). Subapps can't import the shell's `tokens.css`; copy the few values you need.
- **Touch first, D-pad ready.** Every action is a real `<button>` or `<a>`, at least 48 px tall, with a visible `:focus-visible` outline. No hover-only UI. Keep a sensible tab order so the same app works on a TV remote later.
- **Motion.** Animations ≤ 0.2 s; honour `prefers-reduced-motion: reduce`.
- **Accessibility.** Use semantic HTML, `<label>` for every input, `role="status"`/`aria-live` for async messages, `role="alert"` for errors. E2E runs axe-core on shell screens; aim for zero violations in your app too.
- **Fail visibly.** Show a "pending" marker on records whose write hasn't been confirmed (`pending: true`). Listen to `sa.data.onSyncFailed` and tell the owner to open the Sync centre. Log unexpected errors with `sa.sys.log('error', ...)` (uncaught errors are forwarded automatically).
- **Title and close.** Call `sa.app.setTitle()` with a short title (≤ 80 chars). Offer a clear way out; Android Back is handled by the shell.
- **Form factors.** List only the ones you've designed for in `formFactors`. Use `ctx.formFactor` for layout decisions rather than user-agent sniffing.
- **Locale.** Format dates and numbers with `Intl.*` and `ctx.locale`.
- **Links only navigate.** A deep link (from another app, a notification or Android) may open a screen or prefill a form, but never writes, sends, launches or calls a consent scope by itself; the owner taps to act. Treat every route parameter as untrusted text (THREAT_MODEL T-66, T-67).
- **Fast start.** Call `sa.app.ready()` as soon as your first screen renders. The shell waits up to 10 s before marking the app as crashed; the product target is under 2 s from tap to use.

## 6. Data design

### Collections

- Name every collection `<appid>_<thing>` (e.g. `budget_expenses`) and list it in `app.json` `collections`.
- **Each collection needs a server migration** in `server/pb_migrations/`. Copy `1763740900_hello_notes.js`: owner-only list/view rules, `null` create/update/delete rules, and the synced marker fields `version`, `deleted`, `owner`, `origin_device`. Those markers make the ops route treat it as synced.
- Don't use these names for your own fields: `id`, `version`, `deleted`, `owner`, `origin_device`, `created`, `updated`, `collectionId`, `collectionName`, `expand` (`RESERVED_FIELDS` in `apps/shell/src/sync/data.ts`). The server owns them and strips them from payloads.
- Sort on your own fields (e.g. an `at` timestamp you set), not `created`/`updated`: a pending local record has no server timestamps yet.
- Record ids are 15 chars `a-z0-9`. Let the shell generate them unless you need a stable id.

### Reads

```ts
// One-off read (perPage ≤ 500; PocketBase filter and sort syntax).
const { items, pending } = await sa.data.list<Expense>('budget_expenses', { filter: "category = 'food'", sort: '-date' });

// Live list: local results now, then again after any change (server confirm, catch-up, realtime).
const stop = await sa.data.subscribe<Expense>('budget_expenses', render, { sort: '-date' });
```

### Writes and conflicts

- `create`/`update`/`delete` resolve immediately from the local store; `pending: true` means the server hasn't confirmed yet. Offline writes queue in the outbox and sync later.
- Pass `baseVersion` (the record's `version` when the user started editing) to `update` for edits that must not overwrite someone else's change. If the server has moved on, the write becomes a conflict: the server copy wins locally and the owner decides in the Sync centre.
- Batch work is fine (the rate limit is 50 calls/s per app, and the SDK backs off on `RATE_LIMITED`), but don't loop thousands of writes in one tick.

### Sharing data between apps

Don't read another app's collection (always denied). Either use a `core_*` collection with the matching scope, or emit a bus event (`<appid>.<entity>.<verb>`, e.g. `budget.expense.created`, max 64 KB payload) from M5.

## 7. Errors

Every failed call rejects with `BridgeError` (`code`, `message`, `retryable`).

| Code | Meaning | What to do |
| :-- | :-- | :-- |
| `INVALID_PARAMS` | Params failed the method's JSON Schema | Bug in your call; fix it |
| `SCOPE_DENIED` | Scope not declared, not consented, or collection not yours | Declare it, or hide the feature |
| `NOT_IMPLEMENTED` | This shell build doesn't have the method yet | Hide the feature; check `capabilities().methods` up front |
| `NOT_FOUND` | Record or item doesn't exist | Show an empty state |
| `CONFLICT` | Version conflict | Point the owner to the Sync centre |
| `OFFLINE_QUEUED` | Accepted but queued | Show as pending |
| `UNAVAILABLE` | Server or integration unreachable | Show offline state; retry later |
| `TIMEOUT`, `RATE_LIMITED`, `SERVER_ERROR` | Transient (`retryable: true`) | Retry with backoff (the SDK already retries `RATE_LIMITED`) |
| `BAD_ENVELOPE`, `BAD_TOKEN`, `UNKNOWN_METHOD`, `INTERNAL` | Bridge-level failure | Log it; usually an SDK/shell mismatch |

## 8. Limits

| Limit | Value | Source |
| :-- | :-- | :-- |
| Request timeout (default, per call override via `{ timeoutMs }`) | 15 s | `version.ts` |
| Handshake / start timeout | 10 s | `version.ts`, lifecycle |
| Bridge rate | 50 requests/s per app | `version.ts` |
| Bus payload | 64 KB | `version.ts` |
| Suspended apps kept in memory | 3 (least recently used destroyed) | `version.ts` |
| App id | `^[a-z][a-z0-9]{1,31}$`; not `core`, `shell`, `sys`, `app`, `superapp` | `ids.ts` |
| Title / log message | 80 / 200 chars; log fields ≤ 20 keys | `methods.ts` |
| `data.list` page size | ≤ 500 | `methods.ts` |
| SDK bundle | 7 KB minified (budget 15 KB) | README |

## 9. Template

Replace `myapp` with your app id and `My App` with its name everywhere.

### 9.1 Files

```text
subapps/myapp/
  app.json          manifest (validated by tools/pack.mjs)
  package.json
  tsconfig.json
  vite.config.ts    single-file build
  index.html        markup + inline styles
  src/main.ts       app logic
server/pb_migrations/<timestamp>_myapp_items.js   one per collection
```

**`app.json`**

```json
{
  "id": "myapp",
  "name": "My App",
  "version": "0.1.0",
  "sdk": ">=1.0 <2.0",
  "entry": "index.html",
  "formFactors": ["phone", "tablet"],
  "scopes": { "required": ["data.own"], "optional": [] },
  "collections": ["myapp_items"],
  "events": { "emits": [], "listens": [] },
  "deepLinks": [],
  "intents": [],
  "car": null,
  "background": { "tasks": [] }
}
```

Optional fields: `icon` (relative path), `deepLinks` (`"/item/:id"`, opened as `superapp://myapp/item/<id>` from M5), `intents` (`[{ "action": "share.receive", "types": ["text/plain"] }]` to appear in Android's share sheet).

**`package.json`**

```json
{
  "name": "@superapp/subapp-myapp",
  "version": "0.1.0",
  "private": true,
  "license": "UNLICENSED",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build && node ../../tools/pack.mjs . --builtin ../../apps/shell/public",
    "typecheck": "tsc -p tsconfig.json"
  },
  "dependencies": { "@superapp/sdk": "workspace:*" },
  "devDependencies": { "vite": "^8.3.8", "vite-plugin-singlefile": "^2.3.4" }
}
```

Keep `version` equal in `package.json` and `app.json`. Bump it (semver) on every change you ship.

**`tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "types": [] },
  "include": ["src", "vite.config.ts"]
}
```

**`vite.config.ts`**

```ts
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  plugins: [viteSingleFile()],
  build: { target: 'es2020', outDir: 'dist', emptyOutDir: true },
});
```

**`index.html`**

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>My App</title>
    <style>
      :root { color-scheme: light dark; --bg: #ffffff; --fg: #1b1f24; --muted: #5a6270; --accent: #2952cc; --bad: #b3261e; --motion: 0.2s; }
      :root[data-theme='dark'] { --bg: #121417; --fg: #e8eaed; --muted: #a3aab6; --accent: #8fa8ff; --bad: #ffb4ab; }
      @media (prefers-reduced-motion: reduce) { :root { --motion: 0s; } }
      body { margin: 0; padding: 16px; background: var(--bg); color: var(--fg); font: 16px/1.4 system-ui, sans-serif; }
      button, input { min-height: 48px; font: inherit; border-radius: 6px; }
      button { padding: 0 16px; }
      :focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
      .muted { color: var(--muted); }
      .pending::after { content: ' · pending'; color: var(--muted); }
      [role='alert'] { color: var(--bad); }
    </style>
  </head>
  <body>
    <h1>My App</h1>
    <p id="status" role="status" class="muted">Connecting…</p>
    <form id="add-form">
      <label for="add-text">New item</label>
      <input id="add-text" maxlength="200" autocomplete="off" required />
      <button type="submit">Add</button>
    </form>
    <p id="error" role="alert" hidden></p>
    <ul id="items"></ul>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
```

**`src/main.ts`**

```ts
import { connect, BridgeError } from '@superapp/sdk';

const APP_ID = 'myapp';
const ITEMS = 'myapp_items';

interface Item { id: string; text: string; at: number; version: number }

const sa = connect({ appId: APP_ID });
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const pendingIds = new Set<string>();

function showError(text: string): void {
  const el = $('error');
  el.textContent = text;
  el.hidden = false;
}

function render(items: Item[]): void {
  $('items').replaceChildren(
    ...items.map((item) => {
      const li = document.createElement('li');
      li.textContent = item.text; // text only: never innerHTML
      if (pendingIds.has(item.id)) li.className = 'pending';
      return li;
    }),
  );
}

async function main(): Promise<void> {
  const ctx = await sa.ready;
  document.documentElement.dataset.theme = ctx.theme;
  document.documentElement.lang = ctx.locale;
  await sa.app.setTitle('My App');

  // Feature-detect anything beyond app/sys/data before showing it.
  const caps = await sa.sys.capabilities();
  const canNotify = caps.methods.includes('notify.post') && ctx.grantedScopes.includes('notify.post');
  void canNotify;

  await sa.data.subscribe<Item>(ITEMS, render, { sort: '-at' }); // app-owned field: pending records sort correctly
  sa.data.onSyncFailed((e) => showError(`A change to ${e.recordId} needs attention. Open the Sync centre.`));

  $('status').textContent = sa.isHosted ? '' : 'Standalone mode: data is in memory only.';
  await sa.app.ready(); // first screen is up
}

$('add-form').addEventListener('submit', async (e) => {
  e.preventDefault(); // form-action 'none': forms never submit
  const input = $<HTMLInputElement>('add-text');
  const text = input.value.trim();
  if (!text) return;
  try {
    const { record, pending } = await sa.data.create<Item>(ITEMS, { text, at: Date.now() });
    if (pending) pendingIds.add(record.id);
    input.value = '';
  } catch (err) {
    showError(err instanceof BridgeError ? `${err.code}: ${err.message}` : 'Could not save.');
  }
});

main().catch((err) => {
  showError('Could not connect to the shell.');
  void sa.sys.log('error', 'start_failed', { message: String(err).slice(0, 500) }).catch(() => undefined);
});
```

**`server/pb_migrations/<timestamp>_myapp_items.js`** (timestamp later than the newest existing migration)

```js
/// <reference path="../pb_data/types.d.ts" />
// Collection for the `myapp` subapp. Synced: written only through POST /api/sa/ops.
migrate(
  (app) => {
    const OWNER = "@request.auth.id != '' && owner = @request.auth.id";
    const users = app.findCollectionByNameOrId("users");
    const devices = app.findCollectionByNameOrId("core_devices");
    app.save(
      new Collection({
        type: "base",
        name: "myapp_items",
        listRule: OWNER,
        viewRule: OWNER,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: "text", type: "text", required: true, max: 200 },
          { name: "at", type: "number" },
          // your fields here; never reuse a reserved name (see §6)
          { name: "version", type: "number", required: true, onlyInt: true, min: 1 },
          { name: "deleted", type: "bool" },
          { name: "owner", type: "relation", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: false },
          { name: "origin_device", type: "relation", collectionId: devices.id, maxSelect: 1, cascadeDelete: false },
          { name: "created", type: "autodate", onCreate: true, onUpdate: false },
          { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
        ],
        indexes: ["CREATE INDEX idx_myapp_items_owner_updated ON myapp_items (owner, updated)"],
      }),
    );
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId("myapp_items"));
  },
);
```

### 9.2 Workflow

```bash
pnpm install                                   # picks up the new workspace package
pnpm --filter @superapp/subapp-myapp dev       # standalone in a browser; SDK answers app/sys/data from an in-memory mock
pnpm --filter @superapp/subapp-myapp build     # single-file build, validates app.json, installs into the shell as a built-in
pnpm --filter @superapp/shell dev              # run it inside the shell (real sandbox, bridge and scopes)
pnpm check && pnpm test:e2e                    # what CI runs before merge
```

- Standalone mode (`sa.isHosted === false`) implements only `app.*`, `sys.*` and `data.*`; everything else rejects. Test sandbox behaviour inside the shell.
- `tools/pack.mjs` writes `release/<id>-<version>.zip` + `.sha256`. Installing bundles from the server comes with the App manager (M5); until then subapps ship as built-ins inside the shell.
- The PocketBase integration job in CI applies your migration on a clean database.

### 9.3 Approaching an integration subapp (M6 and later)

Example: a music or karaoke app over Jellyfin.

1. **Use existing contract methods when they fit.** `media.search`, `media.item`, `media.streamUrl` already exist; declare `media.read`/`media.play` and call them with `sa.call('media.search', { query })`.
2. **If you need something new** (e.g. `lyrics.get`), follow the contract-first order from `AGENTS.md`: add the method and scope to `packages/contracts`, then an SDK helper, then the shell handler, then the server route. Secrets stay in `core_integrations` on the server; the subapp only ever sees results.
3. **A new external service is a new trust boundary**: write an ADR and add `THREAT_MODEL.md` rows before building.
4. **Playing media** needs `media-src` to allow the server origin (planned with M6). Proxy third-party streams through the mini PC so the CSP only ever names your own server.

### 9.4 Porting an existing web app

1. Check its licence: MIT, Apache-2.0, BSD and similar are fine; GPL/AGPL are not (CI denies them).
2. Move it under `subapps/<id>/`, add `app.json`, depend on `@superapp/sdk` only.
3. Replace `fetch` with bridge methods, `localStorage`/IndexedDB with `sa.data.*`, `alert`/`confirm` with in-page UI, `innerHTML` with DOM building.
4. Remove CDN links, web fonts, service workers and Web Workers; build as a single file.
5. Run it standalone first, then inside the shell, and watch Diagnostics for `SCOPE_DENIED` or CSP errors.

## 10. Pre-PR checklist

- [ ] `app.json` passes `tools/pack.mjs`; versions match in `app.json` and `package.json`
- [ ] Every scope called is declared; optional ones degrade gracefully
- [ ] Every collection is prefixed, listed in `app.json`, and has a migration with the synced marker fields
- [ ] `NOT_IMPLEMENTED` and `SCOPE_DENIED` are handled (feature hidden, not a crash)
- [ ] Pending writes are visible; `onSyncFailed` is handled
- [ ] No network, storage, `innerHTML`, `alert` or non-SDK imports (`pnpm check` passes)
- [ ] Theme, 48 px targets, focus outlines, labels, reduced motion
- [ ] `sa.app.ready()` is called once the first screen renders
- [ ] Deep links and route parameters only navigate or prefill; nothing acts without a tap
- [ ] Tested standalone and inside the shell; `pnpm test:e2e` passes
- [ ] New contract methods or integrations: ADR and threat-model rows exist
