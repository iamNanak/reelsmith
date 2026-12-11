/**
 * What sits at a grey frame's edges: letterbox bars, burned-in text along the bottom (subtitles,
 * a news banner) and corner patches a logo would hold still. Pure.
 */

export interface FrameSize {
  readonly width: number;
  readonly height: number;
}

export interface CornerPatch {
  readonly mean: number;
  /** Share of strong horizontal steps: text and logos have many. */
  readonly edges: number;
}

export interface FrameEdges {
  /** Share of rows at the top and bottom that are black bars. */
  readonly barTop: number;
  readonly barBottom: number;
  /** The bottom band is much busier than the middle: burned-in text or a banner. */
  readonly bottomText: boolean;
  /** Top-left, top-right, bottom-left, bottom-right. */
  readonly corners: readonly CornerPatch[];
}

const BAR_LUMA = 20;
const STEP = 40;
/** The band burned-in subtitles and news banners sit in, as shares of the picture height. */
const TEXT_BAND = { from: 0.76, to: 0.97 };
const TEXT_EDGES = 0.08;
const PATCH = { width: 0.14, height: 0.14 };

const at = (frame: Uint8Array, size: FrameSize, p: { x: number; y: number }): number =>
  frame[p.y * size.width + p.x] ?? 0;

function rowMean(frame: Uint8Array, size: FrameSize, y: number): number {
  let sum = 0;
  for (let x = 0; x < size.width; x += 1) sum += at(frame, size, { x, y });
  return sum / size.width;
}

/** Share of horizontal neighbours more than STEP apart inside a rectangle. */
function edgeShare(
  frame: Uint8Array,
  size: FrameSize,
  r: { x0: number; x1: number; y0: number; y1: number },
): number {
  let steps = 0;
  let pairs = 0;
  for (let y = r.y0; y < r.y1; y += 1)
    for (let x = r.x0; x + 1 < r.x1; x += 1) {
      pairs += 1;
      if (Math.abs(at(frame, size, { x: x + 1, y }) - at(frame, size, { x, y })) > STEP) steps += 1;
    }
  return pairs === 0 ? 0 : steps / pairs;
}

function bars(frame: Uint8Array, size: FrameSize): { top: number; bottom: number } {
  let top = 0;
  while (top < size.height / 2 && rowMean(frame, size, top) < BAR_LUMA) top += 1;
  let bottom = 0;
  while (bottom < size.height / 2 && rowMean(frame, size, size.height - 1 - bottom) < BAR_LUMA)
    bottom += 1;
  return { top: top / size.height, bottom: bottom / size.height };
}

function patch(frame: Uint8Array, size: FrameSize, r: { x0: number; y0: number }): CornerPatch {
  const w = Math.max(2, Math.round(size.width * PATCH.width));
  const h = Math.max(1, Math.round(size.height * PATCH.height));
  const rect = { x0: r.x0, x1: r.x0 + w, y0: r.y0, y1: r.y0 + h };
  let sum = 0;
  for (let y = rect.y0; y < rect.y1; y += 1)
    for (let x = rect.x0; x < rect.x1; x += 1) sum += at(frame, size, { x, y });
  return { mean: sum / (w * h), edges: edgeShare(frame, size, rect) };
}

/** Bars, bottom text and corner patches of one grey frame, inside its picture (bars left out). */
export function frameEdges(frame: Uint8Array, size: FrameSize): FrameEdges {
  const bar = bars(frame, size);
  const y0 = Math.round(bar.top * size.height);
  const y1 = size.height - Math.round(bar.bottom * size.height);
  const span = Math.max(1, y1 - y0);
  const row = (share: number) => y0 + Math.round(span * share);
  const band = edgeShare(frame, size, {
    x0: 0,
    x1: size.width,
    y0: row(TEXT_BAND.from),
    y1: row(TEXT_BAND.to),
  });
  const middle = edgeShare(frame, size, { x0: 0, x1: size.width, y0: row(0.35), y1: row(0.6) });
  const w = Math.round(size.width * PATCH.width);
  const h = Math.round(span * PATCH.height);
  const corners = [
    patch(frame, size, { x0: 0, y0 }),
    patch(frame, size, { x0: size.width - w, y0 }),
    patch(frame, size, { x0: 0, y0: y1 - h }),
    patch(frame, size, { x0: size.width - w, y0: y1 - h }),
  ];
  return {
    barTop: bar.top,
    barBottom: bar.bottom,
    bottomText: band >= TEXT_EDGES && band > middle * 2,
    corners,
  };
}

export interface ShotCrop {
  readonly top: number;
  readonly bottom: number;
}

const LOGO_STILL = 3;
const LOGO_EDGES = 0.12;
/** Burned-in text and banners are cut with the band they sit in. */
const TEXT_CUT = 1 - TEXT_BAND.from;
const CORNER_CUT = PATCH.height + 0.02;

/** A corner that stays the same while the shot moves and has sharp detail: a logo. */
function logoAt(frames: readonly FrameEdges[], k: number): boolean {
  const patches = frames.map((f) => f.corners[k] ?? { mean: 0, edges: 0 });
  const means = patches.map((p) => p.mean);
  const still = Math.max(...means) - Math.min(...means) < LOGO_STILL;
  return still && patches.every((p) => p.edges >= LOGO_EDGES);
}

/**
 * The bands to cut off a shot, from its first, middle and last frames: bars seen in all of them,
 * bottom text seen in two, and logos in still, detailed corners while the shot moves.
 */
export function shotCrop(frames: readonly FrameEdges[], moving: boolean): ShotCrop {
  if (frames.length === 0) return { top: 0, bottom: 0 };
  const top = Math.min(...frames.map((f) => f.barTop));
  const bottom = Math.min(...frames.map((f) => f.barBottom));
  const inner = 1 - top - bottom;
  const text = frames.filter((f) => f.bottomText).length * 3 >= frames.length * 2;
  const logos = moving && frames.length > 1;
  const topLogo = logos && (logoAt(frames, 0) || logoAt(frames, 1));
  const bottomLogo = logos && (logoAt(frames, 2) || logoAt(frames, 3));
  const cutTop = topLogo ? CORNER_CUT : 0;
  const cutBottom = Math.max(text ? TEXT_CUT : 0, bottomLogo ? CORNER_CUT : 0);
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return { top: round(top + inner * cutTop), bottom: round(bottom + inner * cutBottom) };
}
