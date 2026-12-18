import { describe, expect, it } from 'vitest';
import { frameLayout } from './frame-layout.js';
import { safeBox, type Rect } from './geometry.js';
import { coverBand } from './cover-band.js';
import { placeHook, type HookPlaceInput } from './hook-position.js';

const DESIGN = { width: 1080, height: 1920 };
const SAFE = safeBox(DESIGN);
const STEP = 132;
/** Designer order: upper first, then middle, then top. */
const POSITIONS = [
  { name: 'upper', y: 520 },
  { name: 'middle', y: 860 },
  { name: 'top', y: 330 },
];

const FACE: Rect = { x: 300, y: 1000, width: 480, height: 400 };

/** `noFace: true` leaves the face box out (no face track). */
function place(patch: Partial<HookPlaceInput> & { readonly noFace?: boolean } = {}) {
  const { noFace, ...rest } = patch;
  return placeHook({
    positions: POSITIONS,
    requested: 'auto',
    lines: 3,
    maxLines: 3,
    lineStepPx: STEP,
    designedCentreY: 960,
    safeBox: SAFE,
    ...(noFace === true ? {} : { faceBox: FACE }),
    ...rest,
  });
}

function codes(result: ReturnType<typeof placeHook>): string[] {
  return result.issues.map((issue) => issue.code);
}

/** Line centres of the template (designed for 3 lines around y 960) after the shift. */
function lineCentres(shift: number, lines: number): number[] {
  const first = 960 - STEP;
  return Array.from({ length: lines }, (_, index) => first + index * STEP + shift);
}

describe('placeHook block centring (edge case 21)', () => {
  it.each([1, 2, 3])('keeps %i used line(s) centred on the position', (lines) => {
    const result = place({ requested: 'middle', lines });
    const centres = lineCentres(result.shiftPx, lines);
    const centre = ((centres[0] ?? 0) + (centres.at(-1) ?? 0)) / 2;
    expect(centre).toBe(860);
    expect(result.shiftPx).toBe(860 - 960 + ((3 - lines) * STEP) / 2);
  });

  it('shifts down (positive) to centre fewer lines: unused lines sit below', () => {
    expect(place({ requested: 'middle', lines: 1 }).shiftPx).toBe(-100 + STEP);
    expect(place({ requested: 'middle', lines: 3 }).shiftPx).toBe(-100);
  });
});

describe('placeHook named positions', () => {
  it('uses the named y and warns when it covers the face', () => {
    const result = place({
      requested: 'middle',
      faceBox: { x: 0, y: 700, width: 500, height: 400 },
    });
    expect(result.position).toBe('middle');
    expect(result.centreY).toBe(860);
    expect(codes(result)).toEqual(['HOOK_COVERS_FACE']);
  });

  it('warns when a named position overlaps the captions', () => {
    const result = place({ requested: 'upper', captionTopY: 600 });
    expect(codes(result)).toEqual(['HOOK_CAPTION_COLLISION']);
  });

  it('places an unknown name as auto', () => {
    expect(place({ requested: 'nowhere' }).position).toBe('upper');
  });
});

describe('placeHook auto (edge cases 22, 23)', () => {
  it('takes the first designer position clear of the face', () => {
    const result = place({ faceBox: { x: 300, y: 400, width: 480, height: 200 } });
    expect(result.position).toBe('middle');
    expect(result.issues).toEqual([]);
  });

  it('takes the first position and warns without a face track', () => {
    const result = place({ noFace: true });
    expect(result.position).toBe('upper');
    expect(codes(result)).toEqual(['CUE_PLACEMENT_NO_FACE']);
    expect(result.issues[0]?.severity).toBe('warning');
  });

  it('stays above the caption block when captions show', () => {
    const face: Rect = { x: 300, y: 150, width: 480, height: 300 };
    expect(place({ faceBox: face }).position).toBe('middle');
    const result = place({ faceBox: face, captionTopY: 1000 });
    expect(result.position).toBe('upper');
    expect(codes(result)).toEqual(['HOOK_COVERS_FACE']);
  });

  it('uses the highest position with a warning when none clears the captions', () => {
    const result = place({ captionTopY: 200 });
    expect(result.position).toBe('top');
    expect(codes(result)).toEqual(['HOOK_CAPTION_COLLISION']);
  });

  it('uses the first position with a warning when none clears the face', () => {
    const result = place({ faceBox: { x: 0, y: 0, width: 1080, height: 1600 } });
    expect(result.position).toBe('upper');
    expect(codes(result)).toEqual(['HOOK_COVERS_FACE']);
  });

  it('checks the face against the block actually used (1 line is shorter)', () => {
    const face: Rect = { x: 0, y: 650, width: 1080, height: 300 };
    expect(place({ faceBox: face, lines: 3 }).position).toBe('top');
    expect(place({ faceBox: face, lines: 1 }).position).toBe('upper');
  });
});

