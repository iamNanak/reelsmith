import {
  engineError,
  err,
  ok,
  type Canvas,
  type EngineError,
  type PlanIssue,
  type Result,
} from '@reelsmith/schema';
import { checkTitle, clipPlan } from '../domain/clip-plan.js';
import type { ClipRecord, CoverInfo } from '../domain/clip-record.js';
import type { StyleInfo } from '../ports/catalog.port.js';
import type { ClipStore } from '../ports/clip-store.port.js';
import type { SceneShot, ShotScanner } from '../ports/shot-scanner.port.js';
import type { StoredAnalysis } from '../ports/work-store.port.js';
import { loadFreshAnalysis } from './find-clips.js';
import { planEdit, type PlanEditDeps } from './plan-edit.js';

export interface ClipToPlanDeps extends PlanEditDeps {
  readonly clips: ClipStore;
  readonly shotScanner?: ShotScanner;
}

export interface ClipToPlanRequest {
  readonly analysisId: string;
  readonly clipId: string;
  readonly styleId?: string | undefined;
  readonly canvases: readonly Canvas[];
  readonly reframe?: 'face' | 'center' | undefined;
  /** Overrides the title saved with update_clips. */
  readonly title?: string | undefined;
  /** Show the title as the hook card (when the style has one). */
  readonly hook: boolean;
  readonly trimFillers: boolean;
  readonly cover: boolean;
}

export type ClipToPlanOutcome =
  | {
      readonly ok: true;
      readonly planId: string;
      readonly clip: ClipRecord;
      readonly styleId: string;
      readonly warnings: readonly PlanIssue[];
      readonly cover?: CoverInfo;
      readonly hookShown: boolean;
    }
  | { readonly ok: false; readonly issues: readonly PlanIssue[] };

/** The hook title, when the hook card shows: asked for, titled and the style has a hook. */
function hookTitle(
  req: ClipToPlanRequest,
  clip: ClipRecord,
  style: StyleInfo,
): Result<string | undefined, EngineError> {
  const title = (req.title ?? clip.title)?.trim();
  if (!req.hook || title === undefined || style.hookPresets.length === 0) return ok(undefined);
  const problem = checkTitle(title);
  return problem === undefined
    ? ok(title)
    : err(engineError('TITLE_TOO_LONG', problem, 'Pass a shorter title (8 words or fewer).'));
}

interface Resolved {
  readonly stored: StoredAnalysis;
  readonly clip: ClipRecord;
  readonly style: StyleInfo;
  readonly title: string | undefined;
}

async function resolve(
  deps: ClipToPlanDeps,
  req: ClipToPlanRequest,
): Promise<Result<Resolved, EngineError>> {
  const stored = await loadFreshAnalysis(deps, req.analysisId);
  if (!stored.ok) return stored;
  const clip = await findClip(deps.clips, req);
  if (!clip.ok) return clip;
  const style = pickStyle(await deps.styles.listStyles(), req.styleId);
  if (!style.ok) return style;
  const title = hookTitle(req, clip.value, style.value);
  if (!title.ok) return title;
  return ok({ stored: stored.value, clip: clip.value, style: style.value, title: title.value });
}

/** A clip found by find_clips → a saved, checked edit plan (plus its cover, when asked). */
export async function clipToPlan(
  deps: ClipToPlanDeps,
  req: ClipToPlanRequest,
): Promise<Result<ClipToPlanOutcome, EngineError>> {
  const resolved = await resolve(deps, req);
  if (!resolved.ok) return resolved;
  const { stored, clip, style, title } = resolved.value;
  const plan = clipPlan({
    clip,
    analysis: stored.analysis,
    styleId: style.id,
    canvases: req.canvases,
    ...(req.reframe === undefined ? {} : { reframe: req.reframe }),
    ...(title === undefined ? {} : { title }),
    featured: hasSlot(style, 'featured'),
    trimFillers: req.trimFillers,
  });
  const outcome = await planEdit(deps, plan);
  if (!outcome.ok) return ok(outcome);
  const made = {
    ok: true as const,
    planId: outcome.planId,
    clip,
    styleId: style.id,
    warnings: outcome.warnings,
    hookShown: title !== undefined,
  };
  const cover: CoverInfo | undefined = req.cover
    ? {
        keyframeMs: await coverKeyframe(deps, { stored, clip }),
        ...(title === undefined ? {} : { title }),
      }
    : undefined;
  const info = { clipId: clip.id, ...(cover === undefined ? {} : { cover }) };
  await deps.clips.savePlanInfo({ analysisId: req.analysisId, planId: outcome.planId, info });
  return ok(cover === undefined ? made : { ...made, cover });
}

async function findClip(
  clips: ClipStore,
  req: { analysisId: string; clipId: string },
): Promise<Result<ClipRecord, EngineError>> {
  const saved = (await clips.loadClips(req.analysisId))?.clips ?? [];
  const clip = saved.find((c) => c.id === req.clipId);
  if (clip !== undefined) return ok(clip);
  const known = saved
    .map((c) => c.id)
    .slice(0, 12)
    .join(', ');
  return err(
    engineError(
      'CLIP_ID_UNKNOWN',
      `There is no clip "${req.clipId}" for analysis ${req.analysisId}.`,
      known === '' ? 'Call find_clips first.' : `Known clips: ${known}.`,
    ),
  );
}

function pickStyle(styles: readonly StyleInfo[], styleId?: string): Result<StyleInfo, EngineError> {
  const style =
    styleId === undefined
      ? (styles.find((s) => s.guide !== undefined) ?? styles[0])
      : styles.find((s) => s.id === styleId);
  if (style !== undefined) return ok(style);
  const ids = styles.map((s) => s.id).join(', ');
  return err(
    engineError('STYLE_NOT_FOUND', `There is no style "${styleId ?? ''}".`, `Styles: ${ids}.`),
  );
}

function hasSlot(style: StyleInfo, name: string): boolean {
  const schema = style.slots as { properties?: Record<string, unknown> } | undefined;
  return schema?.properties?.[name] !== undefined;
}

/**
 * The keyframe with the biggest, most central face inside the clip, from the shot scan
 * find_clips made (cached, so no new scan runs here); the clip's middle without one.
 */
async function coverKeyframe(
  deps: Pick<ClipToPlanDeps, 'shotScanner'>,
  at: { stored: StoredAnalysis; clip: ClipRecord },
): Promise<number> {
  const middle = Math.round((at.clip.startMs + at.clip.endMs) / 2);
  if (deps.shotScanner === undefined || at.clip.shots.length === 0) return middle;
  const { analysis } = at.stored;
  const scanned = await deps.shotScanner.scan({
    clipPath: analysis.media.path,
    analysisId: analysis.id,
    durationMs: analysis.media.durationMs,
  });
  if (!scanned.ok) return middle;
  return bestFace(scanned.value, at.clip) ?? middle;
}

function bestFace(shots: readonly SceneShot[], clip: ClipRecord): number | undefined {
  const frames = shots
    .flatMap((shot) => shot.keyframes)
    .filter((k) => k.atMs > clip.startMs + 500 && k.atMs < clip.endMs - 500);
  const best = frames.reduce<(typeof frames)[number] | undefined>(
    (top, k) => (top === undefined || (k.face ?? 0) > (top.face ?? 0) ? k : top),
    undefined,
  );
  return best?.atMs;
}
