import { describe, expect, it } from 'vitest';
import type { PixelFrame } from './broll-qc-pixels.js';
import { loopMismatch } from './loop-frames.js';

const SIZE = 32;

/** A 32×32 frame; `shade(x, y)` gives each pixel's grey level. */
function frame(atMs: number, shade: (x: number, y: number) => number): PixelFrame {
  const rgb = new Uint8Array(SIZE * SIZE * 3);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++)
      rgb.fill(shade(x, y), (y * SIZE + x) * 3, (y * SIZE + x) * 3 + 3);
  }
  return { atMs, width: SIZE, height: SIZE, rgb };
}

/** A lit subject in the middle of a mid-grey room: the talking head. */
const speaker = (x: number, y: number) =>
  Math.abs(x - 16) < 6 && Math.abs(y - 16) < 10 ? 190 : 90 + ((x + y) % 12);
/** A bright, busy picture with nothing in common: a B-roll shot. */
const broll = (x: number, y: number) => ((x * 7 + y * 13) % 2 === 0 ? 245 : 140);

describe('loopMismatch', () => {
  it('identical frames → undefined', () => {
    expect(loopMismatch(frame(0, speaker), frame(9000, speaker))).toBeUndefined();
  });

  it('the same shot after the speaker moved (difference 45) → undefined', () => {
    const moved = (x: number, y: number): number => speaker(x, y) + 45;
    expect(loopMismatch(frame(0, speaker), frame(9000, moved))).toBeUndefined();
  });

  it('a difference just over 55 → LOOP_MISMATCH', () => {
    const changed = (x: number, y: number): number => speaker(x, y) + 56;
    expect(loopMismatch(frame(0, speaker), frame(9000, changed))?.code).toBe('LOOP_MISMATCH');
  });

  it('very different frames → LOOP_MISMATCH', () => {
    const found = loopMismatch(frame(0, speaker), frame(9000, broll));
    expect(found?.code).toBe('LOOP_MISMATCH');
    expect(found?.severity).toBe('warning');
    expect(found?.message).toContain('last frame');
    expect(found?.hint).toBeTruthy();
  });

  it('either frame near black (mean luma < 0.05) → undefined', () => {
    const black = (): number => 6;
    expect(loopMismatch(frame(0, black), frame(9000, broll))).toBeUndefined();
    expect(loopMismatch(frame(0, broll), frame(9000, black))).toBeUndefined();
  });

  it('frames of different sizes → undefined', () => {
    const small = { ...frame(0, speaker), width: 16, height: 64 };
    expect(loopMismatch(small, frame(9000, broll))).toBeUndefined();
  });
});
