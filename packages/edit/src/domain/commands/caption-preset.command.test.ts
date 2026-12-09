import { parseEditPlan, type EditPlan, type PlanIssue, type Result } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { barePlan } from '../../../test/fixtures/plans.js';
import type { EditCommand } from '../edit-command.js';
import {
  clearCaptionTweaks,
  setCaptionPreset,
  setCaptionTweaks,
} from './caption-preset.command.js';

function applied(plan: EditPlan, prepared: Result<EditCommand, PlanIssue[]>): EditPlan {
  if (!prepared.ok) throw new Error(JSON.stringify(prepared.error));
  const result = prepared.value.apply(plan);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

function undone(plan: EditPlan, prepared: Result<EditCommand, PlanIssue[]>): EditPlan {
  if (!prepared.ok) throw new Error(JSON.stringify(prepared.error));
  const result = prepared.value.undo(plan);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

describe('caption preset commands', () => {
  it('sets the preset, changing only captions, and describes it', () => {
    const plan = barePlan();
    const command = setCaptionPreset(plan, { preset: 'one-line' });
    expect(command.ok && command.value.description).toBe('Caption preset → one-line');
    const next = applied(plan, command);
    expect(next.captions.preset).toBe('one-line');
    expect({ ...next, captions: plan.captions }).toEqual(plan);
  });

  it('undo restores the previous preset', () => {
    const first = applied(barePlan(), setCaptionPreset(barePlan(), { preset: 'one-line' }));
    const command = setCaptionPreset(first, { preset: 'big-pop' });
    const second = applied(first, command);
    expect(second.captions.preset).toBe('big-pop');
    expect(undone(second, command).captions.preset).toBe('one-line');
  });

  it('refuses the preset already chosen (NO_CHANGE) and a bad id', () => {
    const first = applied(barePlan(), setCaptionPreset(barePlan(), { preset: 'one-line' }));
    const same = setCaptionPreset(first, { preset: 'one-line' });
    expect(!same.ok && same.error[0]?.code).toBe('NO_CHANGE');
    expect(setCaptionPreset(barePlan(), { preset: 'Big Pop' }).ok).toBe(false);
  });

  it('merges tweaks over the existing ones', () => {
    const one = applied(barePlan(), setCaptionTweaks(barePlan(), { tweaks: { sizePx: 80 } }));
    const two = applied(one, setCaptionTweaks(one, { tweaks: { uppercase: true } }));
    expect(two.captions.tweaks).toEqual({ sizePx: 80, uppercase: true });
    const over = applied(two, setCaptionTweaks(two, { tweaks: { sizePx: 90 } }));
    expect(over.captions.tweaks).toEqual({ sizePx: 90, uppercase: true });
  });

  it('rejects out-of-range tweaks as issues', () => {
    expect(setCaptionTweaks(barePlan(), { tweaks: { sizePx: 500 } }).ok).toBe(false);
  });

  it('clearing removes the tweaks key, so the plan is the untweaked one again', () => {
    const plan = barePlan();
    const tweaked = applied(plan, setCaptionTweaks(plan, { tweaks: { sizePx: 80 } }));
    const cleared = applied(tweaked, clearCaptionTweaks(tweaked));
    expect('tweaks' in cleared.captions).toBe(false);
    expect(cleared).toEqual(plan);
    expect(parseEditPlan(cleared).ok).toBe(true);
    const nothing = clearCaptionTweaks(plan);
    expect(!nothing.ok && nothing.error[0]?.code).toBe('NO_CHANGE');
  });
});
