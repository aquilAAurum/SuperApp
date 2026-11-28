/**
 * Android Back for apps with their own screens (bridge API 1.2, `app.handleBack`). SA-U4 still
 * holds: Back closes the topmost surface, but an app that has asked for Back is that surface's
 * own history, so it goes back one of its screens first. Apps give Back up at their first screen.
 */
export class BackRouting {
  private readonly apps = new Set<string>();

  set(appId: string, enabled: boolean): void {
    if (enabled) this.apps.add(appId);
    else this.apps.delete(appId);
  }

  /** The app stopped (closed, crashed, disabled): forget its request. */
  clear(appId: string): void {
    this.apps.delete(appId);
  }

  /** Returns true when the app was sent `app.back`; false means the shell should close it. */
  route(appId: string, state: string | undefined, emit: (appId: string, topic: string, payload: unknown) => boolean): boolean {
    if (!this.apps.has(appId) || state !== 'active') return false;
    return emit(appId, 'app.back', {});
  }
}
