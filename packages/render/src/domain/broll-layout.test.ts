import { describe, expect, it } from 'vitest';
import { canvasSize } from '@reelsmith/schema';
import {
  cardBox,
  containRect,
  coverSource,
  enlargement,
  moved,
  overlayBoxes,
  pickOverlayBox,
  splitBoxes,
} from './broll-layout.js';
import { BROLL_STYLE_DEFAULTS } from './broll-style.js';
import { frameLayout } from './frame-layout.js';
import { IDENTITY } from './broll-style-types.js';
import { isInsideBox, type Rect } from './geometry.js';

const design = { width: 1080, height: 1920 };
const layout916 = frameLayout(canvasSize('9:16'), design);
const layout169 = frameLayout(canvasSize('16:9'), design);

describe('coverSource', () => {
  it('4000x3000 into 1080x1920 with focus x 0.2 keeps the left part, inside the image', () => {
    const r = coverSource(
      { width: 4000, height: 3000 },
      { width: 1080, height: 1920 },
      { x: 0.2, y: 0.5 },
    );
    expect(r.x).toBe(0);
    expect(r.y).toBe(0);
    expect(r.height).toBe(3000);
    expect(r.width).toBeCloseTo(1687.5, 3);
    expect(r.x + r.width).toBeLessThanOrEqual(4000);
  });

  it('portrait 3000x4000 into 1920x1080 with focus y 0.35: upright cover crop centred on focus, no stretch', () => {
    const r = coverSource(
      { width: 3000, height: 4000 },
      { width: 1920, height: 1080 },
      { x: 0.5, y: 0.35 },
    );
    expect(r.width).toBe(3000);
    expect(r.height).toBeCloseTo(3000 * (1080 / 1920), 3);
    expect(r.width / r.height).toBeCloseTo(1920 / 1080, 5);
    expect(r.y + r.height / 2).toBeCloseTo(0.35 * 4000, 3);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.y + r.height).toBeLessThanOrEqual(4000);
  });

  it('clamps a focus near the edge and defaults to the centre', () => {
    const edge = coverSource(
      { width: 3000, height: 4000 },
      { width: 1920, height: 1080 },
      { x: 0.5, y: 1 },
    );
    expect(edge.y + edge.height).toBeCloseTo(4000, 3);
    const centre = coverSource({ width: 4000, height: 3000 }, { width: 1000, height: 1000 });
    expect(centre).toEqual({ x: 500, y: 0, width: 3000, height: 3000 });
  });
});

describe('containRect', () => {
  it('centres a landscape picture in a portrait box', () => {
    const r = containRect({ width: 1600, height: 900 }, { x: 0, y: 0, width: 1080, height: 1920 });
    expect(r.width).toBe(1080);
    expect(r.height).toBeCloseTo(607.5, 3);
    expect(r.x).toBe(0);
    expect(r.y).toBeCloseTo((1920 - 607.5) / 2, 3);
  });
});

describe('enlargement', () => {
  it('800x600 into 1080x1920: cover 3.2, contain 1.35', () => {
    const image = { width: 800, height: 600 };
    const box = { width: 1080, height: 1920 };
    expect(enlargement(image, box, 'cover')).toBeCloseTo(3.2, 5);
    expect(enlargement(image, box, 'contain')).toBeCloseTo(1.35, 5);
  });
});

describe('cardBox', () => {
  const card = {
    ...BROLL_STYLE_DEFAULTS.card,
    boxes: { '9:16': { widthPx: 900, heightPx: 1100 }, '16:9': { widthPx: 1200, heightPx: 700 } },
  };

  it('scales the 9:16 box, shrinks into the safe box, and stays inside it', () => {
    const box = cardBox({ layout: layout916, canvas: '9:16', card });
    expect(isInsideBox(box, layout916.safeBox)).toBe(true);
    expect(box.width / box.height).toBeCloseTo(900 / 1100, 2);
    expect(box.x + box.width / 2).toBeCloseTo(540, 0);
  });

  it('uses the canvas own entry on 16:9, and the 9:16 box when absent', () => {
    const own = cardBox({ layout: layout169, canvas: '16:9', card });
    expect(own.width / own.height).toBeCloseTo(1200 / 700, 2);
    expect(isInsideBox(own, layout169.safeBox)).toBe(true);
    const fallback = cardBox({ layout: layout169, canvas: '4:5', card });
    expect(fallback.width / fallback.height).toBeCloseTo(900 / 1100, 2);
  });

  it('sits above the caption box by the gap', () => {
    const captionBox: Rect = { x: 130, y: 1100, width: 820, height: 200 };
    const box = cardBox({ layout: layout916, canvas: '9:16', card, captionBox });
    expect(box.y + box.height).toBeLessThanOrEqual(1100 - Math.round(layout916.minTextPx / 2));
    expect(box.y).toBeGreaterThanOrEqual(0);
  });
});

