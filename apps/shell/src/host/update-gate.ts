/**
 * One subapp update check at a time (ADR-009). Background callers (the resume check and the
 * six-hourly timer) share a running check. The owner's tap on "Check for updates" never answers
 * with a check that started before the tap: it waits for the running one, then reads the server
 * again. Without that, a tap during the start-up check reported that check's server list, which
 * could predate a version published since (P2-2 D08 J-4).
 */
export class UpdateCheckGate<T> {
  private running: Promise<T> | null = null;

  constructor(private readonly run: () => Promise<T>) {}

  /** Background check: joins the running check, or starts one. */
  shared(): Promise<T> {
    this.running ??= this.run().finally(() => (this.running = null));
    return this.running;
  }

  /** The owner's tap: the result reflects the server after the tap. */
  async fresh(): Promise<T> {
    const before = this.running;
    if (before) await before.catch(() => undefined);
    // A check started after the wait began also started after the tap, so sharing it is fine.
    return this.shared();
  }
}
