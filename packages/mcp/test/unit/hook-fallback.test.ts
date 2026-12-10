import type { PlanIssue } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { FAKE_HOOK_PRESET } from '../../src/adapters/fakes/fake-engine.adapter.js';
import { fitHookToStyle, swapStyleStep } from '../../src/domain/hook-fallback.js';
import { examplePlan } from '../fixtures.js';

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
