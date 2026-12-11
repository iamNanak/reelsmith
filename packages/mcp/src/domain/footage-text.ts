/**
 * Keeping burned-in text (subtitles, captions, banners) out of a picked window: the crop moves
 * or tightens to the tallest text-free band, or the window is dropped. Pure.
 */
import type { ShotCrop } from './footage-frame.js';
import { framingFor, type Size } from './footage-framing.js';
import { MIN_KEPT_HEIGHT } from './footage-shots.js';

/** A line of text Vision saw, in 0–1 frame units from the top. */
export interface SeenText {
  readonly y: number;
  readonly height: number;
  readonly confidence: number;
}

/** Room left above and below a text line, so no descender or outline shows. */
const MARGIN = 0.012;
const MIN_CONFIDENCE = 0.3;

interface Band {
  readonly top: number;
  readonly bottom: number;
}

/** The text-free bands between `kept.top` and `kept.bottom`. */
function gaps(kept: Band, texts: readonly SeenText[]): Band[] {
  const blocked = texts
    .filter((t) => t.confidence >= MIN_CONFIDENCE)
    .map((t) => ({ top: t.y - MARGIN, bottom: t.y + t.height + MARGIN }))
    .filter((b) => b.bottom > kept.top && b.top < kept.bottom)
    .sort((a, b) => a.top - b.top);
  const out: Band[] = [];
  let from = kept.top;
  for (const b of blocked) {
    if (b.top > from) out.push({ top: from, bottom: b.top });
    from = Math.max(from, b.bottom);
  }
  if (kept.bottom > from) out.push({ top: from, bottom: kept.bottom });
  return out;
}

const round = (v: number): number => Math.round(v * 1000) / 1000;

/**
 * The crop that keeps every text line of the window's frames out of the picture: the shot's
 * own crop when no text falls inside it, else the tallest text-free band that keeps 55% of the
 * height and stays within the upscale limit; undefined when no band does (drop the window).
 */
export function clearOfText(req: {
  readonly crop: ShotCrop;
  readonly texts: readonly SeenText[];
  readonly source: Size;
  readonly box: Size;
  readonly maxUpscale: number;
}): ShotCrop | undefined {
  const kept = { top: req.crop.top, bottom: 1 - req.crop.bottom };
  const fits = (band: Band): boolean =>
    band.bottom - band.top >= MIN_KEPT_HEIGHT &&
    framingFor(req.source, { top: band.top, bottom: 1 - band.bottom }, req.box).scale <=
      req.maxUpscale;
  const best = gaps(kept, req.texts)
    .filter(fits)
    .reduce<Band | undefined>(
      (top, b) => (top === undefined || b.bottom - b.top > top.bottom - top.top ? b : top),
      undefined,
    );
  return best === undefined ? undefined : { top: round(best.top), bottom: round(1 - best.bottom) };
}
