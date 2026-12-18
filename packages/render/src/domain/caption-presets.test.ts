import { describe, expect, it } from 'vitest';
import { parseCaptionLook } from './caption-look.js';
import { parseCaptionPresets } from './caption-presets.js';

const ctx = {
  styleId: 'mural',
  fontFiles: ['Anton-Regular.ttf'],
  designSize: { width: 1080, height: 1920 },
};
/**
 * Mural's base fields (styles/mural/captions.json; domain tests do no file I/O). The real file is
 * checked in test/mural-presets.test.ts.
 */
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

const karaokeBox = {
  label: 'Karaoke box',
  lines: { max: 1, chars: 18 },
  color: '#111111',
  highlightColor: '#D7263D',
  treatment: {
    kind: 'box',
    shape: 'line',
    color: '#FFE14D',
    radiusPx: 18,
    padX: 24,
    padY: 6,
  },
  highlight: { kind: 'karaoke', upcomingColor: '#6B5A10' },
};

function withPreset(preset: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return { ...mural, defaultPreset: 'x', presets: { x: { label: 'X', ...preset } }, ...extra };
}

function failure(json: unknown) {
  const result = parseCaptionPresets(json, ctx);
  if (result.ok) throw new Error('expected a failure');
  return result.error;
}

function expectInvalid(json: unknown, path: string, text?: string) {
  const error = failure(json);
  expect(error.code).toBe('CAPTIONS_INVALID');
  expect(error.message).toContain(path);
  if (text !== undefined) expect(`${error.message} ${error.hint ?? ''}`).toContain(text);
}

