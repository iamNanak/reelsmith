import type { TimelineWord } from '@reelsmith/schema';
import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { CaptionLayout } from './caption-layout.js';
import { captionLookFor, captionPaintAt, type CaptionLook } from './caption-paint.js';
import type { TextRun } from './caption-runs.js';
import { buildCaptionUnits, type CaptionUnit } from './caption-units.js';
import { frameLayout } from './frame-layout.js';

/** The reveal highlight: words appear as they are spoken, each already in its final place. */

const NINE_SIXTEEN = canvasSize('9:16');
const COLOUR = captionLookFor(frameLayout(NINE_SIXTEEN, NINE_SIXTEEN));
const REVEAL: CaptionLook = { ...COLOUR, highlight: { kind: 'reveal' } };
const BOX = {
  kind: 'box',
  shape: 'line',
  color: '#FFE14D',
  radiusPx: 18,
  padX: 24,
  padY: 6,
} as const;

function unit(text: string, startMs: number, endMs: number): CaptionUnit {
  return { words: [0], text, emphasis: false, startMs, endMs, highlightEndMs: endMs };
}

const nobody = unit('Nobody', 0, 400);
const tells = unit('tells', 500, 900);
const store = unit('store', 1000, 1500);
const METRICS = { ascent: 117.6, capHeight: 85.9, descent: 12.5 };

function pageOf(lines: readonly (readonly [CaptionUnit, number, number])[][]): CaptionLayout {
  return {
    fontPx: 100,
    metrics: METRICS,
    issues: [],
    lines: lines.map((pieces) => ({
      width: 500,
      pieces: pieces.map(([u, x, width]) => ({ unit: u, text: u.text, x, width })),
    })),
  };
}

const layout = pageOf([
  [
    [nobody, 10, 300],
    [tells, 340, 200],
  ],
  [[store, 285, 250]],
]);

const hidden = (runs: readonly TextRun[]) => runs.map((run) => run.hidden === true);
const at = (u: CaptionUnit | undefined, atMs: number) => ({ unit: u, popScale: 1, atMs });

describe('reveal highlight', () => {
  it('reveal hides units after the spoken one', () => {
    const paint = captionPaintAt(layout, REVEAL, at(tells, 500));
    expect(hidden(paint.runs)).toEqual([false, false, true]);
    expect(paint.runs.map((run) => run.color)).toEqual(['#FFFFFF', '#FFD600', '#FFFFFF']);
  });

  it('hidden runs keep their final x', () => {
    const colour = captionPaintAt(layout, COLOUR, at(nobody, 0));
    const reveal = captionPaintAt(layout, REVEAL, at(nobody, 0));
    expect(hidden(reveal.runs)).toEqual([false, true, true]);
    const place = (runs: readonly TextRun[]) => runs.map((run) => [run.text, run.x, run.y]);
    expect(place(reveal.runs)).toEqual(place(colour.runs));
    // Reveal reserves room exactly like colour.
    expect(reveal.box).toEqual(colour.box);
  });

  it('plates are full size from the first unit', () => {
    const boxed = { ...REVEAL, treatment: BOX };
    const first = captionPaintAt(layout, boxed, at(nobody, 0));
    const last = captionPaintAt(layout, boxed, at(store, 1000));
    const colour = captionPaintAt(layout, { ...COLOUR, treatment: BOX }, at(nobody, 0));
    expect(first.plates).toHaveLength(2);
    expect(first.plates).toEqual(last.plates);
    expect(first.plates).toEqual(colour.plates);
    expect(first.box).toEqual(colour.box);
  });

  it('between words the words already said stay visible', () => {
    const paint = captionPaintAt(layout, REVEAL, at(undefined, 950));
    expect(hidden(paint.runs)).toEqual([false, false, true]);
    expect(paint.runs.map((run) => run.color)).toEqual(['#FFFFFF', '#FFFFFF', '#FFFFFF']);
  });

  it('reveal on a one-unit page shows it on the first frame', () => {
    const only = unit('Hello', 2000, 2600);
    const paint = captionPaintAt(pageOf([[[only, 0, 300]]]), REVEAL, at(only, 2000));
    expect(hidden(paint.runs)).toEqual([false]);
    expect(paint.runs[0]?.color).toBe('#FFD600');
  });

  it('reveal uses replaced text at the original time', () => {
    const word = (i: number, text: string, [startMs, endMs]: [number, number]): TimelineWord => {
      const range = { startMs, endMs };
      return { i, text, emphasis: false, source: range, output: range };
    };
    // "3D printed" replaced by one word "3D-printed": the replaced text keeps word 1's start.
    const units = buildCaptionUnits([
      word(0, 'a', [0, 300]),
      word(1, '3D-printed', [320, 580]),
      { ...word(2, '-printed', [600, 900]), joinedTo: 1 },
    ]);
    const [a, printed] = units;
    if (a === undefined || printed === undefined) throw new Error('expected two units');
    const page = pageOf([
      [
        [a, 0, 60],
        [printed, 90, 400],
      ],
    ]);
    expect(hidden(captionPaintAt(page, REVEAL, at(a, 319)).runs)).toEqual([false, true]);
    const shown = captionPaintAt(page, REVEAL, at(printed, 320)).runs;
    expect(hidden(shown)).toEqual([false, false]);
    expect(shown.map((run) => run.text)).toEqual(['a', '3D-printed']);
  });

  it('an emphasis word, once shown, uses emphasisColor ?? highlightColor', () => {
    const loud = { ...tells, emphasis: true };
    const page = pageOf([
      [
        [nobody, 10, 300],
        [loud, 340, 200],
      ],
      [[store, 285, 250]],
    ]);
    const colors = (look: CaptionLook, u: CaptionUnit, ms: number) =>
      captionPaintAt(page, look, at(u, ms)).runs.map((run) => [run.color, run.hidden === true]);
    // Before it is said it is hidden; once said and passed, it keeps its emphasis colour.
    expect(colors(REVEAL, nobody, 0)[1]).toEqual(['#FFD600', true]);
    expect(colors(REVEAL, store, 1000)[1]).toEqual(['#FFD600', false]);
    const emphatic = { ...REVEAL, emphasisColor: '#00C2FF' };
    expect(colors(emphatic, store, 1000)[1]).toEqual(['#00C2FF', false]);
  });

  it('other highlights hide nothing and carry no hidden flag', () => {
    const paint = captionPaintAt(layout, COLOUR, at(nobody, 0));
    expect(paint.runs.every((run) => !('hidden' in run))).toBe(true);
  });
});
