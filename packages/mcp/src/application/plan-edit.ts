import { MAX_CLIP_MS } from '@reelsmith/analyze';
import { drawsTranslation } from '@reelsmith/render';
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
  const issues = [...matchIssues, ...(await engineIssues(deps, plan, stored.analysis))];
  if (hasErrors(issues)) {
    return failed(issues);
  }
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
  const durationMs = stored.value.analysis.media.durationMs;
  if (durationMs > MAX_CLIP_MS) {
    return { ok: false, issues: [sourceTooLong(durationMs)] };
  }
  return { ok: true, analysis: stored.value };
}

/** A reel is edited from at most 3 minutes (0003); a longer source is cut into clips first. */
function sourceTooLong(durationMs: number): PlanIssue {
  const minutes = (durationMs / 60_000).toFixed(1);
  return {
    severity: 'error',
    code: 'SOURCE_TOO_LONG',
    path: 'source.analysisId',
    message: `The video is ${minutes} min; a reel plan takes at most ${String(MAX_CLIP_MS / 60_000)} min of source.`,
    hint: 'Call find_clips with this analysisId, then clip_to_plan with a clipId: it cuts the clip out and plans that.',
  };
}

async function engineIssues(
  deps: PlanEditDeps,
  plan: EditPlan,
  stored: StoredAnalysis,
): Promise<PlanIssue[]> {
  const [styles, tracks, luts, sounds, profileIds, slotIssues, frameOf] = await Promise.all([
    deps.styles.listStyles(),
    deps.music.listTracks(),
    deps.assets.listLuts(),
    deps.assets.listSounds(),
    deps.work.listStyleProfileIds(),
    deps.validator.validate(plan, stored.analysis),
    visualFrames(deps.visuals, plan),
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
 * The frame each canvas checks visuals on, with render's caption band (for the plan's caption
 * preset and tweaks, and its translation block when one is drawn) so visuals keep clear of the
 * captions. No band when the plan has no visuals or no captions.
 */
async function visualFrames(
  visuals: VisualCatalog,
  plan: EditPlan,
): Promise<(canvas: Canvas) => VisualFrameCheck> {
  const boxes = new Map<Canvas, FrameBox>();
  if ((plan.visuals ?? []).length > 0 && plan.captions.enabled) {
    for (const canvas of plan.canvases) {
      const choice = { ...plan.captions, bilingual: drawsTranslation(plan.captions) };
      const box = await visuals.captionBox(plan.style.id, canvas, choice);
      if (box !== undefined) boxes.set(canvas, box);
    }
  }
  return (canvas) => {
    const captionBox = boxes.get(canvas);
    return captionBox === undefined ? { canvas } : { canvas, captionBox };
  };
}

function asIssue(error: EngineError, path: string): PlanIssue {
  const issue: PlanIssue = { severity: 'error', code: error.code, path, message: error.message };
  return error.hint === undefined ? issue : { ...issue, hint: error.hint };
}
