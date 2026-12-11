import { describe, expect, it } from 'vitest';
import type { FaceSample } from '../../src/domain/clip-signals.js';
import { visualPart } from '../../src/domain/virality-visual.js';

const SPAN = { startMs: 0, endMs: 30_000 };
const ONE_SHOT = [{ startMs: 0, endMs: 60_000 }];

/** A sample every 100 ms over the span; `box(i)` gives the face (or none) of sample i. */
function faces(box: (i: number) => FaceSample['box']): FaceSample[] {
  return Array.from({ length: 300 }, (_, i) => ({ atMs: i * 100, box: box(i) }));
}

const CLOSE = { x: 0.4, y: 0.2, w: 0.25, h: 0.25 };
const SMALL = { x: 0.45, y: 0.3, w: 0.08, h: 0.12 };

describe('visualPart', () => {
  it('is UNKNOWN with neither a shot scan nor a face track', () => {
    const result = visualPart({ ...SPAN });
    expect(result.points).toBeUndefined();
    expect(result.reason).toBe('not scored: no shot scan or face track');
    expect(visualPart({ ...SPAN, shots: [] }).points).toBeUndefined();
  });

  it('scores cuts per minute when faces are unknown, and says so', () => {
    const still = visualPart({ ...SPAN, shots: ONE_SHOT });
    const cut = visualPart({
      ...SPAN,
      shots: [0, 5, 10, 15, 20, 25].map((s) => ({ startMs: s * 1000, endMs: s * 1000 + 5000 })),
    });
    expect(cut.points ?? 0).toBeGreaterThan(still.points ?? 100);
    expect(still.reason).toBe('one shot, no cuts; faces unknown (no face track)');
    expect(cut.reason).toBe('5 cuts (10.0/min); faces unknown (no face track)');
  });

  it('prefers a close face on screen the whole time to frames with no face', () => {
    const shown = visualPart({ ...SPAN, shots: ONE_SHOT, faces: faces(() => CLOSE) });
    const missing = visualPart({
      ...SPAN,
      shots: ONE_SHOT,
      faces: faces((i) => (i % 3 === 0 ? SMALL : undefined)),
    });
    expect(shown.points ?? 0).toBeGreaterThan((missing.points ?? 100) + 30);
    expect(shown.reason).toBe(
      'one shot, no cuts; face on screen 100 %, close (6.3 % of frame), steady',
    );
    expect(missing.reason).toContain('face on screen 33 %, small');
  });

  it('notices a face that moves', () => {
    const moving = visualPart({
      ...SPAN,
      shots: ONE_SHOT,
      faces: faces((i) => ({ ...CLOSE, x: i % 2 === 0 ? 0.3 : 0.4 })),
    });
    expect(moving.reason).toContain('moving');
  });

  it('says when no face is seen at all', () => {
    const result = visualPart({ ...SPAN, shots: ONE_SHOT, faces: faces(() => undefined) });
    expect(result.reason).toBe('one shot, no cuts; no face on screen');
    expect(result.points ?? 100).toBeLessThan(50);
  });

  it('treats a face track that misses the clip as unknown faces', () => {
    const late = [{ atMs: 90_000, box: CLOSE }];
    expect(visualPart({ ...SPAN, shots: ONE_SHOT, faces: late }).reason).toContain('faces unknown');
  });
});
