import { describe, expect, it } from 'vitest';
import { canvasSize } from '@reelsmith/schema';
import { createFakePainter } from '../../../test/fakes/fake-painter.js';
import { createFakeSurface } from '../../../test/fakes/fake-surface.js';
import type { CaptionLayout } from '../../domain/caption-layout.js';
import type { CaptionPage } from '../../domain/caption-pages.js';
import { captionLookFor, DEFAULT_CAPTION_DESIGN } from '../../domain/caption-paint.js';
import type { CaptionUnit } from '../../domain/caption-units.js';
import type { ScheduledCue } from '../../domain/cue-schedule.js';
import { frameLayout } from '../../domain/frame-layout.js';
import { frameStartMs } from '../../domain/frame-clock.js';
import type { RgbaFrame } from '../../ports/frame.port.js';
import type { RgbaRegion } from '../../ports/surface.port.js';
import type { PassContext } from './layer-pass.js';
import { CaptionPass, CuePass } from './overlay-passes.js';

const SIZE = { width: 8, height: 4 };
const FRAME: RgbaFrame = { ...SIZE, data: new Uint8Array(SIZE.width * SIZE.height * 4) };
const span = { startFrame: 0, durationFrames: 30 };

/** A cue on screen from 0 to 1000 ms that paints `region` while on. */
function cue(region: RgbaRegion | undefined, layer: 'back' | 'front' = 'back') {
  const schedule: ScheduledCue = {
    markers: { fps: 30, in: span, hold: span, out: span },
    startMs: 0,
    anchorStartMs: 0,
    anchorEndMs: 1000,
    endMs: 2000,
    id: 'c',
    slot: 'featured',
    visibleFromMs: 0,
    visibleToMs: 1000,
  };
  const animation = { paint: () => region, dispose: () => undefined };
  return { key: 'c', schedule, animation, layer };
}

const box = { x: 0, y: 0, width: 2, height: 2 };
const red: RgbaRegion = { box, data: new Uint8Array(16).fill(255) };

function ctx(atMs: number): PassContext {
  return { index: 0, atMs, view: undefined, marks: { drawnUnderSpeaker: false } };
}

describe('CuePass', () => {
  it('marks the frame when it draws a cue under the speaker', () => {
    const at = ctx(500);
    new CuePass(createFakeSurface(SIZE), [cue(red)]).render(FRAME, at);
    expect(at.marks.drawnUnderSpeaker).toBe(true);
  });

  it('leaves the mark off when no cue is on screen or it paints nothing', () => {
    const off = ctx(1500);
    new CuePass(createFakeSurface(SIZE), [cue(red)]).render(FRAME, off);
    const empty = ctx(500);
    new CuePass(createFakeSurface(SIZE), [cue(undefined)]).render(FRAME, empty);
    expect([off.marks.drawnUnderSpeaker, empty.marks.drawnUnderSpeaker]).toEqual([false, false]);
  });

  it('draws only the cues of its own layer', () => {
    const surface = createFakeSurface(SIZE);
    new CuePass(surface, [cue(red, 'front')]).render(FRAME, ctx(500));
    new CuePass(surface, [cue(red, 'back')], 'front').render(FRAME, ctx(500));
    expect(surface.calls).toEqual([]);
  });

  it('keeps drawing front cues during a split, without marking the frame', () => {
    const split = { ...ctx(500), split: { srcY: 0, destY: 0, height: 2 } };
    const surface = createFakeSurface(SIZE);
    new CuePass(surface, [cue(red, 'front')], 'front').render(FRAME, split);
    new CuePass(surface, [cue(red, 'back')]).render(FRAME, split);
    expect(surface.calls).toEqual(['layer']);
    expect(split.marks.drawnUnderSpeaker).toBe(false);
  });

  it('hides back cues on a stage; front cues still draw', () => {
    const stage = {
      ...ctx(500),
      stage: {
        view: { x: 0, y: 0, width: 8, height: 4 },
        blur: false,
        backdrop: undefined,
        look: { blurPx: 0, darken: 0 },
      },
    };
    const surface = createFakeSurface(SIZE);
    new CuePass(surface, [cue(red, 'back')]).render(FRAME, stage);
    new CuePass(surface, [cue(red, 'front')], 'front').render(FRAME, stage);
    expect(surface.calls).toEqual(['layer']);
  });

  it('hides back cues while a covering B-roll is on; front cues still draw', () => {
    const covered = {
      ...ctx(500),
      broll: { hidesBackCues: true, coversFrame: false, split: false },
    };
    const surface = createFakeSurface(SIZE);
    new CuePass(surface, [cue(red, 'back')]).render(FRAME, covered);
    new CuePass(surface, [cue(red, 'front')], 'front').render(FRAME, covered);
    expect(surface.calls).toEqual(['layer']);
    expect(covered.marks.drawnUnderSpeaker).toBe(false);
    const card = { ...ctx(500), broll: { hidesBackCues: false, coversFrame: false, split: false } };
    new CuePass(surface, [cue(red, 'back')]).render(FRAME, card);
    expect(card.marks.drawnUnderSpeaker).toBe(true);
  });
});

