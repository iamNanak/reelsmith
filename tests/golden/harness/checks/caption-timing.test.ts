import type { Timeline } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import {
  checkCaptionTiming,
  labelsToOutput,
  matchCaptions,
  type CaptionEvent,
} from './caption-timing.js';
import type { WordLabel } from './labels.js';

function label(text: string, startMs: number, endMs = startMs + 200): WordLabel {
  return { text, startMs, endMs };
}

function event(text: string, startMs: number, word = 0): CaptionEvent {
  return { word, text, startMs, endMs: startMs + 200 };
}

describe('matchCaptions', () => {
  it('matches the nearest event with the same normalised text', () => {
    const matches = matchCaptions(
      [label('Store.', 1000)],
      [event('store', 600), event('store', 1030), event('shop', 1000)],
    );

    expect(matches[0]?.event?.startMs).toBe(1030);
    expect(matches[0]?.offsetMs).toBe(30);
  });

  it('leaves a label unmatched when the same word is more than 500 ms away', () => {
    const matches = matchCaptions([label('you', 1000)], [event('you', 1501)]);

    expect(matches[0]?.event).toBeUndefined();
  });

  it('uses each event once, so repeated words pair up in order', () => {
    const matches = matchCaptions(
      [label('the', 1000), label('the', 1300)],
      [event('the', 1010), event('the', 1290)],
    );

    expect(matches.map((match) => match.offsetMs)).toEqual([10, -10]);
  });
});

describe('checkCaptionTiming', () => {
  const labels = Array.from({ length: 20 }, (_, i) => label(`w${String(i)}`, i * 300));

  it('passes when at least 95% of words start within 80 ms', () => {
    const events = labels.map((l, i) => event(l.text, l.startMs + (i === 0 ? 200 : 80)));

    const result = checkCaptionTiming(labels, events);

    expect(result.status).toBe('pass');
    expect(result.metrics).toMatchObject({ labels: 20, matched: 20, onTimeShare: 0.95 });
  });

  it('fails when two of twenty words are late and names them', () => {
    const events = labels.map((l, i) => event(l.text, l.startMs + (i < 2 ? 81 : 0)));

    const result = checkCaptionTiming(labels, events);

    expect(result.status).toBe('fail');
    expect(result.detail).toContain('18 of 20 words');
    expect(result.detail).toContain('"w0" at 0 ms (81 ms off)');
  });

  it('counts a word with no caption as a miss', () => {
    const result = checkCaptionTiming([label('hello', 0)], []);

    expect(result.status).toBe('fail');
    expect(result.detail).toContain('(no caption)');
  });

  it('skips when there are no labels', () => {
    expect(checkCaptionTiming([], [event('a', 0)]).status).toBe('skip');
  });
});

describe('labelsToOutput', () => {
  // Source 0–1000 kept, 1000–2000 cut, 2000–3000 kept.
  const timeline: Timeline = {
    durationMs: 2000,
    segments: [
      { sourceStartMs: 0, sourceEndMs: 1000, outputStartMs: 0 },
      { sourceStartMs: 2000, sourceEndMs: 3000, outputStartMs: 1000 },
    ],
    words: [],
  };

  it('shifts kept words to output time and drops words a cut touches', () => {
    const moved = labelsToOutput(
      [label('a', 100, 300), label('b', 900, 1100), label('c', 1200, 1400), label('d', 2100, 2400)],
      timeline,
    );

    expect(moved).toEqual([label('a', 100, 300), label('d', 1100, 1400)]);
  });
});
