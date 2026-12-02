import { describe, expect, it } from 'vitest';
import { foodHandlers, type FoodPort } from './handlers.ts';
import { manifest, quietLogger } from '../test-helpers.ts';

const product = { barcode: '0818290011565', name: 'Greek Yogurt', brand: 'Chobani', per100: { kcal: 80, protein_g: 7, carbs_g: 10, fat_g: 1 }, serving: null, ingredients: ['milk'] };
const ctx = { appId: 'eatwell', manifest: manifest({ id: 'eatwell' }) };

describe('food.* handlers (ADR-017)', () => {
  it('passes lookups through and logs no barcode or query', async () => {
    const { logger, lines } = quietLogger();
    const seen: string[] = [];
    const port: FoodPort = { barcode: async (c) => (seen.push(c), { product, cached: true }), search: async (q) => (seen.push(q), { products: [product], cached: false }) };
    const h = foodHandlers(port, logger);
    expect(await h['food.lookup']!(ctx, { barcode: '0818290011565' })).toEqual({ product, cached: true });
    expect(await h['food.search']!(ctx, { query: 'chobani greek' })).toMatchObject({ products: [product] });
    expect(seen).toEqual(['0818290011565', 'chobani greek']);
    const logged = JSON.stringify(lines);
    expect(logged).not.toContain('0818290011565');
    expect(logged).not.toContain('chobani');
  });

  it('maps server answers to bridge codes', async () => {
    const fail = (status: number, message = 'x') => async () => Promise.reject(Object.assign(new Error(message), { status, response: { message } }));
    const h = (status: number) => foodHandlers({ barcode: fail(status, "Open Food Facts doesn't know this barcode yet."), search: fail(status) }, quietLogger().logger);
    await expect(Promise.resolve(h(404)['food.lookup']!(ctx, { barcode: '00000000' }))).rejects.toMatchObject({ code: 'NOT_FOUND', message: expect.stringContaining("doesn't know") });
    await expect(Promise.resolve(h(502)['food.search']!(ctx, { query: 'xx' }))).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(Promise.resolve(h(0)['food.search']!(ctx, { query: 'xx' }))).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(Promise.resolve(h(401)['food.lookup']!(ctx, { barcode: '00000000' }))).rejects.toMatchObject({ code: 'UNAVAILABLE', message: expect.stringContaining('Sign in') });
  });
});
