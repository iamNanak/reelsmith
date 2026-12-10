import type { Timeline } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { CaptionUnit } from '../domain/caption-units.js';
import { buildSmartPages, captionBreaks } from './smart-caption-pages.js';

const timeline: Timeline = {
  durationMs: 4000,
  segments: [
    { sourceStartMs: 0, sourceEndMs: 2000, outputStartMs: 0 },
    { sourceStartMs: 3000, sourceEndMs: 5000, outputStartMs: 2000 },
  ],
  words: [],
};

describe('captionBreaks', () => {
  it('adds shot changes inside kept stretches to the cuts, once each and in order', () => {
    const breaks = captionBreaks(timeline, {
      cutsMs: [2000],
      shotChangesMs: [3500, 2500, 1000, 0],
    });
    expect(breaks).toEqual([1000, 2000, 2500]);
  });
});

describe('buildSmartPages', () => {
  it('splits at a cut and highlights one word on each page', () => {
    const units: CaptionUnit[] = ['we', 'paid', '$5,000', 'to', 'Priya', 'Sharma'].map(
      (text, i) => ({
        words: [i],
        text,
        emphasis: false,
        startMs: i * 320,
        endMs: i * 320 + 300,
        highlightEndMs: i * 320 + 320,
      }),
    );
    const { pages, picks } = buildSmartPages({
      units,
      options: {},
      breaksMs: [1000],
      fillerWords: [],
    });
    const lit = pages.map((page) =>
      page.lines
        .flat()
        .filter((u) => u.emphasis)
        .map((u) => u.text),
    );
    expect(lit).toEqual([['$5,000'], ['Priya']]);
    expect(picks.map((pick) => pick.reason)).toEqual(['price', 'name']);
  });
});
