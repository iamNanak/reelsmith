import { parseEditPlan, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { examplePlanJson } from '../../test/fixtures.js';
import type { HookPresetInfo } from '../ports/catalog.port.js';
import { coverIssues } from './cover-issues.js';

const PRESET: HookPresetInfo = {
  id: 'pills',
  label: 'Pills',
  palettes: ['white'],
  positions: ['upper', 'middle', 'top'],
  positionY: { upper: 520, middle: 860, top: 330 },
  lineStepPx: 132,
  maxChars: 60,
  maxLines: 3,
  defaultMs: 3000,
  isDefault: true,
};

function planWith(hook: Record<string, unknown> | undefined, canvases = ['9:16']): EditPlan {
  const json = examplePlanJson();
  const slots = hook === undefined ? {} : { hook };
  const style = { ...(json['style'] as Record<string, unknown>), slots };
  const parsed = parseEditPlan({ ...json, canvases, style });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
}

function run(hook: Record<string, unknown> | undefined, canvases?: string[]) {
  return coverIssues({ plan: planWith(hook, canvases), hookPresets: [PRESET] });
}

describe('coverIssues', () => {
  it('COVER_TEXT_WORDS for 7 words', () => {
    const issues = run({ text: 'one two three four\nfive six seven' });
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'COVER_TEXT_WORDS',
        path: 'style.slots.hook.text',
      }),
    ]);
  });

  it('silent for 4 words', () => {
    expect(run({ text: 'one two three four' })).toEqual([]);
  });

  it('silent for 2 words', () => {
    expect(run({ text: 'one two' })).toEqual([]);
  });

  it('COVER_OUTSIDE_CROP for position top on 9:16', () => {
    const issues = run({ text: 'one two', position: 'top' });
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'COVER_OUTSIDE_CROP',
        path: 'style.slots.hook.position',
        hint: expect.stringContaining('upper') as string,
      }),
    ]);
  });

  it('silent for position upper (454–586)', () => {
    expect(run({ text: 'one two', position: 'upper' })).toEqual([]);
  });

  it('warns for upper with 2 lines (388–652) and names in-crop positions for 2 lines', () => {
    const issues = run({ text: 'one\ntwo', position: 'upper' });
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'COVER_OUTSIDE_CROP',
        message: expect.stringContaining('388–652') as string,
        hint: expect.stringContaining('middle') as string,
      }),
    ]);
  });

  it('hint suggests auto first', () => {
    const [issue] = run({ text: 'one\ntwo', position: 'upper' });
    expect(issue?.hint).toBe(
      'Use position "auto" (it keeps the card inside the crop and off the face), or one of: middle.',
    );
  });

  it('the hint names in-crop positions after auto and never suggests leaving position out', () => {
    const [issue] = run({ text: 'one two', position: 'top' });
    expect(issue?.hint).toMatch(/^Use position "auto"/);
    expect(issue?.hint).toContain('middle');
    expect(issue?.hint).not.toMatch(/leave/i);
  });

  it('suggests auto alone when no named position fits the crop', () => {
    const plan = planWith({ text: 'a\nb', position: 'low' });
    const low = { ...PRESET, positionY: { low: 1400 } };
    const [issue] = coverIssues({ plan, hookPresets: [low] });
    expect(issue?.hint).toBe(
      'Use position "auto" (it keeps the card inside the crop and off the face).',
    );
  });

  it('top with 1 line spans 264–396 and the hint omits top', () => {
    const [issue] = run({ text: 'one two', position: 'top' });
    expect(issue?.message).toContain('264–396');
    expect(issue?.hint).not.toContain('top');
  });

  it('no in-crop names when lineStepPx is missing', () => {
    const noStep: HookPresetInfo = { ...PRESET };
    delete (noStep as { lineStepPx?: number }).lineStepPx;
    const plan = planWith({ text: 'one two', position: 'top' });
    expect(coverIssues({ plan, hookPresets: [noStep] })).toEqual([]);
  });

  it('silent for auto or no position', () => {
    expect(run({ text: 'one two', position: 'auto' })).toEqual([]);
    expect(run({ text: 'one two' })).toEqual([]);
  });

  it('silent when the plan has no 9:16 canvas', () => {
    expect(run({ text: 'one two', position: 'top' }, ['16:9'])).toEqual([]);
  });

  it('silent with no hook card', () => {
    expect(run(undefined)).toEqual([]);
  });

  it('3 forced lines at middle', () => {
    expect(run({ text: 'a\nb\nc', position: 'middle' })).toEqual([]);
  });

  it('warns when the block runs past the crop bottom', () => {
    const tall = { ...PRESET, positionY: { ...PRESET.positionY, low: 1400 } }; // 1334–1466 ok, 2 lines 1268–1532 not
    const plan = planWith({ text: 'a\nb', position: 'low' });
    expect(coverIssues({ plan, hookPresets: [tall] })).toEqual([
      expect.objectContaining({ code: 'COVER_OUTSIDE_CROP' }),
    ]);
  });
});
