import type { SourceToFrameAt } from './camera-view.js';
import { headTopOf, median } from './cue-placement.js';
import type { FaceSample } from './face-path.js';
import type { Rect } from './geometry.js';
import { HOOK_MARKER_GROUP } from './hook-cue.js';
import { isObject, numberField, objectsIn, type JsonObject } from './lottie-json.js';
import { collectSlotSites } from './lottie-layers.js';
import { readCueMarkers } from './lottie-markers.js';
import { slotBaseline } from './slot-baseline.js';

/**
 * Placement convention for hook templates (slot contract, "Hook card", "Placement
 * convention"). hooks.json `positions` are the y of the text **block's visual centre**. Point
 * text draws its baseline at the layer origin, so the designed block centre is read from the
 * template as
 *
 *   designedCentreY = (baseline of slot:line-1 + baseline of slot:line-<maxLines>) / 2
 *                     − ascent / 2
 *
 * where `ascent` is the letters' height above the baseline: the Lottie font list's `ascent`
 * share of the designed size (the whole size when the font list has none), as for featured
 * cues (slot-baseline.ts). Baselines are read on the settled card (the `hook.hold` frame, which
 * frame 0 shows), so lines that slide in are measured where they stop. For the stand-in pills (baselines 863 and 1127, Anton ascent 75 % of
 * 96 px) that is 995 − 36 = 959, one pixel off its middle plate's centre (960). Design pixels.
 * Undefined when a line layer has no readable position or size.
 */
export function hookDesignedCentreY(template: unknown, maxLines: number): number | undefined {
  const first = slotBaseline(template, 'line-1');
  const hold = holdFrame(template);
  const top = settledY(template, { name: 'line-1', hold });
  const bottom = settledY(template, { name: `line-${String(maxLines)}`, hold });
  if (first === undefined || top === undefined || bottom === undefined) return undefined;
  return (top + bottom) / 2 - first.ascentPx / 2;
}

/** The first frame of `hook.hold`: the settled card frame 0 shows (decision 0013). */
function holdFrame(template: unknown): number {
  const markers = readCueMarkers(template, HOOK_MARKER_GROUP);
  return markers.ok ? markers.value.hold.startFrame : 0;
}

/**
 * A line layer's baseline y on the settled card: its fixed position, or for a keyframed
 * position (a line that slides in) the last keyframe at or before the hold frame.
 */
function settledY(template: unknown, line: { name: string; hold: number }): number | undefined {
  const sites = collectSlotSites(template);
  const site = (sites.ok ? sites.value : []).find(
    (item) => item.kind === 'text' && item.name === line.name,
  );
  if (site?.kind !== 'text') return undefined;
  const transform = isObject(site.layer.ks) ? site.layer.ks : {};
  const position = isObject(transform.p) ? transform.p : {};
  const value = position.a === 1 ? settledKey(position, line.hold) : position.k;
  const y: unknown = Array.isArray(value) ? value[1] : undefined;
  return typeof y === 'number' && Number.isFinite(y) ? y : undefined;
}

/** A keyframed value at the hold: the last keyframe at or before it, else the first. */
function settledKey(property: JsonObject, hold: number): unknown {
  const keys = objectsIn(property.k);
  const settled = keys.filter((key) => (numberField(key, 't') ?? 0) <= hold).at(-1);
  return (settled ?? keys[0])?.s;
}

/** The face samples while the hook shows. */
export interface HookFaceWindow {
  readonly samples: readonly FaceSample[];
  /** Output ms the hook is on screen. */
  readonly fromMs: number;
  readonly toMs: number;
  /** Source ms → output ms; undefined inside a cut. */
  readonly toOutputMs: (sourceMs: number) => number | undefined;
  /** Face-track points → frame pixels, the way each moment was cut. */
  readonly toFrame: SourceToFrameAt;
}

interface Edges {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function edgesOf(window: HookFaceWindow, sample: FaceSample): Edges[] {
  const { atMs, box } = sample;
  const at = window.toOutputMs(atMs);
  if (box === undefined || at === undefined || at < window.fromMs || at > window.toMs) return [];
  // The head, not just brows to chin: hair or a hijab rises above the face box.
  const topLeft = window.toFrame({ x: box.x, y: headTopOf(box) }, atMs);
  const bottomRight = window.toFrame({ x: box.x + box.w, y: box.y + box.h }, atMs);
  if (topLeft === undefined || bottomRight === undefined) return [];
  return [{ left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y }];
}

/**
 * The speaker's head while the hook shows, in frame pixels: the median of each edge over the
 * samples on screen then (one box, so a stray detection does not move the card). Undefined when
 * no face was seen in that time.
 */
export function hookFaceBox(window: HookFaceWindow): Rect | undefined {
  const edges = window.samples.flatMap((sample) => edgesOf(window, sample));
  const left = median(edges.map((edge) => edge.left));
  const top = median(edges.map((edge) => edge.top));
  const right = median(edges.map((edge) => edge.right));
  const bottom = median(edges.map((edge) => edge.bottom));
  if (left === undefined || top === undefined || right === undefined || bottom === undefined) {
    return undefined;
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}