const NINE_SIXTEEN = canvasSize('9:16');
const word: CaptionUnit = {
  words: [0],
  text: 'TELLS',
  emphasis: false,
  startMs: 0,
  endMs: 1000,
  highlightEndMs: 1000,
};
const page: CaptionPage = { lines: [[word]], startMs: 0, endMs: 1000 };
const layout: CaptionLayout = {
  fontPx: 88,
  metrics: { ascent: 100, capHeight: 70, descent: 10 },
  issues: [],
  lines: [{ width: 300, pieces: [{ unit: word, text: 'TELLS', x: 0, width: 300 }] }],
};

/** How many captions a 1 s static page paints at 30 fps with `highlight`. */
function paintsOverOneSecond(highlight: typeof DEFAULT_CAPTION_DESIGN.highlight): number {
  const rate = { num: 30, den: 1 };
  const look = captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN), {
    ...DEFAULT_CAPTION_DESIGN,
    highlight,
  });
  const painter = createFakePainter(NINE_SIXTEEN);
  let painted = 0;
  const counting = {
    ...painter,
    paintCaption: (paint: Parameters<typeof painter.paintCaption>[0]) => {
      painted += 1;
      return painter.paintCaption(paint);
    },
  };
  const surface = createFakeSurface(NINE_SIXTEEN);
  const pass = new CaptionPass({
    surface,
    painter: counting,
    pages: [page],
    layouts: [layout],
    look,
    rate,
  });
  for (let index = 0; index < 30; index += 1) {
    pass.render(FRAME, { ...ctx(frameStartMs(rate, index)), index });
  }
  return painted;
}

describe('CaptionPass', () => {
  it('CaptionPass repaints only inside the pop window', () => {
    // 180 ms at 30 fps: frames 0–5 are in the window; frame 6 onwards reuses one paint.
    const painted = paintsOverOneSecond({ kind: 'pop', scale: 1.15, ms: 180 });
    expect(painted).toBeGreaterThan(2);
    expect(painted).toBeLessThanOrEqual(6 + 2);
  });

  it('paints a colour page once', () => {
    expect(paintsOverOneSecond({ kind: 'colour' })).toBe(1);
  });

  it('reveal draws the words said by each frame, repainting once per word', () => {
    const rate = { num: 30, den: 1 };
    const look = captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN), {
      ...DEFAULT_CAPTION_DESIGN,
      highlight: { kind: 'reveal' },
    });
    const first = { ...word, text: 'NOBODY', endMs: 300, highlightEndMs: 300 };
    const second = { ...word, startMs: 500, endMs: 1000, highlightEndMs: 1000 };
    const two: CaptionLayout = {
      ...layout,
      lines: [
        {
          width: 300,
          pieces: [
            { unit: first, text: 'NOBODY', x: 0, width: 140 },
            { unit: second, text: 'TELLS', x: 160, width: 140 },
          ],
        },
      ],
    };
    const painter = createFakePainter(NINE_SIXTEEN);
    const hidden: boolean[][] = [];
    const recording = {
      ...painter,
      paintCaption: (paint: Parameters<typeof painter.paintCaption>[0]) => {
        hidden.push(paint.runs.map((run) => run.hidden === true));
        return painter.paintCaption(paint);
      },
    };
    const pages = [{ lines: [[first, second]], startMs: 0, endMs: 1000 }];
    const input = { surface: createFakeSurface(NINE_SIXTEEN), painter: recording, look, rate };
    const pass = new CaptionPass({ ...input, pages, layouts: [two] });
    for (let index = 0; index < 30; index += 1) {
      pass.render(FRAME, { ...ctx(frameStartMs(rate, index)), index });
    }
    // The first word lit, the gap (first word still shown, none lit), then the second word.
    expect(hidden).toEqual([
      [false, true],
      [false, true],
      [false, false],
    ]);
  });

  describe('hiddenRanges (the hook card)', () => {
    const rate = { num: 30, den: 1 };
    const look = captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN), DEFAULT_CAPTION_DESIGN);

    /** The frames (0–29, a 1 s page at 30 fps) that draw a caption, and the final pixels. */
    function drawnFrames(hiddenRanges?: readonly { startMs: number; endMs: number }[]) {
      const surface = createFakeSurface(NINE_SIXTEEN);
      const input = { surface, painter: createFakePainter(NINE_SIXTEEN), look, rate };
      const hidden = hiddenRanges === undefined ? {} : { hiddenRanges };
      const pass = new CaptionPass({ ...input, pages: [page], layouts: [layout], ...hidden });
      const drawn: number[] = [];
      for (let index = 0; index < 30; index += 1) {
        const before = surface.calls.length;
        pass.render(FRAME, { ...ctx(frameStartMs(rate, index)), index });
        if (surface.calls.length > before) drawn.push(index);
      }
      return { drawn, pixels: surface.read() };
    }

    it('draws nothing inside a range and draws again on the first frame after it', () => {
      // [300, 600) hides frames 9 (300 ms) to 17 (566.7 ms); frame 18 (600 ms) draws again.
      const { drawn } = drawnFrames([{ startMs: 300, endMs: 600 }]);
      const all = Array.from({ length: 30 }, (_, index) => index);
      expect(drawn).toEqual(all.filter((index) => index < 9 || index >= 18));
    });

    it('hides a frame starting at the range start, not the one starting at its end', () => {
      // [33.3, 66.7): frame 1 (33.3 ms) is hidden, frame 2 (66.7 ms) draws.
      const { drawn } = drawnFrames([
        { startMs: frameStartMs(rate, 1), endMs: frameStartMs(rate, 2) },
      ]);
      expect(drawn.slice(0, 3)).toEqual([0, 2, 3]);
    });

    it('resumes mid-page on the first frame after the range, without re-timing', () => {
      // Hidden from the page start: the first drawn frame is 500 ms, halfway through the page.
      const { drawn } = drawnFrames([{ startMs: 0, endMs: 500 }]);
      expect(drawn[0]).toBe(15);
    });

    it('draws exactly as before with an empty list', () => {
      expect(drawnFrames([])).toEqual(drawnFrames());
    });
  });
});

