import { drawsTranslation } from '@reelsmith/render';
import {
  canvasSize,
  type Analysis,
  type Canvas,
  type EditPlan,
  type PlanIssue,
} from '@reelsmith/schema';
import {
  BURNED_CAPTION_RULES,
  burnedCaptionSampleTimes,
  burnedCaptionsIssue,
  canMoveToTop,
  detectBurnedCaptions,
  overlapsBurned,
  topBottomY,
  type BurnedCaptions,
} from '../domain/burned-captions.js';
import { PLATFORM_ZONES, type Box } from '../domain/safe-zones.js';
import type { VisualCatalog } from '../ports/catalog.port.js';
import type { GrayFrameSampler } from '../ports/gray-frames.port.js';
import type { Logger } from '../ports/logger.port.js';
import type { WorkStore } from '../ports/work-store.port.js';
import { captionBoxes } from './talking-head-check.js';

export interface BurnedCaptionsDeps {
  readonly work: Pick<WorkStore, 'loadBurnedCaptions' | 'saveBurnedCaptions'>;
  readonly visuals: Pick<VisualCatalog, 'captionBox'>;
  /** None → the check is skipped. */
  readonly grayFrames?: GrayFrameSampler;
  readonly logger?: Logger;
  /** How long frame sampling may take before the check gives up (default 10 s). */
  readonly burnedCaptionsDeadlineMs?: number;
}

export interface BurnedCaptionsRequest {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  /** Caption bands by canvas, as the other plan checks got them. */
  readonly boxes: ReadonlyMap<Canvas, Box>;
}

const DEADLINE_MS = 10_000;
const PORTRAIT = canvasSize('9:16');
/** The caption band's top when moved up: under every app's top bar (288 at 1920). */
const SAFE_TOP_PX = Math.ceil(Math.max(...PLATFORM_ZONES.map((z) => z.top)) * PORTRAIT.height);
/** render's safe-box bottom (80% of the height): a bottomY every preset accepts, for probing. */
const PROBE_BOTTOM_Y = Math.round(PORTRAIT.height * 0.8);

/**
 * SOURCE_HAS_CAPTIONS when the source already has subtitles burned in where Reelsmith's
 * captions go. Worked out once per analysis and saved beside it; skipped when captions are off.
 * Never blocks a plan: any failure (frames, saving, caption layout) means no warning, logged.
 */
export async function burnedCaptionsCheck(
  deps: BurnedCaptionsDeps,
  req: BurnedCaptionsRequest,
): Promise<PlanIssue[]> {
  if (!req.plan.captions.enabled) return [];
  try {
    return await burnedCaptionsIssues(deps, req);
  } catch (error) {
    deps.logger?.warn('burned-in caption check failed', {
      analysisId: req.analysis.id,
      message: String(error),
    });
    return [];
  }
}

async function burnedCaptionsIssues(
  deps: BurnedCaptionsDeps,
  req: BurnedCaptionsRequest,
): Promise<PlanIssue[]> {
  const { plan } = req;
  const burned = await burnedCaptionsOf(deps, req.analysis);
  if (burned?.found !== true) return [];
  if (!(await coversBurned(deps.visuals, { ...req, burned }))) return [];
  const portrait = plan.canvases.includes('9:16');
  const offer = portrait && canMoveToTop(burned);
  const move = offer ? await movedBottomY(deps.visuals, { plan, burned }) : undefined;
  return [burnedCaptionsIssue(burned, move)];
}

/** A caption band as shares of its canvas's height. */
function shareOf(box: Box, canvas: Canvas): { top: number; bottom: number } {
  const { height } = canvasSize(canvas);
  return { top: box.y / height, bottom: (box.y + box.height) / height };
}

/**
 * Whether the plan's captions cover the burned ones on any of its canvases (bands the other
 * checks laid out are reused; the rest are laid out here). No band at all → assume they do.
 */
async function coversBurned(
  visuals: BurnedCaptionsDeps['visuals'],
  req: BurnedCaptionsRequest & { burned: BurnedCaptions },
): Promise<boolean> {
  const missing = req.plan.canvases.filter((canvas) => !req.boxes.has(canvas));
  const more = await captionBoxes(visuals, { plan: req.plan, canvases: missing });
  const bands = [...req.boxes, ...more].filter(([canvas]) => req.plan.canvases.includes(canvas));
  if (bands.length === 0) return true;
  return bands.some(([canvas, box]) => overlapsBurned(req.burned, shareOf(box, canvas)));
}

/** Below this many frames read, the check says nothing and is saved as unknown. */
const MIN_FRAMES = 8;

