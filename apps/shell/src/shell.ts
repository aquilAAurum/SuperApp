/**
 * Composition root. Wires logger → router → handshake → lifecycle and exposes Svelte-compatible
 * stores to the UI. No domain features live here (spec: the shell is a platform).
 */
import { API_VERSION, FILE_TOO_LARGE, type Capabilities, type Manifest, METHODS, type MethodName } from '@superapp/contracts';
import { log, type LogEntry } from './core/logger.ts';
import { isDarkTheme, isThemeChoice, type ThemeChoice } from './core/theme.ts';
import { RingLog } from './core/observable.ts';
import { BridgeRouter } from './bridge/router.ts';
import { HandshakeGuard } from './bridge/handshake.ts';
import { MemoryGrantStore, grantedScopes, type Decision } from './bridge/permissions.ts';
import { coreHandlers } from './bridge/handlers.ts';
import { deviceHandlers } from './bridge/device-handlers.ts';
import { GrantsMirror } from './bridge/grants-mirror.ts';
import { notifyHandlers } from './notify/handlers.ts';
import { filesHandlers, type FileRecord } from './files/handlers.ts';
import { foodHandlers } from './food/handlers.ts';
import { recipesHandlers } from './recipes/handlers.ts';
import { BusService, EVENTS_COLLECTION } from './bridge/bus.ts';
import { READ_REFRESH_MAX_AGE_MS } from './sync/handlers.ts';
import { fileToBase64, pickWithInput } from './files/picker.ts';
import { cleanShare, MAX_FILE_BYTES, shareTargets, type SharedItem } from './files/rules.ts';
import { isLauncherApp } from './host/deprecated.ts';
import { DEFAULT_QUIET_HOURS, deliveryTime, nativeId, validQuietHours, type QuietHours } from './notify/policy.ts';
import { DEFAULT_REACH, PREF_REACH, REACH_ID, reachNudge, reachPersonOf, validReach, type ReachSetting } from './notify/reach.ts';
import { appOfLink, peopleOf, reachPiles, ymd, type AgendaItem } from './today/agenda.ts';
import { matchAttendees } from './calendar/attendees.ts';
import { eventRef } from './calendar/device.ts';
import { LOOKBACK_MS, PREF_MEETING_LEDGER, addToLedger, meetingEvents, meetingKey, opIdOf, parseLedger, planMeetingLog, sanitizeTitle } from './calendar/meeting-log.ts';
import { AppContexts, LinkOpener, linkHandlers, type Caller, type OpenResult } from './links/open.ts';
import type { LinkTarget } from './links/links.ts';
import type { CorePerson, TouchKind } from './today/people.ts';
import type { Person } from './today/grammar.ts';

import { EXTERNAL_APPS, parseLaunchTarget, type ExternalApp } from './launcher/external.ts';
import { SubappLifecycle, type AppStatus } from './host/lifecycle.ts';
import { domFrameFactory } from './host/frames.ts';
import { loadBuiltinBundles, type BundleRef } from './host/bundles.ts';
import { BackRouting } from './host/back.ts';
import { rollbackRefusal, SubappUpdater, type CheckResult, type InstalledBundle, type ManualRollbackResult } from './host/updates.ts';
import { appManagerRows, type AppManagerRow } from './host/app-manager.ts';
import { UpdateCheckGate } from './host/update-gate.ts';
import { NotificationInbox, type InboxItem } from './notify/inbox.ts';
import { buildExport, sharePayload, type ExportBundle } from './diagnostics/export.ts';
import { visible } from './sync/data.ts';
import { CapabilityBroker } from './native/CapabilityBroker.ts';
import { ServerClient, type Reachability, type SignedInUser } from './server/ServerClient.ts';
import { offlineDetail, probeReachability } from './core/reachability.ts';
import { writable, type Writable } from './ui/store.ts';
import type { Handler, PortLike } from './bridge/types.ts';
import { SyncEngine } from './sync/engine.ts';
import { dataHandlers } from './sync/handlers.ts';
import { DeferredKv, type KvBackend } from './sync/kv.ts';
import { IndexedDbKv } from './sync/idb-kv.ts';
import { SqliteKv } from './sync/sqlite-kv.ts';
import { showToast } from './ui/store.ts';
import { TodayService } from './today/service.ts';
import { SECRET_SNAPSHOT, buildGlanceable, readSnapshot } from './today/snapshot.ts';
import { CalendarService } from './calendar/service.ts';
import { LabelsService } from './today/labels.ts';
import { LeaveDriveStore, totalMinutes, type LeaveTimes } from './today/leave.ts';
import { canLeave, leaveStoreKey, stampMs, startMsOf } from './today/leave-item.ts';
import { navigateTargets } from './launcher/external.ts';
import { syncDepartures } from './notify/departure.ts';

export interface ContactSheet {
  personId: string;
  name: string;
  /** e.g. "3 days overdue", "No touch logged yet". */
  status: string;
  /** CA-14c: epoch ms of an upcoming meeting with this contact; shown as `Scheduled · Day Time`. */
  scheduledMs?: number;
}

export const SHELL_VERSION = __SHELL_VERSION__;

export type SyncStatus = { label: 'Synced' | 'Offline' | 'Error'; detail: string };

/** A consent sheet waiting for the owner (spec §Permissions grant flow, step 3). */
export interface ConsentRequest {
  appId: string;
  appName: string;
  scope: string;
}

const GRANTS_PREF = 'grants.v1';
/** SA-2026-005 §5.6: apps the owner turned off in the App manager (per device, not synced). */
const DISABLED_PREF = 'disabledApps';
const QUIET_PREF = 'notify.quiet.v1';
/** Event keys that have a departure alarm set (so a changed or removed one can be cancelled after a restart). Keys only. */
const PREF_LEAVE_KEYS = 'leave.keys.v1';
const PREF_EXACT_DECLINED = 'leave.exact.declined.v1';
/** Opt-in status-bar chip (ADR-021 #6); absent or "0" means off. */
const PREF_STATUS_CHIP = 'glance.chip.v1';

export interface ShellState {
  user: SignedInUser | null;
  deviceId: string | null;
  serverUrl: string | null;
  reachability: Reachability;
  safeMode: boolean;
  theme: ThemeChoice;
}

export class Shell {
  readonly broker = new CapabilityBroker();
  readonly server = new ServerClient(this.broker, log);
  readonly grants = new MemoryGrantStore();
  private grantsMirror!: GrantsMirror;
  private grantsTimer: ReturnType<typeof setTimeout> | null = null;
  readonly logs = new RingLog<LogEntry>(500);
  readonly bundles = new Map<string, BundleRef>();
  /** Android Back for apps with their own screens (API 1.2). */
  private readonly backRouting = new BackRouting();
  /** Copies shipped in the APK; the fallback when a server-installed version is rolled back. */
  private readonly builtins = new Map<string, BundleRef>();
  /** What each app is opened on (`app.getContext()`: route and openedBy), set by links (SA-2026-005). */
  private readonly contexts: AppContexts;
  /** The one way into an app by link: nav.open, Android links, notifications, Today, quick add (§5.3). */
  readonly links: LinkOpener;
  /** Updates waiting for their app to stop running (spec §Hot updates: applies on next start). */
  private readonly pendingBundles = new Map<string, BundleRef>();
  readonly updater: SubappUpdater;
  private lastUpdateCheck = 0;
  static readonly UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000;
  readonly titles: Writable<Record<string, string>> = writable({});
  readonly state: Writable<ShellState> = writable<ShellState>({
    user: null,
    deviceId: null,
    serverUrl: null,
    reachability: { state: 'offline' },
    safeMode: false,
    theme: 'system',
  });
  /** The consent sheet on screen (one at a time; further requests queue behind it). */
  readonly consent: Writable<ConsentRequest | null> = writable<ConsentRequest | null>(null);
  private consentQueue: { req: ConsentRequest; resolve: () => void }[] = [];
  private consentPending = new Map<string, Promise<void>>();
  /** Set by the UI: called when an app asks to close or crashes while visible. */
  onAppClosed: (appId: string) => void = () => undefined;
  /** A link opened an app: show it (set by App.svelte, which then launches it). */
  onLinkOpen: (appId: string, route: string, openedBy: Caller) => void = () => undefined;
  /** Show Today (a `superapp://shell/` link), Settings or the App manager (a link toast's action); set by App.svelte. */
  onShowView: (view: 'home' | 'settings' | 'appmanager') => void = () => undefined;
  /** "Share to Supra" waiting for the owner to choose an app (SA-2026-004 S4). */
  readonly pendingShare: Writable<SharedItem | null> = writable(null);
  /** Today's contact sheet (ADR-012 #3, #4): which person it is open for, if any. */
  readonly contactSheet: Writable<ContactSheet | null> = writable(null);
  /** The phone-calendar event whose sheet is open (R3 S1.1). */
  readonly eventSheet: Writable<AgendaItem | null> = writable(null);
  private shareQueue = new Map<string, SharedItem>();
  /** ADR-015 #3 (Settings → Notifications). */
  readonly quietHours: Writable<QuietHours> = writable(DEFAULT_QUIET_HOURS);
  /** R3 S4: the daily reach-out reminder (opt-in). */
  readonly reachReminder: Writable<ReachSetting> = writable(DEFAULT_REACH);
  /** Notification actions for apps that were not running yet; delivered once the app is active. */
  private actionQueue = new Map<string, { id: string; action: string }[]>();
  private reachKey = '';
  /** App manager (SA-2026-005 M5-23): apps the owner turned off, persisted in `disabledApps`. */
  readonly disabledApps: Writable<string[]> = writable([]);
  /** Notification inbox (SA-2026-005 M5-24..M5-26). */
  readonly inbox: NotificationInbox;
  /** Bumped when inbox rows change, so the inbox screen reloads. */
  readonly inboxChanged: Writable<number> = writable(0);
  /** Unread inbox rows that are due (Settings row, Today header button). */
  readonly inboxUnread: Writable<number> = writable(0);
  private builtinSizes = new Map<string, number | null>();

