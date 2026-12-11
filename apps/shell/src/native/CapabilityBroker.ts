/**
 * The only module that imports Capacitor plugins (spec implementation note 2; enforced by ESLint
 * `no-restricted-imports`). Every native call goes through here so that:
 *   - subapps never touch the device directly,
 *   - the same shell runs on web (E2E, dev) and on other form factors with capabilities discovered,
 *     not assumed (spec principle "device-agnostic contracts").
 */
import { Capacitor, registerPlugin, SystemBars, SystemBarsStyle } from '@capacitor/core';
import type { Attendee, DeviceCalendar, DeviceEvent } from '../calendar/device.ts';
import type { NetworkState } from '../core/reachability.ts';
import { App } from '@capacitor/app';
import { AppLauncher } from '@capacitor/app-launcher';
import { Device } from '@capacitor/device';
import { Geolocation } from '@capacitor/geolocation';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Share } from '@capacitor/share';
import { Contacts } from '@capacitor-community/contacts';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { Network } from '@capacitor/network';
import { Preferences } from '@capacitor/preferences';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite';
import type { Capabilities, FormFactor, HealthBucket, HealthReadMetric, HealthUnavailableReason, HealthWriteRecord, HealthWriteType } from '@superapp/contracts';
import type { SqlDatabase } from '../sync/sqlite-kv.ts';
import type { DevicePort, HealthPort } from '../bridge/device-handlers.ts';
import type { LaunchTarget } from '../launcher/external.ts';
import { DevicePermissionError, type RawContact, type RawPosition } from '../device/sensors.ts';
import { CHANNELS } from '../notify/policy.ts';
import type { NativeNotification, NotifyPort } from '../notify/handlers.ts';
import { sanitizeGlanceable, type GlanceableUpdate } from '../today/snapshot.ts';
import { departureNid, type DeparturePayload, type DeparturePort } from '../notify/departure.ts';

/**
 * In-repo Kotlin plugin (apps/shell/android/app/src/main/java/dev/superapp/shell/HealthConnectPlugin.kt,
 * ADR-010). Permission names are Health Connect's without the `android.permission.health.` prefix;
 * the plugin refuses any name outside its fixed allow-list.
 */
interface HealthConnectNative {
  status(): Promise<{ sdkStatus: 'available' | 'unavailable' | 'update_required'; granted: string[] }>;
  requestHealthPermissions(o: { permissions: string[] }): Promise<{ granted: string[] }>;
  aggregate(o: { metrics: HealthReadMetric[]; start: string; end: string; bucket: 'day' | 'none' }): Promise<{ buckets: HealthBucket[] }>;
  insert(o: { records: HealthWriteRecord[] }): Promise<{ written: number }>;
  delete(o: { type: HealthWriteType; clientIds: string[] }): Promise<{ deleted: number }>;
  /** Health Connect's own settings (manage or revoke), or its Play Store page when it must be installed/updated. */
  openSettings(): Promise<void>;
}
const HealthConnect = registerPlugin<HealthConnectNative>('HealthConnect');

/**
 * In-repo Kotlin plugin (ShareInPlugin.kt, SA-2026-004 S4): holds the last Android SEND intent
 * ("Share to Supra") until the shell takes it. Files arrive as base64, at most 10 and 25 MB each.
 */
interface ShareInNative {
  take(): Promise<{ share: { text?: string; subject?: string; files?: { name?: string; mime?: string; dataBase64: string }[] } | null }>;
}
const ShareIn = registerPlugin<ShareInNative>('ShareIn');

/** In-repo Kotlin plugin (DeviceCalendarPlugin.kt, ADR-013 #2): read-only phone calendars. */
interface DeviceCalendarNative {
  status(): Promise<{ granted: boolean }>;
  request(): Promise<{ granted: boolean }>;
  calendars(): Promise<{ calendars: DeviceCalendar[] }>;
  events(o: { from: number; to: number; calendarIds: string[] }): Promise<{ events: DeviceEvent[] }>;
  open(o: { eventId: string; begin: number }): Promise<{ opened: boolean }>;
  attendees(o: { eventId: string }): Promise<{ attendees: Attendee[] }>;
}
const DeviceCalendarPlugin = registerPlugin<DeviceCalendarNative>('DeviceCalendar');

