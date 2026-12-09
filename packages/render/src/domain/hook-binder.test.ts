import type { PlanIssue } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { billboardExample } from '../../test/fixtures/billboard-example.js';
import type { BindInput } from './binder.js';
import { HOOK_BINDER, bindHook, type HookConfig } from './hook-binder.js';
import type { HookPreset, HookPresetSet } from './hook-presets.js';
import { readBinderConfigs } from './slot-binders.js';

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

function codes(issues: readonly PlanIssue[]) {
  return issues.map((issue) => [issue.severity, issue.code, issue.path]);
}

const TEXT = '3 mistakes I made as a new runner';

describe('bindHook: the cue', () => {
  it('binds nothing and reports nothing when the slot is absent (edge case 2)', () => {
    expect(bind(undefined)).toEqual({ cues: [], issues: [] });
  });

  it('makes one front, opening cue from 0 ms to the end of untilWord, with the defaults', () => {
    const bound = bind({ text: TEXT, untilWord: 7 });
    expect(bound.issues).toEqual([]);
    expect(bound.cues).toEqual([
      {
        id: 'hook',
        slot: 'hook',
        anchor: { startMs: 0, endMs: 2750 }, // "store." ends at 2750 ms
        opening: true,
        texts: {},
        layer: 'front',
        hook: {
          preset: 'pills',
          text: TEXT,
          palette: 'white',
          colors: { plate: '#FFFFFF', text: '#111111' },
          position: 'auto',
          positions: PILLS.positions,
          captions: 'hide',
          maxLines: 3,
          lineStepPx: 132,
        },
      },
    ]);
  });

  it('keeps the text as written: no captions.replace, \\n kept for line breaking', () => {
    const replace = [{ from: 'mistakes', to: 'MISSES' }];
    const plan = { ...example.plan, captions: { ...example.plan.captions, replace } };
    const bound = bind(
      { text: '3 mistakes\nI made' },
      { captionOverrides: plan.captions.overrides },
    );
    expect(bound.cues[0]?.hook?.text).toBe('3 mistakes\nI made');
  });

  it('uses the plan preset, palette, position and captions choice', () => {
    const hook = {
      text: TEXT,
      preset: 'pills',
      palette: 'lime',
      position: 'middle',
      captions: 'show',
    };
    expect(bind(hook).cues[0]?.hook).toMatchObject({
      palette: 'lime',
      colors: { plate: '#C6FF00', text: '#111111' },
      position: 'middle',
      captions: 'show',
    });
  });

  it('accepts Devanagari and Hinglish text', () => {
    expect(bind({ text: 'ये गलती मत करना' }).issues).toEqual([]);
    expect(bind({ text: 'Ye galti mat karna' }).issues).toEqual([]);
  });
});

describe('bindHook: timing (edge cases 14–16)', () => {
  it("holds for the preset's defaultMs without untilWord", () => {
    expect(bind({ text: TEXT }).cues[0]?.anchor).toEqual({ startMs: 0, endMs: 3000 });
  });

  it('holds to minMs with HOOK_TOO_SHORT when the word ends early', () => {
    const bound = bind({ text: TEXT, untilWord: 0 }); // "Nobody" ends at 750 ms
    expect(bound.cues[0]?.anchor.endMs).toBe(1500);
    expect(codes(bound.issues)).toEqual([
      ['warning', 'HOOK_TOO_SHORT', 'style.slots.hook.untilWord'],
    ]);
  });

  it('cuts to maxMs with HOOK_TOO_LONG when the word ends late', () => {
    const bound = bind({ text: TEXT, untilWord: 19 }); // "you." ends at 6650 ms after cuts
    expect(bound.cues[0]?.anchor.endMs).toBe(5000);
    expect(codes(bound.issues)).toEqual([
      ['warning', 'HOOK_TOO_LONG', 'style.slots.hook.untilWord'],
    ]);
  });

  it('resolves untilWord through the cuts (output ms)', () => {
    // "orders" is 4550–5000 in the source; cut-um removed 550 ms before it.
    expect(bind({ text: TEXT, untilWord: 12 }).cues[0]?.anchor.endMs).toBe(4450);
  });

  it('ends with the reel and warns HOOK_LONGER_THAN_REEL when the reel is shorter', () => {
    const timeline = { ...example.timeline, durationMs: 1200 };
    const bound = bind({ text: TEXT }, { timeline });
    expect(bound.cues[0]?.anchor).toEqual({ startMs: 0, endMs: 1200 });
    expect(codes(bound.issues)).toEqual([['warning', 'HOOK_LONGER_THAN_REEL', 'style.slots.hook']]);
  });

  it('is an error when untilWord is inside a cut (edge case 15)', () => {
    const bound = bind({ text: TEXT, untilWord: 8 }); // "Um," is cut
    expect(bound.cues).toEqual([]);
    expect(codes(bound.issues)).toEqual([
      ['error', 'HOOK_END_WORD_CUT', 'style.slots.hook.untilWord'],
    ]);
  });

  it('is SLOT_ANCHOR_UNKNOWN_WORD when untilWord does not exist', () => {
    const bound = bind({ text: TEXT, untilWord: 20 });
    expect(codes(bound.issues)).toEqual([
      ['error', 'SLOT_ANCHOR_UNKNOWN_WORD', 'style.slots.hook.untilWord'],
    ]);
  });
});

