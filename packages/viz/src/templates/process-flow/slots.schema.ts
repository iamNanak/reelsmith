import { z } from 'zod';
import { highlightSlot, slotText, titleSlot } from '../../domain/slots.js';

export const ProcessFlowSlots = z.strictObject({
  title: titleSlot,
  /** 2–5 named stages in order, joined by arrows; they appear one by one as they are named. */
  nodes: z
    .array(
      z.strictObject({
        /** The stage's name as spoken, e.g. "Record". */
        label: slotText(24),
        /** The stage the point is about; else the last one is highlighted. */
        highlight: highlightSlot,
      }),
    )
    .min(2, { error: 'needs at least 2 nodes (a process has a start and an end)' })
    .max(5, { error: 'at most 5 nodes stay readable; merge stages or split the visual' }),
});

export type ProcessFlowData = z.output<typeof ProcessFlowSlots>;
