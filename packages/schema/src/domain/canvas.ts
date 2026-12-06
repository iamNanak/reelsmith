import { z } from 'zod';

/** Output aspect ratios supported in v1.0. */
export const CanvasSchema = z.enum(['9:16', '16:9', '1:1', '4:5', '4:3']);

export type Canvas = z.infer<typeof CanvasSchema>;
