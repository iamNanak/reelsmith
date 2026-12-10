import { replaceRuleKey } from './caption-replace.js';
import type { EditPlan } from './edit-plan.js';
import type { PlanIssue } from './issues.js';
import { idOwners } from './plan-id-owners.js';
import { checkGradeRanges } from './plan-shape-grade.js';
import { checkCameraAccents, checkCameraOrder } from './plan-shape-camera.js';

function error(code: string, path: string, text: { message: string; hint: string }): PlanIssue {
  return { severity: 'error', code, path, ...text };
}

function checkCutOrder(cuts: EditPlan['cuts']): PlanIssue[] {
  const issues: PlanIssue[] = [];
  cuts.forEach((cut, i) => {
    const previous = cuts[i - 1];
    if (previous === undefined) {
      return;
    }
    const path = `cuts[${String(i)}].range.startMs`;
    if (cut.range.startMs < previous.range.startMs) {
      issues.push(
        error('CUTS_NOT_SORTED', path, {
          message: `Cut "${cut.id}" starts before the cut listed above it`,
          hint: 'List cuts in order of range.startMs, earliest first.',
        }),
      );
    } else if (cut.range.startMs < previous.range.endMs) {
      issues.push(
        error('CUTS_OVERLAP', path, {
          message: `Cut "${cut.id}" overlaps cut "${previous.id}"`,
          hint: `Start it at or after ${String(previous.range.endMs)} ms, or merge the two cuts into one.`,
        }),
      );
    }
  });
  return issues;
}

/** Reports every entry whose key was already used by an earlier entry. */
function findRepeats<T>(entries: readonly T[], keyOf: (entry: T) => string): number[] {
  const seen = new Set<string>();
  const repeats: number[] = [];
  entries.forEach((entry, i) => {
    const key = keyOf(entry);
    if (seen.has(key)) {
      repeats.push(i);
    }
    seen.add(key);
  });
  return repeats;
}

function checkCanvases(canvases: EditPlan['canvases']): PlanIssue[] {
  return findRepeats(canvases, (canvas) => canvas).map((i) =>
    error('DUPLICATE_CANVAS', `canvases[${String(i)}]`, {
      message: `Canvas "${canvases[i] ?? ''}" is listed more than once`,
      hint: 'List each canvas once.',
    }),
  );
}

function checkIds(plan: EditPlan): PlanIssue[] {
  const owners = idOwners(plan);
  return findRepeats(owners, (owner) => owner.id).map((i) => {
    const owner = owners[i] ?? { id: '', path: '' };
    return error('DUPLICATE_ID', owner.path, {
      message: `Id "${owner.id}" is already used elsewhere in the plan`,
      hint: 'Give every cut, sound, visual, B-roll and camera move a unique id, for example "cut-3".',
    });
  });
}

function checkOverrides(overrides: EditPlan['captions']['overrides']): PlanIssue[] {
  return findRepeats(overrides, (override) => String(override.word)).map((i) =>
    error('DUPLICATE_OVERRIDE', `captions.overrides[${String(i)}].word`, {
      message: `Word ${String(overrides[i]?.word)} already has a caption override`,
      hint: 'Keep one override per word; remove or merge the duplicate.',
    }),
  );
}

function checkReplace(replace: EditPlan['captions']['replace']): PlanIssue[] {
  return findRepeats(replace, (rule) => replaceRuleKey(rule.from)).map((i) =>
    error('DUPLICATE_REPLACE', `captions.replace[${String(i)}].from`, {
      message: `"${replace[i]?.from ?? ''}" already has a caption dictionary rule (case and punctuation are ignored)`,
      hint: 'Keep one rule per phrase; remove the duplicate or change its `to`.',
    }),
  );
}

/** Rules about the plan's own shape that zod cannot express per field. All are errors. */
export function checkPlanShape(plan: EditPlan): PlanIssue[] {
  return [
    ...checkCanvases(plan.canvases),
    ...checkCutOrder(plan.cuts),
    ...checkIds(plan),
    ...checkOverrides(plan.captions.overrides),
    ...checkReplace(plan.captions.replace),
    ...checkCameraOrder(plan.camera),
    ...checkCameraAccents(plan.camera),
    ...checkGradeRanges(plan.grade),
  ];
}
