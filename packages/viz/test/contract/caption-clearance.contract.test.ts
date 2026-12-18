import { canvasSize, CanvasSchema, type CanvasSize, type VizSpec } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  listTemplates,
  validateVisual,
  visualActiveRange,
  visualFrame,
  type DisplayItem,
  type DisplayList,
} from '../../src/index.js';
import { faceCircleGeometry } from '../../src/domain/face-circle.js';
import { itemBox } from '../../src/domain/item-box.js';
import {
  boxContains,
  boxesOverlap,
  minTextPx,
  safeBox,
  type Box,
} from '../../src/domain/safe-area.js';
import { SETTLE_AT_MS, visualOf, WINDOW, WORDS } from '../support/frames.js';
import { itemBounds } from '../support/item-bounds.js';

/**
 * Captions and visuals never overlap, for every template, layout and canvas, at every moment
 * of the visual. Caption bands are fractions of the frame: render's own two-line caption box
 * on each of the five canvases lies inside "two lines"; "near the top" is a style that sets
 * its captions high; "three lines" is a page with a word split over an extra line.
 */
const BANDS = {
  'two lines': { top: 0.635, bottom: 0.79, readable: true },
  'near the top': { top: 0.1, bottom: 0.27, readable: true },
  'three lines': { top: 0.55, bottom: 0.79, readable: false },
} as const;
type Band = keyof typeof BANDS;

function captionBand(size: CanvasSize, band: Band): Box {
  const x = Math.round(size.width * 0.09);
  const y = Math.round(size.height * BANDS[band].top);
  return {
    x,
    y,
    width: size.width - 2 * x,
    height: Math.round(size.height * BANDS[band].bottom) - y,
  };
}

/**
 * The full-screen card's backdrop, and a full-bleed picture, cover the frame on purpose:
 * render draws the captions on them.
 */
function isCardBackdrop(item: DisplayItem, size: CanvasSize): boolean {
  const kind = item.kind === 'rect' || item.kind === 'image';
  return kind && item.width === size.width && item.height === size.height;
}

/**
 * A face-circle's disc sits where the speaker's circle goes. Render lifts the captions into the
 * strip between the board and the circle for this layout, so these fixed bands do not describe
 * where its captions really are: for it the check is that nothing but the backdrop and disc
 * reaches that strip (see liftedCaptions).
 */
function isFaceCircleDisc(item: DisplayItem, layout: VizSpec['layout'], size: CanvasSize): boolean {
  const circle = faceCircleGeometry(size)?.circle;
  return (
    layout === 'face-circle' &&
    item.kind === 'rect' &&
    circle !== undefined &&
    item.x === circle.x &&
    item.y === circle.y &&
    item.width === circle.width
  );
}

/**
 * Where render may put a face-circle's captions: it lifts them toward the circle, but their text
 * top never goes above the board's bottom plus half a minimum text line (render caption-pills.ts
 * liftFor), and a tall page may reach over the circle. So the strip runs from that line to the
 * circle's bottom; only the disc is exempt.
 */
function liftedCaptions(size: CanvasSize, captionBox: Box): Box {
  const geometry = faceCircleGeometry(size, captionBox.y);
  if (geometry === undefined) return captionBox;
  const { boardBottom, circle } = geometry;
  const y = boardBottom + Math.round(minTextPx(size) * 0.5);
  return { ...captionBox, y, height: circle.y + circle.height - y };
}

function overCaptions(
  list: DisplayList,
  frame: { size: CanvasSize; layout: VizSpec['layout'] },
  captionBox: Box,
): DisplayItem[] {
  const { size, layout } = frame;
  const lifted = layout === 'face-circle' ? liftedCaptions(size, captionBox) : captionBox;
  return list.items.filter((item) => {
    const exempt = isCardBackdrop(item, size) || isFaceCircleDisc(item, layout, size);
    const box = exempt ? undefined : itemBounds(item);
    return box !== undefined && boxesOverlap(box, lifted);
  });
}

const range = visualActiveRange({ window: WINDOW, words: WORDS });

const cases = listTemplates().flatMap((template) =>
  template.layouts.flatMap((layout) =>
    CanvasSchema.options.flatMap((canvas) =>
      (Object.keys(BANDS) as Band[]).map((band) => ({
        id: template.id,
        layout,
        canvas,
        band,
        example: template.example,
      })),
    ),
  ),
);

/** Scanning every 20 ms of a heavy template (map-highlight) can take longer than the 5 s default under load. */
const SCAN_TIMEOUT_MS = 30_000;

describe.each(cases)('$id $layout at $canvas, captions $band', (c) => {
  const { id, layout, canvas, band, example } = c;
  const visual: VizSpec = visualOf(id, example, layout);
  const size = canvasSize(canvas);
  const captionBox = captionBand(size, band);
  const frame = (atMs: number) =>
    visualFrame({
      visual,
      theme: { id: 't' },
      size,
      atMs,
      window: WINDOW,
      words: WORDS,
      captionBox,
    });
  const settled = frame(SETTLE_AT_MS + 100);

  it(
    'draws nothing over the captions at any moment',
    () => {
      for (let atMs = range.startMs; atMs < range.endMs; atMs += 20) {
        expect(
          overCaptions(frame(atMs), { size, layout }, captionBox),
          `at ${String(atMs)} ms`,
        ).toEqual([]);
      }
    },
    SCAN_TIMEOUT_MS,
  );

  const readable = () => {
    expect(validateVisual(visual, { size, captionBox })).toEqual([]);
    expect(settled.items.length).toBeGreaterThan(0);
    for (const item of settled.items) {
      if (item.kind !== 'text') continue;
      expect(item.font.sizePx).toBeGreaterThanOrEqual(Math.ceil(size.height * 0.04));
      const box = itemBox(item);
      expect(box !== undefined && boxContains(safeBox(size), box), item.text).toBe(true);
    }
  };
  const drawsOrSaysWhy = () => {
    if (settled.items.length > 0) return;
    expect(validateVisual(visual, { size, captionBox }).length).toBeGreaterThan(0);
  };

  if (BANDS[band].readable) it('stays readable: validates, text 4% and in the safe area', readable);
  else it('draws, or tells the agent why it cannot', drawsOrSaysWhy);
});