/**
 * The saved result, else sampled, decided and saved; undefined when too few frames can be read.
 * A failure is saved too (`status: 'unknown'`), so later checks of this analysis do not wait
 * again; analysing the clip again gives a new analysisId and a fresh try.
 */
async function burnedCaptionsOf(
  deps: BurnedCaptionsDeps,
  analysis: Analysis,
): Promise<BurnedCaptions | undefined> {
  const saved = await deps.work.loadBurnedCaptions(analysis.id);
  if (saved !== undefined) return 'found' in saved ? saved : undefined;
  if (deps.grayFrames === undefined) return undefined;
  const sampled = await sampleWithDeadline(deps, deps.grayFrames, analysis);
  const why = failureOf(sampled);
  if (why !== undefined || !sampled.ok) {
    const failure = why ?? { code: 'UNKNOWN', message: '' };
    deps.logger?.warn('burned-in caption check skipped', { analysisId: analysis.id, ...failure });
    const reason = `${failure.code}: ${failure.message}`;
    await deps.work.saveBurnedCaptions(analysis.id, { status: 'unknown', reason });
    return undefined;
  }
  const burned = detectBurnedCaptions(sampled.frames);
  await deps.work.saveBurnedCaptions(analysis.id, burned);
  return burned;
}

type Sampled =
  | { ok: true; frames: Parameters<typeof detectBurnedCaptions>[0] }
  | { ok: false; why: { code: string; message: string } };

/** Why the sampled frames cannot be used, or undefined when enough came back. */
function failureOf(sampled: Sampled): { code: string; message: string } | undefined {
  if (!sampled.ok) return sampled.why;
  const read = sampled.frames.length;
  if (read >= MIN_FRAMES) return undefined;
  return { code: 'TOO_FEW_FRAMES', message: `${String(read)} of 12 frames read` };
}

async function sampleWithDeadline(
  deps: BurnedCaptionsDeps,
  sampler: GrayFrameSampler,
  analysis: Analysis,
): Promise<Sampled> {
  const deadlineMs = deps.burnedCaptionsDeadlineMs ?? DEADLINE_MS;
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Sampled>((resolve) => {
    timer = setTimeout(() => {
      abort.abort();
      resolve({ ok: false, why: { code: 'TIMEOUT', message: `over ${String(deadlineMs)} ms` } });
    }, deadlineMs);
  });
  const read = sampler
    .sample({
      path: analysis.media.path,
      atMs: burnedCaptionSampleTimes(analysis.media.durationMs),
      width: BURNED_CAPTION_RULES.width,
      height: BURNED_CAPTION_RULES.height,
      signal: abort.signal,
    })
    .then(
      (r): Sampled => (r.ok ? { ok: true, frames: r.value } : { ok: false, why: { ...r.error } }),
      (e: unknown): Sampled => ({ ok: false, why: { code: 'THREW', message: String(e) } }),
    );
  try {
    return await Promise.race([read, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** render's 9:16 caption band for the plan's captions, with bottomY set. */
function bandAt(
  visuals: BurnedCaptionsDeps['visuals'],
  plan: EditPlan,
  bottomY: number,
): Promise<Box | undefined> {
  const tweaks = { ...plan.captions.tweaks, bottomY };
  const choice = { ...plan.captions, tweaks, bilingual: drawsTranslation(plan.captions) };
  return visuals.captionBox(plan.style.id, '9:16', choice);
}

/**
 * The bottomY that puts the caption band's top just under the apps' top bar. The band moves
 * with bottomY, so one layout at a known bottomY gives the offset; a second layout checks that
 * render took the value (render keeps the preset's position for a bottomY that does not fit)
 * and that the moved band is clear of the burned captions. Undefined when either fails: the
 * move is then not offered.
 */
async function movedBottomY(
  visuals: BurnedCaptionsDeps['visuals'],
  req: { plan: EditPlan; burned: BurnedCaptions },
): Promise<number | undefined> {
  const probe = await bandAt(visuals, req.plan, PROBE_BOTTOM_Y);
  if (probe === undefined) return undefined;
  const target = topBottomY({ bottomY: PROBE_BOTTOM_Y, boxY: probe.y }, SAFE_TOP_PX);
  const moved = await bandAt(visuals, req.plan, target);
  if (moved === undefined || overlapsBurned(req.burned, shareOf(moved, '9:16'))) return undefined;
  const landed = moved.y >= SAFE_TOP_PX && moved.y - SAFE_TOP_PX <= 2;
  return landed ? target : undefined;
}
