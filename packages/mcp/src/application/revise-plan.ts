import { buildComposite, EditHistory, type EditStep } from '@reelsmith/edit';
import {
  err,
  ok,
  type Analysis,
  type EditPlan,
  type EngineError,
  type PlanIssue,
  type Result,
} from '@reelsmith/schema';
import { fitAutoMovesToVisuals } from '../domain/auto-motion-fit.js';
import { autoMotionStep } from '../domain/auto-motion-step.js';
import { sortIssues } from '../domain/format-issues.js';
import { swapStyleStep } from '../domain/hook-fallback.js';
import { expandRevisionPaths } from '../domain/revise-paths.js';
import { planDiff } from '../domain/plan-diff.js';
import {
  parseRevisionCommands,
  revisionStep,
  type RevisionCommand,
} from '../domain/revise-commands.js';
import {
  currentPlanId,
  historyLines,
  recordRevision,
  stepBack,
  stepForward,
  type RevisionLog,
} from '../domain/revision-log.js';
import { planEdit, savedPlanIssues, type PlanEditDeps } from './plan-edit.js';

/** A new current plan for a clip, after revise, undo or redo. */
interface RevisionOutcome {
  readonly planId: string;
  readonly previousPlanId: string;
  readonly description: string;
  /** One line per changed part of the plan. */
  readonly changes: readonly string[];
  readonly warnings: readonly PlanIssue[];
  /** The clip's history, oldest first, the current plan marked. */
  readonly history: readonly string[];
}

export type RevisionResult = Result<RevisionOutcome, readonly PlanIssue[]>;

export interface ReviseRequest {
  readonly planId: string;
  readonly commands: readonly unknown[];
  /** How the history should name this edit; defaults to the commands' own descriptions. */
  readonly description?: string | undefined;
}

/**
 * Applies the agent's edit commands to a saved plan as one undoable step (an @reelsmith/edit
 * composite run through an EditHistory, which also checks the result against the analysis),
 * then runs every plan_edit check on the result and saves it. The clip's history moves on.
 */
export async function revisePlan(deps: PlanEditDeps, req: ReviseRequest): Promise<RevisionResult> {
  const commands = parseRevisionCommands(req.commands);
  if (!commands.ok) return commands;
  const expanded = expandRevisionPaths(commands.value, deps.homeDir);
  if (!expanded.ok) return expanded;
  const loaded = await loadWithAnalysis(deps, req.planId);
  if (!loaded.ok) return loaded;
  const { plan, analysis } = loaded.value;
  const { steps, warnings } = await revisionSteps(deps, { commands: expanded.value, analysis });
  const edit = req.description === undefined ? { steps } : { steps, description: req.description };
  const command = buildComposite(plan, edit);
  if (!command.ok) return command;
  const applied = new EditHistory(plan, { analysis }).apply(command.value);
  if (!applied.ok) return applied;
  const revised = withAutoMovesFitted(plan, applied.value.plan, analysis);
  const saved = await planEdit(deps, revised);
  if (!saved.ok) return err(saved.issues);
  const analysisId = plan.source.analysisId;
  const log = recordRevision(await deps.work.loadRevisions(analysisId), {
    fromPlanId: req.planId,
    toPlanId: saved.planId,
    description: applied.value.description,
  });
  await deps.work.saveRevisions(analysisId, log);
  return ok({
    planId: saved.planId,
    previousPlanId: req.planId,
    description: applied.value.description,
    changes: planDiff(plan, revised),
    warnings: sortIssues([...warnings, ...saved.warnings]),
    history: historyLines(log),
  });
}

/** A revise that changes the visuals also moves auto_motion's camera moves out of them. */
function withAutoMovesFitted(before: EditPlan, after: EditPlan, analysis: Analysis): EditPlan {
  const same = JSON.stringify(before.visuals ?? []) === JSON.stringify(after.visuals ?? []);
  return same ? after : fitAutoMovesToVisuals(after, analysis);
}

