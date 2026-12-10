import { ok, type EngineError, type FaceTrack, type Result } from '@reelsmith/schema';
import {
  buildShotSpans,
  KEYFRAMES_DIR,
  keyframeTimes,
  SHOTS_VERSION,
  type Keyframe,
  type Shot,
  type ShotsFile,
  type ShotSpan,
} from '../domain/shots.js';
import type { StillExtractor } from '../ports/media.port.js';
import type { PartStore } from '../ports/parts.port.js';
import type { SceneDescriber, ShotDetector, ShotStore } from '../ports/shots.port.js';
import { detectShots } from './detect-shots.js';

export interface ShotScanDeps {
  readonly detector: ShotDetector;
  readonly stills: StillExtractor;
  readonly store: ShotStore;
  /** Optional on-device describer; none ships, so descriptions come from the agent. */
  readonly describer?: SceneDescriber;
  /** Per-window cuts of a long source, so a stopped scan resumes; none keeps nothing. */
  readonly parts?: PartStore;
}

export interface ShotScanRequest {
  readonly input: string;
  /** The analysis folder (`<workDir>/<analysisId>`). */
  readonly dir: string;
  readonly durationMs: number;
  /** A long source reports each window: `shots 2/12`. */
  readonly onProgress?: (p: { stage: string; percent: number }) => void;
  readonly signal?: AbortSignal;
}

export interface ShotScanner {
  /** Cached in `<dir>/shots.json`; a second call for the same folder reads it back. */
  scan(req: ShotScanRequest): Promise<Result<ShotsFile, EngineError>>;
}

/** scdet cuts → shots → best-face keyframes (JPEGs in `<dir>/keyframes`) → shots.json. */
export function createShotScanner(deps: ShotScanDeps): ShotScanner {
  return {
    async scan(req) {
      const cached = await deps.store.load(req.dir);
      if (cached?.durationMs === req.durationMs) return ok(cached);
      const changes = await detectShots({ ...req, detector: deps.detector, ...partsOf(deps) });
      if (!changes.ok) return changes;
      const spans = buildShotSpans(changes.value, req.durationMs);
      const faces = await deps.store.loadFaceTrack(req.dir);
      const shots = await withKeyframes(deps, { req, spans, faces });
      if (!shots.ok) return shots;
      const file: ShotsFile = {
        version: SHOTS_VERSION,
        durationMs: req.durationMs,
        shots: shots.value,
      };
      await deps.store.save(req.dir, file);
      return ok(file);
    },
  };
}

const partsOf = (deps: ShotScanDeps) => (deps.parts === undefined ? {} : { parts: deps.parts });

interface KeyframeJob {
  readonly req: ShotScanRequest;
  readonly spans: readonly ShotSpan[];
  readonly faces: FaceTrack | undefined;
}

async function withKeyframes(
  deps: ShotScanDeps,
  { req, spans, faces }: KeyframeJob,
): Promise<Result<Shot[], EngineError>> {
  const planned = spans.map((span) => keyframeTimes(span, faces?.samples ?? []));
  const times = [...new Set(planned.flat().map((k) => k.atMs))];
  const stills = await deps.stills.extract({
    input: req.input,
    atMs: times,
    outDir: `${req.dir}/${KEYFRAMES_DIR}`,
    ...(req.signal === undefined ? {} : { signal: req.signal }),
  });
  if (!stills.ok) return stills;
  const pathAt = new Map(stills.value.map((still) => [still.atMs, still.path]));
  const shots: Shot[] = [];
  for (const [index, span] of spans.entries()) {
    const keyframes: Keyframe[] = (planned[index] ?? []).map((k) => ({
      ...k,
      path: pathAt.get(k.atMs) ?? '',
    }));
    const description = await describe(deps.describer, keyframes[0]?.path, req.signal);
    shots.push({
      index,
      ...span,
      keyframes,
      ...(description === undefined ? {} : { description }),
    });
  }
  return ok(shots);
}

/** A describer failure only costs the description: the agent can still describe the frame. */
async function describe(
  describer: SceneDescriber | undefined,
  keyframePath: string | undefined,
  signal: AbortSignal | undefined,
): Promise<string | undefined> {
  if (describer === undefined || keyframePath === undefined || keyframePath === '')
    return undefined;
  const result = await describer.describe({
    keyframePath,
    ...(signal === undefined ? {} : { signal }),
  });
  return result.ok ? result.value : undefined;
}