  private readonly handlers: Partial<Record<MethodName, Handler>>;
  readonly sync: SyncEngine;
  /** Durable inter-app bus over core_events (API 1.8, ADR-024). */
  private readonly bus: BusService;
  /** Today home (SA-2026-009): agenda, glances, focus. */
  readonly today: TodayService;
  readonly calendars: CalendarService;
  /** Editable family names for the six agenda categories (P2-3 S2b, D03 §C.5). */
  readonly labels: LabelsService;
  /** Phone-local drive times for phone-calendar events (ADR-020 #3, E-3); cleared on sign-out. */
  readonly leaveDrive: LeaveDriveStore;
  /** The stored drive/prep times by `leaveStoreKey`, so Today and the Event sheet update at once. */
  readonly leaveTimes: Writable<Record<string, LeaveTimes>> = writable({});
  /** The owner chose "Not now" on the exact-timing notice (D03 §A.2.1). */
  readonly exactDeclined: Writable<boolean> = writable(false);
  private leaveKeys: string[] | null = null;
  private leaveTimer: ReturnType<typeof setTimeout> | null = null;
  private leaveBusy = false;
  private leaveAgain = false;
  private realtime = new Map<string, () => Promise<void>>();
  readonly router: BridgeRouter;
  readonly handshake: HandshakeGuard;
  readonly lifecycle: SubappLifecycle;
  private hostEl: HTMLElement | null = null;
  private cleanups: (() => void)[] = [];

  constructor() {
    this.cleanups.push(log.addSink((e) => this.logs.push(e)));
    const implemented = (): string[] => Object.keys(METHODS).filter((m) => m in this.handlers);
    this.handlers = coreHandlers({
      logger: log,
      capabilities: (): Capabilities => ({
        apiVersion: API_VERSION,
        shellVersion: SHELL_VERSION,
        formFactor: this.broker.formFactor(),
        platform: this.broker.platform,
        methods: implemented(),
        device: this.broker.deviceCapabilities(),
      }),
      setTitle: (appId, title) => this.titles.update((t) => ({ ...t, [appId]: title })),
      close: (appId) => {
        this.lifecycle.close(appId, 'app.close');
        this.onAppClosed(appId);
      },
      markReady: (appId) => log.info('subapp.ready', { appId }),
      context: (appId) => this.contexts.get(appId),
      setHandlesBack: (appId, enabled) => this.backRouting.set(appId, enabled),
    });
    const kv: Promise<KvBackend> = this.broker.openDatabase().then((db) => (db ? new SqliteKv(db) : new IndexedDbKv()));
    const db = new DeferredKv(kv);
    this.updater = new SubappUpdater({
      kv: db,
      source: this.server,
      logger: log,
      builtinVersion: (appId) => this.builtins.get(appId)?.manifest.version ?? null,
    });
    this.sync = new SyncEngine({
      kv: db,
      server: this.server,
      logger: log,
      emit: (appId, topic, payload) => void this.router.emit(appId, topic, payload),
      deviceId: () => this.state.get().deviceId,
      onAuthError: () => void this.recoverAuth(),
    });
    this.bus = new BusService({
      data: this.sync.data,
      logger: log,
      deliver: (appId, topic, payload) => this.router.emit(appId, topic, payload),
      refresh: (c) => void this.sync.refresh(c, { maxAgeMs: READ_REFRESH_MAX_AGE_MS }),
    });
    // Events that arrive from the server (or another device) reach mounted receivers live.
    this.sync.watch(EVENTS_COLLECTION, () => void this.bus.pump().catch(() => undefined));
    this.inbox = new NotificationInbox({
      data: {
        create: (a, c, d, id) => this.sync.data.create(a, c, d, id),
        update: (a, c, id, d) => this.sync.data.update(a, c, id, d),
        delete: (a, c, id) => this.sync.data.delete(a, c, id),
        restore: (a, c, id, d) => this.sync.data.restore(a, c, id, d),
        entry: (c, id) => this.sync.store.getEntry(c, id),
        list: async (c) => (await this.sync.store.listEntries(c)).map(visible),
      },
      owner: () => this.state.get().user?.id ?? null,
      deviceId: () => this.state.get().deviceId,
      logger: log,
    });
    this.sync.watch('core_notifications', () => void this.refreshInbox());
    this.today = new TodayService({
      sync: this.sync,
      health: this.broker.health,
      isNative: () => this.broker.isNative,
      getPref: (k) => this.broker.getPref(k),
      setPref: (k, v) => this.broker.setPref(k, v),
      logger: log,
      saveSnapshot: async (json) => {
        if (this.state.get().user) await this.broker.setSecret(SECRET_SNAPSHOT, json);
      },
    });
    // R3 S4: re-aim the daily reach-out reminder when Today's items change (debounced).
    let reachTimer: ReturnType<typeof setTimeout> | null = null;
    this.today.items.subscribe(() => {
      if (!this.reachReminder.get().on) return;
      if (reachTimer) clearTimeout(reachTimer);
      reachTimer = setTimeout(() => void this.aimReachReminder(), 2000);
    });
    this.leaveDrive = new LeaveDriveStore({ getPref: (k) => this.broker.getPref(k), setPref: (k, v) => this.broker.setPref(k, v) });
    // Departure alerts follow Today's items (debounced) once the shell is live; an empty pre-boot list never cancels them.
    this.today.items.subscribe(() => this.scheduleLeaveSync());
    this.live.subscribe((on) => on && this.scheduleLeaveSync(0));
    this.labels = new LabelsService({ getPref: (k) => this.broker.getPref(k), setPref: (k, v) => this.broker.setPref(k, v) });
    this.calendars = new CalendarService({
      port: this.broker.calendar,
      getPref: (k) => this.broker.getPref(k),
      setPref: (k, v) => this.broker.setPref(k, v),
      logger: log,
      onItems: (items) => this.today.setDeviceItems(items),
    });
    Object.assign(
      this.handlers,
      dataHandlers(this.sync),
      deviceHandlers(this.broker.devicePort(), log),
      notifyHandlers({ port: this.broker.notify, inbox: this.inbox, appName: (id) => this.bundles.get(id)?.manifest.name ?? id, quietHours: () => this.quietHours.get(), logger: log }),
      foodHandlers({ barcode: (c) => this.server.foodBarcode(c), search: (q) => this.server.foodSearch(q) }, log),
      recipesHandlers({ importUrl: (url) => this.server.importRecipeUrl(url) }, log),
      this.bus.handlers(),
      filesHandlers(
        {
          // A file over the limit is not read at all (it is reported by size and held back by the handler).
          pick: async (accept, multiple, capture) =>
            Promise.all(
              (await pickWithInput(accept, multiple, capture)).map(async (f) => ({
                name: f.name,
                mime: f.type || 'application/octet-stream',
                size: f.size,
                dataBase64: f.size > MAX_FILE_BYTES ? '' : await fileToBase64(f),
              })),
            ),
          upload: (appId, f) => this.server.uploadFile(appId, f),
          record: (id) => this.server.fileRecord(id),
          download: (rec) => this.server.downloadFile(rec as FileRecord & { file: string }),
          signedUrl: (rec) => this.server.signedFileUrl(rec as FileRecord & { file: string }),
          share: (s) => this.broker.share(s),
        },
        log,
        {
          tooLarge: (appId, n) =>
            showToast(`${n === 1 ? 'That file is' : `${n} files are`} too big for ${this.bundles.get(appId)?.manifest.name ?? appId}. ${FILE_TOO_LARGE}`, 'error', 8000),
        },
      ),
    );
    this.links = new LinkOpener({
      logger: log,
      deepLinksOf: (appId) => this.bundles.get(appId)?.manifest.deepLinks ?? null,
      unavailable: (appId) => (this.state.get().safeMode ? 'safe mode' : this.lifecycle.get(appId)?.state === 'disabled' ? 'disabled' : null),
      openApp: (appId, route, openedBy) => this.onLinkOpen(appId, route, openedBy),
      openShell: (t) => this.openShellRoute(t),
    });
    Object.assign(this.handlers, linkHandlers(this.links));
    // Browser builds have no Android notifications: show them as toasts so flows are testable.
    this.broker.webNotify = (n) => showToast(n.body ? `${n.title}: ${n.body}` : n.title);
    this.router = new BridgeRouter({
      logger: log,
      grants: this.grants,
      handlers: this.handlers,
      onDetach: (appId) => {
        this.sync.dropApp(appId);
        this.bus.dropApp(appId);
        this.grants.endSession(appId);
        this.dismissConsent(appId);
      },
      requestConsent: (appId, manifest, scope) => this.askConsent(appId, manifest, scope),
    });
    this.contexts = new AppContexts({ hasSession: (appId) => this.router.hasSession(appId), emit: (appId, topic, payload) => this.router.emit(appId, topic, payload) });
    this.cleanups.push(this.grants.onChange(() => void this.broker.setPref(GRANTS_PREF, JSON.stringify(this.grants.toJSON())).catch(() => undefined)));
    this.grantsMirror = new GrantsMirror(this.server.grantsServer(), log);
    this.cleanups.push(this.grants.onChange(() => this.scheduleGrantsMirror()));
    this.handshake = new HandshakeGuard({
      router: this.router,
      createChannel: () => {
        const c = new MessageChannel();
        return { port1: c.port1 as unknown as PortLike, port2: c.port2 };
      },
      welcomeFor: (manifest) => {
        const s = this.state.get();
        return {
          grantedScopes: grantedScopes(manifest, this.grants),
          user: s.user ? { id: s.user.id, name: s.user.name } : null,
          device: { id: s.deviceId, kind: this.broker.formFactor(), name: 'This phone' },
          formFactor: this.broker.formFactor(),
          theme: this.effectiveTheme(),
          locale: navigator.language,
        };
      },
    });
    this.lifecycle = new SubappLifecycle({
      createFrame: domFrameFactory(
        () => {
          if (!this.hostEl) throw new Error('Host container not mounted');
          return this.hostEl;
        },
        () => this.bundles,
      ),
      handshake: this.handshake,
      router: this.router,
      logger: log,
    });
    this.cleanups.push(this.watchUpdatedApps());
    const onMessage = (e: MessageEvent) => {
      this.handshake.onWindowMessage({ source: e.source, data: e.data, origin: e.origin });
    };
    window.addEventListener('message', onMessage);
    this.cleanups.push(() => window.removeEventListener('message', onMessage));
    // Inbound Android links (M5-07): registered at once so a link that started Supra is not lost.
    void this.broker.onAppUrlOpen((url) => this.receiveInbound(url)).then((off) => this.cleanups.push(off));
  }

