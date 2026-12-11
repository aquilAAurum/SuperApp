// The trigger engine moved to the shared @superapp/nutrition package (ADR-024 #15, RB-4) so Recipe
// Book and EatWell flag identically. This module re-exports it so EatWell's imports are unchanged.
export * from '@superapp/nutrition';
