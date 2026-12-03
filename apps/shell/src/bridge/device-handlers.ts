/**
 * device.* handlers that are live before the rest of M4: Health Connect (ADR-010) and haptics.
 * Pure logic over a `DevicePort` (implemented by the CapabilityBroker), so it is unit-tested
 * without Android. Access is logged with app id, method and metric names, never with values
 * (HB-DATA-03: health readings are sensitive and stay out of logs).
 */
import {
  HEALTH_MAX_RANGE_DAYS,
  HEALTH_READ_METRICS,
  HEALTH_READ_PERMISSION,
  HEALTH_WRITE_PERMISSION,
  HEALTH_WRITE_TYPES,
  declaredScopes,
  type HealthBucket,
  type HealthReadMetric,
  type HealthStatus,
  type HealthUnavailableReason,
  type HealthWriteRecord,
  type HealthWriteType,
  type MethodName,
} from '@superapp/contracts';
import type { Logger } from '../core/logger.ts';
import { ShellError, type Handler } from './types.ts';
import { parseLaunchTarget, type LaunchTarget } from '../launcher/external.ts';
import { ContactsQueryError, DevicePermissionError, selectContacts, shapeLocation, type RawContact, type RawPosition } from '../device/sensors.ts';

/** Native side, in Health Connect terms (permission names without the `android.permission.health.` prefix). */
export interface HealthPort {
  status(): Promise<{ available: boolean; reason?: HealthUnavailableReason; granted: string[] }>;
  requestPermissions(permissions: string[]): Promise<string[]>;
  aggregate(metrics: HealthReadMetric[], start: string, end: string, bucket: 'day' | 'none'): Promise<HealthBucket[]>;
  insert(records: HealthWriteRecord[]): Promise<number>;
  delete(type: HealthWriteType, clientIds: string[]): Promise<number>;
}

export interface DevicePort {
  health: HealthPort;
  haptics(style: 'light' | 'medium' | 'heavy'): Promise<void>;
  info(): Promise<{ name: string; model: string; osVersion: string; webViewVersion: string; platform: string; formFactor: string }>;
  battery(): Promise<{ level: number | null; charging: boolean | null }>;
  network(): Promise<{ connected: boolean; type: string }>;
  canLaunch(t: LaunchTarget): Promise<boolean>;
  launch(t: LaunchTarget): Promise<boolean>;
  /** Throws DevicePermissionError when the Android permission is off. */
  location(highAccuracy: boolean): Promise<RawPosition>;
  /** null when this device has no address book (browser build). */
  contacts(): Promise<RawContact[] | null>;
}

const PERMISSION_HELP: Record<DevicePermissionError['permission'], string> = {
  location: 'Location is off for Supra in Android. Turn it on in Android Settings → Apps → Supra → Permissions → Location.',
  contacts: 'Contacts access is off for Supra in Android. Turn it on in Android Settings → Apps → Supra → Permissions → Contacts.',
};

export function toStatus(s: { available: boolean; reason?: HealthUnavailableReason; granted: string[] }): HealthStatus {
  const g = new Set(s.granted);
  return {
    available: s.available,
    ...(s.reason ? { reason: s.reason } : {}),
    granted: {
      read: HEALTH_READ_METRICS.filter((m) => g.has(HEALTH_READ_PERMISSION[m])),
      write: HEALTH_WRITE_TYPES.filter((t) => g.has(HEALTH_WRITE_PERMISSION[t])),
    },
  };
}

