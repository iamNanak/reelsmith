import { MAX_CLIP_MS } from '@reelsmith/analyze';
import { drawsTranslation } from '@reelsmith/render';
import {
  checkPlanAgainstAnalysis,
  hasErrors,
  parseEditPlan,
  type Canvas,
  type Analysis,
  type EditPlan,
  type EngineError,
  type PlanIssue,
} from '@reelsmith/schema';
import { brollSoundIssues } from '../domain/broll-issues.js';
import { withBrandTerms } from '../domain/brand-plan.js';
import type { BrandRule } from '../domain/brand-terms.js';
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
  const stored = await loadFreshAnalysis(deps, sourced);
  if (!stored.ok) {
    return stored;
  }
  const { analysis } = stored.analysis;
  const matchIssues = checkPlanAgainstAnalysis(sourced, analysis);
  if (hasErrors(matchIssues)) {
    return failed(matchIssues);
  }
  const terms = await deps.work.loadBrandTerms();
  const { plan, added } = withBrandTerms({ plan: sourced, analysis, terms });
  const issues = [...matchIssues, ...(await engineIssues(deps, plan, stored.analysis))];
  if (hasErrors(issues)) {
    return failed(issues);
  }
  const planId = planIdFromHash(deps.hasher.sha256Hex(canonicalJson(plan)));
  await deps.work.savePlan({ analysisId: plan.source.analysisId, planId, plan });
  return { ok: true, planId, warnings: sortIssues(issues), brandRules: added };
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

/** Image files the plan's visuals name that cannot be read. */
async function missingImages(files: FileInspector, plan: EditPlan): Promise<Set<string>> {
  const named = [...new Set(visualImages(plan).map((image) => image.file))];
  const checked = await Promise.all(
    named.map(async (file) => ({ file, there: (await files.inspect(file)).ok })),
  );
  return new Set(checked.filter((c) => !c.there).map((c) => c.file));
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
  const [styles, tracks, luts, sounds, profileIds, slotIssues, frameOf, missing] =
    await Promise.all([
      deps.styles.listStyles(),
      deps.music.listTracks(),
      deps.assets.listLuts(),
      deps.assets.listSounds(),
      deps.work.listStyleProfileIds(),
      deps.validator.validate(plan, stored.analysis),
      visualFrames(deps.visuals, plan),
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
  ];
  // Slot rules only make sense for a style that exists.
  const styleMissing = capability.some((issue) => issue.code === 'STYLE_NOT_FOUND');
  const craft = allCraftIssues(plan, stored.analysis, hasFeatured(styles, plan));
  return [...capability, ...visuals, ...broll, ...(styleMissing ? [] : slotIssues), ...craft];
}

/** Craft, pacing and footage hints: warnings only, never errors. */
function allCraftIssues(plan: EditPlan, analysis: Analysis, featuredSlot: boolean): PlanIssue[] {
  return [
    ...craftIssues({ plan, analysis, featuredSlot }),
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
 * The frame each canvas checks visuals on, with render's caption band (for the plan's caption
 * preset and tweaks, and its translation block when one is drawn) so visuals keep clear of the
 * captions. No band when the plan has no visuals or no captions.
 */
/** Each canvas's frame check, with render's caption band when the plan shows captions. */
export async function visualFrames(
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