describe('parseCaptionPresets', () => {
  it('a file without presets is one implicit default', () => {
    const result = parseCaptionPresets(mural, ctx);
    const base = parseCaptionLook(mural, ctx);
    if (!result.ok || !base.ok) throw new Error('expected ok');
    expect(result.value.presets.size).toBe(1);
    expect(result.value.defaultId).toBe('default');
    expect(result.value.presets.get('default')?.design).toEqual(base.value);
  });

  it('presets merge over the base', () => {
    const result = parseCaptionPresets(
      { ...mural, defaultPreset: 'karaoke-box', presets: { 'karaoke-box': karaokeBox } },
      ctx,
    );
    if (!result.ok) throw new Error(result.error.message);
    const entry = result.value.presets.get('karaoke-box');
    expect(result.value.defaultId).toBe('karaoke-box');
    expect(entry?.design.textColor).toBe('#111111');
    expect(entry?.design.lines).toEqual({ kind: 'lines', max: 1, chars: 18 });
    expect(entry?.design.fontFamily).toBe('Anton-Regular');
    expect(entry?.design.padPx).toBe(24 + 5 + 24);
  });

  it('reads word lines, pop and keyword pill', () => {
    const pop = withPreset({ lines: 'word', highlight: { kind: 'pop', scale: 1.15, ms: 180 } });
    const result = parseCaptionPresets(pop, ctx);
    if (!result.ok) throw new Error(result.error.message);
    const design = result.value.presets.get('x')?.design;
    expect(design?.lines).toEqual({ kind: 'word' });
    expect(design?.highlight).toEqual({ kind: 'pop', scale: 1.15, ms: 180 });
    const pill = withPreset({ highlight: { kind: 'keyword', style: 'pill', color: '#FFE14D' } });
    expect(parseCaptionPresets(pill, ctx).ok).toBe(true);
  });

  it('keyword pill with shape tape parses', () => {
    const pill = { kind: 'keyword', style: 'pill', color: '#FFE14D' };
    const highlightOf = (json: Record<string, unknown>) => {
      const result = parseCaptionPresets(withPreset({ highlight: json }), ctx);
      if (!result.ok) throw new Error(result.error.message);
      return result.value.presets.get('x')?.design.highlight;
    };
    expect(highlightOf({ ...pill, shape: 'tape', ms: 320 })).toEqual({
      ...pill,
      shape: 'tape',
      ms: 320,
    });
    expect(highlightOf({ ...pill, shape: 'brush' })).toEqual({ ...pill, shape: 'brush', ms: 300 });
    // No shape: today's object exactly, with no `ms` key.
    expect(highlightOf(pill)).toStrictEqual(pill);
  });

  it('unknown shape → error with "Did you mean"', () => {
    const tap = { kind: 'keyword', style: 'pill', color: '#FFE14D', shape: 'tap' };
    expectInvalid(
      withPreset({ highlight: tap }),
      'presets.x.highlight.shape',
      'Did you mean `tape`?',
    );
  });

  it('shape on keyword colour → error', () => {
    const colour = { kind: 'keyword', style: 'colour', shape: 'tape' };
    expectInvalid(withPreset({ highlight: colour }), 'presets.x.highlight.shape');
  });

  it('ms 50 → range error', () => {
    const fast = { kind: 'keyword', style: 'pill', color: '#FFE14D', shape: 'tape', ms: 50 };
    expectInvalid(withPreset({ highlight: fast }), 'presets.x.highlight.ms', '120 to 600');
    const noShape = { kind: 'keyword', style: 'pill', color: '#FFE14D', ms: 300 };
    expectInvalid(withPreset({ highlight: noShape }), 'presets.x.highlight.ms', 'shape');
  });

  it('defaultPreset missing is CAPTIONS_INVALID', () => {
    const noDefault = { ...mural, presets: { x: { label: 'X' } } };
    expectInvalid(noDefault, 'defaultPreset');
  });

  it('rejects a defaultPreset that is not an own key, empty presets and bad ids', () => {
    expectInvalid(withPreset({}, { defaultPreset: 'nope' }), 'defaultPreset');
    expectInvalid(withPreset({}, { defaultPreset: 'constructor' }), 'defaultPreset');
    expectInvalid({ ...mural, defaultPreset: 'x', presets: {} }, 'presets');
    expectInvalid(
      { ...mural, defaultPreset: 'Big Pop', presets: { 'Big Pop': { label: 'x' } } },
      'presets.Big Pop',
    );
  });

  it('rejects unknown preset keys and out-of-range lines', () => {
    expectInvalid(withPreset({ colour: '#FFFFFF' }), 'presets.x.colour');
    expectInvalid(withPreset({ lines: { max: 2, chars: 40 } }), 'presets.x.lines.chars');
    expectInvalid(withPreset({ lines: { max: 3, chars: 18 } }), 'presets.x.lines.max');
  });

  it('reads pop spacing, and leaves it out when absent', () => {
    for (const spacing of ['keep', 'full']) {
      const json = withPreset({ highlight: { kind: 'pop', scale: 1.15, ms: 180, spacing } });
      const result = parseCaptionPresets(json, ctx);
      if (!result.ok) throw new Error(result.error.message);
      const { highlight } = result.value.presets.get('x')?.design ?? {};
      expect(highlight).toEqual({ kind: 'pop', scale: 1.15, ms: 180, spacing });
    }
  });

  it('rejects an unknown pop spacing, naming the allowed values', () => {
    const wide = withPreset({ highlight: { kind: 'pop', scale: 1.1, ms: 180, spacing: 'wide' } });
    expectInvalid(wide, 'presets.x.highlight.spacing', '"keep" or "full"');
  });

  it('rejects pop values outside the limits', () => {
    expectInvalid(
      withPreset({ highlight: { kind: 'pop', scale: 1.3, ms: 180 } }),
      'highlight.scale',
    );
    expectInvalid(withPreset({ highlight: { kind: 'pop', scale: 1.1, ms: 90 } }), 'highlight.ms');
  });

  it('rejects colours that are not opaque', () => {
    const plate = { ...karaokeBox.treatment, color: '#FFE14D80' };
    expectInvalid(withPreset({ treatment: plate }), 'presets.x.treatment.color', 'opaque');
    const box = { kind: 'box', color: '#FFE14D80' };
    expectInvalid(withPreset({ highlight: box }), 'presets.x.highlight.color', 'opaque');
    const pill = { kind: 'keyword', style: 'pill', color: '#FFE14D80' };
    expectInvalid(withPreset({ highlight: pill }), 'presets.x.highlight.color', 'opaque');
    const karaoke = { kind: 'karaoke', upcomingColor: '#6B5A1080' };
    expectInvalid(withPreset({ highlight: karaoke }), 'upcomingColor', 'opaque');
  });

  it('outline needs a stroke wider than 0', () => {
    const preset = { treatment: { kind: 'outline' }, stroke: { color: '#111111', widthPx: 0 } };
    expectInvalid(withPreset(preset), 'presets.x.treatment');
  });

  it('line plates that would overlap the next line fail with a block hint', () => {
    const treatment = { ...karaokeBox.treatment, padY: 10 };
    expectInvalid(withPreset({ treatment }), 'presets.x.treatment.padY', 'shape: block');
    expectInvalid(
      withPreset({ treatment }),
      'presets.x.treatment.padY',
      'line plates would overlap each other',
    );
    // Mural's 88 px × 1.15: 101 − 88 leaves 13 px, so padY 6 is the largest allowed.
    const allowed = { ...karaokeBox.treatment, padY: 6 };
    expect(parseCaptionPresets(withPreset({ treatment: allowed }), ctx).ok).toBe(true);
    expectInvalid(withPreset({ treatment: { ...allowed, padY: 7 } }), 'presets.x.treatment.padY');
  });

  it('plate room must fit above bottomY', () => {
    const tight = withPreset({ ...karaokeBox, bottomY: 105 });
    expectInvalid(tight, 'presets.x.bottomY');
    const treatment = { ...karaokeBox.treatment, padY: 6 };
    const lines = { max: 1, chars: 18 };
    const justFits = withPreset({ lines, treatment, bottomY: 101 + 6 });
    expect(parseCaptionPresets(justFits, ctx).ok).toBe(true);
    expectInvalid(withPreset({ lines, treatment, bottomY: 101 + 5 }), 'presets.x.bottomY');
  });
});
