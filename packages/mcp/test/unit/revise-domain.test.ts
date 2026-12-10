import { buildComposite } from '@reelsmith/edit';
import type { Canvas, PlanIssue, Visual } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { fitHookToStyle, swapStyleStep } from '../../src/domain/hook-fallback.js';
import { planDiff } from '../../src/domain/plan-diff.js';
import { profileIdFromName } from '../../src/domain/profile-id.js';
import {
  parseRevisionCommands,
  REVISION_OPS,
  revisionStep,
} from '../../src/domain/revise-commands.js';
import { visualImageIssues, visualIssues } from '../../src/domain/visual-issues.js';
import { FAKE_HOOK_PRESET } from '../../src/adapters/fakes/fake-engine.adapter.js';
import { examplePlan } from '../fixtures.js';

describe('revision commands', () => {
  it('knows one op per @reelsmith/edit command', () => {
    expect(REVISION_OPS).toHaveLength(36);
  });

  it('parses auto_motion with normal as its intensity, and leaves its step to revise', () => {
    const commands = parseRevisionCommands([{ op: 'auto_motion' }]);
    if (!commands.ok) throw new Error(JSON.stringify(commands.error));
    expect(commands.value).toEqual([{ op: 'auto_motion', intensity: 'normal' }]);
    const step = commands.value.map(revisionStep)[0];
    const prepared = step?.(examplePlan());
    expect(prepared?.ok === false && prepared.error[0]?.code).toBe('INVALID_COMMAND');
  });

  it('turns every command into an edit step that applies to the plan', () => {
    const plan = examplePlan();
    const commands = parseRevisionCommands([
      {
        op: 'add_cut',
        cut: { id: 'cut-x', range: { startMs: 100, endMs: 300 }, reason: 'manual' },
      },
      { op: 'retime_cut', id: 'cut-x', range: { startMs: 120, endMs: 300 } },
      { op: 'set_caption_override', word: 3, text: 'THIS' },
      { op: 'add_camera_move', move: { id: 'z-1', range: { startMs: 0, endMs: 900 } } },
      { op: 'set_grade', grade: { lutId: 'warm' } },
      { op: 'set_canvases', canvases: ['16:9'] },
    ]);
    if (!commands.ok) throw new Error(JSON.stringify(commands.error));
    const built = buildComposite(plan, { steps: commands.value.map(revisionStep) });
    if (!built.ok) throw new Error(JSON.stringify(built.error));
    const applied = built.value.apply(plan);
    expect(applied.ok && applied.value.canvases).toEqual(['16:9']);
    expect(applied.ok && applied.value.grade).toEqual({ lutId: 'warm', strength: 1 });
    expect(applied.ok && planDiff(plan, applied.value)).toEqual([
      'cuts: +cut-x (now 3)',
      'captions: 2 text overrides',
      'canvases: 9:16 → 16:9',
      'camera moves: +z-1 (now 1)',
      'grade: none → warm at 100%',
    ]);
  });

  it('the diff lists grade ranges by their words', () => {
    const plan = examplePlan();
    const ranged = {
      ...plan,
      grade: {
        lutId: 'neutral',
        strength: 0,
        ranges: [{ anchor: { startWord: 2, endWord: 4 }, lutId: 'warm', strength: 0.8 }],
      },
    };
    expect(planDiff(plan, ranged)).toEqual([
      'grade: none → neutral at 0%; warm at 80% on words 2–4',
    ]);
  });

  it('reports bad commands with their path under commands', () => {
    const parsed = parseRevisionCommands([{ op: 'add_cut', cut: { id: 'Bad Id' } }]);
    expect(!parsed.ok && parsed.error.map((issue) => issue.path)).toEqual(
      expect.arrayContaining(['commands[0].cut.id', 'commands[0].cut.range']),
    );
  });
});

describe('caption dictionary ops', () => {
  it('sets and clears a rule, and the diff names the rules', () => {
    const plan = examplePlan();
    const run = (raw: unknown[], from: typeof plan) => {
      const commands = parseRevisionCommands(raw);
      if (!commands.ok) throw new Error(JSON.stringify(commands.error));
      const built = buildComposite(from, { steps: commands.value.map(revisionStep) });
      const applied = built.ok ? built.value.apply(from) : built;
      if (!applied.ok) throw new Error(JSON.stringify(applied.error));
      return applied.value;
    };
    const fixed = run(
      [
        { op: 'set_caption_replace', from: 'Nobody tells', to: 'Wiki Club' },
        { op: 'set_caption_replace', from: 'a store', to: 'a shop' },
      ],
      plan,
    );
    expect(planDiff(plan, fixed)).toEqual([
      'captions: dictionary "Nobody tells" → "Wiki Club", "a store" → "a shop"',
    ]);
    const cleared = run([{ op: 'clear_caption_replace', from: 'A STORE' }], fixed);
    expect(cleared.captions.replace).toEqual([{ from: 'Nobody tells', to: 'Wiki Club' }]);
    expect(parseRevisionCommands([{ op: 'set_caption_replace', from: 'x' }]).ok).toBe(false);
  });
});

