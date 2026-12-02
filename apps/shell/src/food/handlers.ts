/**
 * food.* handlers (API 1.5, ADR-017): packaged-food lookup through the owner's server, which asks
 * Open Food Facts and caches the answer. The phone never contacts a third party. Logs carry the app
 * id, method and result counts, never barcodes or search terms (they reveal what the owner eats).
 */
import type { FoodLookupResult, FoodSearchResult, MethodName } from '@superapp/contracts';
import type { Logger } from '../core/logger.ts';
import { ShellError, type Handler } from '../bridge/types.ts';

export interface FoodPort {
  barcode(code: string): Promise<FoodLookupResult>;
  search(query: string): Promise<FoodSearchResult>;
}

/** Errors from the server route, mapped to bridge codes. */
export function foodError(err: unknown): ShellError {
  if (err instanceof ShellError) return err;
  const status = (err as { status?: number }).status ?? 0;
  const message = String((err as { response?: { message?: string } }).response?.message ?? (err as Error).message ?? '').slice(0, 160);
  if (status === 404) return new ShellError('NOT_FOUND', message || 'Not found on Open Food Facts.');
  if (status === 400) return new ShellError('INVALID_PARAMS', message || 'Invalid lookup.');
  if (status === 401 || status === 403) return new ShellError('UNAVAILABLE', 'Sign in to your server again to look up foods.');
  return new ShellError('UNAVAILABLE', message || 'Food lookup is unavailable right now (your server or Open Food Facts did not answer).');
}

export function foodHandlers(port: FoodPort, logger: Logger): Partial<Record<MethodName, Handler>> {
  return {
    'food.lookup': async ({ appId }, p) => {
      try {
        const r = await port.barcode(String(p.barcode));
        logger.info('food.lookup', { appId, found: true, cached: r.cached });
        return r;
      } catch (err) {
        const e = foodError(err);
        logger.info('food.lookup', { appId, found: false, code: e.code });
        throw e;
      }
    },
    'food.search': async ({ appId }, p) => {
      try {
        const r = await port.search(String(p.query));
        logger.info('food.search', { appId, results: r.products.length, cached: r.cached });
        return r;
      } catch (err) {
        throw foodError(err);
      }
    },
  };
}
