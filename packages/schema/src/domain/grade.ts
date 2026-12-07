import { z } from 'zod';

/** A colour look: an owned .cube LUT by id, blended with the source by `strength`. */
export const GradeSchema = z.strictObject({
  lutId: z.string().min(1),
  strength: z.number().min(0).max(1).default(1),
});

export type Grade = z.infer<typeof GradeSchema>;
