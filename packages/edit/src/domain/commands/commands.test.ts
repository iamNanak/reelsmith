import type { EditPlan, PlanIssue, Result } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { barePlan, richPlan } from '../../../test/fixtures/plans.js';
import type { EditCommand } from '../edit-command.js';
import { addSfx, clearMusic, setMusic } from './audio.command.js';
import { addCameraMove, removeCameraMove } from './camera.command.js';
import { clearCaptionOverride, setCaptionEmphasis, setCaptionOverride } from './caption.command.js';
import { addCut, removeCut, retimeCut } from './cut.command.js';
import { setGrade, setReframe } from './look.command.js';
import { clearStyleSlot, setStyleSlot, swapStyle } from './style.command.js';
import { removeVisual, updateVisual } from './visual.command.js';

function applied(plan: EditPlan, prepared: Result<EditCommand, PlanIssue[]>): EditPlan {
  if (!prepared.ok) {
    throw new Error(JSON.stringify(prepared.error));
  }
  const result = prepared.value.apply(plan);
  if (!result.ok) {
    throw new Error(JSON.stringify(result.error));
  }
  return result.value;
}

function codes(result: Result<unknown, PlanIssue[]>): string[] {
  return result.ok ? [] : result.error.map((issue) => issue.code);
}

describe('cut commands', () => {
  it('describes the edit in plain words', () => {
    const command = removeCut(richPlan(), { id: 'cut-um' });
    expect(command.ok && command.value.description).toBe('Removed cut cut-um');
  });

  it('places an added cut in time order', () => {
    const plan = richPlan();
    const cut = { id: 'cut-early', range: { startMs: 100, endMs: 400 }, reason: 'manual' as const };
    expect(applied(plan, addCut(plan, { cut })).cuts.map((c) => c.id)).toEqual([
      'cut-early',
      'cut-um',
      'cut-pause',
    ]);
  });

  it('re-sorts cuts after a retime', () => {
    const plan = richPlan();
    const range = { startMs: 100, endMs: 400 };
    const next = applied(plan, retimeCut(plan, { id: 'cut-pause', range }));
    expect(next.cuts.map((c) => c.id)).toEqual(['cut-pause', 'cut-um']);
  });

  it('reports an unknown id with the ids that exist', () => {
    const result = removeCut(richPlan(), { id: 'cut-9' });
    expect(result.ok).toBe(false);
    expect(result.ok ? undefined : result.error[0]).toMatchObject({
      code: 'ITEM_NOT_FOUND',
      path: 'cuts',
      hint: 'Use one of: cut-um, cut-pause.',
    });
  });

  it('refuses a cut that overlaps another, with the schema issue', () => {
    const cut = { id: 'cut-x', range: { startMs: 3000, endMs: 4000 }, reason: 'manual' as const };
    expect(codes(addCut(richPlan(), { cut }))).toContain('CUTS_OVERLAP');
  });

  it('refuses an id already used anywhere in the plan', () => {
    const cut = { id: 'music-1', range: { startMs: 8000, endMs: 8500 }, reason: 'manual' as const };
    expect(codes(addCut(richPlan(), { cut }))).toContain('DUPLICATE_ID');
  });
});

describe('caption commands', () => {
  it('refuses an edit that changes nothing', () => {
    expect(codes(setCaptionEmphasis(richPlan(), { word: 10, emphasized: true }))).toEqual([
      'NO_CHANGE',
    ]);
    expect(codes(clearCaptionOverride(richPlan(), { word: 3 }))).toEqual(['NO_CHANGE']);
  });

  it('removes emphasis and replaces an existing override in place', () => {
    const plan = richPlan();
    expect(
      applied(plan, setCaptionEmphasis(plan, { word: 10, emphasized: false })).captions.emphasis,
    ).toEqual([18]);
    const next = applied(plan, setCaptionOverride(plan, { word: 11, text: 'hundred' }));
    expect(next.captions.overrides).toEqual([{ word: 11, text: 'hundred' }]);
  });

  it('refuses blank caption text with the schema issue path', () => {
    const result = setCaptionOverride(richPlan(), { word: 2, text: '   ' });
    expect(result.ok ? [] : result.error.map((issue) => issue.path)).toContain(
      'captions.overrides[1].text',
    );
  });
});

describe('style commands', () => {
  it('keeps the slots when swapping style unless new ones are given', () => {
    const plan = richPlan();
    const next = applied(plan, swapStyle(plan, { id: 'layercut' }));
    expect(next.style).toEqual({ ...plan.style, id: 'layercut' });
  });

  it('sets and clears the hook card slot, and each undoes and redoes exactly', () => {
    const plan = richPlan();
    const hook = { text: '3 mistakes I made', preset: 'pills', palette: 'lime' };
    const set = setStyleSlot(plan, { slot: 'hook', value: hook });
    const withHook = applied(plan, set);
    expect(withHook.style.slots).toEqual({ ...plan.style.slots, hook });
    const undoneSet = set.ok ? set.value.undo(withHook) : undefined;
    expect(undoneSet?.ok && undoneSet.value).toEqual(plan);
    expect(applied(plan, set)).toEqual(withHook);
    const clear = clearStyleSlot(withHook, { slot: 'hook' });
    const cleared = applied(withHook, clear);
    expect(cleared.style.slots).toEqual(plan.style.slots);
    const undoneClear = clear.ok ? clear.value.undo(cleared) : undefined;
    expect(undoneClear?.ok && undoneClear.value).toEqual(withHook);
    expect(applied(withHook, clear)).toEqual(cleared);
  });

  it('reports a missing slot with the slots that exist', () => {
    const result = clearStyleSlot(richPlan(), { slot: 'cards' });
    expect(result.ok ? undefined : result.error[0]).toMatchObject({
      code: 'ITEM_NOT_FOUND',
      hint: 'Use one of: featured.',
    });
  });
});

