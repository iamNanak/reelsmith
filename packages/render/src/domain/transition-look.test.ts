import { describe, expect, it } from 'vitest';
import { transitionLook } from './transition-look.js';
import { TRANSITION_KINDS, type TransitionKind } from './transition-schedule.js';

const size = { width: 1080, height: 1920 };
const at = (kind: TransitionKind, phase: number) =>
  transitionLook({ transition: { kind, cutFrame: 10, halfFrames: 4, ordinal: 0 }, phase }, size);

describe('transitionLook', () => {
  it('does something at the cut for every kind and almost nothing at the ends', () => {
    for (const kind of TRANSITION_KINDS) {
      expect(Object.keys(at(kind, 0.05)).length).toBeGreaterThan(0);
    }
    expect(at('flash-white', 0.95).flash?.amount).toBeLessThan(0.05);
    expect(at('blur', -0.95).blur?.x).toBeLessThanOrEqual(1);
  });

  it('peaks a flash near full at the cut', () => {
    expect(at('flash-black', 0.05).flash?.amount).toBeGreaterThan(0.95);
    expect(at('flash-white', -0.05).flash?.amount).toBeGreaterThan(0.9);
  });

  it('pushes the outgoing shot left and brings the incoming one in from the right', () => {
    expect(at('push', -0.2).shiftPx).toBeLessThan(0);
    expect(at('push', 0.2).shiftPx).toBeGreaterThan(0);
    expect(Math.abs(at('push', 0.2).shiftPx ?? 0)).toBeGreaterThan(
      Math.abs(at('push', 0.6).shiftPx ?? 0),
    );
  });

  it('zooms in towards the cut and settles back after it', () => {
    expect(at('zoom-through', -0.05).zoom).toBeGreaterThan(1.4);
    expect(at('zoom-through', 0.9).zoom).toBeLessThan(1.01);
  });

  it('glitches only near the cut, the same way every time', () => {
    expect(at('glitch', 0.9)).toEqual({});
    expect(at('glitch', 0.1)).toEqual(at('glitch', 0.1));
    expect(at('glitch', 0.1).glitch?.bands).toHaveLength(5);
  });
});
