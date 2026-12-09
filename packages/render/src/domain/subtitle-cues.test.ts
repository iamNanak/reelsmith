import type { FrameRate, TimelineWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { captionEvents } from './caption-frame.js';
import { buildCaptionUnits } from './caption-units.js';
import { buildSubtitleCues, type SubtitleCue } from './subtitle-cues.js';
import { graphemeCount } from './scripts.js';

function word(i: number, text: string, ...timing: [number, number] | [number, number, number]) {
  const [startMs, endMs, joinedTo] = timing;
  const range = { startMs, endMs };
  const base = { i, text, emphasis: false, source: range, output: range };
  return (joinedTo === undefined ? base : { ...base, joinedTo }) satisfies TimelineWord;
}

const FPS24: FrameRate = { num: 24, den: 1 };
const FPS2997: FrameRate = { num: 30000, den: 1001 };
const FPS60: FrameRate = { num: 60, den: 1 };
function cueAt(cues: readonly SubtitleCue[], index: number): SubtitleCue {
  const cue = cues[index];
  if (cue === undefined) throw new Error(`no cue ${String(index)}`);
  return cue;
}

const OPTS = { durationMs: 60_000 };

/** Words of 300 ms spaced 350 ms apart, no pauses. */
function run(texts: string[], startMs = 0): TimelineWord[] {
  return texts.map((t, i) => word(i, t, startMs + i * 350, startMs + i * 350 + 300));
}

describe('buildSubtitleCues basics', () => {
  it('makes one single-line cue for a short phrase and keeps case', () => {
    const cues = buildSubtitleCues(run(['Nobody', 'TELLS', 'you']), FPS24, OPTS);
    expect(cues).toHaveLength(1);
    expect(cues[0]?.lines).toEqual(['Nobody TELLS you']);
  });

  it('S3: cue starts equal captionEvents starts at 24, 29.97 and 60 fps', () => {
    const words = [
      word(0, 'Hello.', 100, 500),
      word(1, 'Second', 1_333, 1_700),
      word(2, 'one.', 1_750, 2_100),
      word(3, 'Third', 5_017, 5_400),
    ];
    for (const rate of [FPS24, FPS2997, FPS60]) {
      const units = buildCaptionUnits(words);
      const events = captionEvents(units, rate);
      const cues = buildSubtitleCues(words, rate, OPTS);
      expect(cues.map((c) => c.startMs)).toEqual([
        events[0]?.startMs,
        events[1]?.startMs,
        events[3]?.startMs,
      ]);
    }
  });

  it('S4: output-time words (cuts already applied) start the first cue where speech starts', () => {
    const cues = buildSubtitleCues(
      [word(4, 'after', 0, 300), word(5, 'cut', 350, 650)],
      FPS24,
      OPTS,
    );
    expect(cues).toHaveLength(1);
    expect(cues[0]).toMatchObject({ startMs: 0, lines: ['after cut'] });
  });

  it('S5: replaced text shows once; joined words add no text', () => {
    const words = [
      word(0, 'a', 0, 300),
      word(1, '3D-printed', 350, 650),
      word(2, 'printed', 650, 900, 1),
      word(3, 'part', 950, 1_250),
    ];
    const cues = buildSubtitleCues(words, FPS24, OPTS);
    expect(cues[0]?.lines).toEqual(['a 3D-printed part']);
  });

  it('S6: never upper-cases', () => {
    const cues = buildSubtitleCues(run(['Mixed', 'case', 'iPhone']), FPS24, OPTS);
    expect(cues[0]?.lines).toEqual(['Mixed case iPhone']);
  });

  it('returns no cues for no words', () => {
    expect(buildSubtitleCues([], FPS24, OPTS)).toEqual([]);
  });
});

describe('buildSubtitleCues whitespace', () => {
  it('collapses line breaks and runs of whitespace inside a unit before breaking lines', () => {
    const cues = buildSubtitleCues(
      [word(0, 'a\n\nb', 0, 300), word(1, ' c \t d', 350, 650)],
      FPS24,
      OPTS,
    );
    expect(cues.flatMap((c) => c.lines)).toEqual(['a b c d']);
  });
});

describe('buildSubtitleCues splitting', () => {
  it('splits at a pause and after a sentence end', () => {
    const words = [
      word(0, 'One', 0, 300),
      word(1, 'two.', 350, 700),
      word(2, 'Three', 750, 1_050),
      word(3, 'four', 1_600, 1_900),
    ];
    const cues = buildSubtitleCues(words, FPS24, OPTS);
    expect(cues.map((c) => c.lines)).toEqual([['One two.'], ['Three'], ['four']]);
  });

  it('S9: breaks a long sentence into cues of at most two lines of 42', () => {
    const texts = Array.from({ length: 12 }, () => 'abcdefgh'); // 8 graphemes each
    const cues = buildSubtitleCues(run(texts), FPS24, OPTS);
    expect(cues.length).toBeGreaterThan(1);
    for (const cue of cues) {
      expect(cue.lines.length).toBeLessThanOrEqual(2);
      for (const line of cue.lines) expect(graphemeCount(line)).toBeLessThanOrEqual(42);
    }
    expect(
      cues
        .flatMap((c) => c.lines)
        .join(' ')
        .split(' '),
    ).toHaveLength(12);
  });

  it('S9: balances two lines at the best unit boundary', () => {
    const texts = ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc', 'dddddddddd']; // 4 x 10 = 43 joined
    const cues = buildSubtitleCues(run(texts), FPS24, OPTS);
    expect(cues).toHaveLength(1);
    expect(cues[0]?.lines).toEqual(['aaaaaaaaaa bbbbbbbbbb', 'cccccccccc dddddddddd']);
  });

  it('S9: starts a new cue when it would pass 7 000 ms', () => {
    const words = Array.from({ length: 22 }, (_, i) => word(i, 'ab', i * 350, i * 350 + 300));
    const cues = buildSubtitleCues(words, FPS24, OPTS);
    expect(cues.length).toBeGreaterThan(1);
    for (const cue of cues) expect(cue.endMs - cue.startMs).toBeLessThanOrEqual(7_000);
  });

  it('S10: a unit over 42 graphemes is its own one-line cue', () => {
    const url = 'https://example.com/' + 'x'.repeat(40);
    const cues = buildSubtitleCues(run(['see', url, 'now']), FPS24, OPTS);
    expect(cues.map((c) => c.lines)).toEqual([['see'], [url], ['now']]);
  });

  it('S11: counts emoji as one grapheme each (19 graphemes, 49 UTF-16 units: one line)', () => {
    const cues = buildSubtitleCues(run(Array.from({ length: 10 }, () => '👋🏽')), FPS24, OPTS);
    expect(cues).toHaveLength(1);
    expect(cueAt(cues, 0).lines).toHaveLength(1);
  });

  it('S11: counts Devanagari conjuncts as one grapheme (31 graphemes, 71 UTF-16 units: one line)', () => {
    const cues = buildSubtitleCues(run(Array.from({ length: 8 }, () => 'क्षत्रिय')), FPS24, OPTS);
    expect(cues).toHaveLength(1);
    expect(cueAt(cues, 0).lines).toHaveLength(1);
  });

  it('S11: a Devanagari cue over 42 graphemes (55) takes two lines, each within 42', () => {
    const cues = buildSubtitleCues(run(Array.from({ length: 14 }, () => 'क्षत्रिय')), FPS24, OPTS);
    expect(cues).toHaveLength(1);
    const lines = cueAt(cues, 0).lines;
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(graphemeCount(line)).toBeLessThanOrEqual(42);
  });
});

describe('buildSubtitleCues timing', () => {
  it('S12: extends a very short cue to 833 ms into the silence', () => {
    const words = [word(0, 'Hi.', 1_000, 1_150), word(1, 'Next', 3_000, 3_400)];
    const cues = buildSubtitleCues(words, FPS24, OPTS);
    expect(cues[0]?.endMs).toBeGreaterThanOrEqual(cueAt(cues, 0).startMs + 833);
    expect(cueAt(cues, 0).endMs).toBeLessThanOrEqual(cueAt(cues, 1).startMs);
  });

  it('S12: never extends into the next cue', () => {
    const words = [word(0, 'Hi.', 1_000, 1_150), word(1, 'Next', 1_300, 1_700)];
    const cues = buildSubtitleCues(words, FPS24, OPTS);
    expect(cueAt(cues, 0).endMs).toBeLessThanOrEqual(cueAt(cues, 1).startMs);
    expect(cueAt(cues, 0).endMs).toBeGreaterThan(cueAt(cues, 0).startMs);
  });

  it('never shows a cue longer than 7 000 ms, even when the highlight stretches into a short gap', () => {
    const words = [
      word(0, 'long', 0, 300),
      word(1, 'talk', 350, 6_990),
      word(2, 'next', 7_300, 7_600),
    ];
    const cues = buildSubtitleCues(words, FPS24, OPTS);
    expect(cues).toHaveLength(2);
    expect(cueAt(cues, 0).endMs - cueAt(cues, 0).startMs).toBeLessThanOrEqual(7_000);
  });

  it('S14: the last cue ends by the reel end', () => {
    const cues = buildSubtitleCues([word(0, 'End', 4_900, 5_050)], FPS24, { durationMs: 5_100 });
    expect(cueAt(cues, 0).endMs).toBeLessThanOrEqual(5_100);
  });

  it('keeps starts strictly increasing with no overlap', () => {
    const words = run(
      Array.from({ length: 40 }, (_, i) => (i % 7 === 6 ? `w${String(i)}.` : `w${String(i)}`)),
    );
    const cues = buildSubtitleCues(words, FPS2997, OPTS);
    cues.forEach((cue, i) => {
      expect(cue.endMs).toBeGreaterThan(cue.startMs);
      const next = cues[i + 1];
      if (next !== undefined) {
        expect(next.startMs).toBeGreaterThan(cue.startMs);
        expect(cue.endMs).toBeLessThanOrEqual(next.startMs);
      }
    });
  });
});

describe('S13: degenerate cues merge', () => {
  // Two units that start inside the same 24 fps frame (crafted overlap; real units are >= 120 ms).
  it('merges a first cue that snaps onto the same frame as the next cue', () => {
    const words = [word(0, 'Hi.', 100, 400), word(1, 'there', 110, 410)];
    const cues = buildSubtitleCues(words, FPS24, OPTS);
    expect(cues).toHaveLength(1);
    expect(cues[0]?.lines).toEqual(['Hi. there']);
    expect(cueAt(cues, 0).endMs).toBeGreaterThan(cueAt(cues, 0).startMs);
  });

  it('merges a later cue into the previous one, never leaving a zero-length cue', () => {
    const words = [word(0, 'Hi.', 0, 500), word(1, 'yo.', 900, 1_300), word(2, 'x', 905, 1_400)];
    const cues = buildSubtitleCues(words, FPS24, OPTS);
    expect(cues.map((c) => c.lines)).toEqual([['Hi. yo.'], ['x']]);
    for (const cue of cues) expect(cue.endMs).toBeGreaterThan(cue.startMs);
  });
});
