/**
 * notify.* bridge handlers (ADR-015, SA-2026-004 S3). The policy (policy.ts) decides channel, timing,
 * budget and text; the NotifyPort (CapabilityBroker) shows it. Logs carry the app id, channel and
 * whether it was held, never the title or body.
 */
import type { MethodName } from '@superapp/contracts';
import type { Logger } from '../core/logger.ts';
import { ShellError, type Handler } from '../bridge/types.ts';
import { appOfLink } from '../today/agenda.ts';
import { compose, deliveryTime, nativeId, NudgeBudget, parseLocalAt, type Channel, type QuietHours } from './policy.ts';

export interface NativeNotification {
  nid: number;
  appId: string;
  id: string;
  channel: Channel;
  title: string;
  body: string;
  at: Date;
  deepLink: string | null;
  actions: { id: string; label: string }[];
}

export interface NotifyPort {
  /** POST_NOTIFICATIONS: checked, and asked for in context (the first post after consent). */
  ensurePermission(): Promise<boolean>;
  schedule(n: NativeNotification): Promise<void>;
  cancel(nid: number): Promise<void>;
}

export interface NotifyDeps {
  port: NotifyPort;
  appName: (appId: string) => string;
  quietHours: () => QuietHours;
  now?: () => Date;
  logger: Logger;
}

const pad = (n: number) => String(n).padStart(2, '0');
const localIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function notifyHandlers(deps: NotifyDeps): Partial<Record<MethodName, Handler>> {
  const budget = new NudgeBudget();
  const now = deps.now ?? (() => new Date());
  let counter = 0;

  return {
    'notify.post': async ({ appId }, p) => {
      const channel = (p.channel as Channel | undefined) ?? 'nudges';
      const id = (p.id as string | undefined) ?? `n${Date.now().toString(36)}${(counter++).toString(36)}`;
      const deepLink = (p.deepLink as string | undefined) ?? null;
      // T-48: a notification may only open its own app.
      if (deepLink && appOfLink(deepLink) !== appId) throw new ShellError('INVALID_PARAMS', `deepLink must point at this app (superapp://${appId}/...).`);
      const wanted = parseLocalAt(p.at as string | undefined, now());
      if (!wanted) throw new ShellError('INVALID_PARAMS', 'at must be a local date-time (YYYY-MM-DDTHH:MM) that has not passed.');
      if (!budget.allow(appId, channel, id, now().getTime())) {
        deps.logger.info('notify.rate_limited', { appId, channel });
        throw new ShellError('RATE_LIMITED', 'One new nudge per app every 3 hours (ADR-015). Post again with the same id to update it.');
      }
      const { at, held } = deliveryTime(channel, wanted, deps.quietHours());
      if (!(await deps.port.ensurePermission())) throw new ShellError('UNAVAILABLE', 'Notifications are off for Supra in Android. Turn them on in Android Settings → Apps → Supra → Notifications.');
      const text = compose(deps.appName(appId), String(p.title ?? ''), p.body as string | undefined);
      const actions = ((p.actions as { id: string; label: string }[] | undefined) ?? []).slice(0, 2);
      await deps.port.schedule({ nid: nativeId(appId, id), appId, id, channel, title: text.title, body: text.body, at, deepLink, actions });
      deps.logger.info('notify.posted', { appId, channel, held, scheduled: at.getTime() > now().getTime() + 60_000 });
      return { id, at: localIso(at), held };
    },
    'notify.cancel': async ({ appId }, p) => {
      await deps.port.cancel(nativeId(appId, String(p.id)));
      return {};
    },
    // Android shows a launcher dot from the notifications themselves; there is no count to set.
    'notify.badge': async () => ({ applied: false }),
  };
}
