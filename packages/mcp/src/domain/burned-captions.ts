/**
 * Subtitles already burned into the source picture (a downloaded Short, a re-upload). Reelsmith's
 * own captions would sit on top of them, so plan_edit warns SOURCE_HAS_CAPTIONS and offers two
 * exact fixes: captions off, or captions moved to the top. Detection is pixel maths only (clone's
 * text-band finder, no OCR), so it behaves the same on every OS. Pure.
 *
 * Burned captions count as found when a text band shows at one height in enough sampled frames
 * AND its glyphs change between frames. The change rule keeps a whiteboard, a sign, a logo or a
 * fixed name title from counting: they are text at one height too, but they stay the same.
 */
import { findTextBands, type GrayFrame, type TextBand } from '@reelsmith/clone';
import type { PlanIssue } from '@reelsmith/schema';
import { warn } from './limit-kit.js';

export interface BurnedCaptions {
  readonly found: boolean;
  /** Median centre of the caption band: 0 is the top of the picture, 1 the bottom. */
  readonly centerFraction: number;
  /** Share of sampled frames with the band. */
  readonly hitRatio: number;
  readonly framesSampled: number;
  /** How much the band's glyphs change between frames: 0 the same, 1 all different. */
  readonly changeScore: number;
}

export const BURNED_CAPTION_RULES = {
  frames: 12,
  /** The first and last 5% are skipped: intros, end cards. */
  edgeShare: 0.05,
  /** Grey frames this size (a fifth of 1080×1920), as clone reads reels. */
  width: 216,
  height: 384,
  /** Same as clone's caption placement: a band in at least a quarter of the frames. */
  minHitRatio: 0.25,
  /** Bands within this of the cluster's median centre are the same captions. */
  maxSpread: 0.08,
  /**
   * Median glyph change between frames at or above this counts as captions. Calibrated on real
   * clips: one caption held on screen scores 0.00–0.02, changing burned captions 0.58–0.76.
   */
  minChange: 0.35,
} as const;

/** When to read the frames: evenly over the source, skipping the first and last 5%. */
export function burnedCaptionSampleTimes(durationMs: number): number[] {
  const { frames, edgeShare } = BURNED_CAPTION_RULES;
  const from = durationMs * edgeShare;
  const step = (durationMs * (1 - 2 * edgeShare)) / (frames - 1);
  return Array.from({ length: frames }, (_, i) => Math.round(from + i * step));
}

interface Hit {
  readonly frame: GrayFrame;
  readonly band: TextBand;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length === 0) return 0;
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? 0)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/** Per frame, the band nearest `centre` within the spread; frames without one are left out. */
function hitsNear(
  bands: readonly (readonly TextBand[])[],
  frames: readonly GrayFrame[],
  centre: number,
): Hit[] {
  const hits: Hit[] = [];
  bands.forEach((frameBands, index) => {
    const near = frameBands
      .filter((band) => Math.abs(band.centerFraction - centre) <= BURNED_CAPTION_RULES.maxSpread)
      .sort((a, b) => Math.abs(a.centerFraction - centre) - Math.abs(b.centerFraction - centre))[0];
    const frame = frames[index];
    if (near !== undefined && frame !== undefined) hits.push({ frame, band: near });
  });
  return hits;
}

/** Bright-dark glyph edges between horizontal neighbours, as clone's band finder counts them. */
function isEdge(frame: GrayFrame, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x + 1 >= frame.width || y >= frame.height) return false;
  const a = frame.pixels[y * frame.width + x] ?? 0;
  const b = frame.pixels[y * frame.width + x + 1] ?? 0;
  return Math.abs(a - b) >= 70 && Math.max(a, b) >= 170;
}

interface Shift {
  readonly dx: number;
  readonly dy: number;
}

/** Edges of `a` in rows from–to, and how many of them `b` has at the same place once shifted. */
function edgeMatch(
  pair: { a: GrayFrame; b: GrayFrame },
  rows: { from: number; to: number },
  shift: Shift,
) {
  const { a, b } = pair;
  let edges = 0;
  let matched = 0;
  for (let y = rows.from; y <= rows.to; y += 1) {
    for (let x = 0; x + 1 < a.width; x += 1) {
      if (!isEdge(a, x, y)) continue;
      edges += 1;
      if (isEdge(b, x + shift.dx, y + shift.dy)) matched += 1;
    }
  }
  return { edges, matched };
}

const SHIFTS: readonly Shift[] = [-2, -1, 0, 1, 2].flatMap((dy) =>
  [-2, -1, 0, 1, 2].map((dx) => ({ dx, dy })),
);

function rowsOf(frame: GrayFrame, bands: readonly TextBand[]): { from: number; to: number } {
  const top = Math.min(...bands.map((b) => b.centerFraction - b.heightFraction / 2));
  const bottom = Math.max(...bands.map((b) => b.centerFraction + b.heightFraction / 2));
  return {
    from: Math.max(0, Math.floor(top * frame.height) - 1),
    to: Math.min(frame.height - 1, Math.ceil(bottom * frame.height) + 1),
  };
}

