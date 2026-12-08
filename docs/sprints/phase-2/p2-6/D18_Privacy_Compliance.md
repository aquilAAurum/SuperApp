# Sprint P2-6 Privacy & Compliance Review (D18)

- **Doc ID:** D18 (Legal / Privacy Compliance) · **Producer:** Priya (`gemini-antigravity`) · **Date:** 2026-12-08 (EST)
- **Scope:** Glanceable (`ADR-021`) and Recipe Book R1 (`SA-2026-016`, `ADR-024`).

## 1. Data Inventory Delta (`THREAT_MODEL.md` §D Confirmation)

1. **Glanceable widget plaintext snapshot (phone-local, outside SQLCipher):**
   - **Fields permitted:** `nextTitle` (≤ 60 chars, plain text), `timeLabel`, optional `leaveBy` clock string, `updatedAt`.
   - **Fields prohibited:** event notes, street addresses/locations, attendee lists, contact details, health/nutrition records.
   - **Lifecycle:** Overwritten on agenda change/resume; wiped on `Shell.signOut()`; excluded from Android backups (`allowBackup=false`).
   - **Verdict:** **Approved** — minimal, non-sensitive glance payload consistent with ADR-016 (no background sync) and ADR-020 lock-screen posture.
2. **Recipe Book & Shared Collections (Mini PC PocketBase + encrypted phone mirror):**
   - `recipes_items`, `recipes_events`, `recipes_event_dishes`, `recipes_settings`: owner-only, synced via `/api/sa/ops`, soft-delete + 14-day purge (ADR-005).
   - `core_recipes` (server-projected, read-only to subapps): recipe metadata, ingredients, optional per-serving nutrition, deterministic FODMAP/allergen flags.
   - `core_dietary_profile` (owner-only, shared between `eatwell` & `recipes`): personal `avoid_ids` list (sensitive dietary/health preference; never logged, never sent to third parties).
   - `core_events` (durable inter-app bus): owner-only, 30-day automatic purge; carries menu/grocery transfer payloads only.
   - **Outbound Mini PC fetches (`/api/sa/recipes/import`):** Fetches only the owner-submitted public `https://` recipe or YouTube URL with generic UA (`Supra-recipes/1.0`) and zero personal/dietary context.

## 2. Medical & Allergen Compliance Conditions (`T-103`)

- Deterministic FODMAP (Monash families) and US Top-9 Allergen flags are **label/ingredient-reading assistance only, not medical or clinical dietary advice**.
- **Required UI control:** The Dietary Flags info sheet (and Event Planner Guest Dietary Cautions helper) MUST state clearly: *"Ingredient-scanning help only, not medical advice. Cannot detect cross-contamination, 'may contain' statements, or unlabelled packaged sub-ingredients."*
- Manual dietary notes on a recipe MUST NOT silently suppress allergen badges.

## 3. Sign-Off
- **Status:** **CONFIRMED** for Sprint P2-6 build entry, subject to `T-96..T-103` test verification.