describe('caption preset ops', () => {
  const run = (raw: unknown[], from: ReturnType<typeof examplePlan>) => {
    const commands = parseRevisionCommands(raw);
    if (!commands.ok) throw new Error(JSON.stringify(commands.error));
    const built = buildComposite(from, { steps: commands.value.map(revisionStep) });
    const applied = built.ok ? built.value.apply(from) : built;
    if (!applied.ok) throw new Error(JSON.stringify(applied.error));
    return applied.value;
  };

  it('sets a preset and tweaks, clears the tweaks, and the diff names them', () => {
    const plan = examplePlan();
    const next = run(
      [
        { op: 'set_caption_preset', preset: 'one-line' },
        { op: 'set_caption_tweaks', tweaks: { sizePx: 80 } },
      ],
      plan,
    );
    expect(next.captions.preset).toBe('one-line');
    expect(next.captions.tweaks).toEqual({ sizePx: 80 });
    expect(planDiff(plan, next)).toEqual(['captions: preset one-line; tweaks changed']);
    const cleared = run([{ op: 'clear_caption_tweaks' }], next);
    expect('tweaks' in cleared.captions).toBe(false);
  });

  it('rejects a preset that is not an id, and tweaks out of range', () => {
    expect(parseRevisionCommands([{ op: 'set_caption_preset', preset: 'Big Pop' }]).ok).toBe(false);
    expect(parseRevisionCommands([{ op: 'set_caption_tweaks', tweaks: { sizePx: 500 } }]).ok).toBe(
      false,
    );
  });
});

describe('caption translation ops (B23)', () => {
  const run = (raw: unknown[], from: ReturnType<typeof examplePlan>) => {
    const commands = parseRevisionCommands(raw);
    if (!commands.ok) throw new Error(JSON.stringify(commands.error));
    const built = buildComposite(from, { steps: commands.value.map(revisionStep) });
    const applied = built.ok ? built.value.apply(from) : built;
    if (!applied.ok) throw new Error(JSON.stringify(applied.error));
    return applied.value;
  };
  const segments = [{ startWord: 0, endWord: 3, text: 'Nadie te dice esto' }];

  it('sets all, sets one, hides, clears one and clears all, and the diff names them', () => {
    const plan = examplePlan();
    const set = run([{ op: 'set_caption_translations', lang: 'es', segments }], plan);
    expect(planDiff(plan, set)).toEqual(['captions: translation es, 1 segment']);
    const more = run(
      [
        { op: 'set_caption_translation', startWord: 4, endWord: 7, text: 'sobre una tienda' },
        { op: 'set_caption_translation_show', show: false },
      ],
      set,
    );
    expect(more.captions.translation?.segments.map((s) => s.startWord)).toEqual([0, 4]);
    expect(planDiff(set, more)).toEqual([
      'captions: translation es, 2 segments, subtitle file only',
    ]);
    const fewer = run([{ op: 'clear_caption_translation', startWord: 4 }], more);
    expect(fewer.captions.translation?.segments).toEqual(segments);
    const none = run([{ op: 'clear_caption_translations' }], fewer);
    expect('translation' in none.captions).toBe(false);
    expect(planDiff(fewer, none)).toEqual(['captions: translation removed']);
  });

  it('starts a translation from one segment with its lang', () => {
    const plan = examplePlan();
    const one = { op: 'set_caption_translation', startWord: 0, endWord: 3, text: 'Hola' };
    const next = run([{ ...one, lang: 'es' }], plan);
    expect(next.captions.translation).toEqual({
      lang: 'es',
      segments: [{ startWord: 0, endWord: 3, text: 'Hola' }],
    });
  });

  it('rejects ops without their fields', () => {
    const bad = parseRevisionCommands([
      { op: 'set_caption_translations', lang: 'es' },
      { op: 'set_caption_translation', startWord: 0, text: 'x' },
      { op: 'clear_caption_translation' },
      { op: 'set_caption_translation_show' },
    ]);
    const paths = bad.ok ? [] : bad.error.map((issue) => issue.path);
    expect(paths).toEqual([
      'commands[0].segments',
      'commands[1].endWord',
      'commands[2].startWord',
      'commands[3].show',
    ]);
  });
});

describe('planDiff', () => {
  it('says "no change" for the same plan, and names slots and profiles', () => {
    const plan = examplePlan();
    expect(planDiff(plan, plan)).toEqual(['no change']);
    const restyled = { ...plan, style: { ...plan.style, slots: {}, profileId: 'ali' } };
    expect(planDiff(plan, restyled)).toEqual([
      'style slots changed: featured',
      'style profile: none → ali',
    ]);
  });

  it('names reframe changes, reading an absent reframe as the face default', () => {
    const plan = examplePlan();
    const center = { ...plan, reframe: 'center' as const };
    const face = { ...plan, reframe: 'face' as const };
    expect(planDiff(plan, center)).toEqual(['reframe: face (default) → center']);
    expect(planDiff(center, plan)).toEqual(['reframe: center → face (default)']);
    expect(planDiff(center, face)).toEqual(['reframe: center → face']);
    expect(planDiff(plan, face)).toEqual(['reframe: face (default) → face']);
  });
});

