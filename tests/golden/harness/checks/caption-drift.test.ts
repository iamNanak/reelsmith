import { describe, expect, it } from 'vitest';
import { checkCaptionDrift } from './caption-drift.js';

const event = (word: number, text: string, startMs: number) => ({
  word,
  text,
  startMs,
  endMs: startMs + 200,
});
const expected = [event(0, 'Hello', 0), event(1, 'world', 300), event(2, 'again', 700)];

describe('checkCaptionDrift', () => {
  it('passes when every caption starts and ends within one frame of the reference', () => {
    const actual = [event(0, 'Hello', 0), event(1, 'world', 333), event(2, 'again', 680)];

    const result = checkCaptionDrift({ actual, expected, fps: 30 });

    expect(result.status).toBe('pass');
    expect(result.metrics).toEqual({ events: 3, maxDriftMs: 33 });
  });

  it('fails naming the first word that moved more than a frame', () => {
    const actual = [event(0, 'Hello', 0), event(1, 'world', 340), event(2, 'again', 700)];

    const result = checkCaptionDrift({ actual, expected, fps: 30 });

    expect(result.status).toBe('fail');
    expect(result.detail).toContain('"world" (event 2) moved 40 ms');
  });

  it('fails with both counts when the number of captions changed', () => {
    const result = checkCaptionDrift({ actual: expected.slice(0, 2), expected, fps: 30 });

    expect(result.status).toBe('fail');
    expect(result.detail).toBe('2 caption events, the reference has 3');
  });

  it('fails when a caption shows a different word', () => {
    const actual = [event(0, 'Hello', 0), event(1, 'word', 300), event(2, 'again', 700)];

    const result = checkCaptionDrift({ actual, expected, fps: 30 });

    expect(result.detail).toBe('event 2 shows "word", the reference shows "world"');
  });

  it('is skipped when there is no reference report', () => {
    const result = checkCaptionDrift({ actual: expected, expected: undefined, fps: 30 });

    expect(result).toMatchObject({ status: 'skip', detail: 'no reference' });
  });
});
