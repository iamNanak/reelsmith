import type {
  Analysis,
  Canvas,
  EditPlan,
  EngineError,
  Grade,
  PlanIssue,
  RenderReport,
  Result,
  Timeline,
} from '@reelsmith/schema';
import type { RenderLook } from '../../domain/render-look.js';
import type { BrollMediaMap } from '../../ports/broll-probe.port.js';
import type { ProgressFn } from '../../ports/clip-analyzer.port.js';
import type { BrollSoundEngine } from './real-reel-broll.js';
import type { EncoderRequest, SourceWarning } from './real-reel-encoder.js';

/** One emoji pop, in viz's and render's shape. */
export interface EmojiPop {
  readonly word: number;
  readonly atMs: number;
  readonly emoji: string;
}

/**
 * The engine calls this adapter joins, typed by shape so the container passes encode's and
 * render's own functions (tsc fails there if their frame ports drift apart).
 */
export interface ReelEngines<Source, Sink extends AbortableSink> extends BrollSoundEngine {
  openSourceFrames(req: {
    analysis: Analysis;
    timeline: Timeline;
    maskPath?: string;
    canvas?: Canvas;
    grade?: Grade;
    /** Auto-reframe: the crop follows the face for footage and mask alike. */
    faceTrackPath?: string;
    /** The plan's `reframe`; `center` keeps the centre crop. Absent → `face`. */
    reframe?: NonNullable<EditPlan['reframe']>;
    /** Auto colour correction from the clip's key frames, before the grade. */
    autoColour?: { strength: number };
    onWarning?: (warning: SourceWarning) => void;
    signal?: AbortSignal;
  }): Result<Source, EngineError>;
  openReelEncoder(req: EncoderRequest): Promise<Result<Sink, EngineError>>;
  /** The installed music file: MUSIC_TRACK_NOT_FOUND or ASSET_NOT_INSTALLED (with the fetch command). */
  musicPath(trackId: string): Result<string, EngineError>;
  render(req: {
    plan: EditPlan;
    analysis: Analysis;
    source: Source;
    sink: Sink;
    canvas?: Canvas;
    faceTrackPath?: string;
    /** Probed B-roll files by id; absent for a plan without B-roll. */
    broll?: BrollMediaMap;
    transitions?: NonNullable<RenderLook['transitions']>;
    emojis?: readonly EmojiPop[];
    /** "caption": pops sit at the end of their word's caption line; absent: above the captions. */
    emojiPlacement?: 'caption';
    /** Draw only these output frames (ascending, unique, inside the reel): a draft window. */
    frames?: { readonly indices: readonly number[] };
    onProgress?: ProgressFn;
    signal?: AbortSignal;
  }): Promise<Result<RenderReport, EngineError>>;
  /** viz's pickEmojiPops on the kept words, with the agent's overrides. */
  emojiPops(
    words: Timeline['words'],
    overrides: NonNullable<RenderLook['emojiOverrides']>,
  ): EmojiPop[];
  /** Render's slot checks; run first so a bad style fails before the loudness pass. */
  validateStyleSlots(plan: EditPlan, analysis: Analysis): Promise<PlanIssue[]>;
  /** analyze's `personMaskPath(analysis, workDir)`. */
  maskPath(analysis: Analysis): string | undefined;
  /** `<workDir>/<analysisId>/face-track.json` when the analysis has a face track. */
  faceTrackPath(analysis: Analysis): string | undefined;
  exists(path: string): Promise<boolean>;
  remove(path: string): Promise<void>;
}

/** The minimum mcp needs from a frame sink: abort it on any failure. */
export interface AbortableSink {
  abort(): Promise<void>;
}
