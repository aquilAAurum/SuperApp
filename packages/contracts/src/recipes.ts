/**
 * Recipe import (API 1.8, ADR-024 #1-#6). The shell forwards `recipes.importUrl` to the owner's server
 * (`POST /api/sa/recipes/import`), which fetches the page on the Mini PC and returns a DRAFT as plain
 * text. Nothing is saved: the subapp's Draft Review sheet asks the owner first.
 */
export const RECIPE_URL_MAX_LEN = 2048;

export interface RecipeDraftIngredient {
  qty?: number;
  unit?: string;
  name: string;
  note?: string;
}

export interface RecipeDraftStep {
  text: string;
  /** YouTube steps: seconds into the video, and a server-built `https://youtu.be/<id>?t=<n>` link (T-100). */
  timestamp_s?: number;
  link?: string;
}

export interface RecipeDraft {
  tier: 'json-ld' | 'heuristic' | 'youtube';
  source_kind: 'web' | 'youtube';
  source_url: string;
  title: string;
  source_author: string;
  yield_servings: number | null;
  prep_min: number | null;
  cook_min: number | null;
  tags: string[];
  ingredients: RecipeDraftIngredient[];
  steps: RecipeDraftStep[];
  nutrition?: Record<string, number>;
}

export interface RecipeImportResult {
  draft: RecipeDraft;
}

/** True for an `https:` address the shell may forward: no userinfo, a host, within the length cap. */
export function isImportableUrl(input: unknown): input is string {
  if (typeof input !== 'string' || input.length === 0 || input.length > RECIPE_URL_MAX_LEN || /\s/.test(input)) return false;
  try {
    const u = new URL(input);
    return u.protocol === 'https:' && u.hostname !== '' && u.username === '' && u.password === '';
  } catch {
    return false;
  }
}