/**
 * In-repo Kotlin plugin (NetworkPathPlugin.kt, P2-1 reachability fast-fail): is any network up, and
 * is a VPN (Tailscale) one of them? Interface state only.
 */
interface NetworkPathNative {
  status(): Promise<{ up: boolean; vpn: boolean }>;
}
const NetworkPath = registerPlugin<NetworkPathNative>('NetworkPath');

/**
 * In-repo Kotlin plugin (DepartureAlarmPlugin.kt, ADR-020 #5-#8): departure alerts posted by an
 * AlarmManager receiver so they can carry a public (lock-screen) version and a timeout.
 */
interface DepartureAlarmNative {
  canScheduleExactAlarms(): Promise<{ granted: boolean }>;
  openExactAlarmSettings(): Promise<void>;
  scheduleDeparture(p: DeparturePayload): Promise<{ exact: boolean }>;
  cancelDeparture(o: { key: string; nid: number }): Promise<void>;
}
const DepartureAlarm = registerPlugin<DepartureAlarmNative>('DepartureAlarm');

/**
 * In-repo Kotlin plugin (GlanceablePlugin.kt, ADR-021): the plaintext 4-field snapshot for the home-screen
 * widget and the opt-in status chip. No network; nothing but the allowlisted fields crosses.
 */
interface GlanceableNative {
  updateGlanceableSnapshot(o: { nextTitle: string; timeLabel: string; leaveBy: string | null; updatedAt: string; startMs: number }): Promise<void>;
  clearGlanceableSnapshot(): Promise<void>;
  setStatusChipEnabled(o: { enabled: boolean }): Promise<void>;
}
const Glanceable = registerPlugin<GlanceableNative>('Glanceable');

export interface CalendarPort {
  /** False in the browser build: phone calendars exist only in the Android app. */
  available: boolean;
  granted(): Promise<boolean>;
  /** Asks READ_CALENDAR (only from Settings, when the owner turns calendars on). */
  request(): Promise<boolean>;
  calendars(): Promise<DeviceCalendar[]>;
  events(from: number, to: number, calendarIds: string[]): Promise<DeviceEvent[]>;
  open(eventId: string, begin: number): Promise<boolean>;
  /** Who is invited to one event (read on demand, never stored). */
  attendees(eventId: string): Promise<Attendee[]>;
}

export interface DeviceSummary {
  name: string;
  model: string;
  osVersion: string;
  webViewVersion: string;
  platform: 'android' | 'web';
}

export interface NetworkSummary {
  connected: boolean;
  type: string;
}

export class CapabilityBroker {
  /** Web fallback for secrets keeps them in memory only; nothing sensitive goes to localStorage. */
  private memorySecrets = new Map<string, string>();

  get platform(): 'android' | 'web' {
    return Capacitor.getPlatform() === 'android' ? 'android' : 'web';
  }

  get isNative(): boolean {
    return Capacitor.isNativePlatform();
  }

  formFactor(): FormFactor {
    // v1 ships the phone shell; a TV build reports 'tv' from its own broker (spec §Scope).
    return 'phone';
  }

  async device(): Promise<DeviceSummary> {
    const info = await Device.getInfo();
    return {
      name: info.name ?? info.model,
      model: info.model,
      osVersion: info.osVersion,
      webViewVersion: info.webViewVersion,
      platform: this.platform,
    };
  }

  async network(): Promise<NetworkSummary> {
    const s = await Network.getStatus();
    return { connected: s.connected, type: s.connectionType };
  }

  /**
   * Interface state for the reachability pre-check (P2-1). On Android it counts any network, validated
   * or not, and reports the VPN; the browser build knows only navigator.onLine and never the VPN.
   */
  async networkState(): Promise<NetworkState> {
    if (this.isNative) {
      const s = await NetworkPath.status();
      return { connected: s.up, vpn: s.vpn };
    }
    return { connected: (await Network.getStatus()).connected, vpn: null };
  }

