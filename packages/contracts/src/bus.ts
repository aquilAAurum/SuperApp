/**
 * Durable inter-app bus (API 1.8, ADR-024 #7-#10, T-101). An emit becomes one `core_events` row; the
 * receiver reads it live, or with `bus.poll` the next time it opens, and confirms it with `bus.ack`.
 * Delivery is at-least-once, so receivers dedupe by `transferId`.
 */
export const BUS_TOPIC_MAX_LEN = 64; // core_events.topic max
export const BUS_TRANSFER_ID_MAX_LEN = 64; // core_events.transfer_id max
export const BUS_POLL_MAX = 200;
/** Sliding-window cap on `bus.emit` per app (T-101). */
export const BUS_EMIT_PER_MINUTE = 30;

export const TOPIC_MENU_SEND = 'recipes.menu.send';
export const TOPIC_GROCERIES_SEND = 'recipes.groceries.send';
export const MENU_MAX_ITEMS = 50;
export const GROCERIES_MAX_ITEMS = 200;
const FIELD_MAX = 200;

/** What a receiver gets, live (as the event payload) and from `bus.poll`. */
export interface BusEvent {
  /** The `core_events` record id: pass it to `bus.ack`. */
  id: string;
  topic: string;
  transferId: string;
  /** Stamped by the shell, never taken from the payload. */
  sourceApp: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

type Kind = 'string' | 'number' | 'array';
interface Shape {
  fields: Record<string, Kind>;
  required: string[];
  items?: { max: number; shape: Shape };
}

const MENU_ITEM: Shape = { fields: { recipeId: 'string', name: 'string', servings: 'number' }, required: ['recipeId', 'name', 'servings'] };
const GROCERY_ITEM: Shape = { fields: { qty: 'number', unit: 'string', name: 'string', aisle: 'string' }, required: ['name'] };
const SHAPES: Record<string, Shape> = {
  [TOPIC_MENU_SEND]: {
    fields: { transferId: 'string', targetDate: 'string', meal: 'string', eventTitle: 'string', items: 'array' },
    required: ['targetDate', 'meal', 'items'],
    items: { max: MENU_MAX_ITEMS, shape: MENU_ITEM },
  },
  [TOPIC_GROCERIES_SEND]: {
    fields: { transferId: 'string', sourceLabel: 'string', items: 'array' },
    required: ['sourceLabel', 'items'],
    items: { max: GROCERIES_MAX_ITEMS, shape: GROCERY_ITEM },
  },
};

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function shapeError(v: Record<string, unknown>, s: Shape, where: string): string | null {
  for (const k of Object.keys(v)) {
    if (k === 'nutrition' && where === 'item' && isPlain(v[k])) continue; // menu items may carry a small nutrition object
    if (!(k in s.fields)) return `${where}.${k} is not allowed`;
  }
  for (const k of s.required) if (v[k] === undefined) return `${where}.${k} is required`;
  for (const [k, kind] of Object.entries(s.fields)) {
    const x = v[k];
    if (x === undefined) continue;
    if (kind === 'string' && (typeof x !== 'string' || x.length > FIELD_MAX)) return `${where}.${k} must be text up to ${FIELD_MAX} characters`;
    if (kind === 'number' && (typeof x !== 'number' || !Number.isFinite(x) || x < 0 || x > 100_000)) return `${where}.${k} must be a number from 0 to 100000`;
    if (kind === 'array' && !Array.isArray(x)) return `${where}.${k} must be a list`;
  }
  return null;
}

/** UTF-8 size of the payload as JSON. */
export function payloadBytes(payload: unknown): number {
  return new TextEncoder().encode(JSON.stringify(payload ?? null)).length;
}

/**
 * Why a bus payload is refused, or null when fine (T-101). Every topic: a JSON object up to
 * MAX_BUS_PAYLOAD_BYTES. `recipes.menu.send` (≤ 50 items) and `recipes.groceries.send` (≤ 200 items)
 * also have a fixed shape: bounded strings and numbers, no unknown properties.
 */
export function busPayloadError(topic: string, payload: unknown, maxBytes: number): string | null {
  if (!isPlain(payload)) return 'payload must be an object';
  if (payloadBytes(payload) > maxBytes) return `payload is over ${maxBytes} bytes`;
  const shape = SHAPES[topic];
  if (!shape) return null;
  const top = shapeError(payload, shape, 'payload');
  if (top) return top;
  const items = payload.items as unknown[];
  if (shape.items) {
    if (items.length > shape.items.max) return `payload.items has more than ${shape.items.max} items`;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!isPlain(it)) return `payload.items[${i}] must be an object`;
      const e = shapeError(it, shape.items.shape, 'item');
      if (e) return `payload.items[${i}]: ${e}`;
    }
  }
  return null;
}