  mountHost(el: HTMLElement): void {
    this.hostEl = el;
  }

  /** The bridge theme (V-5): subapps only know light/dark, so Veridian and Obsidian both read as 'dark'. */
  effectiveTheme(): 'light' | 'dark' {
    return isDarkTheme(this.state.get().theme, matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  }

  /** Start-up timing (R3 S2, I-9): ms since the page started, shown in Diagnostics and logged. */
  readonly bootTiming: Writable<{ snapshotMs: number | null; readyMs: number | null; paintedMs: number | null; writeMs: number | null; phases: Record<string, number> }> = writable({
    snapshotMs: null,
    readyMs: null,
    paintedMs: null,
    writeMs: null,
    phases: {},
  });
  /** True once signed in with the server configured and sync started (boot or first sign-in). Today waits for it to go live. */
  readonly live: Writable<boolean> = writable(false);

  /** R3 S2: paint Today from the snapshot before boot finishes. False when there is none for today. */
  async paintSnapshot(): Promise<boolean> {
    try {
      const s = readSnapshot(await this.broker.getSecret(SECRET_SNAPSHOT), new Date());
      if (!s) return false;
      this.today.paint(s);
      this.bootTiming.update((t) => ({ ...t, snapshotMs: Math.round(performance.now()) }));
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Local-write frame time (spec §6.1, P2-1 measure): from the owner's tap on Done to the first frame
   * after the write is in the local database. Budget: one frame (~16 ms). Shown in Diagnostics.
   */
  markWriteFrame(startedAt: number): void {
    requestAnimationFrame(() => this.bootTiming.update((t) => ({ ...t, writeMs: Math.round(performance.now() - startedAt) })));
  }

  /** The first frame of Today (snapshot or live), for the timing in Diagnostics. */
  markPainted(): void {
    const t = this.bootTiming.get();
    if (t.paintedMs !== null) return;
    this.bootTiming.set({ ...t, paintedMs: Math.round(performance.now()) });
  }

  async boot(): Promise<'setup' | 'home'> {
    const phases: Record<string, number> = {};
    const mark = (k: string) => (phases[k] = Math.round(performance.now()));
    try {
      const v = await this.bootSteps(mark);
      const t = { ...this.bootTiming.get(), readyMs: Math.round(performance.now()), phases };
      this.bootTiming.set(t);
      log.info('shell.boot', { result: v, readyMs: t.readyMs, snapshotMs: t.snapshotMs, ...phases });
      if (v === 'home') this.live.set(true);
      return v;
    } catch (err) {
      this.live.set(false);
      throw err;
    }
  }

  private async bootSteps(mark: (k: string) => void): Promise<'setup' | 'home'> {
    const [url, safe, theme, grants, quiet, reach, disabled] = await Promise.all([this.broker.getPref('serverUrl'), this.broker.getPref('safeMode'), this.broker.getPref('theme'), this.broker.getPref(GRANTS_PREF), this.broker.getPref(QUIET_PREF), this.broker.getPref(PREF_REACH), this.broker.getPref(DISABLED_PREF)]);
    // Before any app registers, so a disabled app never starts enabled (M5-23).
    this.lifecycle.restoreDisabled(parseDisabled(disabled));
    this.disabledApps.set(this.lifecycle.disabledIds());
    try {
      this.reachReminder.set(validReach(reach ? JSON.parse(reach) : null));
    } catch {
      this.reachReminder.set(DEFAULT_REACH);
    }
    try {
      this.quietHours.set(validQuietHours(quiet ? (JSON.parse(quiet) as Partial<QuietHours>) : null));
    } catch {
      this.quietHours.set(DEFAULT_QUIET_HOURS);
    }
    try {
      if (grants) this.grants.load(JSON.parse(grants));
    } catch {
      log.warn('grants.load_failed', {});
    }
    // Refreshes sys.capabilities().device.health; failures just leave it false.
    void this.broker.health.status().catch(() => undefined);
    this.state.update((s) => ({ ...s, safeMode: safe === '1', theme: isThemeChoice(theme) ? theme : 'system' }));
    await this.labels.init();
    mark('prefs');
    for (const b of await loadBuiltinBundles(log)) {
      this.builtins.set(b.manifest.id, b);
      this.bundles.set(b.manifest.id, b);
      this.lifecycle.register(b);
    }
    // Updates pulled earlier run from the local database, so they work offline (ADR-009).
    for (const b of await this.updater.installed().catch(() => [])) this.installBundle(serverRef(b));
    this.lifecycle.setSafeMode(safe === '1');
    mark('bundles');
    if (!url) return 'setup';
    try {
      this.server.configure(url);
    } catch {
      return 'setup';
    }
    this.state.update((s) => ({ ...s, serverUrl: this.server.url }));
    // R3 S2: the stored identity is enough to start (offline too); the server confirms it after.
    const user = await this.server.restore();
    const deviceId = await this.server.deviceId();
    mark('signIn');
    if (!user || !deviceId) return 'setup';
    this.state.update((s) => ({ ...s, user, deviceId }));
    void this.refreshReachability();
    void this.server.heartbeat(deviceId);
    void this.server.refreshAuth().then((r) => {
      if (r === 'expired') this.sessionExpired();
    });
    this.startSync();
    return 'home';
  }

  /** First-run setup: server URL, sign in, register this device. */
  async setup(url: string, email: string, password: string): Promise<void> {
    this.server.configure(url);
    const user = await this.server.signIn(email, password);
    const device = await this.broker.device().catch(() => null);
    const deviceId = await this.server.registerDevice({
      name: device?.name ?? 'Phone',
      kind: this.broker.formFactor(),
      formFactor: this.broker.formFactor(),
      shellVersion: SHELL_VERSION,
      capabilities: this.broker.deviceCapabilities(),
    });
    await this.broker.setPref('serverUrl', this.server.url!);
    this.state.update((s) => ({ ...s, user, deviceId, serverUrl: this.server.url }));
    void this.refreshReachability();
    this.startSync();
    this.live.set(true);
  }

  private syncStarted = false;

  /** Background sync: 30 s tick, connectivity changes, resume catch-up, schema check, realtime. */
  private startSync(): void {
    if (this.syncStarted) {
      this.sync.resumeAfterAuth();
      this.sync.schedule(0);
      return;
    }
    this.syncStarted = true;
    const tick = setInterval(() => this.sync.schedule(0), 30_000);
    this.cleanups.push(() => clearInterval(tick));
    void this.broker.onNetworkChange((n) => {
      if (n.connected) void this.refreshReachability();
      else this.sync.setOnline(false);
    }).then((off) => this.cleanups.push(off));
    void this.broker.onResume(() => void this.onResume()).then((off) => this.cleanups.push(off));
    // ADR-015 #7: a tap opens the app on its deep link; an action goes to the app if it is running.
    void this.broker
      .onNotificationAction((e) => {
        log.info('notify.opened', { appId: e.appId, action: e.action === 'tap' ? 'tap' : 'action' });
        if (e.appId === 'shell') return void this.onShellNotification(e.id, e.action, e.deepLink);
        // M5-25: opening the Android notification also marks its inbox row read.
        if (e.action === 'tap') void this.inbox.markReadFor(e.appId, e.id).catch(() => false);
        if (!this.bundles.has(e.appId)) return;
        if (e.action !== 'tap' && this.router.emit(e.appId, 'notify.action', { id: e.id, action: e.action })) return;
        // R3 S4: the app was not running. Open it, and hand the action over once it is active.
        if (e.action !== 'tap') this.actionQueue.set(e.appId, [...(this.actionQueue.get(e.appId) ?? []), { id: e.id, action: e.action }].slice(-5));
        // Through the link parser (§5.3); the link was limited to the posting app at post time (T-48).
        this.openLink(e.deepLink && appOfLink(e.deepLink) === e.appId ? e.deepLink : `superapp://${e.appId}/`);
      })
      .then((off) => this.cleanups.push(off));
    // The inbox reads from the mirror (offline too); tracking it keeps it in catch-up and realtime.
    void this.sync.refresh('core_notifications');
    void this.refreshInbox();
    const updates = setInterval(() => void this.checkForUpdates(), Shell.UPDATE_INTERVAL_MS);
    this.cleanups.push(() => clearInterval(updates));
    void this.onResume();
  }

  async onResume(): Promise<void> {
    this.scheduleLeaveSync(0); // alarms survive a reboot only via this resync (the plugin re-arms on boot too)
    void this.checkIncomingShare();
    void this.refreshInbox(); // held rows become due while Supra sleeps
    const r = await this.refreshReachability();
    if (r.state !== 'online') return;
    const schema = await this.server.schemaVersion();
    this.sync.pauseForSchema(schema !== null && schema > ServerClient.SUPPORTED_SCHEMA);
    await this.sync.catchUpAll();
    await this.subscribeRealtime();
    this.sync.schedule(0);
    void this.sync.maybeIntegrityCheck();
    void this.mirrorGrants();
    if (Date.now() - this.lastUpdateCheck >= Shell.UPDATE_INTERVAL_MS) void this.checkForUpdates();
  }

  // --- subapp updates (ADR-009) ---

  /** Pull newer subapp bundles from the server. Safe to call any time; one check runs at a time. */
  checkForUpdates(): Promise<CheckResult[]> {
    // One check at a time, including the install and the toast: a resume check and a tap on
    // "Check for updates" used to overlap, share the updater's results and each toast them.
    return this.updateChecks.shared();
  }

  /**
   * The owner's "Check for updates": waits for a running background check, then reads the server
   * again, so the answer never comes from a list read before the tap (P2-2 D08 J-4).
   */
  checkForUpdatesNow(): Promise<CheckResult[]> {
    return this.updateChecks.fresh();
  }

  private readonly updateChecks = new UpdateCheckGate<CheckResult[]>(() => this.runUpdateCheck());

  private async runUpdateCheck(): Promise<CheckResult[]> {
    this.lastUpdateCheck = Date.now();
    let results: CheckResult[];
    try {
      results = await this.updater.check();
    } catch (err) {
      log.warn('bundles.check_failed', { error: (err as Error).message });
      throw err;
    }
    for (const r of results) {
      if (r.outcome !== 'installed') continue;
      const b = await this.updater.current(r.appId);
      if (b) this.installBundle(serverRef(b));
      showToast(`${this.bundles.get(r.appId)?.manifest.name ?? r.appId} updated to ${r.version}.`);
    }
    return results;
  }

  /** Swap in a bundle now if its app isn't running, otherwise when it next stops. */
  private installBundle(ref: BundleRef): void {
    const st = this.lifecycle.get(ref.manifest.id)?.state;
    if (st === 'active' || st === 'suspended' || st === 'starting') {
      this.pendingBundles.set(ref.manifest.id, ref);
      return;
    }
    this.pendingBundles.delete(ref.manifest.id);
    this.bundles.set(ref.manifest.id, ref);
    this.lifecycle.register(ref);
  }

  /** Crash and start events feed the updater's rollback rule; stopped apps pick up pending updates. */
  private watchUpdatedApps(): () => void {
    const prev = new Map<string, string>();
    return this.lifecycle.subscribe((all) => {
      for (const s of all) {
        const before = prev.get(s.appId);
        prev.set(s.appId, s.state);
        if (before === s.state) continue;
        // A share the owner sent to this app is delivered once the app is up (SA-2026-004 S4).
        const actions = this.actionQueue.get(s.appId);
        if (actions && s.state === 'active') {
          this.actionQueue.delete(s.appId);
          for (const a of actions) this.router.emit(s.appId, 'notify.action', a);
          log.info('notify.action_delivered', { appId: s.appId, count: actions.length });
        }
        const share = this.shareQueue.get(s.appId);
        if (share && s.state === 'active' && this.router.emit(s.appId, 'share.received', share)) {
          this.shareQueue.delete(s.appId);
          log.info('share.delivered', { appId: s.appId, files: share.files.length, text: Boolean(share.text) });
        }
        const fromServer = this.bundles.get(s.appId)?.source === 'server';
        if (fromServer && before === 'starting' && (s.state === 'active' || s.state === 'suspended')) void this.updater.onStarted(s.appId);
        if (fromServer && s.state === 'crashed') void this.onUpdatedAppCrashed(s.appId);
        if (s.state !== 'active' && s.state !== 'suspended') this.backRouting.clear(s.appId);
        const pending = this.pendingBundles.get(s.appId);
        if (pending && (s.state === 'installed' || s.state === 'crashed')) this.installBundle(pending);
      }
    });
  }

  private async onUpdatedAppCrashed(appId: string): Promise<void> {
    const r = await this.updater.onCrashed(appId);
    if (!r.rolledBack) return;
    const back = await this.updater.current(appId);
    const ref = back ? serverRef(back) : this.builtins.get(appId);
    this.pendingBundles.delete(appId);
    if (ref) {
      this.bundles.set(appId, ref);
      this.lifecycle.register(ref);
    }
    showToast(`${ref?.manifest.name ?? appId} ${r.from} kept crashing, so it was rolled back to ${r.to ?? 'the built-in version'}.`, 'error', 8000);
  }

  private async subscribeRealtime(): Promise<void> {
    for (const c of (await this.sync.store.getMeta<string[]>('tracked')) ?? []) {
      if (this.realtime.has(c)) continue;
      try {
        this.realtime.set(c, await this.server.subscribe(c, (rec) => void this.sync.onServerRecord(c, rec)));
      } catch (err) {
        log.warn('sync.realtime_failed', { collection: c, error: (err as Error).message });
      }
    }
  }

  /** 401/403 during sync: try a silent refresh, otherwise ask the owner to sign in (spec §Failure handling). */
  private async recoverAuth(): Promise<void> {
    const r = await this.server.refreshAuth();
    if (r === 'ok') return this.sync.resumeAfterAuth();
    if (r === 'expired') this.sessionExpired();
  }

  /** The server rejected the stored session: keep local data, ask to sign in, forget the snapshot. */
  private sessionExpired(): void {
    void this.broker.removeSecret(SECRET_SNAPSHOT).catch(() => undefined);
    showToast('Your session expired. Sign in again to resume sync.', 'error', 8000);
  }

  async signOut(): Promise<void> {
    this.lifecycle.destroyAll();
    await this.broker.removeSecret(SECRET_SNAPSHOT).catch(() => undefined);
    await this.leaveDrive.clear().catch(() => undefined);
    this.leaveTimes.set({});
    for (const k of this.leaveKeys ?? parseKeys(await this.broker.getPref(PREF_LEAVE_KEYS).catch(() => null))) await this.broker.departure.cancelDeparture(k).catch(() => undefined);
    this.leaveKeys = [];
    await this.broker.setPref(PREF_LEAVE_KEYS, '[]').catch(() => undefined);
    await this.broker.clearGlanceable().catch(() => undefined); // ADR-021 #2: the plaintext snapshot goes with the session
    await this.server.signOut();
    this.live.set(false);
    this.linksSignedOut();
    this.state.update((s) => ({ ...s, user: null }));
  }

  private reachGen = 0;

  /**
   * Reachability fast-fail (P2-1, SA-2026-010 §9.1): no network, or a tailnet server with Tailscale
   * off, shows Offline without a probe; otherwise a short probe shows Offline in under a second, and
   * a patient probe after a timeout corrects it if the link was only slow. Resolves with the final
   * answer, so callers that act on it (resume catch-up, Log touch) do not give up on a slow link.
   */
  async refreshReachability(): Promise<Reachability> {
    const gen = ++this.reachGen;
    const { first, retry } = await probeReachability({
      url: this.server.url,
      network: () => this.broker.networkState(),
      health: (ms) => this.server.health(ms),
    });
    if (gen === this.reachGen) this.applyReachability(first);
    if (!retry) return first;
    const r = await retry;
    if (gen === this.reachGen) this.applyReachability(r);
    return r;
  }

  private applyReachability(r: Reachability): void {
    this.state.update((s) => ({ ...s, reachability: r }));
    this.sync.setOnline(r.state === 'online');
  }

  // --- App manager (SA-2026-005 S2) ---

  /** One row per installed app (M5-20); sizes of builtin bundles are measured once. */
  async appManager(): Promise<AppManagerRow[]> {
    const running = [...this.bundles.values()];
    await Promise.all(running.filter((b) => b.source === 'builtin' && !this.builtinSizes.has(b.manifest.id)).map((b) => this.measureBuiltin(b)));
    const statuses = running.map((b) => this.lifecycle.get(b.manifest.id)).filter((x): x is AppStatus => !!x);
    return appManagerRows({
      running,
      builtinVersion: (id) => this.builtins.get(id)?.manifest.version ?? null,
      summary: await this.updater.summary().catch(() => []),
      statuses,
      disabled: (id) => this.lifecycle.isDisabled(id),
      builtinBytes: (id) => this.builtinSizes.get(id) ?? null,
      apiVersion: API_VERSION,
    });
  }

  private async measureBuiltin(b: BundleRef): Promise<void> {
    try {
      const res = await fetch(`${b.base}${b.manifest.entry}`, { cache: 'force-cache' });
      this.builtinSizes.set(b.manifest.id, res.ok ? (await res.arrayBuffer()).byteLength : null);
    } catch {
      this.builtinSizes.set(b.manifest.id, null);
    }
  }

  /**
   * Turn one app off or on (M5-23). Off ends its session, hides it from the launcher and Apps, and
   * is remembered across restarts (local preference, like safe mode). Safe mode still overrides.
   */
  async setAppDisabled(appId: string, disabled: boolean): Promise<void> {
    const wasRunning = this.isRunning(appId);
    this.lifecycle.setDisabled(appId, disabled);
    const ids = this.lifecycle.disabledIds();
    this.disabledApps.set(ids);
    await this.broker.setPref(DISABLED_PREF, JSON.stringify(ids));
    log.info('apps.disabled', { appId, state: disabled ? 'disabled' : 'enabled' });
    if (disabled && wasRunning) this.onAppClosed(appId);
  }

  private isRunning(appId: string): boolean {
    const st = this.lifecycle.get(appId)?.state;
    return st === 'active' || st === 'suspended' || st === 'starting';
  }

  /**
   * One-tap manual rollback (M5-21, M5-22; T-74). Refused offline (Q-3 (a)) and unless the server
   * still lists the kept version with its stored SHA-256. A running copy is closed first; the next
   * open runs the earlier version. Returns the message for the toast.
   */
  async rollbackApp(appId: string): Promise<{ ok: boolean; message: string }> {
    const name = this.bundles.get(appId)?.manifest.name ?? appId;
    const target = await this.updater.rollbackTarget(appId);
    let r: ManualRollbackResult;
    if (!target && (await this.updater.builtinRollbackTarget(appId))) {
      // D03 A-1: the built-in copy is covered by the APK signature; no server check, works offline.
      r = await this.updater.manualRollbackToBuiltin(appId);
    } else {
      if (this.state.get().reachability.state !== 'online') await this.refreshReachability();
      if (this.state.get().reachability.state !== 'online') {
        log.warn('bundles.rollback_refused', { appId, reason: 'needs_server' });
        return { ok: false, message: rollbackRefusal('needs_server', target) };
      }
      r = await this.updater.manualRollback(appId);
    }
    if (!r.rolledBack) return { ok: false, message: rollbackRefusal(r.reason, target) };
    if (this.isRunning(appId)) {
      this.lifecycle.close(appId, 'rolled_back');
      this.onAppClosed(appId);
      showToast(`${name} was closed to roll it back.`);
    }
    const back = await this.updater.current(appId);
    const ref = back ? serverRef(back) : this.builtins.get(appId);
    this.pendingBundles.delete(appId);
    if (ref) {
      this.bundles.set(appId, ref);
      this.lifecycle.register(ref);
    }
    return { ok: true, message: `${name} rolled back to ${r.builtin ? 'built-in ' : ''}${r.to}. ${r.from} won't be offered again.` };
  }

  // --- notification inbox (SA-2026-005 M5-25) ---

  async refreshInbox(): Promise<void> {
    const items = await this.inbox.items().catch(() => []);
    this.inboxUnread.set(items.filter((i) => !i.read).length);
    this.inboxChanged.update((n) => n + 1);
  }

  /**
   * A tap on an inbox row: mark it read, then open its app on the deep link (already limited to the
   * posting app, T-48) as a notification tap would. False when the app is gone or disabled.
   */
  async openInboxItem(item: InboxItem): Promise<boolean> {
    await this.inbox.markRead(item.id).catch(() => false);
    log.info('inbox.opened', { appId: item.appId });
    // Through the link parser (S1, §5.3) as the shell; it shows the D03 toast when refused.
    return this.openLink(item.deepLink && appOfLink(item.deepLink) === item.appId ? item.deepLink : `superapp://${item.appId}/`).ok;
  }

  // --- log export (SA-2026-005 M5-28..M5-30) ---

  /** Builds the redacted bundle from the shell log ring, rejected calls, inspector and App manager. */
  async buildLogExport(now: Date = new Date()): Promise<ExportBundle> {
    const apps = await this.appManager();
    const t = this.bootTiming.get();
    const dev = await this.broker.device().catch(() => null);
    const webView = dev?.webViewVersion || navigator.userAgent;
    return buildExport({
      logs: this.logs.all(),
      rejections: this.router.rejections.all(),
      inspector: this.router.inspector.all() as unknown as Record<string, unknown>[],
      health: {
        shellVersion: SHELL_VERSION,
        apiVersion: API_VERSION,
        platform: this.broker.platform,
        osVersion: dev?.osVersion ?? '',
        webView,
        reachability: this.state.get().reachability.state,
        lastStart: { snapshotMs: t.snapshotMs, readyMs: t.readyMs, paintedMs: t.paintedMs, writeMs: t.writeMs },
        safeMode: this.state.get().safeMode,
        apps: apps.map((a) => ({ appId: a.appId, name: a.name, state: a.state, version: a.version, source: a.source, builtinVersion: a.builtinVersion, rollbackTo: a.rollbackTo, neverAgain: a.neverAgain, disabled: a.disabled, lastError: a.lastError })),
      },
      now,
    });
  }

  /** Uploads one `diagnostics` record (M5-28). Needs the server; the zip never goes anywhere else. */
  async exportLogs(): Promise<{ id: string; bundle: ExportBundle }> {
    const deviceId = this.state.get().deviceId;
    if (!deviceId) throw new Error('Sign in first.');
    if (this.state.get().reachability.state !== 'online') throw new Error('Needs your server.');
    const bundle = await this.buildLogExport();
    const { id } = await this.server.uploadDiagnostics(deviceId, bundle.zip, bundle.summary);
    log.info('diagnostics.exported', { count: bundle.counts.logs });
    return { id, bundle };
  }

  /**
   * Share after export (Q-6 (a), D03 §C.5): the redacted text summary through the existing share, as
   * title and text only (never the share `url` field, T-73); the zip stays on the server.
   */
  async shareLogExport(id: string, bundle: ExportBundle): Promise<boolean> {
    const ok = await this.broker.share(sharePayload(id, bundle)).catch(() => false);
    log.info('diagnostics.shared', { held: !ok });
    return ok;
  }

  async setSafeMode(on: boolean): Promise<void> {
    await this.broker.setPref('safeMode', on ? '1' : '0');
    this.lifecycle.setSafeMode(on);
    this.state.update((s) => ({ ...s, safeMode: on }));
    log.info('shell.safe_mode', { on });
  }

  /** Settings → Notifications → "Send a test notification" (asks for the Android permission in context). */
  /**
   * Settings → Send a test notification. Sent as a nudge through the same quiet-hours rule apps get
   * (ADR-015 #3), so it is audible and also tests quiet hours: inside them it is held until they end.
   * (It used the silent `status` channel before, which showed quietly and ignored quiet hours.)
   */
  async testLocalNotification(now: Date = new Date()): Promise<{ shown: boolean; heldUntil: Date | null }> {
    if (!(await this.broker.notify.ensurePermission())) return { shown: false, heldUntil: null };
    const { at, held } = deliveryTime('nudges', now, this.quietHours.get());
    await this.broker.notify.schedule({ nid: 1, appId: 'shell', id: 'test', channel: 'nudges', title: 'Supra: Test notification', body: 'Notifications from Supra work.', at, deepLink: null, actions: [] });
    log.info('notify.test_local', { held });
    return { shown: true, heldUntil: held ? at : null };
  }

  async notifySubscription(): Promise<{ topic: string; url: string | null; configured: boolean } | null> {
    const deviceId = this.state.get().deviceId;
    if (!deviceId) return null;
    return this.server.notifySubscription(deviceId);
  }

  sendTestPush(): Promise<{ devices: number; sent: number; error?: string; limited?: boolean }> {
    return this.server.sendTestPush();
  }

  /** Settings → Notifications → Daily reach-out reminder. Asks Android's permission when turned on. */
  async setReachReminder(r: ReachSetting): Promise<boolean> {
    const v = validReach(r);
    if (v.on && !(await this.broker.notify.ensurePermission())) return false;
    this.reachReminder.set(v);
    await this.broker.setPref(PREF_REACH, JSON.stringify(v));
    this.reachKey = '';
    await this.aimReachReminder();
    log.info('notify.reach_setting', { on: v.on });
    return true;
  }

  /** Keeps the one pending reach-out reminder aimed at whoever has waited longest (called when Today loads). */
  async aimReachReminder(now: Date = new Date()): Promise<void> {
    const n = reachNudge(reachPiles(this.today.items.get(), now), this.reachReminder.get(), now, this.quietHours.get());
    const key = n ? `${n.personId}@${n.at.getTime()}` : 'none';
    if (key === this.reachKey) return;
    const had = this.reachKey !== '' && this.reachKey !== 'none';
    this.reachKey = key;
    const nid = nativeId('shell', REACH_ID);
    try {
      if (n) await this.broker.notify.schedule({ nid, appId: 'shell', id: REACH_ID, channel: 'nudges', title: n.title, body: n.body, at: n.at, deepLink: n.deepLink, actions: n.actions });
      else if (had || !this.reachReminder.get().on) await this.broker.notify.cancel(nid);
    } catch (err) {
      log.warn('notify.reach_failed', { error: (err as Error).message.slice(0, 120) });
    }
  }

  // --- Leave on time (ADR-020, D03 §A) ---

  /** Reads the phone-local drive times and the "Not now" choice (called with Today's first load). */
  async loadLeave(): Promise<void> {
    this.leaveTimes.set(await this.leaveDrive.all());
    this.exactDeclined.set((await this.broker.getPref(PREF_EXACT_DECLINED).catch(() => null)) === '1');
  }

  /** Sets (or, with both 0, clears) one item's drive and prep minutes; Today and the alert follow at once. False when invalid. */
  async setLeave(item: AgendaItem, times: LeaveTimes): Promise<boolean> {
    const key = leaveStoreKey(item);
    const end = stampMs(item.end) ?? startMsOf(item) ?? undefined;
    if (!(await this.leaveDrive.set(key, times, end))) return false;
    this.leaveTimes.update((m) => {
      const next = { ...m };
      if (totalMinutes(times) === null) delete next[key];
      else next[key] = { driveMin: times.driveMin, prepMin: times.prepMin };
      return next;
    });
    this.scheduleLeaveSync(0);
    return true;
  }

  async declineExactTiming(): Promise<void> {
    this.exactDeclined.set(true);
    await this.broker.setPref(PREF_EXACT_DECLINED, '1').catch(() => undefined);
  }

  exactAlarmsAllowed(): Promise<boolean> {
    return this.broker.canScheduleExactAlarms();
  }

  openExactAlarmSettings(): Promise<void> {
    return this.broker.openExactAlarmSettings().catch(() => undefined);
  }

  /** Debounced reconcile of departure alarms with Today's items and the stored drive times. */
  scheduleLeaveSync(delayMs = 1500): void {
    if (this.leaveTimer) clearTimeout(this.leaveTimer);
    this.leaveTimer = setTimeout(() => {
      this.leaveTimer = null;
      void this.syncLeave();
    }, delayMs);
  }

  /** Prunes old entries, then (re)schedules alerts for the next 48 h and cancels the ones that no longer apply. */
  async syncLeave(now: number = Date.now()): Promise<void> {
    if (!this.live.get()) return;
    if (this.leaveBusy) {
      this.leaveAgain = true;
      return;
    }
    this.leaveBusy = true;
    try {
      await this.leaveDrive.prune().catch(() => 0);
      const times = await this.leaveDrive.all();
      this.leaveTimes.set(times);
      this.leaveKeys ??= parseKeys(await this.broker.getPref(PREF_LEAVE_KEYS).catch(() => null));
      const items = this.today.items.get().filter(canLeave).map((i) => ({
        event: { key: i.id, title: i.title, startMs: startMsOf(i)!, location: i.location ?? null },
        times: times[leaveStoreKey(i)] ?? null,
      }));
      const r = await syncDepartures(this.broker.departure, items, this.leaveKeys, now);
      this.leaveKeys = r.keys;
      await this.broker.setPref(PREF_LEAVE_KEYS, JSON.stringify(r.keys)).catch(() => undefined);
      log.info('leave.synced', { scheduled: r.scheduled, cancelled: r.cancelled, inexact: r.inexact, failed: r.failed });
      await this.refreshGlanceable(times, now);
    } catch (err) {
      log.warn('leave.sync_failed', { error: (err as Error).message.slice(0, 120) });
    } finally {
      this.leaveBusy = false;
      if (this.leaveAgain) {
        this.leaveAgain = false;
        this.scheduleLeaveSync(0);
      }
    }
  }

  /**
   * Widget and chip snapshot (ADR-021): rewritten on agenda change and app resume (both reach syncLeave),
   * cleared when nothing is due. Counts only are logged, never the snapshot (T-96).
   */
  private async refreshGlanceable(times: Record<string, LeaveTimes>, nowMs: number): Promise<void> {
    try {
      const g = buildGlanceable(this.today.items.get(), new Date(nowMs), (i) => {
        const t = times[leaveStoreKey(i)];
        return t ? totalMinutes(t) : null;
      });
      if (g) await this.broker.updateGlanceable(g);
      else await this.broker.clearGlanceable();
      log.info('glanceable.synced', { shown: g ? 1 : 0 });
    } catch (err) {
      log.warn('glanceable.sync_failed', { error: (err as Error).message.slice(0, 120) });
    }
  }

  /** The opt-in "Status-bar next-up chip" (off by default, T-97). */
  async statusChipEnabled(): Promise<boolean> {
    return (await this.broker.getPref(PREF_STATUS_CHIP).catch(() => null)) === '1';
  }

  async setStatusChip(on: boolean): Promise<boolean> {
    try {
      if (on && !(await this.broker.notify.ensurePermission())) return false;
      await this.broker.setPref(PREF_STATUS_CHIP, on ? '1' : '0');
      await this.broker.setStatusChipEnabled(on);
      return true;
    } catch {
      return false;
    }
  }

  /** Navigate button and the alert's Navigate action: `google.navigation:` then the `geo:` fallback (ADR-020 #10). False when neither opened. */
  async navigateTo(location: string | null | undefined): Promise<boolean> {
    const t = navigateTargets(location ?? '');
    if (!t) return false;
    return (await this.handOff(t.primary)) || (await this.handOff(t.fallback));
  }

  /** `superapp://today/leave/<key>`: open that item's Event sheet; with `navigate`, also hand off to Maps. Waits briefly for Today's items on a cold start. */
  private openLeave(key: string, navigate: boolean): void {
    const show = (i: AgendaItem) => {
      this.eventSheet.set(i);
      if (navigate && i.location) void this.navigateTo(i.location).then((ok) => ok || showToast("Couldn't open Maps.", 'error'));
    };
    const now = this.today.items.get().find((i) => i.id === key);
    if (now) return show(now);
    let off: () => void = () => undefined;
    const timer = setTimeout(() => off(), 15_000);
    let done = false;
    off = this.today.items.subscribe((all) => {
      const i = all.find((x) => x.id === key);
      if (!i || done) return;
      done = true;
      clearTimeout(timer);
      queueMicrotask(() => off());
      show(i);
    });
  }

  /** A shell notification was tapped or one of its actions chosen. */
  private async onShellNotification(id: string, action: string, deepLink: string | null): Promise<void> {
    if (id !== REACH_ID) return;
    const personId = reachPersonOf(deepLink);
    if (!personId) return;
    const item = this.today.items.get().find((i) => i.person === personId && i.title.startsWith('Reach out to '));
    const name = item ? item.title.replace(/^Reach out to /, '') : 'this contact';
    if (action === 'logged') {
      // The only place a shell action runs: Android's notification action callback, never a URI (T-71).
      try {
        await this.logTouch(personId, 'Message', '');
        showToast(`Touch with ${name} logged.`);
        this.reachKey = '';
        await this.aimReachReminder();
      } catch (err) {
        showToast((err as Error).message || 'Could not log the touch.', 'error');
      }
      return;
    }
    // Tap or "Message": the contact sheet, ready to message and log.
    this.contactSheet.set({ personId, name, status: 'From your reach-out reminder' });
  }

  // --- links (SA-2026-005 S1) ---

  /**
   * Opens a `superapp://` link for the shell's own screens (`openedBy: 'shell'`) or Android
   * (`'android'`). A refusal is logged by the opener and shown as one toast (D03 §C.4); nothing opens.
   */
  openLink(link: string, caller: 'shell' | 'android' = 'shell'): OpenResult {
    const r = this.links.open(link, caller);
    if (r.ok || r.code === 'RATE_LIMITED') return r; // the first one is already opening
    const appId = appOfLink(link);
    const name = appId ? this.bundles.get(appId)?.manifest.name : undefined;
    if (r.code !== 'UNAVAILABLE') showToast("Supra can't open that link.", 'error');
    else if (this.state.get().safeMode) showToast("Safe mode is on, so apps can't open.", 'error', 6000, { label: 'Open Settings', run: () => this.onShowView('settings') });
    else showToast(`${name ?? 'That app'} is off. Turn it on in App manager.`, 'error', 6000, { label: 'Open App manager', run: () => this.onShowView('appmanager') });
    return r;
  }

  /** Why a link to this app cannot open now (quick add shows it), or null. */
  linkBlocked(appId: string): string | null {
    const name = this.bundles.get(appId)?.manifest.name;
    if (!name) return `${appId[0]!.toUpperCase()}${appId.slice(1)} isn't installed`;
    if (this.state.get().safeMode) return 'Safe mode is on';
    if (this.lifecycle.get(appId)?.state === 'disabled') return `${name} is off`;
    return null;
  }

  private openShellRoute(t: Extract<LinkTarget, { kind: 'shell' }>): void {
    this.onShowView('home');
    if (t.route === 'leave') return this.openLeave(t.key, t.navigate);
    if (t.route !== 'person') return;
    // Navigation only: the sheet's buttons still need a tap (T-71).
    const item = this.today.items.get().find((i) => i.person === t.personId && i.title.startsWith('Reach out to '));
    this.contactSheet.set({ personId: t.personId, name: item ? item.title.replace(/^Reach out to /, '') : 'this contact', status: 'Opened from a link' });
  }

  private inbound: string | null = null;
  private linksOpen = false;
  private booted = false;
  private lastInbound = { url: '', at: 0 };

  /** An Android `superapp://` link (cold start or while running). Held until Today is shown. */
  receiveInbound(url: string): void {
    // The launch link and a re-delivered intent can arrive twice; the second is dropped quietly.
    const now = Date.now();
    if (url === this.lastInbound.url && now - this.lastInbound.at < 2000) return;
    this.lastInbound = { url, at: now };
    if (this.linksOpen) return void this.openLink(url, 'android');
    if (this.booted && !this.state.get().user) {
      log.warn('nav.refused', { caller: 'android', target: null, pattern: null, code: 'SIGNED_OUT' });
      return void showToast('Sign in first, then open the link again.');
    }
    this.inbound = url;
  }

  /** Today is on screen (after boot or sign-in): route a link that arrived before it (§5.3 rule 8). */
  linksReady(): void {
    this.booted = true;
    this.linksOpen = true;
    const url = this.inbound;
    this.inbound = null;
    if (url) this.openLink(url, 'android');
  }

  /** Boot ended on the setup screen: a held link is dropped with a toast. */
  linksSignedOut(): void {
    this.booted = true;
    this.linksOpen = false;
    if (this.inbound) {
      this.inbound = null;
      log.warn('nav.refused', { caller: 'android', target: null, pattern: null, code: 'SIGNED_OUT' });
      showToast('Sign in first, then open the link again.');
    }
  }

  async setQuietHours(q: QuietHours): Promise<void> {
    const v = validQuietHours(q);
    this.quietHours.set(v);
    await this.broker.setPref(QUIET_PREF, JSON.stringify(v));
  }

  async setTheme(theme: ShellState['theme']): Promise<void> {
    await this.broker.setPref('theme', theme);
    this.state.update((s) => ({ ...s, theme }));
  }

  // --- consent and permissions (spec §Permissions; M4 subset with ADR-010) ---

  private askConsent(appId: string, manifest: Manifest, scope: string): Promise<void> {
    const key = `${appId}\u0000${scope}`;
    const existing = this.consentPending.get(key);
    if (existing) return existing;
    const p = new Promise<void>((resolve) => {
      this.consentQueue.push({ req: { appId, appName: manifest.name, scope }, resolve });
      if (!this.consent.get()) this.consent.set(this.consentQueue[0]?.req ?? null);
    }).finally(() => this.consentPending.delete(key));
    this.consentPending.set(key, p);
    return p;
  }

  /** Called by the consent sheet. Decision is stored before the waiting call is re-checked. */
  decideConsent(decision: Decision | 'dismiss'): void {
    const head = this.consentQueue.shift();
    if (!head) return;
    if (decision !== 'dismiss') this.grants.set(head.req.appId, head.req.scope, decision);
    log.info('consent.decided', { appId: head.req.appId, scope: head.req.scope, decision });
    head.resolve();
    this.consent.set(this.consentQueue[0]?.req ?? null);
  }

  /** The app went away while its sheet was queued: answer "not now" (no decision recorded). */
  private dismissConsent(appId: string): void {
    const keep: typeof this.consentQueue = [];
    for (const q of this.consentQueue) {
      if (q.req.appId === appId) q.resolve();
      else keep.push(q);
    }
    this.consentQueue = keep;
    if (this.consent.get()?.appId === appId) this.consent.set(keep[0]?.req ?? null);
  }

  /** Android "Share to Supra": hold it until the owner picks an app (SA-2026-004 S4). */
  async checkIncomingShare(): Promise<void> {
    const item = cleanShare(await this.broker.takeSharedContent());
    if (!item) return;
    log.info('share.received', { files: item.files.length, text: Boolean(item.text) });
    this.pendingShare.set(item);
  }

  /** Apps that declare share.receive for everything in this share (deprecated test apps excluded). */
  shareTargetsFor(item: SharedItem) {
    return shareTargets(
      [...this.bundles.values()].map((b) => b.manifest).filter((m) => isLauncherApp(m.id) && this.lifecycle.get(m.id)?.state !== 'disabled'),
      item,
    );
  }

  /** The owner chose an app: queue the share for it; it is delivered when the app is active. */
  sendShareTo(appId: string): void {
    const item = this.pendingShare.get();
    if (!item) return;
    this.pendingShare.set(null);
    this.shareQueue.set(appId, item);
    if (this.lifecycle.get(appId)?.state === 'active' && this.router.emit(appId, 'share.received', item)) this.shareQueue.delete(appId);
  }

  dismissShare(): void {
    this.pendingShare.set(null);
  }

  /** Mirror remembered decisions to the server shortly after they change (and on resume). */
  private scheduleGrantsMirror(delayMs = 1000): void {
    if (this.grantsTimer) clearTimeout(this.grantsTimer);
    this.grantsTimer = setTimeout(() => {
      this.grantsTimer = null;
      void this.mirrorGrants();
    }, delayMs);
  }

  async mirrorGrants(): Promise<void> {
    const deviceId = this.state.get().deviceId;
    if (!deviceId || !this.server.user || this.state.get().reachability.state !== 'online') return;
    await this.grantsMirror.sync(deviceId, () => this.grants.entries());
  }

  /** Phone apps from the allowlist that are installed here (Apps tab). Empty in the browser build. */
  async phoneApps(): Promise<ExternalApp[]> {
    const out: ExternalApp[] = [];
    for (const a of EXTERNAL_APPS) {
      const t = parseLaunchTarget(a.id);
      try {
        if (t && t.kind === 'package' && (await this.broker.canLaunch(t))) out.push(a);
      } catch {
        // Not visible or not installed.
      }
    }
    return out;
  }

  /** The owner taps a phone app on the Apps tab (no consent needed: the owner asked directly). */
  async openPhoneApp(id: string): Promise<boolean> {
    const t = parseLaunchTarget(id);
    if (!t || t.kind !== 'package') return false;
    const ok = await this.broker.launch(t);
    log.info('launcher.opened', { appId: 'shell', kind: 'package', target: t.app.id, launched: ok });
    return ok;
  }

  private quickAddPeopleCache: { at: number; list: Person[] } | null = null;

  /**
   * Names quick add can link ("call Ava"): core_people from the server, kept in memory for 10
   * minutes and never stored. Offline, the people already on Today's reach-outs.
   */
  async quickAddPeople(): Promise<Person[]> {
    const c = this.quickAddPeopleCache;
    if (c && Date.now() - c.at < 10 * 60_000) return c.list;
    try {
      if (this.state.get().reachability.state !== 'online') throw new Error('offline');
      const rs = await this.server.listSince('core_people', null);
      const list = rs
        .filter((r) => !r.deleted && typeof r.displayName === 'string')
        .map((r) => ({ id: r.id, displayName: String(r.displayName), emails: (Array.isArray(r.emails) ? (r.emails as { address?: unknown }[]) : []).map((e) => String(e?.address ?? '').toLowerCase()).filter(Boolean) }));
      this.quickAddPeopleCache = { at: Date.now(), list };
      return list;
    } catch {
      return this.today.items
        .get()
        .filter((i) => i.person && i.title.startsWith('Reach out to '))
        .map((i) => ({ id: i.person!, displayName: i.title.slice('Reach out to '.length) }));
    }
  }

  /**
   * Every address that is the owner's own (CA-11): the sign-in email, each sending account in the local
   * contacts_identities mirror, and each device-calendar account. Lower-cased, deduplicated.
   */
  async ownerEmails(): Promise<string[]> {
    const out = new Set<string>();
    const add = (v: unknown) => {
      const e = typeof v === 'string' ? v.trim().toLowerCase() : '';
      if (e.includes('@')) out.add(e);
    };
    add(this.state.get().user?.email);
    try {
      const { items } = await this.sync.data.list('contacts_identities', {});
      for (const r of items) if (!r.deleted) add((r as unknown as { address?: unknown }).address);
    } catch {
      /* no mirror yet: the other sources still apply */
    }
    for (const c of this.calendars.calendars.get()) add(c.account);
    return [...out];
  }

  /** Today's contact sheet: the core_people twin (local mirror first, then the server). */
  async person(id: string): Promise<CorePerson | null> {
    const local = await this.sync.data.get('core_people', id).catch(() => null);
    if (local && !local.deleted) return local as unknown as CorePerson;
    if (this.state.get().reachability.state !== 'online') return null;
    try {
      const r = await this.server.getRecord('core_people', id);
      return r && !r.deleted ? (r as unknown as CorePerson) : null;
    } catch {
      return null;
    }
  }

  /**
   * CA-14: the quick card's extras (position, company, last touchpoint, whole days to the next reach-out)
   * from the local Contacts mirror. Held in memory by the sheet only; null when Contacts is not mirrored.
   */
  async contactCard(personId: string): Promise<{ position: string; org: { id: string; title: string } | null; lastTouch: string | null; dueDays: number | null } | null> {
    try {
      const p = (await this.sync.data.get('contacts_people', personId)) as unknown as { entity?: string; job_title?: string; current_org?: string; last_touch?: string; next_touch?: string; cadence_days?: number | null; no_reach_out?: boolean } | null;
      if (!p) return null;
      let org: { id: string; title: string } | null = null;
      if (p.current_org) {
        const e = (await this.sync.data.get('contacts_entities', p.current_org).catch(() => null)) as unknown as { title?: string } | null;
        if (e?.title) org = { id: p.current_org, title: String(e.title) };
      }
      const day = /^\d{4}-\d{2}-\d{2}$/;
      const last = p.last_touch && day.test(p.last_touch) ? p.last_touch : null;
      const base = (d: string) => Date.parse(`${d}T00:00:00Z`);
      const addDaysTo = (d: string, n: number) => new Date(base(d) + n * 86_400_000).toISOString().slice(0, 10);
      const due = p.no_reach_out ? null : p.next_touch && day.test(p.next_touch) ? p.next_touch : last && p.cadence_days && p.cadence_days > 0 ? addDaysTo(last, p.cadence_days) : null;
      return { position: String(p.job_title ?? ''), org, lastTouch: last, dueDays: due ? Math.round((base(due) - base(ymd(new Date()))) / 86_400_000) : null };
    } catch {
      return null;
    }
  }

  /**
   * ADR-012 #3: log a touch from Today. It goes straight to the server route (the shell has no write
   * access to Contacts' collections), then Today refreshes so the person leaves People to reach.
   * The opId is made once per tap by the caller, so a retry of the same tap is never logged twice.
   */
  async logTouch(personId: string, kind: TouchKind, note: string, opId: string = crypto.randomUUID(), opts: { day?: string; source?: 'supra-meeting'; quiet?: boolean } = {}): Promise<void> {
    if (this.state.get().reachability.state !== 'online') await this.refreshReachability();
    if (this.state.get().reachability.state !== 'online') throw new Error('Logging a touch needs your server. Try again when you are connected.');
    try {
      await this.server.logTouch({ opId, person: personId, kind, note: note.trim().slice(0, 2000), day: opts.day ?? ymd(new Date()), ...(opts.source ? { source: opts.source } : {}) });
    } catch (err) {
      const status = (err as { status?: number }).status ?? 0;
      if (status === 0) {
        void this.refreshReachability();
        throw new Error('Logging a touch needs your server. Try again when you are connected.', { cause: err });
      }
      if (status === 429) throw new Error('Too many touches logged this hour. Try again later.', { cause: err });
      if (status === 404) throw new Error('This contact is no longer in Contacts.', { cause: err });
      throw err;
    }
    log.info('today.touch_logged', { kind });
    if (opts.quiet) return;
    await this.sync.refresh('core_agenda').catch(() => []);
    await this.today.reload();
  }

  // --- CA-12 / CA-14c: who a calendar event involves, held in memory for 10 minutes, never stored or logged.
  private meetingPeopleCache = new Map<string, { at: number; ids: string[] }>();
  private meetingLogBusy = false;

  /** Contact ids on one event: matched attendees who have not declined, plus people linked on the item (CA-10). */
  private async contactsOf(item: AgendaItem, people: Person[], own: string[]): Promise<string[]> {
    const hit = this.meetingPeopleCache.get(item.id);
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.ids;
    const ids = new Set(peopleOf(item));
    if (item.source_app === 'calendar') {
      const rows = matchAttendees(await this.calendars.attendees(item), people, own);
      for (const r of rows) if (r.contact && r.status !== 'Declined') ids.add(r.contact.id);
    }
    const out = [...ids];
    this.meetingPeopleCache.set(item.id, { at: Date.now(), ids: out });
    return out;
  }

  /** Item id → contact ids, for the events worth knowing about on Today (CA-14c) and for the meeting log. */
  async meetingPeople(items: readonly AgendaItem[], fromMs: number, toMs: number): Promise<Record<string, string[]>> {
    const wanted = items
      .filter((i) => i.kind === 'event' && !i.all_day && !i.deleted)
      .filter((i) => {
        const s = stampMs(i.start);
        return s !== null && s >= fromMs && s <= toMs;
      })
      .slice(0, 80);
    if (!wanted.length) return {};
    const needs = wanted.some((i) => i.source_app === 'calendar');
    const [people, own] = needs ? await Promise.all([this.quickAddPeople().catch(() => []), this.ownerEmails()]) : [[], []];
    const out: Record<string, string[]> = {};
    for (const i of wanted) {
      const ids = await this.contactsOf(i, people, own);
      if (ids.length) out[i.id] = ids;
    }
    return out;
  }

  /**
   * CA-12: log a `Meeting` for every matched contact on events that have ended. Idempotent: a phone-local
   * ledger plus a deterministic server opId (the server answers `duplicate` for an interaction it already has).
   * Sends only the contact id, the day and a title of at most 80 characters.
   */
  async runMeetingLog(): Promise<number> {
    if (this.meetingLogBusy || this.state.get().reachability.state !== 'online') return 0;
    this.meetingLogBusy = true;
    let done = 0;
    try {
      const nowMs = Date.now();
      const items = this.today.items.get();
      const ids = await this.meetingPeople(items, nowMs - LOOKBACK_MS - 86_400_000, nowMs);
      const events = meetingEvents(items, (i) => ids[i.id] ?? [], nowMs);
      const ledger = parseLedger(await this.broker.getPref(PREF_MEETING_LEDGER).catch(() => null));
      const plan = planMeetingLog(events, new Set(ledger));
      this.manualMeetings.set(Object.fromEntries(plan.manual.map((m) => [m.eventId, m.count])));
      const keys: string[] = [];
      for (const w of plan.writes.slice(0, 20)) {
        try {
          await this.logTouch(w.entity, 'Meeting', w.summary, opIdOf(w.key), { day: w.occurred_on, source: w.source, quiet: true });
          keys.push(w.key);
          done++;
        } catch (err) {
          const status = (err as { status?: number; cause?: { status?: number } }).status ?? (err as { cause?: { status?: number } }).cause?.status ?? 0;
          if (status === 404 || status === 400) keys.push(w.key); // gone or refused for good: never retry
          else break; // offline or rate-limited: try again next time
        }
      }
      if (keys.length) await this.broker.setPref(PREF_MEETING_LEDGER, JSON.stringify(addToLedger(ledger, keys))).catch(() => undefined);
      if (done) {
        log.info('today.meetings_logged', { count: done });
        await this.sync.refresh('core_agenda').catch(() => []);
        await this.today.reload();
      }
    } catch {
      /* best effort: the next sync or open tries again */
    } finally {
      this.meetingLogBusy = false;
    }
    return done;
  }

  /** Over-cap events (more than 12 matched contacts): event id → how many are still unlogged. */
  readonly manualMeetings: Writable<Record<string, number>> = writable({});

  /** The 1-tap "Log meeting for N contacts" button (CA-12): logs every matched contact on this finished event. */
  async logMeetingForAll(item: AgendaItem): Promise<number> {
    const ref = eventRef(item);
    const startMs = stampMs(item.start);
    if (!ref || startMs === null) return 0;
    const [people, own] = await Promise.all([this.quickAddPeople().catch(() => []), this.ownerEmails()]);
    const ids = await this.contactsOf(item, people, own);
    const day = ymd(new Date(startMs));
    const ledger = parseLedger(await this.broker.getPref(PREF_MEETING_LEDGER).catch(() => null));
    const have = new Set(ledger);
    const keys: string[] = [];
    let done = 0;
    try {
      for (const p of ids) {
        const key = meetingKey(ref.eventId, day, p);
        if (have.has(key)) continue;
        await this.logTouch(p, 'Meeting', sanitizeTitle(item.title), opIdOf(key), { day, source: 'supra-meeting', quiet: true });
        keys.push(key);
        done++;
      }
    } finally {
      if (keys.length) await this.broker.setPref(PREF_MEETING_LEDGER, JSON.stringify(addToLedger(ledger, keys))).catch(() => undefined);
      const m = { ...this.manualMeetings.get() };
      delete m[ref.eventId];
      this.manualMeetings.set(m);
    }
    if (done) {
      await this.sync.refresh('core_agenda').catch(() => []);
      await this.today.reload();
    }
    return done;
  }

  /** ADR-012 #4: open a hand-off link (sms:, tel:, mailto:, https://wa.me...). Logs the scheme only, never the address. */
  async handOff(url: string): Promise<boolean> {
    const t = parseLaunchTarget(url);
    if (!t || t.kind !== 'url') return false;
    const ok = await this.broker.launch(t).catch(() => false);
    log.info('launcher.opened', { appId: 'shell', kind: 'url', scheme: t.scheme, launched: ok });
    return ok;
  }

  /**
   * The swipe-to-resolve tick; silent in the browser and when haptics fail. Medium, not light: the
   * plugin's light impact is a 50 ms pulse at low amplitude, which the Pixel did not render (D10).
   */
  tick(): void {
    void this.broker.haptics('medium').catch(() => undefined);
  }

  /** Permissions centre → Reset all for this app: forget every decision and end its session. */
  resetAllGrants(appId: string): void {
    for (const g of this.grants.entries()) if (g.appId === appId) this.grants.delete(g.appId, g.scope);
    log.info('consent.reset_all', { appId });
    const st = this.lifecycle.get(appId)?.state;
    if (st === 'active' || st === 'suspended') {
      this.lifecycle.close(appId, 'permission_revoked');
      this.onAppClosed(appId);
    }
  }

  /** Settings → Permissions: forget a decision and end the app's session so it takes effect now. */
  resetGrant(appId: string, scope: string): void {
    this.grants.delete(appId, scope);
    log.info('consent.reset', { appId, scope });
    if (this.lifecycle.get(appId)?.state === 'active' || this.lifecycle.get(appId)?.state === 'suspended') {
      this.lifecycle.close(appId, 'permission_revoked');
      this.onAppClosed(appId);
    }
  }

  /**
   * Point an app at a route before it opens (cold start reads it from `app.getContext`), and tell an
   * already-running app opened by a link to go there (`app.navigate { route, openedBy }`).
   */
  routeTo(appId: string, route = '/', openedBy?: Caller): boolean {
    return this.contexts.routeTo(appId, route, openedBy);
  }


  /**
   * Android Back while `appId` is in front: if it asked for Back, send it `app.back` and return true
   * (it goes back one of its own screens); otherwise return false and the shell closes it (SA-U4).
   */
  backToApp(appId: string): boolean {
    return this.backRouting.route(appId, this.lifecycle.get(appId)?.state, (a, t, p) => this.router.emit(a, t, p));
  }

  statuses(fn: (s: readonly AppStatus[]) => void): () => void {
    return this.lifecycle.subscribe(fn);
  }
}

function parseKeys(raw: string | null): string[] {
  try {
    const v: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 500) : [];
  } catch {
    return [];
  }
}

function parseDisabled(raw: string | null): string[] {
  try {
    const v: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 100) : [];
  } catch {
    return [];
  }
}

function serverRef(b: InstalledBundle): BundleRef {
  return { manifest: b.manifest, source: 'server', base: `/installed/${b.manifest.id}/${b.manifest.version}/`, loadHtml: b.loadHtml };
}

export function syncStatus(r: Reachability): SyncStatus {
  if (r.state === 'online') return { label: 'Synced', detail: `Server reachable (${r.ms} ms)` };
  if (r.state === 'error') return { label: 'Error', detail: r.message };
  return { label: 'Offline', detail: offlineDetail(r.reason) };
}
