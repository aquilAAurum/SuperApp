/**
 * recipes.* handlers (API 1.8, ADR-024 #2): `recipes.importUrl` proxies to the owner's server, which
 * fetches the page on the Mini PC (SSRF-guarded there, T-98) and returns a draft. The scope
 * (`recipes.import`) is checked by the router first. Logs carry the app id, status and counts, never the
 * address or any page text (D18).
 */
import { isImportableUrl, type MethodName, type RecipeImportResult } from '@superapp/contracts';
import type { Logger } from '../core/logger.ts';
import { ShellError, type Handler } from '../bridge/types.ts';
import { SlidingWindow } from '../bridge/sliding-window.ts';

export interface RecipesPort {
  importUrl(url: string): Promise<RecipeImportResult>;
}

/** Per-app cap on imports: each one makes the Mini PC fetch a page (ADR-024 #2). */
export const IMPORTS_PER_MINUTE = 10;

/** Errors from the server route, mapped to bridge codes. */
export function recipesError(err: unknown): ShellError {
  if (err instanceof ShellError) return err;
  const status = (err as { status?: number }).status ?? 0;
  const message = String((err as { response?: { message?: string } }).response?.message ?? '').slice(0, 160);
  if (status === 400) return new ShellError('INVALID_PARAMS', message || 'That address is not allowed.');
  if (status === 422) return new ShellError('NOT_FOUND', message || 'No recipe found on that page.');
  if (status === 401 || status === 403) return new ShellError('UNAVAILABLE', 'Sign in to your server again to import recipes.');
  return new ShellError('UNAVAILABLE', message || 'Recipe import needs your server and a network connection.');
}

export function recipesHandlers(port: RecipesPort, logger: Logger, now: () => number = () => Date.now()): Partial<Record<MethodName, Handler>> {
  const limiter = new SlidingWindow(IMPORTS_PER_MINUTE, 60_000, now);
  return {
    'recipes.importUrl': async ({ appId }, p) => {
      // Same checks as the server's, so a bad address is INVALID_PARAMS before any request.
      if (!isImportableUrl(p.url)) throw new ShellError('INVALID_PARAMS', 'Only https recipe or YouTube addresses are accepted.');
      if (!limiter.take(appId)) throw new ShellError('RATE_LIMITED', 'Too many recipe imports; try again in a minute.');
      try {
        const r = await port.importUrl(p.url);
        logger.info('recipes.import', { appId, status: 200, tier: r.draft.tier, ingredients: r.draft.ingredients.length, steps: r.draft.steps.length });
        return r;
      } catch (err) {
        const e = recipesError(err);
        logger.info('recipes.import', { appId, status: (err as { status?: number }).status ?? 0, code: e.code });
        throw e;
      }
    },
  };
}
