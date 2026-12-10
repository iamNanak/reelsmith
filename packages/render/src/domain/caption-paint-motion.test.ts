import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { CaptionLayout } from './caption-layout.js';
import { motionKey, spokenWipe } from './caption-motion.js';
import { captionLookFor, captionPaintAt, pageMarks, type CaptionLook } from './caption-paint.js';
import { slamScaleAt } from './caption-pop.js';
import type { TextRun } from './caption-runs.js';
import type { CaptionUnit } from './caption-units.js';
import { frameLayout } from './frame-layout.js';

/** The timed highlights (fill, marker, build), the slam curve and the per-word extras. */

const NINE_SIXTEEN = canvasSize('9:16');
const COLOUR = captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN));
const look = (over: Partial<CaptionLook>): CaptionLook => ({ ...COLOUR, ...over });
const METRICS = { ascent: 117.6, capHeight: 85.9, descent: 12.5 };

function unit(text: string, startMs: number, endMs: number): CaptionUnit {
  return { words: [0], text, emphasis: false, startMs, endMs, highlightEndMs: endMs };
}

const nobody = unit('Nobody', 0, 400);
const tells = { ...unit('tells', 500, 900), emphasis: true };
const store = unit('store', 1000, 1500);

const layout: CaptionLayout = {
  fontPx: 100,
  metrics: METRICS,
  issues: [],
  lines: [
    {
      width: 540,
      pieces: [
        { unit: nobody, text: 'Nobody', x: 10, width: 300 },
        { unit: tells, text: 'tells', x: 340, width: 200 },
      ],
    },
    { width: 250, pieces: [{ unit: store, text: 'store', x: 285, width: 250 }] },
  ],
};

const at = (u: CaptionUnit | undefined, atMs: number) => ({ unit: u, popScale: 1, atMs });
const colours = (runs: readonly TextRun[]) => runs.map((run) => run.color);
const WHITE = '#FFFFFF';
const YELLOW = '#FFD600';

describe('fill highlight', () => {
  const fill = look({ highlight: { kind: 'fill' }, emphasisColor: '#00E0FF' });

  it('wipes the spoken word across the time it is said', () => {
    expect(spokenWipe(fill.highlight, tells, { atMs: 500 })).toBe(0);
    expect(spokenWipe(fill.highlight, tells, { atMs: 700 })).toBe(0.5);
    expect(spokenWipe(fill.highlight, tells, { atMs: 950 })).toBe(1);
    expect(spokenWipe(fill.highlight, undefined, { atMs: 700 })).toBeUndefined();
  });

  it('draws said words filled, the spoken one wiping from its resting colour', () => {
    const paint = captionPaintAt(layout, fill, at(tells, 700));
    expect(colours(paint.runs)).toEqual([YELLOW, '#00E0FF', WHITE]);
    expect(paint.runs[1]?.wipe).toEqual({ color: YELLOW, share: 0.5, width: 200 });
    expect(paint.runs[0]?.wipe).toBeUndefined();
  });

  it('keys the repaint on the wipe; other highlights add no key', () => {
    const marks = pageMarks(layout, fill, at(tells, 700));
    expect(motionKey(fill.highlight, marks, { atMs: 700 })).toBe('0.5');
    expect(motionKey(COLOUR.highlight, marks, { atMs: 700 })).toBeUndefined();
  });
});

describe('marker highlight', () => {
  const marker = look({ highlight: { kind: 'marker', color: '#FFE14D', ms: 200 } });

  it('sweeps a flat bar from the left of the spoken word', () => {
    const start = captionPaintAt(layout, marker, at(nobody, 0));
    expect(start.plates).toEqual([]);
    const done = captionPaintAt(layout, marker, at(nobody, 400));
    const half = captionPaintAt(layout, marker, at(nobody, 50));
    const [full] = done.plates;
    const [part] = half.plates;
    expect(full?.color).toBe('#FFE14D');
    expect(part?.rect.x).toBe(full?.rect.x);
    expect(part?.rect.width).toBeLessThan(full?.rect.width ?? 0);
    expect(full?.radiusPx).toBeLessThan(10);
  });

  it('keeps the text wipe level with the bar, drawn bare on it', () => {
    const wipe = captionPaintAt(layout, marker, at(nobody, 400)).runs[0]?.wipe;
    expect(wipe?.share).toBe(1);
    expect(wipe?.bare).toBe(true);
    const early = captionPaintAt(layout, marker, at(nobody, 10)).runs[0]?.wipe?.share ?? 1;
    expect(early).toBeLessThan(0.5);
  });

  it('reserves the same box whatever the sweep', () => {
    const a = captionPaintAt(layout, marker, at(nobody, 0));
    const b = captionPaintAt(layout, marker, at(store, 1400));
    expect(a.box).toEqual(b.box);
  });
});