describe('overlayBoxes', () => {
  const look = BROLL_STYLE_DEFAULTS.overlay;

  it('right-aligned, upper at the margin; lower clear of the caption box by the gap', () => {
    const captionBox: Rect = { x: 130, y: 1200, width: 820, height: 200 };
    const { upper, lower } = overlayBoxes({ layout: layout916, look, captionBox });
    const s = layout916.safeBox;
    expect(upper).toEqual({ x: s.x + s.width - 48 - 400, y: s.y + 48, width: 400, height: 400 });
    expect(lower.y + lower.height).toBe(1200 - Math.round(layout916.minTextPx / 2));
    expect(lower.x).toBe(upper.x);
  });

  it('left align and no caption box uses the safe-box bottom', () => {
    const { upper, lower } = overlayBoxes({ layout: layout916, look: { ...look, align: 'left' } });
    expect(upper.x).toBe(layout916.safeBox.x + 48);
    expect(lower.y + lower.height).toBe(
      layout916.safeBox.y + layout916.safeBox.height - Math.round(layout916.minTextPx / 2),
    );
  });
});

describe('overlayBoxes on other canvases', () => {
  const layout43 = frameLayout(canvasSize('4:3'), design);

  it('a wide overlay on 4:3 shrinks into the safe box and keeps its aspect', () => {
    const look = { ...BROLL_STYLE_DEFAULTS.overlay, widthPx: 2400, heightPx: 1200 };
    const { upper, lower } = overlayBoxes({ layout: layout43, look });
    for (const box of [upper, lower]) {
      expect(isInsideBox(box, layout43.safeBox)).toBe(true);
      expect(box.width / box.height).toBeCloseTo(2, 1);
    }
  });

  it('captions near the top keep lower inside the safe box (lower = upper)', () => {
    const captionBox: Rect = { x: 130, y: 300, width: 820, height: 200 };
    const { upper, lower } = overlayBoxes({
      layout: layout916,
      look: BROLL_STYLE_DEFAULTS.overlay,
      captionBox,
    });
    expect(isInsideBox(lower, layout916.safeBox)).toBe(true);
    expect(lower).toEqual(upper);
  });
});

describe('cardBox with little room', () => {
  it('uses the safe box when the room above the captions is under a quarter of it', () => {
    const captionBox: Rect = { x: 130, y: 200, width: 820, height: 200 };
    const card = {
      ...BROLL_STYLE_DEFAULTS.card,
      boxes: { '9:16': { widthPx: 900, heightPx: 1100 } },
    };
    const box = cardBox({ layout: layout916, canvas: '9:16', card, captionBox });
    expect(box.height).toBeGreaterThan(900);
    expect(isInsideBox(box, layout916.safeBox)).toBe(true);
  });
});

describe('pickOverlayBox', () => {
  const upper: Rect = { x: 500, y: 50, width: 400, height: 400 };
  const lower: Rect = { x: 500, y: 900, width: 400, height: 400 };
  const boxes = { upper, lower };

  it('honours named positions', () => {
    expect(pickOverlayBox(boxes, { position: 'lower', speakers: [] })).toBe(lower);
    expect(pickOverlayBox(boxes, { position: 'upper', speakers: [upper] })).toBe(upper);
  });

  it('auto: face in upper gives lower; both blocked gives least overlap; none gives upper', () => {
    const face: Rect = { x: 520, y: 100, width: 200, height: 200 };
    expect(pickOverlayBox(boxes, { position: 'auto', speakers: [face] })).toBe(lower);
    const big: Rect = { x: 500, y: 300, width: 400, height: 700 };
    // upper overlap 400*150, lower overlap 400*100
    expect(pickOverlayBox(boxes, { position: 'auto', speakers: [big] })).toBe(lower);
    expect(pickOverlayBox(boxes, { position: 'auto', speakers: [] })).toBe(upper);
  });
});

describe('splitBoxes', () => {
  it('split-top: picture top, speaker bottom; split-bottom the reverse', () => {
    const frame = { width: 1080, height: 1920 };
    expect(splitBoxes(frame, 960, 'split-top')).toEqual({
      picture: { x: 0, y: 0, width: 1080, height: 960 },
      speakerHalf: 'bottom',
    });
    expect(splitBoxes(frame, 960, 'split-bottom')).toEqual({
      picture: { x: 0, y: 960, width: 1080, height: 960 },
      speakerHalf: 'top',
    });
  });
});

describe('moved', () => {
  const box: Rect = { x: 100, y: 200, width: 400, height: 300 };
  it('scale 1.15 grows about the centre; identity is unchanged', () => {
    expect(moved(box, IDENTITY)).toEqual(box);
    const r = moved(box, { ...IDENTITY, scale: 1.15 });
    expect(r.width).toBeCloseTo(460, 5);
    expect(r.x + r.width / 2).toBeCloseTo(300, 5);
    expect(r.y + r.height / 2).toBeCloseTo(350, 5);
  });
  it('xPct 100 shifts one box width right; yPct -50 half a height up', () => {
    expect(moved(box, { ...IDENTITY, xPct: 100 }).x).toBe(500);
    expect(moved(box, { ...IDENTITY, yPct: -50 }).y).toBe(50);
  });
});
