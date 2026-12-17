import {
  checkPlanAgainstAnalysis,
  hasErrors,
  parseEditPlan,
  type Canvas,
  type Analysis,
  type EditPlan,
  type PlanIssue,
} from '@reelsmith/schema';
import { brollSoundIssues } from '../domain/broll-issues.js';
import { withBrandTerms } from '../domain/brand-plan.js';
import type { BrandRule, BrandTerm } from '../domain/brand-terms.js';
import { capabilityIssues } from '../domain/capabilities.js';
import { craftIssues } from '../domain/craft-issues.js';
import { footageIssues } from '../domain/footage-issues.js';
import { pacingIssues } from '../domain/pacing-issues.js';
import { sortIssues } from '../domain/format-issues.js';
import { planIdFromHash } from '../domain/naming.js';
import { canonicalJson, normalizePlanInput } from '../domain/plan-input.js';
import {
  movableCaptionIssues,
  visualImageIssues,
  visualImages,
  visualIssues,
} from '../domain/visual-issues.js';
import { visualPacingIssues } from '../domain/visual-pacing-issues.js';
import { countdownIssues } from '../domain/countdown-issues.js';
import { visualStepIssues } from '../domain/visual-step-issues.js';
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
import type { BrollProbe } from '../ports/broll-probe.port.js';
import type { FileInspector, Hasher, StoredAnalysis, WorkStore } from '../ports/work-store.port.js';
import { brollMediaFor } from './broll-media.js';
import { burnedCaptionsCheck, type BurnedCaptionsDeps } from './burned-captions-check.js';
import { loadFreshAnalysis } from './fresh-analysis.js';
import { captionBoxes, talkingHeadCheck } from './talking-head-check.js';

export interface PlanEditDeps extends Omit<BurnedCaptionsDeps, 'work' | 'visuals'> {
  readonly work: WorkStore;
  readonly files: FileInspector;
  readonly hasher: Hasher;
  readonly validator: SlotValidator;
  readonly styles: StyleCatalog;
  readonly music: MusicLibrary;
  readonly assets: AssetCatalog;
  readonly visuals: VisualCatalog;
  readonly brollProbe: BrollProbe;
  readonly homeDir: string;
}

export type PlanEditOutcome =
  | {
      readonly ok: true;
      readonly planId: string;
      readonly warnings: readonly PlanIssue[];
      /** captions.replace rules added from the user's brand vocabulary. */
      readonly brandRules: readonly BrandRule[];
    }
  | { readonly ok: false; readonly issues: readonly PlanIssue[] };

/**
 * Validates a plan in a fixed order and stores it under a content-hash id. Each step stops
 * on errors, because later checks would only produce noise from the same root cause:
 * JSON → schema → analysis exists → clip unchanged → plan vs analysis → brand vocabulary
 * into captions.replace → capabilities, style slots and B-roll files → save
 * `.work/<analysisId>/plan-<hash>.json`.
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
  const sourced = await withRealSourcePath(deps.files, parsed.value);
  const checked = await checkedPlan(deps, { plan: sourced, brandTerms: true });
  if (!checked.ok) {
    return failed(checked.issues);
  }
  const { plan, issues, added } = checked;
  const planId = planIdFromHash(deps.hasher.sha256Hex(canonicalJson(plan)));
  await deps.work.savePlan({ analysisId: plan.source.analysisId, planId, plan });
  return { ok: true, planId, warnings: sortIssues(issues), brandRules: added };
}

/**
 * The problems plan_edit would give a plan already saved (undo, redo): the same checks, with no
 * brand-vocabulary rewrite and no save, so the plan and its planId stay as they are. Errors
 * (say the clip changed since) come back with the warnings.
 */
export async function savedPlanIssues(
  deps: PlanEditDeps,
  plan: EditPlan,
): Promise<readonly PlanIssue[]> {
  const checked = await checkedPlan(deps, { plan, brandTerms: false });
  return sortIssues(checked.issues);
}

type Checked =
  | { ok: true; plan: EditPlan; issues: PlanIssue[]; added: BrandRule[] }
  | { ok: false; issues: readonly PlanIssue[] };

