import { splitRow, type CanvasSize, type VizSpec } from '@reelsmith/schema';
import { faceCircleGeometry } from './face-circle.js';

export type VizLayout = VizSpec['layout'];

/** An axis-aligned box in canvas pixels. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface Margins {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/**
 * Margins as fractions of the frame. Tall frames (9:16) keep clear of the caption band and app
 * buttons: nothing in the bottom 20% or right 12%. Wider frames have less platform UI.
 */
const TALL: Margins = { top: 0.08, right: 0.12, bottom: 0.2, left: 0.06 };
const PORTRAIT: Margins = { top: 0.06, right: 0.08, bottom: 0.14, left: 0.06 };
const WIDE: Margins = { top: 0.07, right: 0.06, bottom: 0.12, left: 0.06 };

/**
 * The most a vertical app covers at the top of a tall frame. Mirrors appUiMargins() in
 * packages/mcp/src/domain/safe-zones.ts (viz cannot import mcp); keep the two equal.
 */
const APP_TOP_BAR_SHARE = 0.15;

function marginsFor(size: CanvasSize): Margins {
  const aspect = size.width / size.height;
  if (aspect < 0.7) return TALL;
  if (aspect < 1.2) return PORTRAIT;
  return WIDE;
}

/** The part of the frame a visual may use at all. */
export function safeBox(size: CanvasSize): Box {
  const m = marginsFor(size);
  const x = Math.round(size.width * m.left);
  const y = Math.round(size.height * m.top);
  return {
    x,
    y,
    width: Math.round(size.width * (1 - m.right)) - x,
    height: Math.round(size.height * (1 - m.bottom)) - y,
  };
}

/** Smallest text size allowed: 4% of the frame height. */
export function minTextPx(size: CanvasSize): number {
  return Math.ceil(size.height * 0.04);
}

/** Preferred label size: wide frames are watched smaller, so labels go 30% over the minimum. */
export function bodyTextPx(size: CanvasSize): number {
  const min = minTextPx(size);
  return size.width > size.height ? Math.round(min * 1.3) : min;
}

/** Share of the safe box each placement uses, measured from its top or bottom. */
const LOWER_PLATE_SHARE = 0.42;
const BEHIND_SPEAKER_SHARE = 0.62;

