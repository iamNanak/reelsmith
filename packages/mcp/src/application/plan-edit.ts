import {
  checkPlanAgainstAnalysis,
  hasErrors,
  parseEditPlan,
  type Canvas,
  type EditPlan,
  type EngineError,
  type PlanIssue,
} from '@reelsmith/schema';
import { capabilityIssues } from '../domain/capabilities.js';
import { craftIssues } from '../domain/craft-issues.js';
import { sortIssues } from '../domain/format-issues.js';
import { planIdFromHash } from '../domain/naming.js';
import { canonicalJson, normalizePlanInput } from '../domain/plan-input.js';
import { movableCaptionIssues, visualImageIssues, visualIssues } from '../domain/visual-issues.js';
import type {
  AssetCatalog,
  FrameBox,
  MusicLibrary,
  SlotValidator,
  StyleCatalog,
  StyleInfo,
  VisualCatalog,
  VisualFrameCheck,
} from '../ports/catalog.port.js';
import type { FileInspector, Hasher, StoredAnalysis, WorkStore } from '../ports/work-store.port.js';
import { checkClipFresh } from './clip-freshness.js';
import { captionBoxes, talkingHeadCheck } from './talking-head-check.js';

export interface PlanEditDeps {
  readonly work: WorkStore;
  readonly files: FileInspector;
  readonly hasher: Hasher;
  readonly validator: SlotValidator;
  readonly styles: StyleCatalog;
  readonly music: MusicLibrary;
  readonly assets: AssetCatalog;
  readonly visuals: VisualCatalog;
  readonly homeDir: string;
}

export type PlanEditOutcome =
  | { readonly ok: true; readonly planId: string; readonly warnings: readonly PlanIssue[] }
  | { readonly ok: false; readonly issues: readonly PlanIssue[] };

/**
 * Validates a plan in a fixed order and stores it under a content-hash id. Each step stops
 * on errors, because later checks would only produce noise from the same root cause:
 * JSON → schema → analysis exists → clip unchanged → plan vs analysis → capabilities and
 * style slots → save `.work/<analysisId>/plan-<hash>.json`.
 */
export async function planEdit(deps: PlanEditDeps, input: unknown): Promise<PlanEditOutcome> {
  const normalized = normalizePlanInput(input, deps.homeDir);
  if (!normalized.ok) {
    return failed(normalized.error);
  }
  const parsed = parseEditPlan(normalized.value);
  if (!parsed.ok) {
    return failed(parsed.error);
  }
  const plan = await withRealSourcePath(deps.files, parsed.value);
  const stored = await loadFreshAnalysis(deps, plan);
  if (!stored.ok) {
    return stored;
  }
  const matchIssues = checkPlanAgainstAnalysis(plan, stored.analysis.analysis);
  if (hasErrors(matchIssues)) {
    return failed(matchIssues);
  }
  const boxes = await captionBoxes(deps.visuals, { plan, canvases: bandCanvases(plan) });
  const engine = [
    ...matchIssues,
    ...(await engineIssues({ deps, plan, stored: stored.analysis, boxes })),
  ];
  if (hasErrors(engine)) {
    return failed(engine);
  }
  // Budgets only once the plan is valid, so they never bury an error.
  const analysis = stored.analysis.analysis;
  const issues = [...engine, ...(await talkingHeadCheck(deps.work, { plan, analysis, boxes }))];
  const planId = planIdFromHash(deps.hasher.sha256Hex(canonicalJson(plan)));
  await deps.work.savePlan({ analysisId: plan.source.analysisId, planId, plan });
  return { ok: true, planId, warnings: sortIssues(issues) };
}

function failed(issues: readonly PlanIssue[]): PlanEditOutcome {
  return { ok: false, issues: sortIssues(issues) };
}

/** Symlinks and aliases resolve to the same path analyze recorded. */
async function withRealSourcePath(files: FileInspector, plan: EditPlan): Promise<EditPlan> {
  const facts = await files.inspect(plan.source.path);
  if (!facts.ok || facts.value.realPath === plan.source.path) {
    return plan;
  }
  return { ...plan, source: { ...plan.source, path: facts.value.realPath } };
}

