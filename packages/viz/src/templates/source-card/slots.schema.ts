import { z } from 'zod';
import { imagePathSlot, slotText } from '../../domain/slots.js';

const fraction = z.number().min(0).max(1);
const size = z.number().gt(0, { error: 'a box needs a width and height above 0' }).max(1);
/** Float slack for a box that ends exactly at the edge (0.7 + 0.3 = 1.0000000000000002). */
const EDGE = 1 + 1e-9;

/** A rectangle on the screenshot, as fractions of the image (0–1, top left origin). */
const FractionBoxSchema = z
  .strictObject({
    x: fraction,
    y: fraction,
    width: size,
    height: size,
  })
  .refine((box) => box.x + box.width <= EDGE && box.y + box.height <= EDGE, {
    error: 'a box must stay inside the screenshot (x + width ≤ 1, y + height ≤ 1)',
  });

export type FractionBox = z.output<typeof FractionBoxSchema>;

const QuoteSchema = z.strictObject({
  /** The sentence quoted from the page. */
  text: slotText(240),
  /** Word index in the voice-over where this quote appears. */
  atWord: z.int().min(0).optional(),
  /** Where the sentence sits on the screenshot; plan_edit fills it in when it is left out. */
  boxes: z.array(FractionBoxSchema).min(1).max(6).optional(),
});

export const SourceCardSlots = z.strictObject({
  /** Absolute path of the page screenshot. */
  image: imagePathSlot('image must be a .jpg, .jpeg, .png or .webp file path'),
  /** Pixel size of the screenshot; written by plan_edit, agents leave it out. */
  imageSize: z
    .strictObject({ width: z.int().min(1).max(20_000), height: z.int().min(1).max(100_000) })
    .optional(),
  /** The site shown under the card, e.g. "reuters.com". */
  source: slotText(40).optional(),
  page: z.enum(['light', 'dark']).optional(),
  quotes: z.array(QuoteSchema).min(1, { error: 'a source card needs 1–3 quotes' }).max(3, {
    error: 'a source card needs 1–3 quotes',
  }),
});

export type SourceCardData = z.output<typeof SourceCardSlots>;
export type Quote = SourceCardData['quotes'][number];
