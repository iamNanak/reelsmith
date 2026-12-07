import type { CameraMove } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { billboardExample } from '../../test/fixtures/billboard-example.js';
import { accentAt, accentCurve, accentWindows, toSourceMs } from './camera-accents.js';
import { cameraWindows } from './camera-schedule.js';

// The example cuts 2900–3450 and 5150–6650 (source ms), so output = source until 2900.
const { timeline } = billboardExample();

function accent(
  kind: 'punch' | 'hit',
  [startMs, endMs]: [number, number],
  scale = 1.06,
): CameraMove {
  return {
    id: `${kind}-${String(startMs)}`,
    kind,
    range: { startMs, endMs },
    target: 'face',
    scale,
  };
}

describe('accentCurve', () => {
  it('eases a punch in over the 120 ms before its moment, peaks there, then decays', () => {
    const at = (t: number) => accentCurve({ kind: 'punch', scale: 1.04, lengthMs: 400 }, t);
    expect(at(-121)).toBe(1);
    expect(at(-120)).toBeCloseTo(1, 12);
    expect(at(-60)).toBeCloseTo(1.02, 12);
    expect(at(0)).toBeCloseTo(1.04, 12);
    expect(at(100)).toBeCloseTo(1 + 0.04 * Math.exp(-0.4), 12);
    expect(at(300)).toBeCloseTo(1 + 0.04 * Math.exp(-1.2), 12);
  });

  it('jumps a hit to its peak on the moment and decays faster', () => {
    const at = (t: number) => accentCurve({ kind: 'hit', scale: 1.1, lengthMs: 500 }, t);
    expect(at(-1)).toBe(1);
    expect(at(0)).toBeCloseTo(1.1, 12);
    expect(at(200)).toBeCloseTo(1 + 0.1 * Math.exp(-1), 12);
  });

  it('lands exactly on 1 at the end and stays there', () => {
    for (const kind of ['punch', 'hit'] as const) {
      const at = (t: number) => accentCurve({ kind, scale: 1.08, lengthMs: 250 }, t);
      expect(at(250)).toBe(1);
      expect(at(5000)).toBe(1);
      expect(at(249)).toBeGreaterThan(1);
      expect(at(249)).toBeLessThan(1.0001);
    }
  });

  it('never jumps between neighbouring milliseconds', () => {
    for (const kind of ['punch', 'hit'] as const) {
      const spec = { kind, scale: 1.12, lengthMs: 200 };
      const start = kind === 'punch' ? -120 : 1;
      let previous = accentCurve(spec, start);
      for (let t = start + 1; t <= 260; t++) {
        const now = accentCurve(spec, t);
        expect(Math.abs(now - previous)).toBeLessThan(0.004);
        previous = now;
      }
    }
  });
});

describe('accentWindows and accentAt', () => {
  it('puts the moment at the output time of range.startMs', () => {
    const windows = accentWindows([accent('punch', [1000, 1400], 1.04)], timeline);
    expect(windows).toEqual([
      expect.objectContaining({ momentMs: 1000, startMs: 880, endMs: 1400 }),
    ]);
    expect(accentAt(windows, 879)).toBeUndefined();
    expect(accentAt(windows, 1000)?.factor).toBeCloseTo(1.04, 12);
    expect(accentAt(windows, 1400)).toBeUndefined();
  });

  it('keeps running on output time across a cut, so there is no jump', () => {
    const windows = accentWindows([accent('hit', [2700, 3200])], timeline);
    expect(windows).toEqual([expect.objectContaining({ momentMs: 2700, endMs: 3200 })]);
    const before = accentAt(windows, 2899)?.factor ?? 0;
    const after = accentAt(windows, 2900)?.factor ?? 0;
    expect(Math.abs(after - before)).toBeLessThan(0.001);
  });

  it('drops an accent whose moment is cut', () => {
    expect(accentWindows([accent('punch', [3000, 3400])], timeline)).toEqual([]);
  });

  it('clamps a punch lead-in at the reel start', () => {
    const windows = accentWindows([accent('punch', [50, 450], 1.04)], timeline);
    expect(windows[0]?.startMs).toBe(0);
    const first = accentAt(windows, 0)?.factor ?? 0;
    expect(first).toBeGreaterThan(1);
    expect(first).toBeLessThan(1.04);
  });

  it('maps a moment after a cut to its later output time', () => {
    const windows = accentWindows([accent('hit', [4000, 4300])], timeline);
    expect(windows[0]?.momentMs).toBe(4000 - 550);
  });

  it('leaves accents out of the base camera windows', () => {
    const base: CameraMove = { ...accent('hit', [1000, 1400]), kind: 'punch-in', id: 'base' };
    const windows = cameraWindows([base, accent('hit', [1100, 1400])], timeline);
    expect(windows.map((w) => w.move.id)).toEqual(['base']);
  });
});

describe('toSourceMs', () => {
  it('maps output time back through the cuts', () => {
    expect(toSourceMs(timeline, 500)).toBe(500);
    expect(toSourceMs(timeline, 2900)).toBe(3450);
    expect(toSourceMs(timeline, 3000)).toBe(3550);
  });

  it('clamps past the end to the last kept moment', () => {
    const last = timeline.segments.at(-1);
    expect(toSourceMs(timeline, timeline.durationMs + 5000)).toBe(last?.sourceEndMs);
  });
});
