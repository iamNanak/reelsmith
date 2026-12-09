import { describe, expect, it } from 'vitest';
import type { HookPreset } from './hook-presets.js';
import { checkHookTemplate } from './hook-template-check.js';

type Json = Record<string, unknown>;

const preset: HookPreset = {
  label: 'Pills',
  description: 'Stand-in',
  file: 'hooks/pills.json',
  maxLines: 3,
  maxChars: 60,
  lineStepPx: 132,
  defaultMs: 3000,
  minMs: 1500,
  maxMs: 5000,
  captionsDuringHook: 'hide',
  positions: [{ name: 'upper', y: 520 }],
  defaultPalette: 'white',
  palettes: { white: { plate: '#FFFFFF', text: '#111111' } },
};

const check = { styleId: 'neon', presetId: 'pills', preset };

function textLayer(line: number): Json {
  const style = { t: 'LINE', f: 'Anton-Regular', s: 96, j: 2 };
  const fill = {
    ty: 21,
    nm: 'color:text',
    ef: [{ ty: 2, nm: 'Color', v: { a: 0, k: [0, 0, 0, 1] } }],
  };
  return {
    ty: 5,
    nm: `slot:line-${String(line)}`,
    ef: [fill],
    t: { d: { k: [{ t: 0, s: style }] } },
  };
}

function boxLayer(line: number): Json {
  const items = [
    { ty: 'rc', nm: 'plate', s: { a: 0, k: [720, 124] } },
    { ty: 'fl', nm: 'color:plate', c: { a: 0, k: [1, 1, 1, 1] } },
  ];
  return { ty: 4, nm: `box:line-${String(line)}`, shapes: [{ ty: 'gr', it: items }] };
}

function hookLottie(overrides: Json = {}): Json {
  return {
    fr: 30,
    w: 1080,
    h: 1920,
    markers: [
      { tm: 0, cm: 'hook.in', dr: 12 },
      { tm: 12, cm: 'hook.hold', dr: 0 },
      { tm: 60, cm: 'hook.out', dr: 9 },
    ],
    layers: [1, 2, 3].flatMap((line) => [textLayer(line), boxLayer(line)]),
    ...overrides,
  };
}

function problem(template: unknown, options: Partial<HookPreset> = {}) {
  return checkHookTemplate(template, { ...check, preset: { ...preset, ...options } });
}

describe('checkHookTemplate', () => {
  it('reports a palette that leaves out a color: layer of the template as HOOKS_INVALID', () => {
    const palettes = { white: { plate: '#FFFFFF', text: '#111111' }, lime: { plate: '#C6FF00' } };
    const error = problem(hookLottie(), { palettes });
    expect(error?.code).toBe('HOOKS_INVALID');
    expect(error?.message).toContain('hooks.json presets.pills.palettes.lime');
    expect(error?.message).toContain('color:text');
  });

  it('accepts a template with lines, markers and palette colours', () => {
    expect(problem(hookLottie())).toBeUndefined();
  });

  it('reports a document without layers as TEMPLATE_INVALID, naming file and preset', () => {
    const error = problem({ fr: 30 });
    expect(error?.code).toBe('TEMPLATE_INVALID');
    expect(error?.message).toContain('Style "neon": hooks/pills.json (hook preset "pills")');
  });

  it('reports a missing slot:line-1 as TEMPLATE_SLOT_MISSING', () => {
    const layers = [2, 3].flatMap((line) => [textLayer(line), boxLayer(line)]);
    const error = problem(hookLottie({ layers }));
    expect(error?.code).toBe('TEMPLATE_SLOT_MISSING');
    expect(error?.message).toContain('"slot:line-1"');
  });

  it('needs only the lines up to maxLines', () => {
    const layers = [1, 2].flatMap((line) => [textLayer(line), boxLayer(line)]);
    expect(problem(hookLottie({ layers }), { maxLines: 2 })).toBeUndefined();
    expect(problem(hookLottie({ layers }))?.message).toContain('"slot:line-3"');
  });

  it('reports missing hook markers as TEMPLATE_INVALID', () => {
    const error = problem(hookLottie({ markers: [] }));
    expect(error?.code).toBe('TEMPLATE_INVALID');
    expect(error?.message).toContain('hook.in, hook.hold, hook.out');
  });

  it('reports out-of-order hook markers', () => {
    const markers = [
      { tm: 20, cm: 'hook.in', dr: 12 },
      { tm: 12, cm: 'hook.hold', dr: 0 },
      { tm: 60, cm: 'hook.out', dr: 9 },
    ];
    expect(problem(hookLottie({ markers }))?.message).toContain('out of order');
  });

  it('reports a palette colour with no color: layer', () => {
    const palettes = { white: { plate: '#FFFFFF', accent: '#C6FF00' } };
    const error = problem(hookLottie(), { palettes });
    expect(error?.code).toBe('TEMPLATE_SLOT_MISSING');
    expect(error?.message).toContain('"color:accent"');
  });
});
