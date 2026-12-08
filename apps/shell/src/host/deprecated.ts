/**
 * Subapps hidden from the launcher (ADR-012 #6). They stay installed as built-ins so bridge tests
 * can still run them, and are reachable only from Settings → Diagnostics.
 */
export const DEPRECATED_APPS: ReadonlySet<string> = new Set(['hello', 'uat']);

export const isLauncherApp = (appId: string) => !DEPRECATED_APPS.has(appId);
