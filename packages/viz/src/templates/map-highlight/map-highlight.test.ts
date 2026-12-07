import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { frameAt, ofKind, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';

describe('map-highlight', () => {
  it('lights up countries by name and alias, the highlighted one in the accent colour', () => {
    const visual = visualOf('map-highlight', {
      places: [{ name: 'UAE' }, { name: 'India', highlight: true }],
    });
    const frame = frameAt(visual, SETTLE_AT_MS);
    expect(texts(frame)).toEqual(['United Arab Emirates', 'India']);
    const lit = ofKind(frame, 'path').filter((p) => p.fill === 'accent');
    expect(lit).toHaveLength(2);
    expect(lit.map((p) => p.opacity)).toContain(1);
    expect(lit.map((p) => p.opacity)).toContain(0.5);
  });

  it('draws a route between cities that grows with the trim', () => {
    const visual = visualOf('map-highlight', {
      places: [{ name: 'Delhi' }, { name: 'Dubai' }],
      route: true,
    });
    const route = (t: number) =>
      ofKind(frameAt(visual, t), 'path').find((p) => p.trim !== undefined);
    expect(route(1200)?.trim?.end).toBeLessThan(1);
    expect(route(SETTLE_AT_MS)?.trim?.end).toBe(1);
  });

  it('keeps the map inside the content area (clipped projection)', () => {
    const visual = visualOf('map-highlight', { places: [{ name: 'Japan' }] }, 'behind-speaker');
    const frame = frameAt(visual, SETTLE_AT_MS);
    const ys = ofKind(frame, 'path').flatMap((p) =>
      [...p.d.matchAll(/[ML][\d.-]+,([\d.-]+)/gu)].map((m) => Number(m[1])),
    );
    expect(Math.max(...ys)).toBeLessThanOrEqual(1920 * 0.8);
  });

  it('accepts explicit coordinates and suggests a name for a typo', () => {
    const custom = visualOf('map-highlight', {
      places: [{ name: 'Our office', lon: 77.6, lat: 12.9 }],
    });
    expect(validateVisual(custom)).toEqual([]);
    const typo = validateVisual(visualOf('map-highlight', { places: [{ name: 'Dubay' }] }));
    expect(typo[0]).toMatchObject({ code: 'UNKNOWN_PLACE', path: 'data.places[0].name' });
    expect(typo[0]?.hint).toContain('"dubai"');
  });
});
