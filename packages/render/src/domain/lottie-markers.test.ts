import { describe, expect, it } from 'vitest';
import { lottieFixture } from '../../test/fixtures/lottie-fixture.js';
import { readCueMarkers } from './lottie-markers.js';

function withMarkers(markers: unknown[]): Record<string, unknown> {
  return { ...lottieFixture(), markers };
}

describe('readCueMarkers', () => {
  it('reads plain in/hold/out markers for a group', () => {
    expect(readCueMarkers(lottieFixture(), 'featured')).toEqual({
      ok: true,
      value: {
        fps: 30,
        in: { startFrame: 0, durationFrames: 12 },
        hold: { startFrame: 12, durationFrames: 0 },
        out: { startFrame: 60, durationFrames: 15 },
      },
    });
  });

  it('prefers <group>.in/hold/out when a template has several groups', () => {
    const lottie = withMarkers([
      { tm: 0, cm: 'in', dr: 5 },
      { tm: 5, cm: 'hold', dr: 0 },
      { tm: 6, cm: 'out', dr: 5 },
      { tm: 100, cm: 'featured.in', dr: 10 },
      { tm: 110, cm: 'featured.hold', dr: 20 },
      { tm: 130, cm: 'featured.out', dr: 10 },
    ]);
    const result = readCueMarkers(lottie, 'featured');
    expect(result.ok && result.value.hold).toEqual({ startFrame: 110, durationFrames: 20 });
  });

  it('fails when a marker is missing', () => {
    const result = readCueMarkers(withMarkers([{ tm: 0, cm: 'in', dr: 5 }]), 'featured');
    expect(result.ok ? undefined : result.error).toMatchObject({
      code: 'TEMPLATE_INVALID',
      message: expect.stringContaining('hold') as unknown,
    });
  });

  it('fails when markers are out of order or the frame rate is missing', () => {
    const swapped = withMarkers([
      { tm: 50, cm: 'in', dr: 5 },
      { tm: 10, cm: 'hold', dr: 0 },
      { tm: 60, cm: 'out', dr: 5 },
    ]);
    expect(readCueMarkers(swapped, 'featured').ok).toBe(false);
    expect(readCueMarkers({ ...lottieFixture(), fr: 0 }, 'featured').ok).toBe(false);
  });
});