describe('CaptionPass scrim', () => {
  const look = captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN), DEFAULT_CAPTION_DESIGN);
  const footage = (grey: number): RgbaFrame => ({
    ...NINE_SIXTEEN,
    data: new Uint8Array(NINE_SIXTEEN.width * NINE_SIXTEEN.height * 4).fill(grey),
  });

  function calls(frame: RgbaFrame, scrim?: boolean): string[] {
    const surface = createFakeSurface(NINE_SIXTEEN);
    const input = { surface, painter: createFakePainter(NINE_SIXTEEN), pages: [page], look };
    const rate = { num: 30, den: 1 };
    const pass = new CaptionPass({
      ...input,
      layouts: [layout],
      rate,
      ...(scrim === undefined ? {} : { scrim }),
    });
    pass.render(frame, ctx(0));
    pass.render(frame, ctx(500));
    return surface.calls;
  }

  it('backs a page over bright footage, under the caption on every frame', () => {
    expect(calls(footage(240))).toEqual(['layer', 'layer', 'layer', 'layer']);
  });

  it('draws no scrim over dark footage, or when turned off', () => {
    expect(calls(footage(20))).toEqual(['layer', 'layer']);
    expect(calls(footage(240), false)).toEqual(['layer', 'layer']);
  });
});

describe('CaptionPass on white', () => {
  const look = captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN), DEFAULT_CAPTION_DESIGN);
  const dark: RgbaFrame = {
    ...NINE_SIXTEEN,
    data: new Uint8Array(NINE_SIXTEEN.width * NINE_SIXTEEN.height * 4).fill(20),
  };

  function layers(at: { white?: boolean; headTopY?: number }): RgbaRegion[] {
    const surface = createFakeSurface(NINE_SIXTEEN);
    const drawn: RgbaRegion[] = [];
    const spy = { ...surface, drawLayer: (r: RgbaRegion) => drawn.push(r) };
    const pass = new CaptionPass({
      surface: spy,
      painter: createFakePainter(NINE_SIXTEEN),
      pages: [page],
      layouts: [layout],
      look,
      rate: { num: 30, den: 1 },
      ...(at.white === true ? { whiteRanges: [{ startMs: 0, endMs: 1000 }] } : {}),
    });
    const stage =
      at.headTopY === undefined
        ? {}
        : {
            stage: {
              view: { x: 0, y: 0, width: 1, height: 1 },
              blur: false,
              backdrop: undefined,
              look: { blurPx: 0, darken: 0 },
              headTopY: at.headTopY,
            },
          };
    pass.render(dark, { ...ctx(0), ...stage });
    return drawn;
  }

  it('puts a page over a wide picture on a solid #1E1D1C pill, in place', () => {
    const [pill, text] = layers({ white: true });
    const mid = Math.floor((pill?.box.height ?? 0) / 2) * (pill?.box.width ?? 0) * 4 + 4 * 20;
    expect([...(pill?.data.subarray(mid, mid + 4) ?? [])]).toEqual([0x1e, 0x1d, 0x1c, 255]);
    expect(text?.box.y).toBe(layers({})[0]?.box.y);
  });

  it('lifts the page and its pill above a shrunk speaker’s head', () => {
    const [pill, text] = layers({ headTopY: 900 });
    expect((pill?.box.y ?? 0) + (pill?.box.height ?? 0)).toBeLessThanOrEqual(900);
    expect(text?.box.y ?? 0).toBeLessThan(layers({})[0]?.box.y ?? 0);
  });
});