describe('placeHook clamping', () => {
  it('keeps the block inside the safe box at the top', () => {
    const result = place({ positions: [{ name: 'top', y: 50 }], requested: 'top' });
    expect(result.centreY).toBe(SAFE.y + (3 * STEP) / 2);
    expect(result.shiftPx).toBe(result.centreY - 960);
  });

  it('keeps the block inside the safe box at the bottom', () => {
    const result = place({ positions: [{ name: 'low', y: 1900 }], requested: 'low', lines: 2 });
    expect(result.centreY).toBe(SAFE.y + SAFE.height - STEP);
  });

  it('honours a given half height', () => {
    const result = place({
      positions: [{ name: 'top', y: 0 }],
      requested: 'top',
      halfHeightPx: 90,
    });
    expect(result.centreY).toBe(SAFE.y + 90);
  });

  it('checks the clamped place against the face', () => {
    const positions = [
      { name: 'top', y: 0 },
      { name: 'middle', y: 860 },
    ];
    const face: Rect = { x: 0, y: 300, width: 1080, height: 300 };
    expect(place({ positions, faceBox: face }).position).toBe('middle');
  });
});

describe('placeHook across canvases (edge case 27)', () => {
  const face: Rect = { x: 300, y: 400, width: 480, height: 300 };
  const canvases = [
    { width: 1080, height: 1920 },
    { width: 1920, height: 1080 },
    { width: 1080, height: 1080 },
    { width: 1080, height: 1350 },
    { width: 1440, height: 1080 },
  ];

  it.each(canvases)('picks the same place and stays in the safe box on %o', (size) => {
    const layout = frameLayout(size, DESIGN);
    const toFrame = (y: number) => layout.designDest.y + y * layout.designScale;
    const toDesign = (y: number) => (y - layout.designDest.y) / layout.designScale;
    const frameFace = { top: toFrame(face.y), bottom: toFrame(face.y + face.height) };
    const designFace = {
      ...face,
      y: toDesign(frameFace.top),
      height: toDesign(frameFace.bottom) - toDesign(frameFace.top),
    };
    const result = place({ faceBox: designFace, lines: 2 });
    expect(result.position).toBe('middle');
    const half = STEP * layout.designScale;
    const centre = toFrame(result.centreY);
    expect(centre - half).toBeGreaterThanOrEqual(layout.safeBox.y - 1e-6);
    expect(centre + half).toBeLessThanOrEqual(layout.safeBox.y + layout.safeBox.height + 1e-6);
  });

  it('scales with the design: double-size inputs give a double shift', () => {
    const base = place({ requested: 'upper', lines: 2 });
    const doubled = placeHook({
      positions: POSITIONS.map((item) => ({ ...item, y: item.y * 2 })),
      requested: 'upper',
      lines: 2,
      maxLines: 3,
      lineStepPx: STEP * 2,
      designedCentreY: 1920,
      safeBox: safeBox({ width: 2160, height: 3840 }),
      faceBox: { x: 600, y: 2000, width: 960, height: 800 },
    });
    expect(doubled.shiftPx).toBe(base.shiftPx * 2);
    expect(doubled.position).toBe(base.position);
  });
});

describe('coverBand', () => {
  it('is y 420–1500 on the 1920 design canvas', () => {
    expect(coverBand(1920)).toEqual({ top: 420, bottom: 1500 });
  });

  it('scales and rounds with the design height', () => {
    expect(coverBand(3840)).toEqual({ top: 840, bottom: 3000 });
    expect(coverBand(1080)).toEqual({ top: 236, bottom: 844 });
  });
});

describe('placeHook auto inside the cover band', () => {
  const BAND = { top: 420, bottom: 1500 };
  const faceAt = (y: number, bottom: number): Rect => ({
    x: 300,
    y,
    width: 480,
    height: bottom - y,
  });

  it('auto: 2-line upper outside the band is nudged down into it', () => {
    const result = place({ coverBand: BAND, lines: 2, faceBox: faceAt(700, 1100) });
    expect(result.position).toBe('upper');
    expect(result.centreY).toBe(552);
    expect(result.issues).toEqual([]);
  });

  it('auto: in-band designer position beats a nudge', () => {
    const result = place({ coverBand: BAND, lines: 2, faceBox: faceAt(300, 600) });
    expect(result.position).toBe('middle');
    expect(result.centreY).toBe(860);
    expect(result.issues).toEqual([]);
  });

  it('auto: no in-crop place clear of the face → one warning, shorten hint', () => {
    const result = place({ coverBand: BAND, lines: 2, faceBox: faceAt(380, 1300) });
    expect(codes(result)).toEqual(['HOOK_COVERS_FACE']);
    expect(result.issues[0]?.hint).toContain('Shorten the hook');
    expect(result.centreY - STEP).toBeGreaterThanOrEqual(420);
    expect(result.centreY + STEP).toBeLessThanOrEqual(1500);
  });

  it('auto: out-of-band place clear of the face → COVER_OUTSIDE_CROP only', () => {
    const result = place({
      coverBand: BAND,
      positions: [
        { name: 'upper', y: 520 },
        { name: 'top', y: 330 },
      ],
      lines: 1,
      faceBox: faceAt(500, 1400),
    });
    expect(result.position).toBe('top');
    expect(result.centreY).toBe(330);
    expect(codes(result)).toEqual(['COVER_OUTSIDE_CROP']);
    expect(result.issues[0]?.path).toBe('style.slots.hook.position');
  });

  it('named position is never nudged', () => {
    const result = place({ coverBand: BAND, requested: 'upper', lines: 2 });
    expect(result.centreY).toBe(520);
  });

  it('a named position covering the face suggests auto', () => {
    const result = place({ coverBand: BAND, requested: 'middle', faceBox: faceAt(700, 1100) });
    expect(result.issues[0]?.hint).toBe(
      'Use position "auto": it keeps the card off the face and inside the cover crop when it can.',
    );
  });
});
