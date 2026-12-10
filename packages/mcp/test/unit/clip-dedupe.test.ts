import { describe, expect, it } from 'vitest';
import { findClipCandidates } from '../../src/domain/clip-candidates.js';
import { nearlySame, shinglesOf } from '../../src/domain/clip-dedupe.js';
import { timedWords } from '../clip-words.js';

const TALK =
  'Why do 9 of 10 new stores fail in year one? They never test their prices. We tested prices every week and learned what our buyers wanted. Then sales doubled in March.';
const OTHER =
  'Hiring was the other problem. We hired friends first and it went badly. Now we hire for skills we lack and it works.';

describe('nearlySame', () => {
  it('matches the same words with small transcription changes', () => {
    const again = TALK.replace('learned', 'learnt').replace('Then', 'And then');
    expect(nearlySame(shinglesOf(TALK), shinglesOf(again))).toBe(true);
  });

  it('matches a span inside a longer repeat', () => {
    expect(nearlySame(shinglesOf(TALK), shinglesOf(`${OTHER} ${TALK}`))).toBe(true);
  });

  it('keeps different talk apart', () => {
    expect(nearlySame(shinglesOf(TALK), shinglesOf(OTHER))).toBe(false);
  });
});

describe('nearlySame across two hearings of one talk', () => {
  // Whisper's two hearings of the same 25 s (numbers, joins and small words differ).
  const first =
    'On the first day, the 24th of February, I woke up and the first thing I saw was the news ' +
    'channel rolling 24/7, and the first thing I saw that morning was tanks at the border.';
  const second =
    'Hard times now. The first day on the 21st February I woke up, the first thing I saw, I had ' +
    'the news channel like rolling through 24 7 the first thing I saw the morning was tanks ' +
    'rolling through the border.';

  it('calls them a repeat', () => {
    expect(nearlySame(shinglesOf(first), shinglesOf(second))).toBe(true);
  });

  it('does not call a different talk on the same subject a repeat', () => {
    const other =
      'The border opened again in spring, and by then the channel had moved its newsroom west ' +
      'to a small town where nobody had seen a tank in years.';
    expect(nearlySame(shinglesOf(first), shinglesOf(other))).toBe(false);
  });
});

describe('findClipCandidates with repeated content', () => {
  it('picks a repeated talk once and says which spans it skipped', () => {
    const words = timedWords(`${TALK} | | ${OTHER} | | ${TALK.replace('learned', 'learnt')}`);
    const durationMs = (words.at(-1)?.range.endMs ?? 0) + 1000;
    const found = findClipCandidates(
      { words, speech: [], durationMs },
      { length: '0-30s', maxClips: 5, keywords: [] },
    );
    const texts = found.clips.map((clip) => clip.text);
    expect(texts.filter((text) => text.startsWith('Why do 9'))).toHaveLength(1);
    expect(found.duplicates.length).toBeGreaterThan(0);
    const first = found.clips.find((clip) => clip.text.startsWith('Why do 9'));
    expect(found.duplicates[0]?.sameAs).toBe(first?.id);
  });

  it('keeps every clip of a transcript with no repeats', () => {
    const words = timedWords(`${TALK} | | ${OTHER}`);
    const found = findClipCandidates(
      { words, speech: [], durationMs: 60_000 },
      { length: '0-30s', maxClips: 5, keywords: [] },
    );
    expect(found.duplicates).toEqual([]);
  });
});