describe('bindHook: text (edge cases 5, 10, 12)', () => {
  it('rejects text over maxChars, not counting line breaks', () => {
    expect(bind({ text: 'A'.repeat(60) }).issues).toEqual([]);
    expect(bind({ text: `${'A'.repeat(30)}\n${'B'.repeat(30)}` }).issues).toEqual([]);
    expect(codes(bind({ text: 'A'.repeat(61) }).issues)).toEqual([
      ['error', 'HOOK_TEXT_TOO_LONG', 'style.slots.hook.text'],
    ]);
  });

  it('rejects more forced lines than the preset holds', () => {
    const bound = bind({ text: 'ONE\nTWO\nTHREE\nFOUR' });
    expect(bound.cues).toEqual([]);
    expect(codes(bound.issues)).toEqual([['error', 'HOOK_TEXT_TOO_LONG', 'style.slots.hook.text']]);
    expect(bind({ text: 'ONE\n\nTWO\nTHREE' }).issues).toEqual([]); // blank lines do not count
  });

  it('rejects any emoji, mixed or alone, with HOOK_TEXT_UNSUPPORTED', () => {
    for (const text of ['Run faster 🏃‍♀️', '🏃‍♀️']) {
      expect(codes(bind({ text }).issues)).toEqual([
        ['error', 'HOOK_TEXT_UNSUPPORTED', 'style.slots.hook.text'],
      ]);
    }
  });

  it('rejects right-to-left text with HOOK_RTL_UNSUPPORTED', () => {
    expect(codes(bind({ text: 'שלום עולם' }).issues)).toEqual([
      ['error', 'HOOK_RTL_UNSUPPORTED', 'style.slots.hook.text'],
    ]);
  });
});

describe('bindHook: names', () => {
  it('rejects an unknown preset with a did-you-mean and the list', () => {
    const [issue] = bind({ text: TEXT, preset: 'pill' }).issues;
    expect(issue).toMatchObject({ code: 'HOOK_PRESET_UNKNOWN', path: 'style.slots.hook.preset' });
    expect(issue?.hint).toBe('Did you mean `pills`? Known presets: pills, bar, plain.');
  });

  it('rejects any hook on a style without hooks.json', () => {
    const { timeline, analysis } = example;
    const input = { slots: { hook: { text: TEXT } }, timeline, analysis, captionOverrides: [] };
    const bound = bindHook(input, CONFIG);
    expect(codes(bound.issues)).toEqual([['error', 'HOOK_PRESET_UNKNOWN', 'style.slots.hook']]);
  });

  it('rejects an unknown palette and position, listing "captions" and "auto"', () => {
    const bound = bind({ text: TEXT, palette: 'lim', position: 'uper' });
    expect(codes(bound.issues)).toEqual([
      ['error', 'HOOK_PALETTE_UNKNOWN', 'style.slots.hook.palette'],
      ['error', 'HOOK_POSITION_UNKNOWN', 'style.slots.hook.position'],
    ]);
    expect(bound.issues[0]?.hint).toBe(
      'Did you mean `lime`? Known palettes: white, lime, captions.',
    );
    expect(bound.issues[1]?.hint).toBe(
      'Did you mean `upper`? Known positions: auto, upper, middle.',
    );
  });

  it('"captions" recolours the default palette\'s plate, opaque', () => {
    expect(bind({ text: TEXT, palette: 'captions' }).cues[0]?.hook?.colors).toEqual({
      plate: '#00E5FF',
      text: '#111111',
    });
  });

  it('"captions" prefers an accent colour over the plate', () => {
    const hook = { text: TEXT, preset: 'bar', palette: 'captions' };
    expect(bind(hook).cues[0]?.hook?.colors).toEqual({ accent: '#00E5FF', text: '#FFFFFF' });
  });

  it('"captions" is HOOK_PALETTE_UNKNOWN on a preset with neither accent nor plate', () => {
    const bound = bind({ text: TEXT, preset: 'plain', palette: 'captions' });
    expect(codes(bound.issues)).toEqual([
      ['error', 'HOOK_PALETTE_UNKNOWN', 'style.slots.hook.palette'],
    ]);
  });

  it('is SLOT_INVALID when the hook is not an object or its fields are wrong', () => {
    expect(codes(bind('hello').issues)).toEqual([['error', 'SLOT_INVALID', 'style.slots.hook']]);
    expect(codes(bind({ text: '', captions: 'maybe' }).issues)).toEqual([
      ['error', 'SLOT_INVALID', 'style.slots.hook.text'],
      ['error', 'SLOT_INVALID', 'style.slots.hook.captions'],
    ]);
  });

  it('reports at the configured slot name', () => {
    const { timeline, analysis } = example;
    const input = { slots: { opener: { text: TEXT, preset: 'x' } }, timeline, analysis };
    const bound = bindHook(
      { ...input, captionOverrides: [], hooks: HOOKS },
      { ...CONFIG, slot: 'opener' },
    );
    expect(codes(bound.issues)).toEqual([
      ['error', 'HOOK_PRESET_UNKNOWN', 'style.slots.opener.preset'],
    ]);
  });
});

describe('HOOK_BINDER config', () => {
  const schema = (property: object) => ({ type: 'object', properties: { hook: property } });

  it('is registered under "hook" and plays its own templates', () => {
    const configs = readBinderConfigs(
      schema({ type: 'object', 'x-reelsmith': { binder: 'hook' } }),
    );
    expect(configs).toEqual({ ok: true, value: [CONFIG] });
    expect(HOOK_BINDER.name).toBe('hook');
  });

  it('rejects a non-object slot and fields the binder sets itself', () => {
    expect(readBinderConfigs(schema({ type: 'array', 'x-reelsmith': { binder: 'hook' } })).ok).toBe(
      false,
    );
    const placed = { type: 'object', 'x-reelsmith': { binder: 'hook', fitWidthPx: 700 } };
    expect(readBinderConfigs(schema(placed)).ok).toBe(false);
  });
});
