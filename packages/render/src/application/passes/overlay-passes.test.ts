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
function cue(region: RgbaRegion | undefined) {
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
  return { key: 'c', schedule, animation: { paint: () => region, dispose: () => undefined } };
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
});
