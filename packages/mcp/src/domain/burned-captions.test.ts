import type { GrayFrame } from '@reelsmith/clone';
import { describe, expect, it } from 'vitest';
import {
  background,
  drawBlob,
  drawBoard,
  drawText,
  drawZigzag,
  H,
  shifted,
  W,
} from '../../test/support/text-frames.js';
import {
  burnedCaptionSampleTimes,
  burnedCaptionsIssue,
  canMoveToTop,
  detectBurnedCaptions,
  overlapsBurned,
  topBottomY,
  type BurnedCaptions,
} from './burned-captions.js';

/** Two dark blobs (heads) over part of the frame's upper text, elsewhere in each frame. */
function coveredBy(frame: GrayFrame, index: number): GrayFrame {
  const top = Math.round(0.3 * H) - 12;
  for (const left of [10 + ((index * 37) % 60), 110 + ((index * 23) % 60)]) {
    for (let y = top; y < top + 40; y += 1) {
      for (let x = left; x < left + 40; x += 1) frame.pixels[y * W + x] = 30;
    }
  }
  return frame;
}

const frames = (count: number, draw: (frame: GrayFrame, i: number) => GrayFrame): GrayFrame[] =>
  Array.from({ length: count }, (_, i) => draw(background(i + 1), i));

describe('burned-in caption detection', () => {
  it('samples 12 times, skipping the first and last 5%', () => {
    const times = burnedCaptionSampleTimes(100_000);
    expect(times).toHaveLength(12);
    expect(times[0]).toBe(5_000);
    expect(times.at(-1)).toBe(95_000);
  });

  it('finds captions that change from frame to frame in the lower third', () => {
    const found = detectBurnedCaptions(
      frames(12, (f, i) => (i % 4 === 3 ? f : drawText(f, { yFraction: 0.72, words: 100 + i }))),
    );
    expect(found.found).toBe(true);
    expect(found.centerFraction).toBeCloseTo(0.72, 1);
    expect(found.hitRatio).toBe(0.75);
    expect(found.framesSampled).toBe(12);
    expect(found.changeScore).toBeGreaterThanOrEqual(0.35);
  });

  it('does not count a static whiteboard or sign', () => {
    const board = detectBurnedCaptions(
      frames(12, (f) => drawText(f, { yFraction: 0.7, words: 7 })),
    );
    expect(board.found).toBe(false);
    expect(board.hitRatio).toBe(1);
    expect(board.changeScore).toBeLessThan(0.1);
  });

  it('does not count a static sign filmed hand-held (it moves a pixel or two)', () => {
    const shaken = detectBurnedCaptions(
      frames(12, (f, i) => shifted(drawText(f, { yFraction: 0.7, words: 7 }), (i % 5) - 2)),
    );
    expect(shaken.found).toBe(false);
    expect(shaken.hitRatio).toBe(1);
  });

  it('does not count a static banner that people move in front of', () => {
    const covered = detectBurnedCaptions(
      frames(12, (f, i) => coveredBy(drawText(f, { yFraction: 0.3, words: 7 }), i)),
    );
    expect(covered.found).toBe(false);
    expect(covered.changeScore).toBeLessThan(0.2);
    expect(covered.hitRatio).toBeGreaterThanOrEqual(0.25);
  });

  it('does not count text in the scene that moves as the camera reframes', () => {
    const heights = [0.27, 0.3, 0.25, 0.32, 0.28, 0.26];
    const reframed = detectBurnedCaptions(
      frames(12, (f, i) => drawText(f, { yFraction: heights[i % 6] ?? 0.3, words: 80 + i })),
    );
    expect(reframed.found).toBe(false);
    expect(reframed.hitRatio).toBe(1);
  });

  it('does not count a patterned shirt that moves and runs off the bottom of the frame', () => {
    const shirt = detectBurnedCaptions(
      frames(12, (f, i) =>
        drawZigzag(f, { top: 0.78 + (i % 2) * 0.003, phase: i * 5, period: 9 + (i % 4) * 3 }),
      ),
    );
    expect(shirt.changeScore).toBeGreaterThanOrEqual(0.35);
    expect(shirt.found).toBe(false);
    expect(shirt.hitRatio).toBeGreaterThanOrEqual(0.25);
  });

  it('finds highlighted captions under a whiteboard full of writing, with a person moving', () => {
    const lecture = detectBurnedCaptions(
      frames(12, (f, i) => {
        drawBoard(f, { top: 0.3, bottom: 0.6 });
        drawBlob(f, { left: 20 + ((i * 29) % 120), top: 0.35, height: 0.65 });
        const word = (i % 4) / 5;
        return drawText(f, {
          yFraction: 0.75,
          words: 300 + i,
          highlight: { from: word, to: word + 0.2 },
        });
      }),
    );
    expect(lecture.found).toBe(true);
    expect(lecture.centerFraction).toBeCloseTo(0.75, 1);
  });

  it('finds changing captions under a static board', () => {
    const both = detectBurnedCaptions(
      frames(12, (f, i) =>
        drawText(drawText(f, { yFraction: 0.3, words: 7 }), { yFraction: 0.75, words: 50 + i }),
      ),
    );
    expect(both.found).toBe(true);
    expect(both.centerFraction).toBeCloseTo(0.75, 1);
  });

  it('does not count text in under a quarter of the frames', () => {
    const rare = detectBurnedCaptions(
      frames(12, (f, i) => (i < 2 ? drawText(f, { yFraction: 0.72, words: 30 + i }) : f)),
    );
    expect(rare.found).toBe(false);
  });

  it('does not count text at scattered heights', () => {
    const heights = [0.1, 0.25, 0.4, 0.55, 0.7, 0.85];
    const scattered = detectBurnedCaptions(
      frames(12, (f, i) => drawText(f, { yFraction: heights[i % 6] ?? 0.5, words: 60 + i })),
    );
    expect(scattered.found).toBe(false);
  });

  it('finds nothing in footage without text, or with no frames', () => {
    expect(detectBurnedCaptions(frames(12, (f) => f)).found).toBe(false);
    expect(detectBurnedCaptions([])).toMatchObject({ found: false, framesSampled: 0 });
  });
});

