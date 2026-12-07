import { z } from 'zod';
import { highlightSlot, slotText, titleSlot } from '../../domain/slots.js';

export const MapPlaceSlots = z
  .strictObject({
    /** A country or major city as spoken: "India", "UAE", "Dubai". Also the label. */
    name: slotText(24),
    highlight: highlightSlot,
    /** Coordinates for a place the built-in list does not know (both or neither). */
    lon: z.number().min(-180).max(180).optional(),
    lat: z.number().min(-90).max(90).optional(),
  })
  .refine((place) => (place.lon === undefined) === (place.lat === undefined), {
    error: 'give both lon and lat, or neither',
  });

export const MapHighlightSlots = z.strictObject({
  title: titleSlot,
  /** 1–5 places, in route order when route is true. */
  places: z
    .array(MapPlaceSlots)
    .min(1, { error: 'needs at least 1 place' })
    .max(5, { error: 'at most 5 places stay readable' }),
  /** Draws a line through the places in order ("from Delhi to Dubai"). */
  route: z.boolean().default(false),
});

export type MapHighlightData = z.output<typeof MapHighlightSlots>;
export type MapPlace = z.output<typeof MapPlaceSlots>;
