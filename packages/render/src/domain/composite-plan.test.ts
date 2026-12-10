import { describe, expect, it } from 'vitest';
import { MAX_BAND_SHARE, planComposite, type DrawStep } from './composite-plan.js';

const HEIGHT = 100;
const footage = {};
const other = {};
const frame: DrawStep = { kind: 'frame', source: footage, scaled: false };

function layer(y: number, height: number): DrawStep {
  return { kind: 'layer', box: { x: 0, y, width: 10, height } };
}

describe('planComposite', () => {
  it('composites nothing drawn yet in full', () => {
    expect(planComposite([], HEIGHT)).toEqual({ kind: 'full' });
  });

  it('copies footage with no layers straight through', () => {
    expect(planComposite([frame], HEIGHT)).toEqual({ kind: 'footage' });
  });

  it('bands the rows of one layer', () => {
    expect(planComposite([frame, layer(60, 20)], HEIGHT)).toEqual({
      kind: 'band',
      top: 60,
      bottom: 80,
    });
  });

  it('bands the row union of disjoint and overlapping layers', () => {
    const steps = [frame, layer(50, 10), layer(10, 5), layer(52, 20)];
    expect(planComposite(steps, HEIGHT)).toEqual({ kind: 'band', top: 10, bottom: 72 });
  });

  it('allows layers on the top and bottom rows', () => {
    expect(planComposite([frame, layer(0, 1), layer(40, 2)], HEIGHT)).toMatchObject({ top: 0 });
    expect(planComposite([frame, layer(99, 1)], HEIGHT)).toEqual({
      kind: 'band',
      top: 99,
      bottom: 100,
    });
  });

  it('bands exactly 70 % of the rows and composites one row more in full', () => {
    expect(MAX_BAND_SHARE).toBe(0.7);
    expect(planComposite([frame, layer(10, 70)], HEIGHT)).toEqual({
      kind: 'band',
      top: 10,
      bottom: 80,
    });
    expect(planComposite([frame, layer(10, 71)], HEIGHT)).toEqual({ kind: 'full' });
    expect(planComposite([frame, layer(0, 1), layer(70, 1)], HEIGHT)).toEqual({ kind: 'full' });
  });

  it('keeps the speaker over its own unscaled footage in the band', () => {
    const masked: DrawStep = { kind: 'masked', source: footage, scaled: false };
    expect(planComposite([frame, layer(60, 20), masked, layer(70, 5)], HEIGHT)).toEqual({
      kind: 'band',
      top: 60,
      bottom: 80,
    });
  });

  it('composites a scaled or foreign speaker in full', () => {
    const scaled: DrawStep = { kind: 'masked', source: footage, scaled: true };
    const foreign: DrawStep = { kind: 'masked', source: other, scaled: false };
    expect(planComposite([frame, layer(60, 20), scaled], HEIGHT)).toEqual({ kind: 'full' });
    expect(planComposite([frame, layer(60, 20), foreign], HEIGHT)).toEqual({ kind: 'full' });
  });

  it('composites camera views, splits and redrawn footage in full', () => {
    const camera: DrawStep = { kind: 'frame', source: footage, scaled: true };
    expect(planComposite([camera], HEIGHT)).toEqual({ kind: 'full' });
    expect(planComposite([camera, layer(60, 20)], HEIGHT)).toEqual({ kind: 'full' });
    expect(planComposite([{ kind: 'clear' }, { kind: 'band' }], HEIGHT)).toEqual({
      kind: 'full',
    });
    expect(planComposite([frame, { kind: 'band' }, layer(1, 1)], HEIGHT)).toEqual({
      kind: 'full',
    });
    expect(planComposite([frame, { kind: 'clear' }], HEIGHT)).toEqual({ kind: 'full' });
    expect(planComposite([frame, layer(1, 1), frame], HEIGHT)).toEqual({ kind: 'full' });
  });

  it('footage + image box within 70% of rows → band; full-frame image → full', () => {
    const image = (y: number, height: number): DrawStep => ({
      kind: 'image',
      box: { x: 0, y, width: 10, height },
    });
    expect(planComposite([frame, image(20, 30), layer(60, 20)], HEIGHT)).toEqual({
      kind: 'band',
      top: 20,
      bottom: 80,
    });
    expect(planComposite([frame, image(0, HEIGHT)], HEIGHT)).toEqual({ kind: 'full' });
  });
});
