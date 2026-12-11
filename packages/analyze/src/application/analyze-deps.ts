import {
  DEFAULT_EDGES,
  DEFAULT_TIGHTEN,
  type EdgeOptions,
  type TightenOptions,
} from '../domain/voice-edges.js';
import { VOICE_THRESHOLD_DB } from '../domain/voice-levels.js';
import type { FaceTracker } from '../ports/face.port.js';
import type { ModelStore } from '../ports/model-store.port.js';
import type { PartStore } from '../ports/parts.port.js';
import type {
  AudioExtractor,
  FileInspector,
  MediaProbe,
  PcmFiles,
  StillExtractor,
} from '../ports/media.port.js';
import type { Transcriber, VoiceActivityDetector } from '../ports/speech.port.js';
import type { AnalysisStore, Clock, Masker } from '../ports/support.port.js';

/** Everything analyzeClip needs; wired in the composition root (mcp container). */
export interface AnalyzeDeps {
  readonly probe: MediaProbe;
  readonly files: FileInspector;
  readonly audio: AudioExtractor;
  readonly transcriber: Transcriber;
  readonly vad: VoiceActivityDetector;
  readonly stills: StillExtractor;
  readonly masker: Masker;
  /** Face track for camera moves (Phase 2). Left out: the analysis has no `faces` field. */
  readonly faces?: FaceTracker;
  /** Reads the extracted audio for voice-set cut edges and the hidden-restart check. Left out: neither runs. */
  readonly pcm?: PcmFiles;
  readonly models: ModelStore;
  readonly store: AnalysisStore;
  readonly clock: Clock;
  /** Per-chunk results of a long source, so a stopped run resumes; none keeps nothing. */
  readonly parts?: PartStore;
  readonly settings?: Partial<AnalyzeSettings>;
}

export interface AnalyzeSettings {
  /** Bump when analysis output changes for the same clip and model; part of the id. */
  readonly pipelineVersion: number;
  /** Whisper models to try, best first, for the requested language ('auto', 'en', …). */
  readonly whisperModels: (language: string) => readonly string[];
  /** The same for a source longer than a reel: the fastest good model first. */
  readonly longWhisperModels: (language: string) => readonly string[];
  readonly vadModels: readonly string[];
  /** Word starts from DTW. Off: on whisper-cli 1.9.5 DTW lags speech by 350–1080 ms (D2). */
  readonly dtw: boolean;
  /** Initial prompt for English; off until D2 human labels show it is precise (D2). */
  readonly englishPrompt?: string;
  /** Re-transcribe kept pieces split at pauses to catch restarts whisper merged away. */
  readonly restartCheck: boolean;
  /** Voice level where speech starts and stops, in dBFS (raised over a loud noise floor). */
  readonly voiceThresholdDb: number;
  readonly edges: EdgeOptions;
  readonly tighten: TightenOptions;
}

/** Defaults from spike D2 (docs/decisions/0004-whisper-timing.md). */
export const DEFAULT_SETTINGS: AnalyzeSettings = {
  // 2: person masks (Apple Vision) are written; v1 analyses always said 'unavailable'.
  // 3: best take per sentence, hidden restarts and voice-set cut edges change suggestedCuts.
  pipelineVersion: 3,
  whisperModels: (language) =>
    language === 'en'
      ? ['whisper-base.en', 'whisper-small', 'whisper-base']
      : ['whisper-small', 'whisper-base'],
  // base.en runs a minute of speech in about 2 s on an M3 Pro; small takes about 3 times that.
  longWhisperModels: (language) =>
    language === 'en'
      ? ['whisper-base.en', 'whisper-small', 'whisper-base']
      : ['whisper-base', 'whisper-small'],
  vadModels: ['silero-vad-v6.2.0', 'silero-vad-v5.1.2'],
  dtw: false,
  restartCheck: true,
  voiceThresholdDb: VOICE_THRESHOLD_DB,
  edges: DEFAULT_EDGES,
  tighten: DEFAULT_TIGHTEN,
};