describe('optional sections', () => {
  it('drops visuals, camera and music when their last item goes', () => {
    let plan = richPlan();
    plan = applied(plan, removeVisual(plan, { id: 'viz-orders' }));
    plan = applied(plan, removeCameraMove(plan, { id: 'cam-hook' }));
    plan = applied(plan, clearMusic(plan));
    expect('visuals' in plan || 'camera' in plan || 'music' in plan.audio).toBe(false);
  });

  it('adds a camera accent inside a punch-in, in start order, with its own default scale', () => {
    const plan = richPlan();
    const hook = plan.camera?.moves[0];
    if (hook === undefined) throw new Error('fixture needs a camera move');
    const at = hook.range.startMs + 100;
    const move = { id: 'acc-1', kind: 'punch' as const, range: { startMs: at, endMs: at + 400 } };
    const next = applied(plan, addCameraMove(plan, { move }));
    expect(next.camera?.moves.map((m) => m.id)).toEqual([hook.id, 'acc-1']);
    expect(next.camera?.moves[1]).toMatchObject({ kind: 'punch', scale: 1.04, target: 'face' });
  });

  it('refuses an accent that is too strong', () => {
    const plan = barePlan();
    const move = {
      id: 'acc-1',
      kind: 'hit' as const,
      range: { startMs: 0, endMs: 400 },
      scale: 1.3,
    };
    const prepared = addCameraMove(plan, { move });
    expect(prepared.ok).toBe(false);
    expect(prepared.ok ? [] : prepared.error.map((issue) => issue.code)).toContain(
      'CAMERA_SCALE_RANGE',
    );
  });

  it('fills schema defaults on added items', () => {
    const plan = barePlan();
    const sfx = { id: 'sfx-1', trackId: 'pop', atMs: 10 };
    expect(applied(plan, addSfx(plan, { sfx })).audio.sfx).toEqual([{ ...sfx, gainDb: -6 }]);
    expect(
      applied(plan, setMusic(plan, { music: { id: 'm', trackId: 't' } })).audio.music,
    ).toMatchObject({ duckDb: 12, fit: 'loop' });
  });

  it('names the changed fields of a visual and the grade strength', () => {
    const update = updateVisual(richPlan(), {
      id: 'viz-orders',
      changes: { layout: 'full-screen' },
    });
    expect(update.ok && update.value.description).toBe('Updated visual viz-orders (layout)');
    const grade = setGrade(barePlan(), { grade: { lutId: 'warm', strength: 0.5 } });
    expect(grade.ok && grade.value.description).toBe('Set grade to warm at 50%');
  });

  it('keeps grade ranges on a new base look unless ranges are given, and undoes', () => {
    const range = { anchor: { startWord: 1, endWord: 2 }, lutId: 'warm', strength: 1 };
    const plan = applied(
      barePlan(),
      setGrade(barePlan(), { grade: { lutId: 'neutral', strength: 0, ranges: [range] } }),
    );
    const command = setGrade(plan, { grade: { lutId: 'warm', strength: 0.4 } });
    expect(command.ok && command.value.description).toBe('Set grade to warm at 40% with 1 range');
    const kept = applied(plan, command);
    expect(kept.grade).toEqual({ lutId: 'warm', strength: 0.4, ranges: [range] });
    const undone = command.ok ? command.value.undo(kept) : undefined;
    expect(undone?.ok && undone.value.grade).toEqual(plan.grade);
    const cleared = applied(plan, setGrade(plan, { grade: { lutId: 'warm', ranges: [] } }));
    expect(cleared.grade?.ranges).toEqual([]);
  });

  it('sets reframe, undoes back to no field, and refuses the same mode twice', () => {
    const plan = barePlan();
    const command = setReframe(plan, { reframe: 'center' });
    if (!command.ok) throw new Error('setReframe failed');
    expect(command.value.description).toBe('Set reframe to center');
    const centred = applied(plan, command);
    expect(centred.reframe).toBe('center');
    const undone = command.value.undo(centred);
    expect(undone.ok && Object.keys(undone.value)).not.toContain('reframe');
    expect(codes(setReframe(centred, { reframe: 'center' }))).toEqual(['NO_CHANGE']);
    expect(applied(centred, setReframe(centred, { reframe: 'face' })).reframe).toBe('face');
  });

  it('rejects an unknown reframe mode with a schema issue', () => {
    const bad = setReframe(barePlan(), { reframe: 'left' as 'face' });
    expect(bad.ok).toBe(false);
    expect(!bad.ok && bad.error[0]?.path).toBe('reframe');
  });

  it('reports a clear on a plan without the field as NO_CHANGE', () => {
    expect(codes(clearMusic(barePlan()))).toEqual(['NO_CHANGE']);
  });
});