async function loadFreshAnalysis(
  deps: PlanEditDeps,
  plan: EditPlan,
): Promise<{ ok: true; analysis: StoredAnalysis } | { ok: false; issues: PlanIssue[] }> {
  const stored = await deps.work.loadAnalysis(plan.source.analysisId);
  if (!stored.ok) {
    const hint = `Run analyze on ${plan.source.path} again and use the analysisId it returns.`;
    return { ok: false, issues: [asIssue({ ...stored.error, hint }, 'source.analysisId')] };
  }
  const fresh = await checkClipFresh(deps.files, stored.value);
  if (!fresh.ok) {
    return { ok: false, issues: [asIssue(fresh.error, 'source.path')] };
  }
  return { ok: true, analysis: stored.value };
}

interface EngineCheck {
  readonly deps: PlanEditDeps;
  readonly plan: EditPlan;
  readonly stored: StoredAnalysis;
  readonly boxes: ReadonlyMap<Canvas, FrameBox>;
}

async function engineIssues({ deps, plan, stored, boxes }: EngineCheck): Promise<PlanIssue[]> {
  const frameOf = visualFrames(plan, boxes);
  const [styles, tracks, luts, sounds, profileIds, slotIssues] = await Promise.all([
    deps.styles.listStyles(),
    deps.music.listTracks(),
    deps.assets.listLuts(),
    deps.assets.listSounds(),
    deps.work.listStyleProfileIds(),
    deps.validator.validate(plan, stored.analysis),
  ]);
  const capability = capabilityIssues({
    plan,
    analysis: stored.analysis,
    styleIds: styles.map((style) => style.id),
    trackIds: tracks.map((track) => track.id),
    trackInstall: trackInstalls(deps.music, tracks),
    lutIds: luts.map((lut) => lut.id),
    sfxIds: sounds.map((sound) => sound.id),
    profileIds,
  });
  const visuals = [
    ...visualIssues(plan, (visual, canvas) => deps.visuals.validate(visual, frameOf(canvas))),
    ...visualImageIssues(plan),
    ...movableCaptionIssues(plan, stored.analysis),
  ];
  // Slot rules only make sense for a style that exists.
  const styleMissing = capability.some((issue) => issue.code === 'STYLE_NOT_FOUND');
  const craft = craftIssues({
    plan,
    analysis: stored.analysis,
    featuredSlot: hasFeatured(styles, plan),
  });
  return [...capability, ...visuals, ...(styleMissing ? [] : slotIssues), ...craft];
}

function trackInstalls(
  music: MusicLibrary,
  tracks: Awaited<ReturnType<MusicLibrary['listTracks']>>,
) {
  return Object.fromEntries(
    tracks
      .filter((t) => !t.installed)
      .map((t) => [t.id, { call: music.installCall([t.id]), sizeBytes: t.sizeBytes }]),
  );
}

/** The plan's style has a `featured` slot, so craft checks count its big words. */
function hasFeatured(styles: readonly StyleInfo[], plan: EditPlan): boolean {
  const style = styles.find((s) => s.id === plan.style.id);
  const schema = style?.slots as { properties?: Record<string, unknown> } | undefined;
  return schema?.properties?.['featured'] !== undefined;
}

/**
 * Canvases whose caption band is needed: every canvas when the plan has visuals (they keep
 * clear of the captions), and 9:16 for the apps' safe zones.
 */
function bandCanvases(plan: EditPlan): Canvas[] {
  return (plan.visuals ?? []).length > 0
    ? [...plan.canvases]
    : plan.canvases.filter((canvas) => canvas === '9:16');
}

/** The frame each canvas checks visuals on; no band when the plan has no visuals or no captions. */
function visualFrames(
  plan: EditPlan,
  boxes: ReadonlyMap<Canvas, FrameBox>,
): (canvas: Canvas) => VisualFrameCheck {
  const withVisuals = (plan.visuals ?? []).length > 0;
  return (canvas) => {
    const captionBox = withVisuals ? boxes.get(canvas) : undefined;
    return captionBox === undefined ? { canvas } : { canvas, captionBox };
  };
}

function asIssue(error: EngineError, path: string): PlanIssue {
  const issue: PlanIssue = { severity: 'error', code: error.code, path, message: error.message };
  return error.hint === undefined ? issue : { ...issue, hint: error.hint };
}
