import type { FrameRate, TimelineWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { shownAtMs } from './caption-frame.js';
import { graphemeCount } from './scripts.js';
import type { SubtitleCue } from './subtitle-cues.js';
import { buildTranslationCues } from './subtitle-translation-cues.js';

const FPS24: FrameRate = { num: 24, den: 1 };

function word(i: number, text: string, ...[startMs, endMs]: [number, number]): TimelineWord {
  const range = { startMs, endMs };
  return { i, text, emphasis: false, source: range, output: range };
}

/** Words of 300 ms spaced 350 ms apart, no pauses, indexes from `first`. */
function run(count: number, first = 0, startMs = 0): TimelineWord[] {
  return Array.from({ length: count }, (_, k) =>
    word(first + k, `w${String(first + k)}`, startMs + k * 350, startMs + k * 350 + 300),
  );
}

const seg = (startWord: number, endWord: number, text: string) => ({ startWord, endWord, text });

function cuesOf(
  words: readonly TimelineWord[],
  segments: ReturnType<typeof seg>[],
  durationMs = 60_000,
) {
  return buildTranslationCues({ words, segments, rate: FPS24, durationMs });
}

function at(cues: readonly SubtitleCue[], index: number): SubtitleCue {
  const cue = cues[index];
  if (cue === undefined) throw new Error(`no cue ${String(index)}`);
  return cue;
}

describe('buildTranslationCues: one cue per segment', () => {
  it('makes one cue per segment, in word order, timed by the kept words', () => {
    const words = run(6);
    const { cues, warnings } = cuesOf(words, [seg(3, 5, 'second half'), seg(0, 2, 'first half')]);
    expect(cues.map((c) => c.lines)).toEqual([['first half'], ['second half']]);
    expect(at(cues, 0).startMs).toBe(shownAtMs(FPS24, 0));
    expect(at(cues, 1).startMs).toBe(shownAtMs(FPS24, 3 * 350));
    expect(at(cues, 0).endMs).toBeLessThanOrEqual(at(cues, 1).startMs);
    expect(at(cues, 1).endMs).toBe(shownAtMs(FPS24, 5 * 350 + 300));
    expect(warnings).toEqual([]);
  });

  it('makes no cue for a fully cut segment', () => {
    const words = [...run(3), ...run(3, 6, 2_000)]; // words 3..5 were cut
    const { cues } = cuesOf(words, [seg(0, 2, 'kept'), seg(3, 5, 'cut'), seg(6, 8, 'also kept')]);
    expect(cues.map((c) => c.lines)).toEqual([['kept'], ['also kept']]);
  });

  it('times a partly cut segment by the words it keeps', () => {
    const words = [...run(2), ...run(1, 3, 1_000)]; // word 2 cut
    const { cues } = cuesOf(words, [seg(0, 3, 'all four')]);
    expect(cues).toHaveLength(1);
    expect(at(cues, 0).endMs).toBe(shownAtMs(FPS24, 1_300));
  });

  it('makes no cue over kept words without a segment (gaps)', () => {
    const words = run(9);
    const { cues } = cuesOf(words, [seg(0, 2, 'start'), seg(6, 8, 'end')]);
    expect(cues.map((c) => c.lines)).toEqual([['start'], ['end']]);
    expect(at(cues, 0).endMs).toBeLessThanOrEqual(shownAtMs(FPS24, 3 * 350 + 300));
    expect(at(cues, 1).startMs).toBe(shownAtMs(FPS24, 6 * 350));
  });

  it('never runs past the next segment start, even when the highlight would', () => {
    // Word 1's highlight runs to word 2's start; the next segment starts at word 2.
    const words = [word(0, 'a', 0, 300), word(1, 'b', 350, 650), word(2, 'c', 700, 1_000)];
    const { cues } = cuesOf(words, [seg(0, 1, 'ab'), seg(2, 2, 'c')]);
    expect(at(cues, 0).endMs).toBeLessThanOrEqual(at(cues, 1).startMs);
  });

  it('returns nothing when no segment keeps a word', () => {
    expect(cuesOf(run(3), [seg(5, 7, 'gone')]).cues).toEqual([]);
  });
});

describe('buildTranslationCues: minimum duration', () => {
  it('grows a short cue to 833 ms into the silence after it', () => {
    const words = [word(0, 'Hi', 1_000, 1_150), word(1, 'there', 3_000, 3_400)];
    const { cues } = cuesOf(words, [seg(0, 0, 'Hola'), seg(1, 1, 'ahí')]);
    expect(at(cues, 0).endMs).toBe(at(cues, 0).startMs + 833);
  });

  it('never grows into the next cue or past the reel end', () => {
    const words = [word(0, 'Hi', 1_000, 1_150), word(1, 'there', 1_300, 1_700)];
    const { cues } = cuesOf(words, [seg(0, 0, 'Hola'), seg(1, 1, 'ahí')], 1_900);
    expect(at(cues, 0).endMs).toBe(at(cues, 1).startMs);
    expect(at(cues, 1).endMs).toBeLessThanOrEqual(1_900);
  });
});

describe('buildTranslationCues: growth stops at untranslated speech', () => {
  it('never grows over the kept words of a gap after the segment', () => {
    const words = [word(0, 'Hi', 1_000, 1_150), word(1, 'gap', 1_300, 1_700)];
    const later = word(2, 'there', 3_000, 3_400);
    const { cues } = cuesOf([...words, later], [seg(0, 0, 'Hola'), seg(2, 2, 'ahí')]);
    expect(at(cues, 0).endMs).toBe(shownAtMs(FPS24, 1_300));
  });
});

describe('buildTranslationCues: never zero-length or out of order (24 fps)', () => {
  it('joins a segment that snaps onto the next segment’s frame into one cue', () => {
    // Word 0 lasts under one frame; both words first show on the frame at 41.67 ms.
    const words = [word(0, 'a', 5, 20), word(1, 'b', 30, 400)];
    const { cues } = cuesOf(words, [seg(0, 0, 'Hola'), seg(1, 1, 'ahí')]);
    expect(cues).toEqual([
      { startMs: shownAtMs(FPS24, 5), endMs: shownAtMs(FPS24, 5) + 833, lines: ['Hola ahí'] },
    ]);
  });

  it('pushes a lone cue that snaps onto the next word’s frame to the next frame', () => {
    const words = [word(0, 'a', 5, 20), word(1, 'gap', 30, 400)];
    const { cues } = cuesOf(words, [seg(0, 0, 'Hola')]);
    expect(cues).toHaveLength(1);
    expect(at(cues, 0).startMs).toBe(shownAtMs(FPS24, 5));
    expect(at(cues, 0).endMs).toBe(shownAtMs(FPS24, 50));
  });

  it('keeps every cue after the one before it', () => {
    const words = [word(0, 'a', 0, 300), word(1, 'b', 305, 315), word(2, 'c', 320, 600)];
    const { cues } = cuesOf(words, [seg(0, 0, 'x'), seg(1, 1, 'y'), seg(2, 2, 'z')]);
    for (const [index, cue] of cues.entries()) {
      expect(cue.endMs).toBeGreaterThan(cue.startMs);
      expect(cue.startMs).toBeGreaterThan(cues[index - 1]?.startMs ?? -1);
    }
  });
});

describe('buildTranslationCues: text', () => {
  it('collapses whitespace and line breaks, never upper-cases', () => {
    const { cues } = cuesOf(run(2), [seg(0, 1, '  Hola\n\n mundo\tiPhone ')]);
    expect(at(cues, 0).lines).toEqual(['Hola mundo iPhone']);
  });

  it('wraps at word boundaries to lines of at most 42 graphemes', () => {
    const text = 'aaaaaaaaaa bbbbbbbbbb cccccccccc dddddddddd eeeeeeeeee'; // 54 graphemes
    const { cues, warnings } = cuesOf(run(3), [seg(0, 2, text)]);
    expect(at(cues, 0).lines).toEqual([
      'aaaaaaaaaa bbbbbbbbbb cccccccccc',
      'dddddddddd eeeeeeeeee',
    ]);
    for (const line of at(cues, 0).lines) expect(graphemeCount(line)).toBeLessThanOrEqual(42);
    expect(warnings).toEqual([]);
  });

  it('keeps a single word longer than 42 graphemes whole on its own line', () => {
    const url = 'https://example.com/' + 'x'.repeat(40);
    const { cues } = cuesOf(run(2), [seg(0, 1, `see ${url} now`)]);
    expect(at(cues, 0).lines).toEqual(['see', url, 'now']);
  });

  it('counts Devanagari conjuncts as one grapheme each', () => {
    const text = Array.from({ length: 8 }, () => 'क्षत्रिय').join(' '); // 31 graphemes
    const { cues } = cuesOf(run(2), [seg(0, 1, text)]);
    expect(at(cues, 0).lines).toEqual([text]);
  });
});

describe('buildTranslationCues: SUBTITLE_CUE_LONG', () => {
  it('warns about a segment over 84 graphemes and still writes it whole', () => {
    const text = Array.from({ length: 9 }, () => 'abcdefghij').join(' '); // 98 graphemes
    const { cues, warnings } = cuesOf(run(3), [seg(0, 0, 'short'), seg(1, 2, text)]);
    expect(at(cues, 1).lines.join(' ')).toBe(text);
    expect(at(cues, 1).lines.length).toBe(3);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({
      severity: 'warning',
      code: 'SUBTITLE_CUE_LONG',
      path: 'captions.translation.segments[1]',
    });
    expect(warnings[0]?.message).toContain('word 1');
    expect(warnings[0]?.hint).toMatch(/shorten.*split/i);
  });

  it('warns about a segment shown over 7 s and does not clip it', () => {
    const words = Array.from({ length: 25 }, (_, k) => word(k, 'ab', k * 350, k * 350 + 300));
    const { cues, warnings } = cuesOf(words, [seg(0, 24, 'one long sentence')]);
    expect(cues).toHaveLength(1);
    expect(at(cues, 0).endMs - at(cues, 0).startMs).toBeGreaterThan(7_000);
    expect(warnings.map((w) => w.code)).toEqual(['SUBTITLE_CUE_LONG']);
    expect(warnings[0]?.path).toBe('captions.translation.segments[0]');
  });

  it('names the plan index of the segment, not its sorted position', () => {
    const long = 'x'.repeat(90);
    const { warnings } = cuesOf(run(4), [seg(2, 3, long), seg(0, 1, 'fine')]);
    expect(warnings.map((w) => w.path)).toEqual(['captions.translation.segments[0]']);
    expect(warnings[0]?.message).toContain('word 2');
  });
});
