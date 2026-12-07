import { TranscriptSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  COMMA_PAUSE_MS,
  DEFAULT_WPM,
  paceScript,
  pauseAfter,
  scriptLanguage,
  SENTENCE_PAUSE_MS,
  STORY_LEAD_IN_MS,
  STORY_TAIL_MS,
  type PacedScript,
} from './script-pace.js';

function paced(script: string, wpm?: number): PacedScript {
  const result = paceScript(script, wpm === undefined ? {} : { wpm });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

const ranges = (story: PacedScript) => story.words.map((word) => word.range);
const texts = (story: PacedScript) => story.words.map((word) => word.text);

describe('paceScript: pace', () => {
  it('reads plain words at 160 wpm (375 ms each) after a 500 ms lead-in, with a 1 s tail', () => {
    const story = paced('one two three four');
    expect(DEFAULT_WPM).toBe(160);
    expect(ranges(story)).toEqual([
      { startMs: 500, endMs: 875 },
      { startMs: 875, endMs: 1250 },
      { startMs: 1250, endMs: 1625 },
      { startMs: 1625, endMs: 2000 },
    ]);
    expect(story.durationMs).toBe(2000 + STORY_TAIL_MS);
    expect(story).toMatchObject({ wpm: 160, spokenWords: 4, model: 'reading-pace-160wpm' });
  });

  it('follows the pace: 120 wpm is 500 ms a word, 220 wpm about 273 ms', () => {
    expect(ranges(paced('a b', 120))).toEqual([
      { startMs: 500, endMs: 1000 },
      { startMs: 1000, endMs: 1500 },
    ]);
    const fast = paced(Array(220).fill('word').join(' '), 220);
    expect(fast.words.at(-1)?.range.endMs).toBe(STORY_LEAD_IN_MS + 60_000);
  });

  it('never drifts: rounding is per word on an exact cursor', () => {
    const story = paced(Array(70).fill('word').join(' '), 135);
    expect(story.words.at(-1)?.range.endMs).toBe(Math.round(500 + (70 * 60_000) / 135));
  });

  it('rejects a pace outside 120–220 wpm', () => {
    for (const wpm of [119, 221, 160.5]) {
      const result = paceScript('hello', { wpm });
      expect(result.ok ? 'ok' : result.error.code).toBe('PACE_OUT_OF_RANGE');
    }
  });

  it('gives a number the time it takes to say it', () => {
    const story = paced('We sold 1,250 units');
    const [, , number] = story.words;
    expect(number?.text).toBe('1,250');
    expect((number?.range.endMs ?? 0) - (number?.range.startMs ?? 0)).toBe(5 * 375);
    expect(story.spokenWords).toBe(8);
  });
});

describe('paceScript: pauses', () => {
  it('pauses 250 ms after a comma and 450 ms after a sentence end', () => {
    const story = paced('First, second. Third! Fourth? Fifth');
    const starts = story.words.map((word) => word.range.startMs);
    expect(COMMA_PAUSE_MS).toBe(250);
    expect(SENTENCE_PAUSE_MS).toBe(450);
    expect(starts).toEqual([500, 1125, 1950, 2775, 3600]);
  });

  it('adds no pause after the last word, and reads a line break as a sentence end', () => {
    const story = paced('Line one\nLine two.');
    expect(ranges(story)[2]?.startMs).toBe(500 + 2 * 375 + 450);
    expect(story.durationMs).toBe(500 + 4 * 375 + 450 + STORY_TAIL_MS);
  });

  it('reads the pause through closing quotes, brackets and emoji', () => {
    expect(['done."', 'end.)', 'wow! 🚀', 'list;', 'then—', 'Mr.', 'e.g.'].map(pauseAfter)).toEqual(
      [450, 450, 450, 250, 250, 0, 0],
    );
    expect(pauseAfter('है।')).toBe(450);
  });
});

describe('paceScript: words', () => {
  it('keeps the script text, with lone punctuation and emoji joined to the word before', () => {
    const story = paced('🔥 Launch day — we did it 🚀 . Wow');
    expect(texts(story)).toEqual(['🔥 Launch', 'day —', 'we', 'did', 'it 🚀 .', 'Wow']);
    expect(ranges(story)[2]?.startMs).toBe(500 + 2 * 375 + COMMA_PAUSE_MS);
  });

  it('splits Devanagari and Hinglish on spaces and keeps every mark of a word', () => {
    const story = paced('यह कहानी है। Yeh video bahut amazing hai!');
    expect(texts(story)).toEqual(['यह', 'कहानी', 'है।', 'Yeh', 'video', 'bahut', 'amazing', 'hai!']);
    expect(ranges(story)[3]?.startMs).toBe(500 + 3 * 375 + SENTENCE_PAUSE_MS);
    expect(story.language).toBe('hi');
  });

  it('marks nothing as a filler and gives full confidence', () => {
    const story = paced('Um, so this is it');
    expect(story.words.every((word) => !word.filler && word.confidence === 1)).toBe(true);
  });

  it('writes a transcript the schema accepts', () => {
    const story = paced('Three steps: plan, film, post. 🎬');
    const transcript = { language: story.language, model: story.model, words: story.words };
    expect(TranscriptSchema.safeParse(transcript).success).toBe(true);
  });

  it('says why a script cannot be paced', () => {
    const empty = paceScript('  🚀 — … ');
    expect(empty.ok ? 'ok' : empty.error.code).toBe('SCRIPT_EMPTY');
    const long = paceScript(Array(600).fill('word').join(' '));
    expect(long.ok ? 'ok' : long.error.code).toBe('STORY_TOO_LONG');
    expect(long.ok ? '' : long.error.hint).toMatch(/about \d+ words/);
  });
});

describe('scriptLanguage', () => {
  it('is hi for Devanagari and en otherwise', () => {
    expect(['नमस्ते दोस्तों', 'Namaste dosto', 'Hello'].map(scriptLanguage)).toEqual([
      'hi',
      'en',
      'en',
    ]);
  });
});