describe('build highlight', () => {
  const build = look({ highlight: { kind: 'build', ms: 300, risePx: 30 } });

  it('reveals words as said, each fading up from below its place', () => {
    const paint = captionPaintAt(layout, build, at(tells, 600));
    expect(paint.runs.map((run) => run.hidden === true)).toEqual([false, false, true]);
    expect(paint.runs[0]?.enter).toBeUndefined();
    const enter = paint.runs[1]?.enter;
    expect(enter?.alpha).toBeGreaterThan(0);
    expect(enter?.alpha).toBeLessThan(1);
    expect(enter?.dy).toBeGreaterThan(0);
    expect(paint.runs[1]?.y).toBe(captionPaintAt(layout, COLOUR, at(tells, 600)).runs[1]?.y);
  });

  it('a blur-in word starts blurred and sharpens as it fades in, on the shared curve', () => {
    const blurIn = look({ highlight: { kind: 'build', ms: 220, risePx: 16, blurPx: 12 } });
    const enterAt = (ms: number) => captionPaintAt(layout, blurIn, at(tells, ms)).runs[1]?.enter;
    const first = enterAt(500);
    const later = enterAt(560);
    expect(first).toEqual({ alpha: 0, dy: 16, blurPx: 12 });
    expect(later?.alpha).toBeCloseTo(1 - (1 - 60 / 220) ** 3, 3);
    expect(later?.blurPx).toBeCloseTo(12 * (1 - (later?.alpha ?? 0)), 1);
    expect(enterAt(720)).toBeUndefined();
  });

  it('keys the repaint on every shown word’s entrance', () => {
    const marks = pageMarks(layout, build, at(tells, 600));
    expect(motionKey(build.highlight, marks, { atMs: 600 })).toMatch(/^1,0\.\d+$/);
  });
});

describe('slam pop', () => {
  it('lands at its peak and settles to 1', () => {
    expect(slamScaleAt(1.2, 0, 160)).toBeCloseTo(1.2);
    expect(slamScaleAt(1.2, 80, 160)).toBeLessThan(1.05);
    expect(slamScaleAt(1.2, 160, 160)).toBe(1);
  });
});

describe('per-word extras', () => {
  it('tilts every word by a fixed pattern about its centre', () => {
    const wobbly = look({ wobble: { deg: 2, px: 4 } });
    const runs = captionPaintAt(layout, wobbly, at(nobody, 0)).runs;
    const again = captionPaintAt(layout, wobbly, at(store, 1200)).runs;
    expect(runs.map((run) => run.tilt)).toEqual(again.map((run) => run.tilt));
    expect(runs[0]?.tilt?.deg).toBe(-2);
    expect(runs[1]?.tilt?.deg).not.toBe(runs[0]?.tilt?.deg);
  });

  it('fills emphasis words with the gradient unless they are spoken', () => {
    const graded = look({ emphasisGradient: { from: '#FF3EA5', to: '#FFB13B' } });
    const runs = captionPaintAt(layout, graded, at(nobody, 0)).runs;
    expect(runs[1]?.gradient).toEqual({ from: '#FF3EA5', to: '#FFB13B', width: 200 });
    expect(runs[0]?.gradient).toBeUndefined();
    expect(captionPaintAt(layout, graded, at(tells, 600)).runs[1]?.gradient).toBeUndefined();
  });

  it('grows emphasis words by their scale, drawn last', () => {
    const big = look({ emphasisScale: 1.25 });
    const paint = captionPaintAt(layout, big, at(nobody, 0));
    const grown = paint.runs.filter((run) => run.pop !== undefined);
    expect(grown.map((run) => run.text)).toEqual(['tells']);
    expect(paint.runs.at(-1)?.text).toBe('tells');
    expect(paint.box.height).toBeGreaterThan(
      captionPaintAt(layout, COLOUR, at(nobody, 0)).box.height,
    );
  });

  it('draws one plate per shown word for word plates, and glows', () => {
    const box = { kind: 'box', shape: 'word', color: '#111111', radiusPx: 8, padX: 8, padY: 4 };
    const plated = look({ treatment: box as CaptionLook['treatment'] });
    expect(captionPaintAt(layout, plated, at(nobody, 0)).plates).toHaveLength(3);
    const glow = look({ treatment: { kind: 'glow', color: '#FF3EA5', blurPx: 18 } });
    expect(captionPaintAt(layout, glow, at(nobody, 0)).shadow).toEqual({
      glow: '#FF3EA5',
      blurPx: 18,
    });
  });
});
