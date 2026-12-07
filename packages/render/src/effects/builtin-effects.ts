import type { Effect } from './effect.js';

/**
 * Every shipped effect, one line each. To add one, create `src/effects/<id>/` (see the
 * add-effect skill) and add its export here; nothing else in the engine changes.
 */
export const BUILTIN_EFFECTS: readonly Effect[] = [];
