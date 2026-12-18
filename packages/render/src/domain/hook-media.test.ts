import { describe, expect, it } from 'vitest';
import { billboardExample } from '../../test/fixtures/billboard-example.js';
import type { BindInput } from './binder.js';
import { bindHook, type HookConfig } from './hook-binder.js';
import type { HookPreset, HookPresetSet } from './hook-presets.js';

const example = billboardExample();
const CONFIG: HookConfig = { binder: 'hook', slot: 'hook', textLayer: 'line-1', ownTemplate: true };

const PILLS: HookPreset = {
  label: 'Pills',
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
  ],
  defaultPalette: 'white',
  palettes: {
    white: { plate: '#FFFFFF', text: '#111111' },
    lime: { plate: '#C6FF00', text: '#111111' },
  },
};

const HOOKS: HookPresetSet = {
  defaultPreset: 'pills',
  presets: {
    pills: PILLS,
    bar: {
      ...PILLS,
      palettes: { ink: { accent: '#FF0000', text: '#FFFFFF' } },
      defaultPalette: 'ink',
    },
    plain: { ...PILLS, palettes: { ink: { text: '#FFFFFF' } }, defaultPalette: 'ink' },
  },
};

function bind(hook: unknown, patch: Partial<BindInput> = {}) {
  const { timeline, analysis, plan } = example;
  const input: BindInput = {
    slots: hook === undefined ? {} : { hook },
    timeline,
    analysis,
    captionOverrides: plan.captions.overrides,
    hooks: HOOKS,
    captionHighlight: '#00E5FFCC',
    ...patch,
  };
  return bindHook(input, CONFIG);
}

describe('hook image and count slots', () => {
  const base = { text: 'Big news' };

  it('reads an emoji image as an emoji code', () => {
    const cue = bind({ ...base, image: '💰' }).cues[0]?.hook;
    expect(cue?.image).toEqual({ kind: 'emoji', code: '1f4b0' });
  });

  it('reads an absolute image path as a file', () => {
    const cue = bind({ ...base, image: '/abs/x.PNG' }).cues[0]?.hook;
    expect(cue?.image).toEqual({ kind: 'file', path: '/abs/x.PNG' });
    const win = bind({ ...base, image: 'C:\\pics\\a.webp' }).cues[0]?.hook;
    expect(win?.image).toEqual({ kind: 'file', path: 'C:\\pics\\a.webp' });
  });

  it('rejects an image that is neither an emoji nor an absolute image path', () => {
    for (const image of ['money', 'rel/x.png', '/abs/x.gif']) {
      const result = bind({ ...base, image });
      expect(result.cues).toEqual([]);
      expect(result.issues).toContainEqual(
        expect.objectContaining({ code: 'SLOT_INVALID', path: 'style.slots.hook.image' }),
      );
    }
  });

  it('defaults count from to 0 and grouping to western', () => {
    const cue = bind({ ...base, count: { to: 1500 } }).cues[0]?.hook;
    expect(cue?.count).toEqual({ from: 0, to: 1500, grouping: 'western' });
  });

  it('keeps prefix, suffix, from and grouping', () => {
    const count = { from: 5, to: 7271947, prefix: '₹', suffix: '+', grouping: 'indian' };
    expect(bind({ ...base, count }).cues[0]?.hook?.count).toEqual(count);
  });

  it('rejects a count that is not finite or too long for the card', () => {
    for (const to of [Number.NaN, 1e12, -1e12, 'x']) {
      const result = bind({ ...base, count: { to } });
      expect(result.cues).toEqual([]);
      expect(result.issues).toContainEqual(
        expect.objectContaining({ code: 'SLOT_INVALID', path: 'style.slots.hook.count.to' }),
      );
    }
  });

  it('rejects a count whose from is too long for the card', () => {
    for (const from of [1e12, -1e12]) {
      const result = bind({ ...base, count: { from, to: 5 } });
      expect(result.cues).toEqual([]);
      expect(result.issues).toContainEqual(
        expect.objectContaining({ code: 'SLOT_INVALID', path: 'style.slots.hook.count.from' }),
      );
    }
  });

  it('leaves image and count off the cue when the slot has none', () => {
    const cue = bind(base).cues[0]?.hook;
    expect(cue).toBeDefined();
    expect(Object.keys(cue ?? {}).sort()).toEqual(
      [
        'captions',
        'colors',
        'lineStepPx',
        'maxLines',
        'palette',
        'position',
        'positions',
        'preset',
        'text',
      ].sort(),
    );
  });
});
