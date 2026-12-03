/**
 * Reachability fast-fail (SA-2026-010 §9.1 rows 7.3/8.1, Sprint P2-1). The shell used to wait up to
 * 4 s for /api/health before showing "Offline". Now:
 *
 *  1. No network interface up → offline at once, no probe.
 *  2. The server is a tailnet address (`*.ts.net`, 100.64.0.0/10, fd7a:115c:a1e0::/48) and the phone
 *     reports no VPN interface up → offline at once ("Tailscale is off"), no probe.
 *  3. Otherwise a short first probe (FIRST_PROBE_MS). If it times out the owner sees "Offline"
 *     straight away, and one patient probe (RETRY_PROBE_MS) follows, so a slow but working link
 *     still comes back online instead of being written off.
 *
 * Pure: the network check and the probe are injected (native code stays in the CapabilityBroker,
 * server calls in src/server/), so it is unit-tested without either.
 */

export type OfflineReason = 'no-network' | 'no-vpn' | 'timeout' | 'unreachable';

export type Reachability = { state: 'online'; ms: number } | { state: 'offline'; reason?: OfflineReason } | { state: 'error'; message: string };

/** First probe: well under the 1 s offline budget (P2-1 DoD), long enough for a warm tailnet round trip. */
export const FIRST_PROBE_MS = 700;
/** Second, patient probe after a first-probe timeout (the old single timeout). */
export const RETRY_PROBE_MS = 4000;

/** What the phone knows about its own interfaces. `vpn` is null where it cannot tell (browser builds). */
export interface NetworkState {
  connected: boolean;
  vpn: boolean | null;
}

const TAILNET_V4 = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./; // 100.64.0.0/10 (Tailscale CGNAT)

/** Is this server only reachable over Tailscale? (MagicDNS short names cannot be told apart, so they are probed.) */
export function isTailnetUrl(url: string | null): boolean {
  if (!url) return false;
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  } catch {
    return false;
  }
  return host.endsWith('.ts.net') || TAILNET_V4.test(host) || /^fd7a:115c:a1e0:/.test(host);
}

/** The answer without a probe, or null when only a probe can tell. */
export function precheck(url: string | null, net: NetworkState | null): Reachability | null {
  if (!url) return { state: 'offline' };
  if (!net) return null;
  if (!net.connected) return { state: 'offline', reason: 'no-network' };
  if (net.vpn === false && isTailnetUrl(url)) return { state: 'offline', reason: 'no-vpn' };
  return null;
}

export interface ProbeDeps {
  url: string | null;
  /** Interface state; null or a throw means unknown, and the probe runs. */
  network(): Promise<NetworkState | null>;
  /** GET /api/health with this timeout; a timeout reports `{ state: 'offline', reason: 'timeout' }`. */
  health(timeoutMs: number): Promise<Reachability>;
}

export interface ProbeResult {
  /** Shown at once (under 1 s when the server is unreachable). */
  first: Reachability;
  /** The patient probe, when the first one timed out; null when `first` is final. */
  retry: Promise<Reachability> | null;
}

export async function probeReachability(d: ProbeDeps): Promise<ProbeResult> {
  const net = await d.network().catch(() => null);
  const known = precheck(d.url, net);
  if (known) return { first: known, retry: null };
  const first = await d.health(FIRST_PROBE_MS);
  if (first.state === 'offline' && first.reason === 'timeout') return { first, retry: d.health(RETRY_PROBE_MS) };
  return { first, retry: null };
}

/** Diagnostics wording for an offline state. */
export function offlineDetail(reason: OfflineReason | undefined): string {
  if (reason === 'no-network') return 'No network connection';
  if (reason === 'no-vpn') return 'Tailscale (VPN) is off';
  return 'Server unreachable';
}
