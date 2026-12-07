/**
 * "Clone a creator": learns cut pace, caption placement and music tempo from 3–5 reels the user
 * already has on disk. Works only on the files given; nothing is downloaded or uploaded, and the
 * profile never holds the creator's footage.
 */
import {
  err,
  hasErrors,
  ok,
  StyleProfileSchema,
  type EngineError,
  type PlanIssue,
  type Result,
  type StyleProfile,
} from '@reelsmith/schema';
import { buildProfile, type ReelMeasurement } from '../domain/build-profile.js';
import { checkRequest, fewReelsIssue, type ReelFile } from '../domain/check-request.js';
import { summarisePace } from '../domain/cut-pace.js';
import { DEFAULT_CLONE_SETTINGS, type CloneDeps } from './clone-deps.js';
import { measureReel, type MeasureContext } from './measure-reel.js';
import { readCaptionText } from './read-caption-text.js';

export interface LearnStyleRequest {
  /** 3–5 local video files of the creator's reels. */
  readonly files: readonly string[];
  readonly name: string;
  readonly id: string;
  readonly signal?: AbortSignal;
}

/** What one reel contributed, for the agent to show or sanity-check. */
export interface ReelSummary {
  readonly path: string;
  readonly durationMs: number;
  readonly cuts: number;
  readonly cutsPerMinute: number;
  /** Sampled frames in which a caption-like text band was seen. */
  readonly captionFrames: number;
  readonly bpm?: number;
}

export interface LearnedStyle {
  readonly profile: StyleProfile;
  readonly warnings: readonly PlanIssue[];
  readonly reels: readonly ReelSummary[];
}

export interface Cloner {
  learnStyle(request: LearnStyleRequest): Promise<Result<LearnedStyle, readonly PlanIssue[]>>;
}

/** Without these the remaining reels would fail the same way, so the whole run stops. */
const FATAL_CODES = new Set(['TOOL_MISSING', 'ABORTED']);

function toIssue(error: EngineError, file: ReelFile, severity: PlanIssue['severity']): PlanIssue {
  const issue = {
    severity,
    code: error.code,
    path: `files[${String(file.index)}]`,
    message: `${file.path}: ${error.message}`,
  };
  return error.hint === undefined ? issue : { ...issue, hint: error.hint };
}

function summarise(reel: ReelMeasurement): ReelSummary {
  const pace = summarisePace([reel]);
  const summary = {
    path: reel.path,
    durationMs: reel.durationMs,
    cuts: reel.cutsMs.length,
    cutsPerMinute: pace.perMinute,
    captionFrames: reel.captions.bands.length,
  };
  return reel.music.bpm === undefined ? summary : { ...summary, bpm: reel.music.bpm };
}

interface Measured {
  readonly reels: ReelMeasurement[];
  readonly issues: PlanIssue[];
}

async function measureAll(ctx: MeasureContext, files: readonly ReelFile[]): Promise<Measured> {
  const reels: ReelMeasurement[] = [];
  const issues: PlanIssue[] = [];
  for (const file of files) {
    const measured = await measureReel(ctx, file.path);
    if (measured.ok) {
      reels.push(measured.value);
      continue;
    }
    const fatal = FATAL_CODES.has(measured.error.code);
    issues.push(toIssue(measured.error, file, fatal ? 'error' : 'warning'));
    if (fatal) break;
  }
  return { reels, issues };
}

function noUsableReels(): PlanIssue {
  const message = 'None of the files could be measured.';
  return { severity: 'error', code: 'NO_USABLE_REELS', path: 'files', message };
}

async function learn(deps: CloneDeps, request: LearnStyleRequest) {
  const checked = checkRequest(request);
  if (hasErrors(checked.issues)) return err(checked.issues);
  const settings = { ...DEFAULT_CLONE_SETTINGS, ...deps.settings };
  const signal = request.signal;
  const ctx: MeasureContext =
    signal === undefined ? { deps, settings } : { deps, settings, signal };
  const measured = await measureAll(ctx, checked.reels);
  const issues = [...checked.issues, ...measured.issues];
  if (hasErrors(issues)) return err(issues);
  if (measured.reels.length === 0) return err([...issues, noUsableReels()]);
  const textCtx = { reader: deps.captionText, framesPerReel: settings.ocrFramesPerReel };
  const text = await readCaptionText(
    signal === undefined ? textCtx : { ...textCtx, signal },
    measured.reels,
  );
  const built = buildProfile({
    id: request.id,
    name: request.name,
    reels: measured.reels,
    ...(text ? { text } : {}),
  });
  const few = fewReelsIssue(measured.reels.length);
  return ok({
    // Parsing guards the contract: a bug here must not hand mcp an invalid profile.
    profile: StyleProfileSchema.parse(built.profile),
    warnings: [...issues, ...(few ? [few] : []), ...built.warnings],
    reels: measured.reels.map(summarise),
  });
}

export function createCloner(deps: CloneDeps): Cloner {
  return { learnStyle: (request) => learn(deps, request) };
}