/** Every check after the schema; with brandTerms, the vocabulary goes into captions.replace. */
async function checkedPlan(
  deps: PlanEditDeps,
  req: { readonly plan: EditPlan; readonly brandTerms: boolean },
): Promise<Checked> {
  const stored = await loadFreshAnalysis(deps, req.plan);
  if (!stored.ok) return stored;
  const { analysis } = stored.analysis;
  const matchIssues = checkPlanAgainstAnalysis(req.plan, analysis);
  if (hasErrors(matchIssues)) return { ok: false, issues: matchIssues };
  const terms = await deps.work.loadBrandTerms();
  const { plan, added } = req.brandTerms
    ? withBrandTerms({ plan: req.plan, analysis, terms })
    : { plan: req.plan, added: [] };
  const boxes = await captionBoxes(deps.visuals, { plan, canvases: bandCanvases(plan) });
  const engine = [
    ...matchIssues,
    ...(await engineIssues({ deps, plan, stored: stored.analysis, boxes, terms })),
  ];
  if (hasErrors(engine)) return { ok: false, issues: engine };
  // Budgets and the burned-in caption check only once the plan is valid: they never bury an error.
  const issues = [
    ...engine,
    ...(await talkingHeadCheck(deps.work, { plan, analysis, boxes })),
    ...(await burnedCaptionsCheck(deps, { plan, analysis, boxes })),
  ];
  return { ok: true, plan, issues, added };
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

/** Image files the plan's visuals name that cannot be read. */
async function missingImages(files: FileInspector, plan: EditPlan): Promise<Set<string>> {
  const named = [...new Set(visualImages(plan).map((image) => image.file))];
  const checked = await Promise.all(
    named.map(async (file) => ({ file, there: (await files.inspect(file)).ok })),
  );
  return new Set(checked.filter((c) => !c.there).map((c) => c.file));
}

interface EngineCheck {
  readonly deps: PlanEditDeps;
  readonly plan: EditPlan;
  readonly stored: StoredAnalysis;
  readonly boxes: ReadonlyMap<Canvas, FrameBox>;
  readonly terms: readonly BrandTerm[];
}

async function engineIssues(check: EngineCheck): Promise<PlanIssue[]> {
  const { deps, plan, stored, boxes } = check;
  const frameOf = framesFrom(plan, boxes);
  const [styles, tracks, luts, sounds, profileIds, slotIssues, missing] = await Promise.all([
    deps.styles.listStyles(),
    deps.music.listTracks(),
    deps.assets.listLuts(),
    deps.assets.listSounds(),
    deps.work.listStyleProfileIds(),
    deps.validator.validate(plan, stored.analysis),
    missingImages(deps.files, plan),
  ]);
  const sfxIds = sounds.map((sound) => sound.id);
  const broll = await brollPlanIssues(deps, { plan, analysis: stored.analysis, sfxIds });
  const capability = capabilityIssues({
    plan,
    analysis: stored.analysis,
    styleIds: styles.map((style) => style.id),
    trackIds: tracks.map((track) => track.id),
    trackInstall: trackInstalls(deps.music, tracks),
    lutIds: luts.map((lut) => lut.id),
    sfxIds,
    profileIds,
  });
  const visuals = [
    ...visualIssues(plan, (visual, canvas) => deps.visuals.validate(visual, frameOf(canvas))),
    ...visualImageIssues(plan, missing),
    ...movableCaptionIssues(plan, stored.analysis),
    ...visualPacingIssues(plan, stored.analysis),
    ...visualStepIssues(plan, stored.analysis),
    ...countdownIssues(plan, stored.analysis),
  ];
  // Slot rules only make sense for a style that exists.
  const styleMissing = capability.some((issue) => issue.code === 'STYLE_NOT_FOUND');
  const craft = allCraftIssues(plan, stored.analysis, {
    featuredSlot: hasFeatured(styles, plan),
    brandTerms: check.terms.map((t) => t.term),
  });
  return [...capability, ...visuals, ...broll, ...(styleMissing ? [] : slotIssues), ...craft];
}

/** Craft, pacing and footage hints: warnings only, never errors. */
function allCraftIssues(
  plan: EditPlan,
  analysis: Analysis,
  craft: { featuredSlot: boolean; brandTerms: readonly string[] },
): PlanIssue[] {
  return [
    ...craftIssues({ plan, analysis, ...craft }),
    ...pacingIssues({ plan, analysis }),
    ...footageIssues(plan, analysis),
  ];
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
 * B-roll (decision 0014): each file inspected and probed, sound names, then render's checks
 * on the probed facts. A plan without B-roll touches no file.
 */
async function brollPlanIssues(
  deps: PlanEditDeps,
  req: { plan: EditPlan; analysis: StoredAnalysis['analysis']; sfxIds: readonly string[] },
): Promise<PlanIssue[]> {
  const { plan, analysis, sfxIds } = req;
  if ((plan.broll ?? []).length === 0) return [];
  const found = await brollMediaFor({ files: deps.files, probe: deps.brollProbe }, plan);
  const checks = await deps.validator.validateBroll(plan, analysis, found.media);
  return [...found.issues, ...brollSoundIssues(plan, sfxIds), ...checks];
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

/**
 * Each canvas's frame check for visuals about to be added (source_broll), with render's caption
 * band whenever the plan shows captions, as plan_edit will check them once they are in.
 */
export async function visualFrames(
  visuals: VisualCatalog,
  plan: EditPlan,
): Promise<(canvas: Canvas) => VisualFrameCheck> {
  const boxes = await captionBoxes(visuals, { plan, canvases: plan.canvases });
  return (canvas) => {
    const captionBox = boxes.get(canvas);
    return captionBox === undefined ? { canvas } : { canvas, captionBox };
  };
}

/** The frame each canvas checks visuals on; no band when the plan has no visuals or no captions. */
function framesFrom(
  plan: EditPlan,
  boxes: ReadonlyMap<Canvas, FrameBox>,
): (canvas: Canvas) => VisualFrameCheck {
  const withVisuals = (plan.visuals ?? []).length > 0;
  return (canvas) => {
    const captionBox = withVisuals ? boxes.get(canvas) : undefined;
    return captionBox === undefined ? { canvas } : { canvas, captionBox };
  };
}