  /**
   * Status and navigation bar icons for the palette on screen (P2-1). The bars themselves are
   * transparent (edge-to-edge); the page paints --color-system-bars behind them (V-4: #1A1E17 Veridian,
   * #000000 Obsidian, #F5F7FA Light), so only the icon style is native. `dark` is true for both dark themes.
   */
  async setSystemBarsDark(dark: boolean): Promise<void> {
    if (!this.isNative) return;
    await SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light });
  }

  async onNetworkChange(fn: (s: NetworkSummary) => void): Promise<() => void> {
    const h = await Network.addListener('networkStatusChange', (s) => fn({ connected: s.connected, type: s.connectionType }));
    return () => void h.remove();
  }

  async onResume(fn: () => void): Promise<() => void> {
    if (!this.isNative) {
      const listener = () => document.visibilityState === 'visible' && fn();
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    }
    const h = await App.addListener('resume', fn);
    return () => void h.remove();
  }

  /**
   * Inbound `superapp://` links (SA-2026-005 M5-07): the link that started Supra, then each new one
   * (the main activity is singleTask, so Android delivers them as new intents). Browser builds have
   * no Android: dev and the hermetic E2E simulate a link with a `superapp:link` window event.
   */
  async onAppUrlOpen(fn: (url: string) => void): Promise<() => void> {
    if (!this.isNative) {
      const listener = (e: Event) => {
        const url = (e as CustomEvent<unknown>).detail;
        if (typeof url === 'string') fn(url);
      };
      window.addEventListener('superapp:link', listener);
      return () => window.removeEventListener('superapp:link', listener);
    }
    const h = await App.addListener('appUrlOpen', (e) => fn(e.url));
    const launch = await App.getLaunchUrl().catch(() => undefined);
    if (launch?.url) fn(launch.url);
    return () => void h.remove();
  }

  async onBackButton(fn: () => void): Promise<() => void> {
    if (!this.isNative) return () => undefined;
    const h = await App.addListener('backButton', fn);
    return () => void h.remove();
  }

  /** What exists on this hardware (not what any app is granted). `health` is refreshed by health.status(). */
  private healthAvailable = false;

  deviceCapabilities(): Capabilities['device'] {
    const native = this.isNative;
    return {
      health: native && this.healthAvailable,
      location: native || (typeof navigator !== 'undefined' && 'geolocation' in navigator),
      contacts: native,
      haptics: native,
      battery: true,
      network: true,
      camera: native,
      notifications: native,
    };
  }

  // Secrets: Android Keystore-backed on device (spec §Security).
  async getSecret(key: string): Promise<string | null> {
    if (!this.isNative) return this.memorySecrets.get(key) ?? null;
    const v = await SecureStorage.get(key);
    return typeof v === 'string' ? v : null;
  }

  async setSecret(key: string, value: string): Promise<void> {
    if (!this.isNative) {
      this.memorySecrets.set(key, value);
      return;
    }
    await SecureStorage.set(key, value);
  }

  async removeSecret(key: string): Promise<void> {
    if (!this.isNative) {
      this.memorySecrets.delete(key);
      return;
    }
    await SecureStorage.remove(key);
  }

  // Non-sensitive preferences (server URL, theme, safe mode).
  async getPref(key: string): Promise<string | null> {
    return (await Preferences.get({ key })).value;
  }

  async setPref(key: string, value: string): Promise<void> {
    await Preferences.set({ key, value });
  }

  /**
   * Opens the encrypted on-device SQLite database for the sync mirror and outbox (ADR-004,
   * HB-DATA-02). The passphrase is random, generated once, and held by the plugin in Android
   * Keystore-backed storage; it never leaves the device. Returns null on web (IndexedDB is used).
   */
  async openDatabase(name = 'superapp'): Promise<SqlDatabase | null> {
    if (!this.isNative) return null;
    const sqlite = new SQLiteConnection(CapacitorSQLite);
    if (!(await sqlite.isSecretStored()).result) {
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      await sqlite.setEncryptionSecret(Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(''));
    }
    const consistent = (await sqlite.checkConnectionsConsistency()).result;
    const exists = (await sqlite.isConnection(name, false)).result;
    const db = consistent && exists ? await sqlite.retrieveConnection(name, false) : await sqlite.createConnection(name, true, 'secret', 1, false);
    await db.open();
    return {
      execute: async (sql) => {
        await db.execute(sql, false);
      },
      query: async <T>(sql: string, values: unknown[] = []) => ((await db.query(sql, values)).values ?? []) as T[],
      executeSet: async (set) => {
        await db.executeSet(set.map((x) => ({ statement: x.statement, values: x.values })), true);
      },
    };
  }

  // Health Connect (ADR-010). On web (dev, E2E) it reports unsupported.
  readonly health: HealthPort = {
    status: async () => {
      if (!this.isNative) return { available: false, reason: 'unsupported' as HealthUnavailableReason, granted: [] };
      const s = await HealthConnect.status();
      this.healthAvailable = s.sdkStatus === 'available';
      if (s.sdkStatus === 'available') return { available: true, granted: s.granted };
      return { available: false, reason: (s.sdkStatus === 'update_required' ? 'update_required' : 'not_installed') as HealthUnavailableReason, granted: [] };
    },
    requestPermissions: async (permissions) => (await HealthConnect.requestHealthPermissions({ permissions })).granted,
    aggregate: async (metrics, start, end, bucket) => (await HealthConnect.aggregate({ metrics, start, end, bucket })).buckets,
    insert: async (records) => (await HealthConnect.insert({ records })).written,
    delete: async (type, clientIds) => (await HealthConnect.delete({ type, clientIds })).deleted,
  };

  async openHealthSettings(): Promise<void> {
    if (this.isNative) await HealthConnect.openSettings();
  }

  async haptics(style: 'light' | 'medium' | 'heavy'): Promise<void> {
    if (!this.isNative) return;
    await Haptics.impact({ style: style === 'heavy' ? ImpactStyle.Heavy : style === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light });
  }

  async battery(): Promise<{ level: number | null; charging: boolean | null }> {
    try {
      const b = await Device.getBatteryInfo();
      return { level: typeof b.batteryLevel === 'number' ? Math.round(b.batteryLevel * 100) / 100 : null, charging: typeof b.isCharging === 'boolean' ? b.isCharging : null };
    } catch {
      return { level: null, charging: null };
    }
  }

  /**
   * External apps and URLs (SA-2026-004 §4.3). Targets are validated by parseLaunchTarget before
   * they get here. The browser build cannot launch phone apps; it reports them as not installed.
   */
  async canLaunch(t: LaunchTarget): Promise<boolean> {
    if (!this.isNative) return t.kind === 'url';
    if (t.kind === 'url') return true;
    return (await AppLauncher.canOpenUrl({ url: t.package })).value;
  }

  async launch(t: LaunchTarget): Promise<boolean> {
    if (!this.isNative) {
      if (t.kind !== 'url') return false;
      window.open(t.url, '_blank', 'noopener,noreferrer');
      return true;
    }
    return (await AppLauncher.openUrl({ url: t.kind === 'package' ? t.package : t.url })).completed;
  }

  /**
   * One location fix (SA-2026-004 S2). The Android permission is asked here, at the moment of use,
   * after the Supra consent sheet; coarse-only permission is accepted. Precision is decided by the
   * handler (shapeLocation), never here.
   */
  async location(highAccuracy: boolean): Promise<RawPosition> {
    if (this.isNative) {
      let p = await Geolocation.checkPermissions();
      if (p.location !== 'granted' && p.coarseLocation !== 'granted') p = await Geolocation.requestPermissions({ permissions: highAccuracy ? ['location', 'coarseLocation'] : ['coarseLocation'] });
      if (p.location !== 'granted' && p.coarseLocation !== 'granted') throw new DevicePermissionError('location');
    }
    try {
      const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: highAccuracy, timeout: 15_000, maximumAge: 60_000 });
      return { lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy, timestamp: pos.timestamp };
    } catch (err) {
      // The browser reports a denied prompt as an error with code 1 (PERMISSION_DENIED).
      if ((err as { code?: unknown }).code === 1 || /denied/i.test((err as Error).message)) throw new DevicePermissionError('location');
      throw err;
    }
  }

  /** The address book, read-only (names, phones, emails). Not available in the browser build. */
  async contacts(): Promise<RawContact[] | null> {
    if (!this.isNative) return null;
    let p = await Contacts.checkPermissions();
    if (p.contacts !== 'granted' && p.contacts !== 'limited') p = await Contacts.requestPermissions();
    if (p.contacts !== 'granted' && p.contacts !== 'limited') throw new DevicePermissionError('contacts');
    const r = await Contacts.getContacts({ projection: { name: true, phones: true, emails: true } });
    return r.contacts.map((c) => ({
      id: c.contactId,
      name: c.name?.display ?? ([c.name?.given, c.name?.family].filter(Boolean).join(' ') || null),
      phones: (c.phones ?? []).map((x) => x.number),
      emails: (c.emails ?? []).map((x) => x.address),
    }));
  }

  // --- notifications (ADR-015) ---

  private channelsReady: Promise<void> | null = null;
  private registeredActionTypes = new Set<string>();
  /** Browser build: notifications are shown as toasts by the shell (set by Shell). */
  webNotify: (n: NativeNotification) => void = () => undefined;

  /** Shell-owned Android channels; lock-screen visibility private on all of them (ADR-015 #2, #5). */
  private ensureChannels(): Promise<void> {
    if (!this.isNative) return Promise.resolve();
    this.channelsReady ??= (async () => {
      for (const c of CHANNELS) await LocalNotifications.createChannel({ id: c.id, name: c.name, description: c.description, importance: c.importance, visibility: 0, vibration: c.importance >= 3 });
    })();
    return this.channelsReady;
  }

  readonly notify: NotifyPort = {
    ensurePermission: async () => {
      if (!this.isNative) return true;
      await this.ensureChannels();
      let p = await LocalNotifications.checkPermissions();
      if (p.display === 'prompt' || p.display === 'prompt-with-rationale') p = await LocalNotifications.requestPermissions();
      return p.display === 'granted';
    },
    schedule: async (n) => {
      if (!this.isNative) {
        const delay = Math.max(0, n.at.getTime() - Date.now());
        setTimeout(() => this.webNotify(n), Math.min(delay, 2 ** 31 - 1));
        return;
      }
      await this.ensureChannels();
      let actionTypeId: string | undefined;
      if (n.actions.length) {
        actionTypeId = `${n.appId}.${n.actions.map((a) => a.id).join('.')}`;
        if (!this.registeredActionTypes.has(actionTypeId)) {
          await LocalNotifications.registerActionTypes({ types: [{ id: actionTypeId, actions: n.actions.map((a) => ({ id: a.id, title: a.label })) }] });
          this.registeredActionTypes.add(actionTypeId);
        }
      }
      await LocalNotifications.schedule({
        notifications: [
          {
            id: n.nid,
            title: n.title,
            body: n.body,
            channelId: n.channel,
            schedule: n.at.getTime() > Date.now() + 1000 ? { at: n.at, allowWhileIdle: true } : undefined,
            actionTypeId,
            extra: { appId: n.appId, id: n.id, deepLink: n.deepLink },
          },
        ],
      });
    },
    cancel: async (nid) => {
      if (this.isNative) await LocalNotifications.cancel({ notifications: [{ id: nid }] });
    },
  };

  // --- departure alerts (ADR-020) ---

  /**
   * Whether Android lets Supra set exact alarms ("Alarms & reminders"). False in the browser build, and
   * false when the check fails, so scheduling degrades to inexact instead of throwing (T-88).
   */
  async canScheduleExactAlarms(): Promise<boolean> {
    if (!this.isNative) return false;
    try {
      return (await DepartureAlarm.canScheduleExactAlarms()).granted;
    } catch {
      return false;
    }
  }

  /** The system "Alarms & reminders" page for Supra (API 31+); a no-op in the browser build. */
  async openExactAlarmSettings(): Promise<void> {
    if (this.isNative) await DepartureAlarm.openExactAlarmSettings();
  }

  /** Browser build: timers stand in for AlarmManager so the E2E and desktop preview can see an alert. */
  private webDepartureTimers = new Map<string, ReturnType<typeof setTimeout>>();

  readonly departure: DeparturePort = {
    canScheduleExactAlarms: () => this.canScheduleExactAlarms(),
    scheduleDeparture: async (p) => {
      if (!this.isNative) {
        clearTimeout(this.webDepartureTimers.get(p.key));
        const delay = Math.min(Math.max(0, p.fireMs - Date.now()), 2 ** 31 - 1);
        this.webDepartureTimers.set(
          p.key,
          setTimeout(() => {
            this.webDepartureTimers.delete(p.key);
            if (Date.now() >= p.startMs) return;
            this.webNotify({ nid: p.nid, appId: 'shell', id: `leave:${p.key}`, channel: p.channel, title: p.title, body: p.body, at: new Date(p.fireMs), deepLink: p.openLink, actions: [] });
          }, delay),
        );
        return { exact: false };
      }
      return DepartureAlarm.scheduleDeparture(p);
    },
    cancelDeparture: async (key) => {
      if (!this.isNative) {
        clearTimeout(this.webDepartureTimers.get(key));
        this.webDepartureTimers.delete(key);
        return;
      }
      await DepartureAlarm.cancelDeparture({ key, nid: departureNid(key) });
    },
  };

  // --- glanceable widget and status chip (ADR-021) ---

  /** Writes the minimal snapshot, refreshes the widget and, if opted in, the chip. No-op in the browser build. */
  async updateGlanceable(u: GlanceableUpdate): Promise<void> {
    if (!this.isNative) return;
    const s = sanitizeGlanceable(u.snapshot);
    await Glanceable.updateGlanceableSnapshot({ nextTitle: s.nextTitle, timeLabel: s.timeLabel, leaveBy: s.leaveBy ?? null, updatedAt: s.updatedAt, startMs: u.startMs });
  }

  /** Wipes the snapshot, cancels the chip and resets the widget to its empty state (no block due, sign-out). */
  async clearGlanceable(): Promise<void> {
    if (!this.isNative) return;
    await Glanceable.clearGlanceableSnapshot();
  }

  /** Opt-in status-bar chip (off by default, T-97). Turning it off removes it. */
  async setStatusChipEnabled(enabled: boolean): Promise<void> {
    if (!this.isNative) return;
    await Glanceable.setStatusChipEnabled({ enabled });
  }

  // --- phone calendars (ADR-013 #2, R3 S1) ---
  readonly calendar: CalendarPort = {
    available: this.isNative,
    granted: async () => (this.isNative ? (await DeviceCalendarPlugin.status()).granted : false),
    request: async () => (this.isNative ? (await DeviceCalendarPlugin.request()).granted : false),
    calendars: async () => (this.isNative ? (await DeviceCalendarPlugin.calendars()).calendars : []),
    events: async (from, to, calendarIds) => (this.isNative && calendarIds.length ? (await DeviceCalendarPlugin.events({ from, to, calendarIds })).events : []),
    open: async (eventId, begin) => (this.isNative ? (await DeviceCalendarPlugin.open({ eventId, begin })).opened : false),
    attendees: async (eventId) => (this.isNative ? (await DeviceCalendarPlugin.attendees({ eventId })).attendees : []),
  };

  // --- share (SA-2026-004 S4) ---

  /** Android's share sheet; the browser's Web Share where it exists. Returns false if nothing could share. */
  async share(s: { title?: string; text?: string; url?: string }): Promise<boolean> {
    if (this.isNative) {
      await Share.share({ title: s.title, text: s.text, url: s.url, dialogTitle: s.title });
      return true;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share(s);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  /** The last "Share to Supra" from Android, once (null in the browser build or when there is none). */
  async takeSharedContent(): Promise<unknown> {
    if (!this.isNative) return null;
    try {
      return (await ShareIn.take()).share;
    } catch {
      return null;
    }
  }

  /** A notification was tapped (`action` = 'tap') or one of its actions chosen. */
  async onNotificationAction(fn: (e: { appId: string; id: string; action: string; deepLink: string | null }) => void): Promise<() => void> {
    if (!this.isNative) return () => undefined;
    const h = await LocalNotifications.addListener('localNotificationActionPerformed', (a) => {
      const x = (a.notification.extra ?? {}) as { appId?: string; id?: string; deepLink?: string | null };
      if (typeof x.appId === 'string' && typeof x.id === 'string') fn({ appId: x.appId, id: x.id, action: a.actionId, deepLink: x.deepLink ?? null });
    });
    return () => void h.remove();
  }

  /** The subset of the broker the device.* bridge handlers use. */
  devicePort(): DevicePort {
    return {
      health: this.health,
      haptics: (s) => this.haptics(s),
      info: async () => ({ ...(await this.device()), formFactor: this.formFactor() }),
      battery: () => this.battery(),
      network: () => this.network(),
      canLaunch: (t) => this.canLaunch(t),
      launch: (t) => this.launch(t),
      location: (high) => this.location(high),
      contacts: () => this.contacts(),
    };
  }
}
