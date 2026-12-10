import { describe, expect, it } from 'vitest';
import { ease, type Easing } from './easing.js';
import { entryRisePx } from './safe-area.js';
import {
  MAX_TRAVEL_SHARE,
  MOTION_INTENSITIES,
  MOTION_TIMING,
  STAGGER_CAP_MS,
  motionTiming,
  staggerOffset,
  type ElementTiming,
  type MotionElement,
} from './motion-timing.js';

const ELEMENTS = Object.keys(MOTION_TIMING.normal) as MotionElement[];
const rows = MOTION_INTENSITIES.flatMap((intensity) =>
  ELEMENTS.map((element) => ({ intensity, element, row: motionTiming(element, intensity) })),
);

/** Ease-out: ahead of a linear ramp at the midpoint. Ease-in: behind it. */
const middle = (easing: Easing) => ease(easing, 0.5);

describe('the shared motion table', () => {
  it('normal is the engine as it rendered before the table', () => {
    const normal = MOTION_TIMING.normal;
    expect(normal['overlay-graphic']).toMatchObject({
      ...{ inMs: 400, outMs: 300, leadMs: 200, holdMs: 800, itemInMs: 350, staggerMs: 90 },
    });
    expect(normal['emoji-pop']).toMatchObject({ inMs: 220, lifeMs: 1400, startScale: 0.3 });
    expect(normal['emoji-pop'].grow).toEqual({ kind: 'back-out', overshoot: 2.2 });
    expect(normal['broll-entrance']).toMatchObject({ inMs: 200, minMs: 100 });
    expect(normal['broll-entrance'].enter.points).toEqual([0.4, 0, 0.2, 1]);
    expect(normal['caption-word']).toMatchObject({ popPeakAt: 0.35 });
    expect(motionTiming('caption-word')).toBe(normal['caption-word']);
  });

  it.each(rows)('$intensity $element enters on an ease-out', ({ row }) => {
    expect(middle(row.enter)).toBeGreaterThan(0.5);
    expect(ease(row.enter, 0)).toBe(0);
    expect(ease(row.enter, 1)).toBeCloseTo(1, 9);
  });

  it.each(rows.filter(({ element }) => element !== 'broll-entrance'))(
    '$intensity $element exits on an ease-in, faster than it enters',
    ({ row }) => {
      expect(middle(row.exit)).toBeLessThan(0.5);
      expect(row.outMs).toBeLessThan(row.inMs);
    },
  );

  it('B-roll exits mirror their entrance (broll-motion), so the row says so', () => {
    for (const intensity of MOTION_INTENSITIES) {
      const row = motionTiming('broll-entrance', intensity);
      expect(row.outMs).toBe(row.inMs);
      expect(row.exit).toEqual(row.enter);
    }
  });

  it('subtle is slower than normal, punchy faster, for every element', () => {
    for (const element of ELEMENTS) {
      const [subtle, normal, punchy] = MOTION_INTENSITIES.map((i) => motionTiming(element, i));
      expect(subtle?.inMs).toBeGreaterThan(normal?.inMs ?? 0);
      expect(punchy?.inMs).toBeLessThan(normal?.inMs ?? 0);
    }
  });

  it('only subtle drops the emoji overshoot; punchy overshoots more', () => {
    const peak = (intensity: (typeof MOTION_INTENSITIES)[number]) => {
      const { grow } = motionTiming('emoji-pop', intensity);
      return Math.max(...Array.from({ length: 101 }, (_, i) => ease(grow, i / 100)));
    };
    expect(peak('subtle')).toBe(1);
    expect(peak('normal')).toBeGreaterThan(1);
    expect(peak('punchy')).toBeGreaterThan(peak('normal'));
  });

  it('keeps every duration inside the motion-principles ranges', () => {
    for (const { row, element } of rows) {
      if (element === 'caption-word' || element === 'emoji-pop') {
        expect(row.inMs).toBeGreaterThanOrEqual(150);
        expect(row.inMs).toBeLessThanOrEqual(300);
      } else {
        expect(row.inMs).toBeGreaterThanOrEqual(150);
        expect(row.inMs).toBeLessThanOrEqual(800);
      }
      expect(row.staggerMs === 0 || (row.staggerMs >= 40 && row.staggerMs <= 100)).toBe(true);
    }
  });

  it('marks cue and hook cards as designer Lottie targets, everything else engine', () => {
    const drawnBy = (element: MotionElement) => motionTiming(element).drawnBy;
    expect(drawnBy('cue-card')).toBe('lottie');
    expect(drawnBy('hook-card')).toBe('lottie');
    expect(drawnBy('emoji-pop')).toBe('engine');
  });
});

describe('the 1/3 rule', () => {
  it('a visual rises into place well under a third of the frame', () => {
    const size = { width: 1080, height: 1920 };
    expect(entryRisePx(size) / size.height).toBeLessThan(MAX_TRAVEL_SHARE);
  });
});

describe('staggerOffset', () => {
  const row: ElementTiming = motionTiming('overlay-graphic');

  it('spaces siblings by the row stagger', () => {
    expect([0, 1, 2, 3].map((i) => staggerOffset(row, i, 4))).toEqual([0, 90, 180, 270]);
    expect(staggerOffset(row, 0, 1)).toBe(0);
  });

  it('squeezes a long group so its last item starts within the cap', () => {
    expect(staggerOffset(row, 19, 20)).toBeCloseTo(STAGGER_CAP_MS, 9);
  });
});