/**
 * One edit step per command. swap_style also fits the plan's hook card to the new style's hook
 * presets (HOOK_PRESET_FALLBACK warnings, collected while the steps run).
 */
async function revisionSteps(
  deps: PlanEditDeps,
  req: { readonly commands: readonly RevisionCommand[]; readonly analysis: Analysis },
): Promise<{ steps: EditStep[]; warnings: PlanIssue[] }> {
  const { commands, analysis } = req;
  const warnings: PlanIssue[] = [];
  const uses = (op: RevisionCommand['op']) => commands.some((command) => command.op === op);
  const styles = uses('swap_style') ? await deps.styles.listStyles() : [];
  const motion = uses('auto_motion');
  const [sounds, tracks] = motion
    ? await Promise.all([deps.assets.listSounds(), deps.music.listTracks()])
    : [[], []];
  const steps = commands.map((command) => {
    if (command.op === 'auto_motion') {
      return autoMotionStep(command.intensity, { analysis, sounds, tracks });
    }
    if (command.op !== 'swap_style') return revisionStep(command);
    const presets = styles.find((style) => style.id === command.id)?.hookPresets ?? [];
    return swapStyleStep(command, presets, warnings);
  });
  return { steps, warnings };
}

/**
 * Undo or redo the last revise of the clip whose current plan is `planId`. The answer carries
 * the problems plan_edit gives the plan it moved to, so the agent and Studio keep seeing them.
 */
export async function stepRevision(
  deps: PlanEditDeps,
  req: { readonly planId: string; readonly direction: 'undo' | 'redo' },
): Promise<RevisionResult> {
  const from = await deps.work.loadPlan(req.planId);
  if (!from.ok) return err([asIssue(from.error, 'planId')]);
  const analysisId = from.value.source.analysisId;
  const log = await deps.work.loadRevisions(analysisId);
  const notCurrent = currentCheck(log, req.planId);
  if (notCurrent !== undefined) return err([notCurrent]);
  const step = req.direction === 'undo' ? stepBack(log) : stepForward(log);
  if (!step.ok) return err([step.error]);
  const to = await deps.work.loadPlan(step.value.to.planId);
  if (!to.ok) return err([asIssue(to.error, 'planId')]);
  await deps.work.saveRevisions(analysisId, step.value.log);
  const verb = req.direction === 'undo' ? 'Undid' : 'Redid';
  return ok({
    planId: step.value.to.planId,
    previousPlanId: req.planId,
    description: `${verb}: ${step.value.description}`,
    changes: planDiff(from.value, to.value),
    warnings: await savedPlanIssues(deps, to.value),
    history: historyLines(step.value.log),
  });
}

/** Undo and redo act on the clip's current plan; an older planId would be confusing. */
function currentCheck(log: RevisionLog | undefined, planId: string): PlanIssue | undefined {
  const current = log === undefined ? undefined : currentPlanId(log);
  if (current === undefined || current === planId) {
    return undefined;
  }
  return {
    severity: 'error',
    code: 'PLAN_NOT_CURRENT',
    path: 'planId',
    message: `"${planId}" is not this clip's current plan, so there is nothing to undo or redo from it.`,
    hint: `The current plan is "${current}"; pass that planId.`,
  };
}

async function loadWithAnalysis(
  deps: PlanEditDeps,
  planId: string,
): Promise<Result<{ plan: EditPlan; analysis: Analysis }, PlanIssue[]>> {
  const plan = await deps.work.loadPlan(planId);
  if (!plan.ok) return err([asIssue(plan.error, 'planId')]);
  const stored = await deps.work.loadAnalysis(plan.value.source.analysisId);
  if (!stored.ok) return err([asIssue(stored.error, 'source.analysisId')]);
  return ok({ plan: plan.value, analysis: stored.value.analysis });
}

function asIssue(error: EngineError, path: string): PlanIssue {
  const issue: PlanIssue = { severity: 'error', code: error.code, path, message: error.message };
  return error.hint === undefined ? issue : { ...issue, hint: error.hint };
}
