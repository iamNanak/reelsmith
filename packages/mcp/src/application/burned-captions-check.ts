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
 * Never blocks a plan: a failed or slow frame read means no warning, and it is logged.
 */
export async function burnedCaptionsCheck(
  deps: BurnedCaptionsDeps,
  req: BurnedCaptionsRequest,
): Promise<PlanIssue[]> {
  const { plan } = req;
  if (!plan.captions.enabled) return [];
  const burned = await burnedCaptionsOf(deps, req.analysis);
  if (burned?.found !== true) return [];
  const ours = req.boxes.get('9:16');
  const band = ours && {
    top: ours.y / PORTRAIT.height,
    bottom: (ours.y + ours.height) / PORTRAIT.height,
  };
  if (band !== undefined && !overlapsBurned(burned, band)) return [];
  const move = canMoveToTop(burned) ? await movedBottomY(deps.visuals, plan) : undefined;
  return [burnedCaptionsIssue(burned, move)];
}

/**
 * The saved result, else sampled, decided and saved; undefined when the frames cannot be read.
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
  if (!sampled.ok) {
    deps.logger?.warn('burned-in caption check skipped', {
      analysisId: analysis.id,
      ...sampled.why,
    });
    const reason = `${sampled.why.code}: ${sampled.why.message}`;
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
 * render took the value (render keeps the preset's position for a bottomY that does not fit).
 * Undefined when it cannot be confirmed: the move is then not offered.
 */
async function movedBottomY(
  visuals: BurnedCaptionsDeps['visuals'],
  plan: EditPlan,
): Promise<number | undefined> {
  const probe = await bandAt(visuals, plan, PROBE_BOTTOM_Y);
  if (probe === undefined) return undefined;
  const target = topBottomY({ bottomY: PROBE_BOTTOM_Y, boxY: probe.y }, SAFE_TOP_PX);
  const moved = await bandAt(visuals, plan, target);
  const landed = moved !== undefined && moved.y >= SAFE_TOP_PX && moved.y - SAFE_TOP_PX <= 2;
  return landed ? target : undefined;
}
