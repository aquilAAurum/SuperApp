import type { Checklist } from '../model.ts';
import { P2_1 } from './p2-1.ts';
import { P2_2 } from './p2-2.ts';

/** Every checklist in the bundle, newest sprint first. Add one module per build/sprint. */
export const CHECKLISTS: readonly Checklist[] = [P2_1, P2_2].sort((a, b) => b.order - a.order);

export const checklistById = (id: string): Checklist | undefined => CHECKLISTS.find((c) => c.id === id);
