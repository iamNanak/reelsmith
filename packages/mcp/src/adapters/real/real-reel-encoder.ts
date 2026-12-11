import type {
  Analysis,
  Canvas,
  EditPlan,
  EngineError,
  Result,
  Sfx,
  TimeRange,
  Timeline,
} from '@reelsmith/schema';
import { heldPictureRanges } from '../../domain/held-pictures.js';
import type { VoiceRequest } from '../../domain/render-options.js';
import type { ProgressFn } from '../../ports/clip-analyzer.port.js';
import type { RenderRequest } from '../../ports/reel-renderer.port.js';
import { brollEncoderSfx, type BrollSoundEngine } from './real-reel-broll.js';

/** What encode's source frames and audio mix warn about; copied into the report's issues. */
export interface SourceWarning {
  readonly code: string;
  readonly message: string;
}

export type Music = NonNullable<EditPlan['audio']['music']>;

/** The plan's music resolved to a processed file, in encode's ReelMusic shape. */
export interface ResolvedMusic {
  readonly path: string;
  readonly fit: Music['fit'];
  readonly gainDb: number;
  readonly fadeOutMs: number;
  readonly duckDb: number;
}

/** What encode's reel encoder takes, by shape. */
export interface EncoderRequest {
  analysis: Analysis;
  timeline: Timeline;
  outPath: string;
  canvas?: Canvas;
  music?: ResolvedMusic;
  sfx?: readonly Sfx[];
  voice?: VoiceRequest;
  onWarning?: (warning: SourceWarning) => void;
  heldRanges?: readonly TimeRange[];
  onProgress?: ProgressFn;
  signal?: AbortSignal;
}

interface EncoderEngine<Sink> extends BrollSoundEngine {
  openReelEncoder(req: EncoderRequest): Promise<Result<Sink, EngineError>>;
}

/**
 * The encoder's progress and cancel wiring. The encoder's own 'encode' progress is not passed
 * on: render's frames already report it, and two sources for one percentage would make it jump
 * back and forth, so only its other stages (the loudness pass, done) go through.
 */
function encoderOptions(req: RenderRequest): { onProgress?: ProgressFn; signal?: AbortSignal } {
  const { onProgress } = req;
  return {
    ...(onProgress === undefined
      ? {}
      : {
          onProgress: (p: Parameters<ProgressFn>[0]) => {
            if (p.stage !== 'encode') onProgress(p);
          },
        }),
    ...(req.signal === undefined ? {} : { signal: req.signal }),
  };
}

/** The encoder with the plan's SFX plus the B-roll entry sounds (decision 0014). */
export async function openEncoder<Sink>(
  engines: EncoderEngine<Sink>,
  open: {
    req: RenderRequest;
    timeline: Timeline;
    shape: { canvas?: Canvas };
    music: ResolvedMusic | undefined;
    onWarning: (warning: SourceWarning) => void;
  },
): Promise<Result<Sink, EngineError>> {
  const { req, timeline, shape, music, onWarning } = open;
  const sfx = await brollEncoderSfx(engines, req);
  if (!sfx.ok) {
    return sfx;
  }
  return engines.openReelEncoder({
    analysis: req.analysis,
    timeline,
    outPath: req.outPath,
    ...shape,
    ...(sfx.value === undefined ? {} : { sfx: sfx.value }),
    ...(music === undefined ? {} : { music }),
    ...(req.voice === undefined ? {} : { voice: req.voice }),
    onWarning,
    heldRanges: heldPictureRanges(req.plan, timeline),
    ...encoderOptions(req),
  });
}