describe('visual checks', () => {
  const visual: Visual = {
    id: 'v1',
    template: 'stat-counter',
    anchor: { startWord: 1, endWord: 2 },
    layout: 'lower-plate',
    data: { value: 1, label: 'x' },
    theme: 'style-default',
  };
  const tooLong: PlanIssue = {
    severity: 'error',
    code: 'TEXT_TOO_LONG',
    path: 'data.label',
    message: 'Too long',
  };

  it('moves issues under visuals[i] and names the canvases a problem is limited to', () => {
    const plan = examplePlan({ canvases: ['9:16', '16:9'], visuals: [visual] });
    const validate = (_: Visual, canvas: Canvas) => (canvas === '9:16' ? [tooLong] : []);
    expect(visualIssues(plan, validate)).toEqual([
      { ...tooLong, path: 'visuals[0].data.label', message: 'Too long (on 9:16)' },
    ]);
    const both = visualIssues(plan, () => [tooLong]);
    expect(both).toEqual([{ ...tooLong, path: 'visuals[0].data.label' }]);
  });

  it('finds image references inside visual data', () => {
    const data = { before: { image: '/x.png' }, after: { value: 2 } };
    const plan = examplePlan({ visuals: [{ ...visual, template: 'before-after', data }] });
    expect(visualImageIssues(plan).map((issue) => issue.path)).toEqual([
      'visuals[0].data.before.image',
    ]);
  });
});

describe('profileIdFromName', () => {
  it('makes a schema-safe id', () => {
    expect(profileIdFromName("Ali Abdaal's Reels!")).toBe('ali-abdaal-s-reels');
    expect(profileIdFromName('   ')).toBe('style');
    expect(profileIdFromName('x'.repeat(60))).toHaveLength(40);
    expect(profileIdFromName('Café')).toBe('cafe');
  });
});

describe('hook card after swap_style (HOOK_PRESET_FALLBACK)', () => {
  const box = {
    ...FAKE_HOOK_PRESET,
    id: 'box',
    palettes: ['dark', 'lime'],
    positions: ['middle'],
  };
  const mural = { id: 'mural', hookPresets: [box] };
  const hook = { text: '3 mistakes', preset: 'pills', palette: 'lime', position: 'upper' };

  it('drops the preset and position the new style lacks, keeps a palette it has', () => {
    const fitted = fitHookToStyle({ featured: [], hook }, mural);
    expect(fitted.slots).toEqual({ featured: [], hook: { text: '3 mistakes', palette: 'lime' } });
    expect(fitted.warnings).toHaveLength(1);
    expect(fitted.warnings[0]).toMatchObject({
      severity: 'warning',
      code: 'HOOK_PRESET_FALLBACK',
      path: 'style.slots.hook',
    });
    expect(fitted.warnings[0]?.message).toContain('preset "pills" → "box"');
    expect(fitted.warnings[0]?.message).toContain('position "upper" → "auto"');
  });

  it("checks the palette against the hook's own preset, and keeps auto and captions", () => {
    const own = fitHookToStyle({ hook: { text: 'x', preset: 'box', palette: 'white' } }, mural);
    expect(own.slots).toEqual({ hook: { text: 'x', preset: 'box' } });
    expect(own.warnings[0]?.message).toContain('palette "white" → "dark"');
    const kept = { text: 'x', palette: 'captions', position: 'auto' };
    expect(fitHookToStyle({ hook: kept }, mural)).toEqual({ slots: { hook: kept }, warnings: [] });
  });

  it('leaves the slots alone without a hook, or when the new style has no hook presets', () => {
    const slots = { hook };
    expect(fitHookToStyle({ featured: [] }, mural).warnings).toEqual([]);
    expect(fitHookToStyle(slots, { id: 'plain', hookPresets: [] }).slots).toBe(slots);
  });

  it('fits only kept slots: slots the agent passes to swap_style are used as given', () => {
    const plan = { ...examplePlan(), style: { id: 'billboard', slots: { hook } } };
    const warnings: PlanIssue[] = [];
    const given = swapStyleStep({ id: 'mural', slots: { hook } }, [box], warnings)(plan);
    const applied = given.ok ? given.value.apply(plan) : given;
    expect(applied.ok && applied.value.style.slots).toEqual({ hook });
    expect(warnings).toEqual([]);
    const kept = swapStyleStep({ id: 'mural' }, [box], warnings)(plan);
    const next = kept.ok ? kept.value.apply(plan) : kept;
    expect(next.ok && next.value.style.slots['hook']).toEqual({
      text: '3 mistakes',
      palette: 'lime',
    });
    expect(warnings.map((w) => w.code)).toEqual(['HOOK_PRESET_FALLBACK']);
  });
});