export function deviceHandlers(port: DevicePort, logger: Logger): Partial<Record<MethodName, Handler>> {
  const available = async (): Promise<HealthStatus> => {
    const st = toStatus(await port.health.status());
    if (!st.available) throw new ShellError('UNAVAILABLE', `Health Connect is not available on this device (${st.reason ?? 'unsupported'}).`);
    return st;
  };

  return {
    // device.info deliberately leaves out the device's user-given name (it often contains the owner's name).
    'device.info': async () => {
      const i = await port.info();
      return { platform: i.platform, model: i.model, osVersion: i.osVersion, webViewVersion: i.webViewVersion, formFactor: i.formFactor };
    },
    'device.battery': async () => port.battery(),
    // T-76: only `connected` and `type`, whatever the port returns; the VPN flag from
    // NetworkPathPlugin (broker.networkState) is for the reachability pre-check, never for apps.
    'device.network': async () => {
      const n = await port.network();
      return { connected: n.connected === true, type: String(n.type) };
    },

    // SA-2026-004 §4.3, T-44: allowlisted apps and safe URL schemes only; the URL itself is never logged.
    'launcher.open': async ({ appId }, p) => {
      if (p.device !== undefined) throw new ShellError('UNAVAILABLE', 'Opening on another device arrives with the message bus (M5).');
      const target = parseLaunchTarget(String(p.target ?? ''));
      if (!target) throw new ShellError('INVALID_PARAMS', 'target must be an allowed app (e.g. "netflix") or an https:, tel:, sms:, mailto: or geo: URL.');
      if (!(await port.canLaunch(target))) throw new ShellError('UNAVAILABLE', target.kind === 'package' ? `${target.app.name} is not installed on this device.` : 'No app on this device can open that link.');
      const launched = await port.launch(target);
      logger.info('launcher.opened', { appId, kind: target.kind, target: target.kind === 'package' ? target.app.id : target.scheme, launched });
      return { launched };
    },

    // S2, T-46: coarse unless the app asks for high accuracy; coordinates are never logged.
    'device.location': async ({ appId }, p) => {
      const high = p.highAccuracy === true;
      try {
        const loc = shapeLocation(await port.location(high), high);
        logger.info('location.read', { appId, precision: loc.precision });
        return loc;
      } catch (err) {
        if (err instanceof DevicePermissionError) throw new ShellError('UNAVAILABLE', PERMISSION_HELP.location);
        throw new ShellError('UNAVAILABLE', `No location fix: ${(err as Error).message.slice(0, 120)}`);
      }
    },

    // S2, T-47: read-only, searched and capped; only counts are logged, never names or numbers.
    'device.contacts.list': async ({ appId }, p) => {
      let raw: RawContact[] | null;
      try {
        raw = await port.contacts();
      } catch (err) {
        if (err instanceof DevicePermissionError) throw new ShellError('UNAVAILABLE', PERMISSION_HELP.contacts);
        throw err;
      }
      if (!raw) throw new ShellError('UNAVAILABLE', 'This device has no address book.');
      try {
        const r = selectContacts(raw, p.query as string | undefined);
        logger.info('contacts.read', { appId, returned: r.contacts.length, total: r.total, query: Boolean(p.query) });
        return r;
      } catch (err) {
        if (err instanceof ContactsQueryError) throw new ShellError('INVALID_PARAMS', err.message);
        throw err;
      }
    },

    'device.haptics': async (_ctx, p) => {
      await port.haptics((p.style as 'light' | 'medium' | 'heavy' | undefined) ?? 'light');
      return {};
    },

    'device.health.status': async ({ manifest }) => {
      const declared = declaredScopes(manifest);
      if (!declared.has('device.health.read') && !declared.has('device.health.write')) {
        throw new ShellError('SCOPE_DENIED', 'Scope device.health.read: not_declared.');
      }
      return toStatus(await port.health.status());
    },

    'device.health.request': async ({ appId }, p) => {
      await available();
      const read = (p.read as HealthReadMetric[] | undefined) ?? [];
      const write = (p.write as HealthWriteType[] | undefined) ?? [];
      const perms = [...read.map((m) => HEALTH_READ_PERMISSION[m]), ...write.map((t) => HEALTH_WRITE_PERMISSION[t])];
      if (perms.length) await port.health.requestPermissions(perms);
      const st = toStatus(await port.health.status());
      logger.info('health.request', { appId, read, write, grantedRead: st.granted.read.length, grantedWrite: st.granted.write.length });
      return st;
    },

    'device.health.read': async ({ appId }, p) => {
      const start = Date.parse(String(p.start));
      const end = Date.parse(String(p.end));
      if (!(end > start)) throw new ShellError('INVALID_PARAMS', 'end must be after start.');
      if (end - start > HEALTH_MAX_RANGE_DAYS * 86_400_000) throw new ShellError('INVALID_PARAMS', `A read may cover at most ${HEALTH_MAX_RANGE_DAYS} days.`);
      const st = await available();
      const metrics = p.metrics as HealthReadMetric[];
      const granted = metrics.filter((m) => st.granted.read.includes(m));
      const missing = metrics.filter((m) => !st.granted.read.includes(m));
      const bucket = (p.bucket as 'day' | 'none' | undefined) ?? 'day';
      const buckets = granted.length ? await port.health.aggregate(granted, String(p.start), String(p.end), bucket) : [];
      logger.info('health.read', { appId, metrics: granted, missing, bucket, days: Math.ceil((end - start) / 86_400_000) });
      return { buckets: buckets.map((b) => ({ ...b, values: pick(b.values, granted) })), missing };
    },

    'device.health.write': async ({ appId }, p) => {
      const st = await available();
      const records = p.records as HealthWriteRecord[];
      for (const r of records) {
        const [a, b] = r.type === 'weight' ? [r.time, r.time] : [r.start, r.end];
        if (Date.parse(b) < Date.parse(a)) throw new ShellError('INVALID_PARAMS', 'end must not be before start.');
      }
      const allowed = records.filter((r) => st.granted.write.includes(r.type));
      const missing = [...new Set(records.map((r) => r.type).filter((t) => !st.granted.write.includes(t)))];
      const written = allowed.length ? await port.health.insert(allowed) : 0;
      logger.info('health.write', { appId, written, types: [...new Set(allowed.map((r) => r.type))], missing });
      return { written, missing };
    },

    'device.health.delete': async ({ appId }, p) => {
      const st = await available();
      const type = p.type as HealthWriteType;
      if (!st.granted.write.includes(type)) return { deleted: 0 };
      const deleted = await port.health.delete(type, p.clientIds as string[]);
      logger.info('health.delete', { appId, type, deleted });
      return { deleted };
    },
  };
}

function pick(values: HealthBucket['values'], keep: HealthReadMetric[]): HealthBucket['values'] {
  const out: HealthBucket['values'] = {};
  for (const k of keep) {
    const v = values[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
  }
  return out;
}
