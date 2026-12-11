import { homedir } from 'node:os';
import { join } from 'node:path';
import type { AnalyzeDeps, AnalyzeSettings } from '../application/analyze-deps.js';
import { createLoudnessScanner, type LoudnessScanner } from '../application/scan-loudness.js';
import { createShotScanner, type ShotScanner } from '../application/scan-shots.js';
import { createFfmpegLoudnessDecoder, createFsLoudnessStore } from './loudness.adapter.js';
import { createFfmpegShotDetector, createFsShotStore } from './shots.adapter.js';
import {
  createFfmpegAudioExtractor,
  createFfmpegStillExtractor,
  createFfprobeMediaProbe,
} from './ffmpeg.adapter.js';
import { createJsonAnalysisStore, createNodeFileInspector } from './fs-files.adapter.js';
import { createFsModelStore } from './fs-model-store.adapter.js';
import { createFsPartStore } from './parts.adapter.js';
import {
  createNodeProcessRunner,
  createNodeWorkFs,
  defaultModelsDir,
  findBinary,
} from '@reelsmith/platform';
import { createAppleVisionMasker } from './apple-vision-masker.adapter.js';
import { createNoopMasker, createSystemClock } from './support.adapter.js';
import { findVisionHelper } from './vision-helper.js';
import { createWavPcmFiles } from './wav-pcm.adapter.js';
import { createWhisperTranscriber, createWhisperVad } from './whisper.adapter.js';

/**
 * Where models are looked for, in order: REELSMITH_MODELS_DIR, the asset store's models folder
 * (`<assets>/models`, where install_assets and models:fetch save them), then the folder older
 * versions used on macOS (`~/Library/Application Support/Reelsmith/models`).
 */
export function defaultModelDirs(env: NodeJS.ProcessEnv = process.env, home = homedir()): string[] {
  const fromEnv = env.REELSMITH_MODELS_DIR;
  const assets = defaultModelsDir({ env: { ...env, REELSMITH_MODELS_DIR: undefined }, home });
  const legacy = join(home, 'Library', 'Application Support', 'Reelsmith', 'models');
  const dirs = [...(fromEnv === undefined || fromEnv === '' ? [] : [fromEnv]), assets];
  return process.platform === 'darwin' ? [...dirs, legacy] : dirs;
}

export interface NodeDepsOptions {
  readonly modelDirs?: readonly string[];
  readonly settings?: Partial<AnalyzeSettings>;
  /** Person masks with Apple Vision (default true). False reports every clip 'unavailable'. */
  readonly masks?: boolean;
}

/**
 * Real adapters for analyzeClip, for the mcp composition root to call. Missing binaries are
 * passed by name so the first run reports TOOL_MISSING with an install hint.
 */
export async function createNodeAnalyzeDeps(options: NodeDepsOptions = {}): Promise<AnalyzeDeps> {
  const runner = createNodeProcessRunner();
  const ffmpeg = (await findBinary('ffmpeg')) ?? 'ffmpeg';
  const ffprobe = (await findBinary('ffprobe')) ?? 'ffprobe';
  const whisperCli = (await findBinary('whisper-cli')) ?? 'whisper-cli';
  const vadTool =
    (await findBinary('whisper-vad-speech-segments')) ?? 'whisper-vad-speech-segments';
  return {
    probe: createFfprobeMediaProbe({ runner, ffprobe }),
    files: createNodeFileInspector(),
    audio: createFfmpegAudioExtractor({ runner, ffmpeg }),
    stills: createFfmpegStillExtractor({ runner, ffmpeg, ffprobe }),
    transcriber: createWhisperTranscriber({ runner, whisperCli }),
    vad: createWhisperVad({ runner, vadTool }),
    masker:
      options.masks === false
        ? createNoopMasker()
        : createAppleVisionMasker({
            runner,
            ffmpeg,
            ffprobe,
            helper: await findVisionHelper(),
            fs: createNodeWorkFs(),
          }),
    pcm: createWavPcmFiles(),
    models: createFsModelStore({ dirs: options.modelDirs ?? defaultModelDirs() }),
    store: createJsonAnalysisStore(),
    clock: createSystemClock(),
    parts: createFsPartStore(),
    ...(options.settings ? { settings: options.settings } : {}),
  };
}

/** The real shot scanner: ffmpeg scdet, ffmpeg stills, shots.json on disk. */
/** The source's loudness for the clip finder; loudness.json in the analysis folder. */
export async function createNodeLoudnessScanner(): Promise<LoudnessScanner> {
  const ffmpeg = (await findBinary('ffmpeg')) ?? 'ffmpeg';
  return createLoudnessScanner({
    decoder: createFfmpegLoudnessDecoder({ runner: createNodeProcessRunner(), ffmpeg }),
    store: createFsLoudnessStore(),
  });
}

export async function createNodeShotScanner(): Promise<ShotScanner> {
  const runner = createNodeProcessRunner();
  const ffmpeg = (await findBinary('ffmpeg')) ?? 'ffmpeg';
  const ffprobe = (await findBinary('ffprobe')) ?? 'ffprobe';
  return createShotScanner({
    detector: createFfmpegShotDetector({ runner, ffmpeg }),
    stills: createFfmpegStillExtractor({ runner, ffmpeg, ffprobe }),
    store: createFsShotStore(),
    parts: createFsPartStore(),
  });
}