const lower: BurnedCaptions = {
  found: true,
  centerFraction: 0.72,
  hitRatio: 0.75,
  framesSampled: 12,
  changeScore: 0.8,
};

describe('SOURCE_HAS_CAPTIONS', () => {
  it('moves the band top to the safe top, rounding down into the safe area', () => {
    expect(topBottomY({ bottomY: 1536, boxY: 1300 }, 288)).toBe(524);
    expect(topBottomY({ bottomY: 1500, boxY: 1250.4 }, 288)).toBe(538);
  });

  it('offers the move only when the burned captions are in the lower half', () => {
    expect(canMoveToTop(lower)).toBe(true);
    expect(canMoveToTop({ ...lower, centerFraction: 0.3 })).toBe(false);
  });

  it('says where and how often, with both exact edits', () => {
    const issue = burnedCaptionsIssue(lower, 524);
    expect(issue).toMatchObject({
      severity: 'warning',
      code: 'SOURCE_HAS_CAPTIONS',
      path: 'captions.enabled',
    });
    expect(issue.message).toContain('seen in 9 of 12 frames, lower third');
    expect(issue.hint).toContain('revise set_captions_enabled {enabled:false}');
    expect(issue.hint).toContain('set_caption_tweaks {tweaks:{bottomY: 524}}');
    expect(issue.hint).toMatch(/bottomY: \d+/u);
  });

  it('leaves the move out for captions in the top half', () => {
    const issue = burnedCaptionsIssue({ ...lower, centerFraction: 0.3 });
    expect(issue.message).toContain('top third');
    expect(issue.hint).not.toContain('bottomY:');
  });

  it('knows when a caption band covers the burned one', () => {
    expect(overlapsBurned(lower, { top: 0.68, bottom: 0.8 })).toBe(true);
    expect(overlapsBurned(lower, { top: 0.15, bottom: 0.3 })).toBe(false);
  });
});
