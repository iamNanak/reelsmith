import { describe, expect, it } from 'vitest';
import { HOOK_DEFAULTS, parseHookPresets } from './hook-presets.js';

const ctx = { styleId: 'neon', designSize: { width: 1080, height: 1920 } };

function pills(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    label: 'Pills',
    description: 'White pill behind each line, black text',
    file: 'hooks/pills.json',
    lineStepPx: 132,
    positions: { upper: 520, middle: 860, top: 330 },
    defaultPalette: 'white',
    palettes: {
      white: { plate: '#FFFFFF', text: '#111111' },
      lime: { plate: '#C6FF00', text: '#111111' },
    },
    ...extra,
  };
}

function file(preset: Record<string, unknown> = pills(), extra: Record<string, unknown> = {}) {
  return { defaultPreset: 'pills', presets: { pills: preset }, ...extra };
}

function parsed(json: unknown) {
  const result = parseHookPresets(json, ctx);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function expectInvalid(json: unknown, path: string, text?: string) {
  const result = parseHookPresets(json, ctx);
  if (result.ok) throw new Error('expected a failure');
  expect(result.error.code).toBe('HOOKS_INVALID');
  expect(result.error.message).toContain(`Style "neon": hooks.json ${path}`);
  if (text !== undefined) {
    expect(`${result.error.message} ${result.error.hint ?? ''}`).toContain(text);
  }
}

describe('parseHookPresets: a valid file', () => {
  it('reads every field and fills the lead defaults', () => {
    const set = parsed(file());
    expect(set.defaultPreset).toBe('pills');
    expect(set.presets.pills).toEqual({
      label: 'Pills',
      description: 'White pill behind each line, black text',
      file: 'hooks/pills.json',
      maxLines: 3,
      maxChars: 60,
      lineStepPx: 132,
      defaultMs: 3000,
      minMs: 1500,
      maxMs: 5000,
      captionsDuringHook: 'hide',
      positions: [
        { name: 'upper', y: 520 },
        { name: 'middle', y: 860 },
        { name: 'top', y: 330 },
      ],
      defaultPalette: 'white',
      palettes: {
        white: { plate: '#FFFFFF', text: '#111111' },
        lime: { plate: '#C6FF00', text: '#111111' },
      },
    });
  });

  it('uses the lead decisions as defaults', () => {
    expect(HOOK_DEFAULTS).toEqual({
      maxLines: 3,
      maxChars: 60,
      defaultMs: 3000,
      minMs: 1500,
      maxMs: 5000,
      captionsDuringHook: 'hide',
    });
  });

  it('keeps designer values over the defaults', () => {
    const preset = pills({
      maxLines: 2,
      maxChars: 40,
      defaultMs: 2500,
      minMs: 2000,
      maxMs: 4000,
      captionsDuringHook: 'show',
      firstFrame: 'settled',
    });
    expect(parsed(file(preset)).presets.pills).toMatchObject({
      maxLines: 2,
      maxChars: 40,
      defaultMs: 2500,
      minMs: 2000,
      maxMs: 4000,
      captionsDuringHook: 'show',
      firstFrame: 'settled',
    });
  });

  it('leaves description out when the preset does not set it', () => {
    const preset = pills();
    delete preset.description;
    expect('description' in (parsed(file(preset)).presets.pills ?? {})).toBe(false);
  });

  it('leaves firstFrame out when the preset does not set it', () => {
    expect('firstFrame' in (parsed(file()).presets.pills ?? {})).toBe(false);
  });

  it('keeps positions in the designer order', () => {
    const preset = pills({ positions: { top: 330, middle: 860, upper: 520 } });
    const names = parsed(file(preset)).presets.pills?.positions.map((p) => p.name);
    expect(names).toEqual(['top', 'middle', 'upper']);
  });

  it('accepts min = default = max', () => {
    const preset = pills({ defaultMs: 2000, minMs: 2000, maxMs: 2000 });
    expect(parsed(file(preset)).presets.pills?.defaultMs).toBe(2000);
  });
});

describe('parseHookPresets: the file shape', () => {
  it('rejects a file that is not an object', () => {
    expectInvalid([], '(the file)');
  });

  it('rejects unknown top-level keys with a did-you-mean', () => {
    expectInvalid(file(pills(), { defaultPresets: 'pills' }), 'defaultPresets', 'defaultPreset');
  });

  it('rejects an empty presets object', () => {
    expectInvalid({ defaultPreset: 'pills', presets: {} }, 'presets');
  });

  it('rejects a defaultPreset that is not a preset', () => {
    expectInvalid(file(pills(), { defaultPreset: 'box' }), 'defaultPreset');
  });

  it('rejects a bad preset id', () => {
    expectInvalid({ defaultPreset: 'Pills', presets: { Pills: pills() } }, 'presets.Pills');
  });

  it('rejects a preset that is not an object', () => {
    expectInvalid(file('pills' as unknown as Record<string, unknown>), 'presets.pills');
  });

  it('rejects unknown preset keys with a did-you-mean', () => {
    expectInvalid(file(pills({ maxLine: 2 })), 'presets.pills.maxLine', 'maxLines');
  });
});

describe('parseHookPresets: preset fields', () => {
  it.each([
    ['label', { label: '' }],
    ['description', { description: 3 }],
    ['captionsDuringHook', { captionsDuringHook: 'fade' }],
    ['firstFrame', { firstFrame: 'in' }],
    ['lineStepPx', { lineStepPx: 0 }],
  ])('rejects a bad %s', (path, extra) => {
    expectInvalid(file(pills(extra)), `presets.pills.${path}`);
  });

  it('requires lineStepPx', () => {
    const preset = pills();
    delete preset.lineStepPx;
    expectInvalid(file(preset), 'presets.pills.lineStepPx');
  });

  it.each([
    'pills.json',
    'hooks/../template.json',
    '/hooks/pills.json',
    'hooks/a/b.json',
    'hooks/pills.lottie',
  ])('rejects the file path %s', (path) => {
    expectInvalid(file(pills({ file: path })), 'presets.pills.file', 'hooks/');
  });

  it.each([0, 4, 2.5])('rejects maxLines %s (1 to 3)', (maxLines) => {
    expectInvalid(file(pills({ maxLines })), 'presets.pills.maxLines', '1 to 3');
  });

  it('rejects maxChars above the 60-character limit', () => {
    expectInvalid(file(pills({ maxChars: 61 })), 'presets.pills.maxChars', '1 to 60');
  });

  it('rejects defaultMs below minMs', () => {
    const preset = pills({ minMs: 2000, defaultMs: 1800, maxMs: 4000 });
    expectInvalid(file(preset), 'presets.pills.defaultMs', 'at least 2000');
  });

  it('rejects maxMs below defaultMs', () => {
    const preset = pills({ defaultMs: 3000, maxMs: 2500 });
    expectInvalid(file(preset), 'presets.pills.maxMs', 'at least 3000');
  });

  it('rejects a minMs of 0', () => {
    expectInvalid(file(pills({ minMs: 0 })), 'presets.pills.minMs');
  });
});

describe('parseHookPresets: positions', () => {
  it('rejects empty positions', () => {
    expectInvalid(file(pills({ positions: {} })), 'presets.pills.positions');
  });

  it('rejects "auto" as a position name', () => {
    expectInvalid(
      file(pills({ positions: { auto: 500 } })),
      'presets.pills.positions.auto',
      'reserved',
    );
  });

  it('rejects a numeric position name (it would reorder)', () => {
    expectInvalid(file(pills({ positions: { '1': 500 } })), 'presets.pills.positions.1');
  });

  it.each([-1, 1921, '520'])('rejects the y %s', (y) => {
    expectInvalid(
      file(pills({ positions: { upper: y } })),
      'presets.pills.positions.upper',
      '0 to 1920',
    );
  });
});

describe('parseHookPresets: palettes', () => {
  it('rejects a palette colour that is not #RRGGBB', () => {
    const palettes = { white: { plate: '#FFF', text: '#111111' } };
    expectInvalid(file(pills({ palettes })), 'presets.pills.palettes.white.plate', '#RRGGBB');
  });

  it('rejects a palette colour with alpha digits', () => {
    const palettes = { white: { plate: '#FFFFFFAA', text: '#111111' } };
    expectInvalid(file(pills({ palettes })), 'presets.pills.palettes.white.plate');
  });

  it('rejects a layer name written with its color: prefix', () => {
    const palettes = { white: { 'color:plate': '#FFFFFF' } };
    expectInvalid(
      file(pills({ palettes })),
      'presets.pills.palettes.white.color:plate',
      'no "color:"',
    );
  });

  it('rejects an empty palette and empty palettes', () => {
    expectInvalid(file(pills({ palettes: { white: {} } })), 'presets.pills.palettes.white');
    expectInvalid(file(pills({ palettes: {} })), 'presets.pills.palettes');
  });

  it('rejects a bad palette name', () => {
    const palettes = { White: { plate: '#FFFFFF' } };
    expectInvalid(
      file(pills({ palettes, defaultPalette: 'White' })),
      'presets.pills.palettes.White',
    );
  });

  it('rejects a defaultPalette that is not a palette', () => {
    expectInvalid(file(pills({ defaultPalette: 'pink' })), 'presets.pills.defaultPalette');
  });
});
