import type { CutDetectOptions } from '../domain/cut-detect.js';
import { DEFAULT_CUT_DETECT } from '../domain/cut-detect.js';
import type { TempoOptions } from '../domain/tempo.js';
import { DEFAULT_TEMPO } from '../domain/tempo.js';
import type { CaptionTextReader } from '../ports/caption-text.port.js';
import type {
  AudioDecoder,
  FrameSampler,
  ReelProbe,
  SceneScorer,
} from '../ports/reel-media.port.js';

export interface CloneSettings {
  /** Grey frames sampled per reel for caption placement. */
  readonly framesPerReel: number;
  /** Size every sampled frame is scaled to (one fifth of 1080×1920). */
  readonly frameWidth: number;
  readonly frameHeight: number;
  /** Frames per reel handed to the OCR reader, when one is installed. */
  readonly ocrFramesPerReel: number;
  /** PCM rate for tempo: enough for kick and hi-hat onsets, small to keep. */
  readonly sampleRate: number;
  /** Tempo reads at most this much audio per reel. */
  readonly maxAudioMs: number;
  readonly cuts: CutDetectOptions;
  readonly tempo: TempoOptions;
}

export const DEFAULT_CLONE_SETTINGS: CloneSettings = {
  framesPerReel: 16,
  frameWidth: 216,
  frameHeight: 384,
  ocrFramesPerReel: 6,
  sampleRate: 11_025,
  maxAudioMs: 180_000,
  cuts: DEFAULT_CUT_DETECT,
  tempo: DEFAULT_TEMPO,
};

export interface CloneDeps {
  readonly probe: ReelProbe;
  readonly scenes: SceneScorer;
  readonly frames: FrameSampler;
  readonly audio: AudioDecoder;
  /** Optional OCR; the default reader answers 'unavailable'. */
  readonly captionText: CaptionTextReader;
  readonly settings?: Partial<CloneSettings>;
}