/** True when the two boxes share any area. */
export function boxesOverlap(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** How far below its place a visual starts its entry: 3% of the frame height. */
export function entryRisePx(size: CanvasSize): number {
  return Math.round(size.height * 0.03);
}

/**
 * Room kept between a visual and the captions: half the minimum text size, plus the entry
 * rise, so a visual sliding into place never reaches them either.
 */
export function captionGapPx(size: CanvasSize): number {
  return Math.round(minTextPx(size) * 0.5) + entryRisePx(size);
}

/**
 * The part of the safe box a visual may use when captions sit in `captionBox`: the taller of
 * the parts above and below the captions, a gap away from them. Without captions, or when they
 * sit clear of the safe box, it is the safe box itself.
 */
export function visualArea(size: CanvasSize, captionBox?: Box): Box {
  const safe = safeBox(size);
  if (captionBox === undefined) return safe;
  const gap = captionGapPx(size);
  const keepOut = { ...captionBox, y: captionBox.y - gap, height: captionBox.height + 2 * gap };
  if (!boxesOverlap(safe, keepOut)) return safe;
  const bottom = safe.y + safe.height;
  const above = Math.max(0, keepOut.y - safe.y);
  const belowY = Math.min(bottom, keepOut.y + keepOut.height);
  const below = bottom - belowY;
  return above >= below ? { ...safe, height: above } : { ...safe, y: belowY, height: below };
}

/**
 * How tall a placement is: its share of the safe box, so captions move it rather than shrink
 * it, unless the room left beside the captions is smaller still.
 */
function placementHeight(share: number, size: CanvasSize, area: Box): number {
  return Math.min(area.height, Math.round(safeBox(size).height * share));
}

/**
 * Where the plate behind a lower-plate or top-card visual sits (a lower plate at the bottom of
 * the visual area just above the captions, a top card at its top), or undefined for the other
 * layouts. Both are the same size.
 */
export function plateBox(layout: VizLayout, size: CanvasSize, captionBox?: Box): Box | undefined {
  if (layout !== 'lower-plate' && layout !== 'top-card') return undefined;
  const area = visualArea(size, captionBox);
  const height = placementHeight(LOWER_PLATE_SHARE, size, area);
  if (layout === 'lower-plate') {
    return { x: area.x, y: area.y + area.height - height, width: area.width, height };
  }
  const y = Math.max(area.y, topCardFloorY(size));
  return { x: area.x, y, width: area.width, height: Math.min(height, area.y + area.height - y) };
}

/**
 * The highest a top card starts: on tall frames, the vertical apps' top-bar line, so its text
 * never sits under their UI (VISUAL_UNDER_APP_UI); elsewhere the top of the frame. The card
 * keeps its height (a shorter card no longer fits a full short-list or table).
 */
function topCardFloorY(size: CanvasSize): number {
  return marginsFor(size) === TALL ? Math.round(size.height * APP_TOP_BAR_SHARE) : 0;
}

/**
 * The layout a visual really uses on this frame: a split falls back to full-screen where the
 * canvas cannot split (16:9, 4:5, 4:3) or the captions sit in the top half; a face-circle falls
 * back the same way on canvases wider than 4:5 or with captions too close under its board (see
 * faceCircleGeometry).
 */
export function layoutOn(layout: VizLayout, size: CanvasSize, captionBox?: Box): VizLayout {
  if (layout === 'face-circle') {
    return faceCircleGeometry(size, captionBox?.y) === undefined ? 'full-screen' : layout;
  }
  if (layout !== 'split') return layout;
  return splitRow(size, captionBox?.y) === undefined ? 'full-screen' : layout;
}

/**
 * The part of the top (visual) half of a split a template may use: the safe margins, ending
 * half a text line above the split row. Undefined when the canvas does not split.
 */
function splitPanelArea(size: CanvasSize): Box | undefined {
  const row = splitRow(size);
  if (row === undefined) return undefined;
  const safe = safeBox(size);
  const bottom = row - Math.round(minTextPx(size) * 0.5);
  return { ...safe, height: Math.max(0, bottom - safe.y) };
}

/** The board above a face-circle's speaker circle: the safe margins, ending at the board edge. */
function faceCircleBoard(size: CanvasSize, captionBox?: Box): Box | undefined {
  const geometry = faceCircleGeometry(size, captionBox?.y);
  if (geometry === undefined) return undefined;
  const safe = safeBox(size);
  return { ...safe, height: Math.max(0, geometry.boardBottom - safe.y) };
}

/** The fixed panel a layout draws in (a split's top half, a face-circle's board), if it has one. */
function panelArea(layout: VizLayout, size: CanvasSize, captionBox?: Box): Box | undefined {
  if (layout === 'split') return splitPanelArea(size);
  return layout === 'face-circle' ? faceCircleBoard(size, captionBox) : undefined;
}

/** Where a visual's content may land at all: the layout's panel, else the visual area. */
export function allowedArea(layout: VizLayout, size: CanvasSize, captionBox?: Box): Box {
  return panelArea(layout, size, captionBox) ?? visualArea(size, captionBox);
}

/** The box a template lays its content out in, for a placement mode. */
export function contentBox(layout: VizLayout, size: CanvasSize, captionBox?: Box): Box {
  const panel = panelArea(layout, size, captionBox);
  if (panel !== undefined) return panel;
  const area = visualArea(size, captionBox);
  const plate = plateBox(layout, size, captionBox);
  if (plate !== undefined) return insetBox(plate, Math.round(minTextPx(size) * 0.6));
  if (layout === 'behind-speaker') {
    return { ...area, height: placementHeight(BEHIND_SPEAKER_SHARE, size, area) };
  }
  return area;
}

export function insetBox(box: Box, by: number): Box {
  return {
    x: box.x + by,
    y: box.y + by,
    width: Math.max(0, box.width - 2 * by),
    height: Math.max(0, box.height - 2 * by),
  };
}

/** True when `inner` lies inside `outer` (a 1 px tolerance for rounding). */
export function boxContains(outer: Box, inner: Box): boolean {
  return (
    inner.x >= outer.x - 1 &&
    inner.y >= outer.y - 1 &&
    inner.x + inner.width <= outer.x + outer.width + 1 &&
    inner.y + inner.height <= outer.y + outer.height + 1
  );
}