/**
 * Share of the two frames' glyph edges in the band that the other frame does not have at the
 * same pixel, at the best of small shifts (up to 2 px): text filmed with a hand-held camera
 * moves a little and is still the same text; new caption words are not.
 */
function pairChange(a: Hit, b: Hit): number {
  const rows = rowsOf(a.frame, [a.band, b.band]);
  const changes = SHIFTS.map((shift) => {
    const ab = edgeMatch({ a: a.frame, b: b.frame }, rows, shift);
    const ba = edgeMatch({ a: b.frame, b: a.frame }, rows, { dx: -shift.dx, dy: -shift.dy });
    const edges = ab.edges + ba.edges;
    return edges === 0 ? 0 : 1 - (ab.matched + ba.matched) / edges;
  });
  return Math.min(...changes);
}

/** Median change between each hit and the next one in time. */
function changeOf(hits: readonly Hit[]): number {
  const changes = hits.slice(1).map((hit, i) => pairChange(hits[i] as Hit, hit));
  return median(changes);
}

interface Cluster {
  readonly centre: number;
  readonly hits: number;
  readonly change: number;
}

function clusterAt(
  bands: readonly (readonly TextBand[])[],
  frames: readonly GrayFrame[],
  seed: number,
): Cluster {
  const first = hitsNear(bands, frames, seed);
  const centre = median(first.map((hit) => hit.band.centerFraction));
  const hits = hitsNear(bands, frames, centre);
  return { centre, hits: hits.length, change: changeOf(hits) };
}

const round = (value: number, places: number): number => Number(value.toFixed(places));

/**
 * Whether the sampled frames show burned-in captions: a text band at one height (± 0.08) in at
 * least a quarter of the frames whose glyphs change between frames. Every band height seen is
 * tried, so a static whiteboard above the captions does not hide them.
 */
export function detectBurnedCaptions(frames: readonly GrayFrame[]): BurnedCaptions {
  const rules = BURNED_CAPTION_RULES;
  const bands = frames.map((frame) => findTextBands(frame));
  const seeds = bands.flat().map((band) => band.centerFraction);
  const clusters = seeds.map((seed) => clusterAt(bands, frames, seed));
  const enough = (c: Cluster) => frames.length > 0 && c.hits / frames.length >= rules.minHitRatio;
  const changing = clusters.filter((c) => enough(c) && c.change >= rules.minChange);
  const pool = changing.length > 0 ? changing : clusters;
  const best = pool.reduce<Cluster | undefined>(
    (top, c) =>
      top === undefined || c.hits > top.hits || (c.hits === top.hits && c.change > top.change)
        ? c
        : top,
    undefined,
  );
  return {
    found: changing.length > 0,
    centerFraction: round(best?.centre ?? 0, 3),
    hitRatio: round(frames.length === 0 ? 0 : (best?.hits ?? 0) / frames.length, 2),
    framesSampled: frames.length,
    changeScore: round(best?.change ?? 0, 2),
  };
}

/** The caption band's top edge goes here when moved to the top: under every app's top bar. */
export interface BottomYProbe {
  /** The bottomY the caption band was laid out with. */
  readonly bottomY: number;
  /** That band's top, in 9:16 pixels. */
  readonly boxY: number;
}

/** The bottomY that puts the caption band's top at `safeTopPx`: the band moves with bottomY. */
export function topBottomY(probe: BottomYProbe, safeTopPx: number): number {
  return Math.ceil(probe.bottomY + safeTopPx - probe.boxY);
}

/** Only burned captions in the lower half leave the top free for Reelsmith's captions. */
export function canMoveToTop(burned: BurnedCaptions): boolean {
  return burned.centerFraction >= 0.5;
}

/** Whether a caption band (top and bottom as shares of the frame height) covers the burned band. */
export function overlapsBurned(
  burned: BurnedCaptions,
  band: { top: number; bottom: number },
): boolean {
  const spread = BURNED_CAPTION_RULES.maxSpread;
  return (
    band.bottom >= burned.centerFraction - spread && band.top <= burned.centerFraction + spread
  );
}

function whereOnScreen(centre: number): string {
  if (centre < 1 / 3) return 'top third';
  return centre < 2 / 3 ? 'middle' : 'lower third';
}

/** SOURCE_HAS_CAPTIONS, with the exact revise edits; the move is offered only with a bottomY. */
export function burnedCaptionsIssue(burned: BurnedCaptions, moveBottomY?: number): PlanIssue {
  const seen = Math.round(burned.hitRatio * burned.framesSampled);
  const off = 'Turn captions off: revise set_captions_enabled {enabled:false}.';
  const move =
    moveBottomY === undefined
      ? ''
      : ` Or move them to the top: set_caption_tweaks {tweaks:{bottomY: ${String(moveBottomY)}}}.`;
  return warn(
    { code: 'SOURCE_HAS_CAPTIONS', path: 'captions.enabled' },
    `This video already has subtitles burned into the picture (seen in ${String(seen)} of ${String(burned.framesSampled)} frames, ${whereOnScreen(burned.centerFraction)}). Reelsmith's captions will show on top of them.`,
    `${off}${move}`,
  );
}
