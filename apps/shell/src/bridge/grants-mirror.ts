/**
 * Mirrors this device's remembered permission decisions to the server `grants` collection (spec
 * §Permissions grant flow step 5, SA-2026-004 §4.1). One-way: the phone is the authority. Server rows
 * are never read back into enforcement, so an edited or forged row cannot widen what an app may do
 * (T-45). "Allow once" is never stored, so it is never mirrored.
 */
import type { Logger } from '../core/logger.ts';
import type { GrantEntry } from './permissions.ts';

export interface RemoteGrant {
  id: string;
  appId: string;
  scope: string;
  decision: string;
}

export interface GrantsServer {
  list(deviceId: string): Promise<RemoteGrant[]>;
  create(deviceId: string, g: GrantEntry, decidedAt: string): Promise<void>;
  update(id: string, g: GrantEntry, decidedAt: string): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface GrantPlan {
  create: GrantEntry[];
  update: { id: string; grant: GrantEntry }[];
  remove: string[];
}

const key = (appId: string, scope: string) => `${appId}\u0000${scope}`;

/** What to change on the server so it matches the phone's remembered decisions. */
export function planGrantSync(local: readonly GrantEntry[], remote: readonly RemoteGrant[]): GrantPlan {
  const want = new Map(local.filter((g) => g.decision !== 'allow_once').map((g) => [key(g.appId, g.scope), g]));
  const plan: GrantPlan = { create: [], update: [], remove: [] };
  const seen = new Set<string>();
  for (const r of remote) {
    const k = key(r.appId, r.scope);
    const g = want.get(k);
    if (!g || seen.has(k)) plan.remove.push(r.id);
    else if (g.decision !== r.decision) plan.update.push({ id: r.id, grant: g });
    seen.add(k);
  }
  for (const [k, g] of want) if (!seen.has(k)) plan.create.push(g);
  return plan;
}

export class GrantsMirror {
  private running: Promise<GrantPlan | null> | null = null;
  private again = false;

  constructor(
    private readonly server: GrantsServer,
    private readonly logger: Logger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Brings the server copy in line with `entries`. Calls made while one runs are coalesced. Never throws. */
  sync(deviceId: string, entries: () => readonly GrantEntry[]): Promise<GrantPlan | null> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      let last: GrantPlan | null;
      do {
        this.again = false;
        last = await this.once(deviceId, entries());
      } while (this.again);
      return last;
    })().finally(() => (this.running = null));
    return this.running;
  }

  private async once(deviceId: string, local: readonly GrantEntry[]): Promise<GrantPlan | null> {
    try {
      const plan = planGrantSync(local, await this.server.list(deviceId));
      const at = this.now().toISOString();
      for (const g of plan.create) await this.server.create(deviceId, g, at);
      for (const u of plan.update) await this.server.update(u.id, u.grant, at);
      for (const id of plan.remove) await this.server.remove(id);
      if (plan.create.length || plan.update.length || plan.remove.length) {
        this.logger.info('grants.mirrored', { created: plan.create.length, updated: plan.update.length, removed: plan.remove.length });
      }
      return plan;
    } catch (err) {
      this.logger.warn('grants.mirror_failed', { error: (err as Error).message.slice(0, 200) });
      return null;
    }
  }
}
