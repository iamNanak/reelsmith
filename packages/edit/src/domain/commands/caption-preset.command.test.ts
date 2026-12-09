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

  it('merges pop field by field, both ways (scale then ms, ms then scale)', () => {
    const plan = barePlan();
    const scale = applied(plan, setCaptionTweaks(plan, { tweaks: { pop: { scale: 1.2 } } }));
    const both = applied(scale, setCaptionTweaks(scale, { tweaks: { pop: { ms: 150 } } }));
    expect(both.captions.tweaks).toEqual({ pop: { scale: 1.2, ms: 150 } });
    const ms = applied(plan, setCaptionTweaks(plan, { tweaks: { pop: { ms: 150 } } }));
    const back = applied(ms, setCaptionTweaks(ms, { tweaks: { pop: { scale: 1.1 } } }));
    expect(back.captions.tweaks).toEqual({ pop: { ms: 150, scale: 1.1 } });
  });

  it('sets pop spacing without dropping scale or ms, and undo restores them', () => {
    const plan = barePlan();
    const pop = { scale: 1.2, ms: 150 };
    const first = applied(plan, setCaptionTweaks(plan, { tweaks: { sizePx: 90, pop } }));
    const command = setCaptionTweaks(first, { tweaks: { pop: { spacing: 'full' } } });
    const spaced = applied(first, command);
    expect(spaced.captions.tweaks).toEqual({ sizePx: 90, pop: { ...pop, spacing: 'full' } });
    expect(undone(spaced, command)).toEqual(first);
  });

  it('reports empty tweaks as NO_CHANGE instead of writing an empty object', () => {
    const plan = barePlan();
    const code = (tweaks: object): string | false => {
      const result = setCaptionTweaks(plan, { tweaks });
      return !result.ok && (result.error[0]?.code ?? false);
    };
    expect(code({})).toBe('NO_CHANGE');
    expect(code({ pop: {} })).toBe('NO_CHANGE');
    const sized = applied(plan, setCaptionTweaks(plan, { tweaks: { sizePx: 80, pop: {} } }));
    expect(sized.captions.tweaks).toEqual({ sizePx: 80 });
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
