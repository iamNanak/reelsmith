import { describe, expect, it } from 'vitest';
import { parseCaptionPresets } from './caption-presets.js';

/** The style-pack kinds in captions.json: glow, word plates, slam, fill, marker, build, extras. */

const ctx = {
  styleId: 'mural',
  fontFiles: ['Anton-Regular.ttf'],
  designSize: { width: 1080, height: 1920 },
};
const mural: Record<string, unknown> = {
  font: 'fonts/Anton-Regular.ttf',
  sizePx: 88,
  lineHeight: 1.15,
  color: '#FFFFFF',
  highlightColor: '#FFE14D',
  stroke: { color: '#111111', widthPx: 5 },
  bottomY: 1480,
  uppercase: true,
};

function withPreset(preset: Record<string, unknown>) {
  return { ...mural, defaultPreset: 'x', presets: { x: { label: 'X', ...preset } } };
}

function design(preset: Record<string, unknown>) {
  const result = parseCaptionPresets(withPreset(preset), ctx);
  if (!result.ok) throw new Error(result.error.message);
  const entry = result.value.presets.get('x');
  if (entry === undefined) throw new Error('no preset');
  return entry.design;
}

function expectInvalid(preset: Record<string, unknown>, path: string) {
  const result = parseCaptionPresets(withPreset(preset), ctx);
  if (result.ok) throw new Error('expected a failure');
  expect(result.error.code).toBe('CAPTIONS_INVALID');
  expect(result.error.message).toContain(path);
}

const base = design({});

describe('style-pack caption kinds', () => {
  it('reads a glow treatment and pads the paint for its blur', () => {
    const glow = design({ treatment: { kind: 'glow', color: '#FF3EA5', blurPx: 18 } });
    expect(glow.treatment).toEqual({ kind: 'glow', color: '#FF3EA5', blurPx: 18 });
    expect(glow.padPx).toBe(base.padPx + 18);
    expectInvalid({ treatment: { kind: 'glow', color: '#FF3EA5', blurPx: 60 } }, 'blurPx');
    expectInvalid({ treatment: { kind: 'glow', color: '#FF3EA580', blurPx: 18 } }, 'color');
  });

  it('reads box plates per word, checked like line plates', () => {
    const box = { kind: 'box', shape: 'word', color: '#111111', radiusPx: 12, padX: 10, padY: 4 };
    expect(design({ treatment: box }).treatment).toEqual(box);
    expectInvalid({ treatment: { ...box, padY: 40 } }, 'treatment.padY');
    expectInvalid({ treatment: { ...box, shape: 'pill' } }, 'treatment.shape');
  });

  it('reads a slam pop and refuses an unknown curve', () => {
    const slam = { kind: 'pop', scale: 1.2, ms: 160, curve: 'slam' };
    expect(design({ highlight: slam }).highlight).toEqual(slam);
    expectInvalid({ highlight: { ...slam, curve: 'wobble' } }, 'highlight.curve');
  });

  it('reads fill, marker and build highlights within their ranges', () => {
    expect(design({ highlight: { kind: 'fill' } }).highlight).toEqual({ kind: 'fill' });
    const marker = { kind: 'marker', color: '#FFE14D', ms: 200 };
    expect(design({ highlight: marker }).highlight).toEqual(marker);
    expectInvalid({ highlight: { ...marker, ms: 20 } }, 'highlight.ms');
    expectInvalid({ highlight: { kind: 'fill', color: '#FFE14D' } }, 'highlight.color');
    const build = { kind: 'build', ms: 300, risePx: 24 };
    const built = design({ highlight: build });
    expect(built.highlight).toEqual(build);
    expect(built.padPx).toBe(base.padPx + 24);
    expectInvalid({ highlight: { ...build, risePx: 90 } }, 'highlight.risePx');
  });

  it('reads a blur-in build, taking its length from the shared motion table when absent', () => {
    const blurIn = design({ highlight: { kind: 'build', risePx: 16, blurPx: 12 } });
    expect(blurIn.highlight).toEqual({ kind: 'build', ms: 220, risePx: 16, blurPx: 12 });
    expect(blurIn.padPx).toBe(base.padPx + 16 + 12);
    expectInvalid({ highlight: { kind: 'build', risePx: 16, blurPx: 40 } }, 'highlight.blurPx');
    expectInvalid({ highlight: { kind: 'build', risePx: 16, ms: 20 } }, 'highlight.ms');
  });

  it('reads the per-word extras and pads for a wobble', () => {
    const extras = design({
      wobble: { deg: 2, px: 4 },
      emphasisGradient: { from: '#FF3EA5', to: '#FFB13B' },
      emphasisScale: 1.25,
    });
    expect(extras.wobble).toEqual({ deg: 2, px: 4 });
    expect(extras.emphasisGradient).toEqual({ from: '#FF3EA5', to: '#FFB13B' });
    expect(extras.emphasisScale).toBe(1.25);
    expect(extras.padPx).toBeGreaterThan(base.padPx + 4);
    expect(base.wobble).toBeUndefined();
  });

  it('refuses bad extras and an emphasis scale with a pop', () => {
    expectInvalid({ wobble: { deg: 9, px: 2 } }, 'wobble.deg');
    expectInvalid({ wobble: { deg: 2 } }, 'wobble.px');
    expectInvalid({ emphasisGradient: { from: '#FF3EA5' } }, 'emphasisGradient.to');
    expectInvalid({ emphasisScale: 2 }, 'emphasisScale');
    const pop = { kind: 'pop', scale: 1.15, ms: 180 };
    expectInvalid({ emphasisScale: 1.2, highlight: pop }, 'emphasisScale');
  });

  it('keeps room above the lines for grown emphasis words', () => {
    // Two 101 px lines need bottomY ≥ 202; a 1.3 emphasis adds 15 px of headroom above them.
    const tight = { lines: { max: 2, chars: 18 }, bottomY: 210 };
    expect(design(tight).emphasisScale).toBeUndefined();
    expectInvalid({ ...tight, emphasisScale: 1.3 }, 'bottomY');
  });
});
