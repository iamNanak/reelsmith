import { describe, expect, it } from 'vitest';
import { coverBand } from './cover-band.js';
import { safeBox, type Rect } from './geometry.js';
import { placeHook, type HookPlaceInput } from './hook-position.js';

/** placeHook with a header (`extraTopPx`) above the text block: Task 9 of motion Phase 6. */
const DESIGN = { width: 1080, height: 1920 };
const SAFE = safeBox(DESIGN);
const STEP = 132;
const HEADER = 462;
const FACE: Rect = { x: 300, y: 1000, width: 480, height: 350 };
const POSITIONS = [
  { name: 'low', y: 1460 },
  { name: 'upper', y: 520 },
];

function place(patch: Partial<HookPlaceInput> = {}) {
  return placeHook({
    positions: POSITIONS,
    requested: 'auto',
    lines: 1,
    maxLines: 3,
    lineStepPx: STEP,
    designedCentreY: 960,
    safeBox: SAFE,
    faceBox: FACE,
    ...patch,
  });
}

describe('placeHook with a header above the text (extraTopPx)', () => {
  it('extraTopPx moves auto off a face the header would cover', () => {
    expect(place().position).toBe('low');
    const placed = place({ extraTopPx: HEADER });
    expect(placed.position).toBe('upper');
    expect(placed.issues).toEqual([]);
  });

  it('absent or 0 places exactly as today', () => {
    expect(place({ extraTopPx: 0 })).toEqual(place());
  });

  it('warns when a named position puts the header on the face', () => {
    const placed = place({ requested: 'low', extraTopPx: HEADER });
    expect(placed.issues.map((issue) => issue.code)).toEqual(['HOOK_COVERS_FACE']);
  });

  it('keeps the header inside the safe box at the top', () => {
    const placed = place({
      positions: [{ name: 'top', y: 50 }],
      requested: 'top',
      extraTopPx: 200,
    });
    expect(placed.centreY).toBe(SAFE.y + 200 + STEP / 2);
    expect(placed.textTopY).toBe(SAFE.y + 200);
  });

  it('keeps the text inside when text and header together are too tall', () => {
    const extraTopPx = SAFE.height;
    const placed = place({ positions: [{ name: 'top', y: 50 }], requested: 'top', extraTopPx });
    expect(placed.centreY).toBe(SAFE.y + SAFE.height - STEP / 2);
  });

  it('nudges the header inside the cover band too', () => {
    const band = coverBand(DESIGN.height);
    const placed = place({
      positions: [{ name: 'upper', y: 520 }],
      faceBox: { x: 0, y: 1450, width: 1080, height: 50 },
      coverBand: band,
      extraTopPx: HEADER,
    });
    expect(placed.textTopY - HEADER).toBeGreaterThanOrEqual(band.top);
    expect(placed.issues).toEqual([]);
  });

  it('reports the text top it placed', () => {
    const placed = place({ lines: 3 });
    expect(placed.textTopY).toBe(placed.centreY - (3 * STEP) / 2);
  });
});
