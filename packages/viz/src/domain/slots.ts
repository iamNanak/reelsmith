import { visibleTextSchema, type PlanIssue as VizIssue } from '@reelsmith/schema';
import { z } from 'zod';
import { ENTRANCE_NAMES } from './entrances.js';

/** Shared slot pieces, so every template words its data the same way. */

/** Text shown on screen, trimmed and capped. */
export function slotText(maxLength: number) {
  return visibleTextSchema(maxLength);
}

export const IMAGE_FILE = /\.(?:jpe?g|png|webp)$/iu;

/** Absolute path of a JPEG, PNG or WebP on this computer; `error` says where to get one. */
export function imagePathSlot(error: string) {
  return z
    .string()
    .trim()
    .min(1)
    .max(1024)
    .refine((path) => IMAGE_FILE.test(path), { error });
}

/** An optional heading above the visual. */
export const titleSlot = slotText(40).optional();

/** A unit: a currency code or symbol (USD, $, EUR, INR), "%", "x", or a short word. */
export const unitSlot = z.string().trim().min(1).max(12).optional();

export const numberSlot = z.number().refine(Number.isFinite, { error: 'must be a finite number' });

/** Marks the one item the visual is about; drawn in the accent colour. */
export const highlightSlot = z.boolean().optional();

/** Index of the item drawn in the accent colour: the flagged one, else `fallback`. */
export function highlightIndex(
  items: readonly { readonly highlight?: boolean | undefined }[],
  fallback: number,
): number {
  const flagged = items.findIndex((item) => item.highlight === true);
  return flagged >= 0 ? flagged : fallback;
}

/** One point per visual: at most one item may be highlighted. */
export function checkOneHighlight(
  items: readonly { readonly highlight?: boolean | undefined }[],
  path: string,
): VizIssue[] {
  const count = items.filter((item) => item.highlight === true).length;
  if (count <= 1) return [];
  return [
    {
      severity: 'error',
      code: 'TOO_MANY_HIGHLIGHTS',
      path,
      message: `${String(count)} items are highlighted; a visual makes one point`,
      hint: 'Set highlight: true on one item only.',
    },
  ];
}

/** How the visual arrives: one of the named entrances. Absent: the reel's family or the gentle rise. */
export const entranceSlot = z
  .enum(ENTRANCE_NAMES, { error: `entrance must be one of: ${ENTRANCE_NAMES.join(', ')}` })
  .optional();
