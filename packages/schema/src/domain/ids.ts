import { z } from 'zod';

/** Stable id for a plan item, so later edits ("remove cut-3") and undo can point at it. */
export const IdSchema = z.string().regex(/^[a-z0-9-]{1,40}$/, {
  error: 'id must be 1–40 lowercase letters, digits or dashes',
});
