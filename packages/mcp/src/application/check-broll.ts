import {
  engineError,
  err,
  ok,
  type EditPlan,
  type EngineError,
  type PlanIssue,
  type Result,
  type TranscriptWord,
  type Visual,
} from '@reelsmith/schema';
import { liveWords, outputMs } from '../domain/broll-plan.js';
import {
  rhythmIssues,
  rhythmShares,
  type RhythmIssue,
  type RhythmScene,
} from '../domain/broll-rhythm.js';
import { resolveCadence, type CadenceInput } from '../domain/director-cadence.js';
import type { FrameGrabber, Still } from '../ports/frame-grabber.port.js';
import type { WorkStore } from '../ports/work-store.port.js';
import type { JobQueue } from './job-queue.js';

export interface CheckDeps {
  readonly work: WorkStore;
  readonly grabber: FrameGrabber;
  readonly queue: JobQueue;
}

export interface CheckBrollRequest {
  readonly planId: string;
  /** A finished render of this plan: its face fallbacks and a contact sheet. */
  readonly jobId?: string | undefined;
  readonly cadence?: CadenceInput;
  /** Longest edge of each sheet frame. */
  readonly framePx: number;
  readonly maxFrames: number;
}

interface SheetFrame {
  readonly still: Still;
  readonly label: string;
}

export interface BrollCheck {
  readonly issues: readonly RhythmIssue[];
  readonly scenes: readonly RhythmScene[];
  readonly shares: ReturnType<typeof rhythmShares>;
  readonly durationMs: number;
  readonly sheet: readonly SheetFrame[];
  readonly reelPath?: string;
}

const LEAD_MS = 200;
const HOLD_MS = 800;

/** A face-circle shrinks the speaker like a split, so the rhythm check treats it as one. */
export function kindOf(visual: Visual): RhythmScene['kind'] {
  if (visual.layout === 'full-screen') return 'cover';
  return visual.layout === 'split' || visual.layout === 'face-circle' ? 'split' : 'overlay';
}

/** The plan's visuals as scenes in output ms, each gone when the next one enters. */
function planScenes(
  plan: EditPlan,
  words: readonly TranscriptWord[],
  durationMs: number,
): RhythmScene[] {
  const at = new Map(words.map((w) => [w.i, w.range] as const));
  const scenes = (plan.visuals ?? []).flatMap((visual): RhythmScene[] => {
    const from = at.get(visual.anchor.startWord);
    const to = at.get(visual.anchor.endWord);
    if (from === undefined || to === undefined) return [];
    const window = {
      fromMs: Math.max(0, from.startMs - LEAD_MS),
      toMs: Math.min(durationMs, to.endMs + HOLD_MS),
    };
    return [
      {
        kind: kindOf(visual),
        ...window,
        speechFromMs: from.startMs,
        speechToMs: to.endMs,
        label: `${visual.id} ${visual.template}`,
      },
    ];
  });
  const stages = stageScenes(plan, words);
  // A visual on a stage is part of it, not a scene of its own.
  const free = scenes.filter(
    (x) =>
      !stages.some(
        (st) => (x.speechFromMs ?? -1) >= st.fromMs && (x.speechToMs ?? Infinity) <= st.toMs,
      ),
  );
  const sorted = [...free, ...stages].sort((a, b) => a.fromMs - b.fromMs);
  return sorted.map((s, k) => ({ ...s, toMs: Math.min(s.toMs, sorted[k + 1]?.fromMs ?? s.toMs) }));
}

/** The plan's stages as scenes over their words. */
function stageScenes(
  plan: EditPlan,
  words: readonly TranscriptWord[],
): (RhythmScene & { speechFromMs: number; speechToMs: number })[] {
  return (plan.stages ?? []).flatMap((stage) => {
    const kept = words.filter((w) => w.i >= stage.anchor.startWord && w.i <= stage.anchor.endWord);
    const from = kept[0]?.range;
    const to = kept.at(-1)?.range;
    if (from === undefined || to === undefined) return [];
    const speech = { speechFromMs: from.startMs, speechToMs: to.endMs };
    return [
      { kind: 'stage' as const, fromMs: from.startMs, toMs: to.endMs, ...speech, label: stage.id },
    ];
  });
}

/** A full-screen card on a see-through theme lets the speaker show through: not a cover. */
function coverIssues(plan: EditPlan): RhythmIssue[] {
  return (plan.visuals ?? [])
    .filter((v) => v.layout === 'full-screen' && v.template !== 'photo' && v.theme !== 'cover')
    .map((v) => ({
      severity: 'warning' as const,
      code: 'COVER_SHOWS_SPEAKER',
      message: `${v.id} (${v.template}, full-screen) uses theme "${v.theme}", whose backdrop is see-through: the speaker shows behind it. A cover hides the speaker: set theme "cover" (revise set_visual), or make it an overlay.`,
    }));
}

/** Render's own face check: overlays it had to move off the face, as reported. */
function faceIssues(report: readonly Pick<PlanIssue, 'code' | 'message'>[]): RhythmIssue[] {
  return report
    .filter((issue) => issue.code === 'VISUAL_LAYOUT_FALLBACK')
    .map((issue) => ({
      severity: 'warning' as const,
      code: 'OVERLAY_NEAR_FACE',
      message: issue.message,
    }));
}

async function finishedRender(deps: CheckDeps, jobId: string) {
  const job = await deps.queue.get(jobId);
  const result = job?.kind === 'render' && job.state === 'succeeded' ? job.result : undefined;
  if (result?.outputPath === undefined)
    return err(
      engineError(
        'JOB_NOT_FINISHED',
        `Job "${jobId}" is not a finished render.`,
        'Wait for it with job_status, then call check_broll again.',
      ),
    );
  return ok({ path: result.outputPath, issues: result.report?.issues ?? [] });
}

/** One frame a second (from 0.5 s), at most `max`, grabbed eight at a time. */
async function contactSheet(
  deps: CheckDeps,
  at: { path: string; durationMs: number; scenes: readonly RhythmScene[]; req: CheckBrollRequest },
) {
  const times = Array.from(
    { length: Math.min(at.req.maxFrames, Math.floor(at.durationMs / 1000)) },
    (_, k) => k * 1000 + 500,
  );
  const out: SheetFrame[] = [];
  for (let k = 0; k < times.length; k += 8) {
    const got = await deps.grabber.grab({
      path: at.path,
      atMs: times.slice(k, k + 8),
      maxSize: at.req.framePx,
    });
    if (!got.ok) return got;
    for (const still of got.value) {
      const scene = at.scenes.find((s) => still.atMs >= s.fromMs && still.atMs < s.toMs);
      out.push({
        still,
        label: `${(still.atMs / 1000).toFixed(1)} s ${scene?.label ?? 'speaker'}`,
      });
    }
  }
  return ok(out);
}

/**
 * talking-head-b-roll's checks on a plan's B-roll: covers hide the speaker, overlays stay off
 * the face (render's report), scene changes sit between words, and the rhythm; with a finished
 * render, a contact sheet at one frame a second.
 */
export async function checkBroll(
  deps: CheckDeps,
  req: CheckBrollRequest,
): Promise<Result<BrollCheck, EngineError>> {
  const plan = await deps.work.loadPlan(req.planId);
  if (!plan.ok) return plan;
  const stored = await deps.work.loadAnalysis(plan.value.source.analysisId);
  if (!stored.ok) return stored;
  const words = liveWords(stored.value.analysis.transcript.words, plan.value);
  const durationMs = outputMs(stored.value.analysis.media.durationMs, plan.value);
  const scenes = planScenes(plan.value, words, durationMs);
  const rhythmWords = words.map((w) => ({
    text: w.text,
    startMs: w.range.startMs,
    endMs: w.range.endMs,
  }));
  const issues = [
    ...coverIssues(plan.value),
    ...rhythmIssues({
      scenes,
      durationMs,
      words: rhythmWords,
      // A plan with stages is a documentary: its pictures and stages meet back to back.
      cadence: resolveCadence(
        req.cadence ?? (plan.value.stages?.length ? 'documentary' : undefined),
      ),
    }),
  ];
  const base = { issues, scenes, shares: rhythmShares(scenes, durationMs), durationMs, sheet: [] };
  if (req.jobId === undefined) return ok(base);
  const render = await finishedRender(deps, req.jobId);
  if (!render.ok) return render;
  const sheet = await contactSheet(deps, { path: render.value.path, durationMs, scenes, req });
  if (!sheet.ok) return sheet;
  return ok({
    ...base,
    issues: [...issues, ...faceIssues(render.value.issues)],
    sheet: sheet.value,
    reelPath: render.value.path,
  });
}
