import { homedir } from 'node:os';
import { join } from 'node:path';
import type { AnalyzeDeps, AnalyzeSettings } from '../application/analyze-deps.js';
import {
  createFfmpegAudioExtractor,
  createFfmpegStillExtractor,
  createFfprobeMediaProbe,
} from './ffmpeg.adapter.js';
import { createJsonAnalysisStore, createNodeFileInspector } from './fs-files.adapter.js';
import { createFsModelStore } from './fs-model-store.adapter.js';
import { createNodeProcessRunner, findBinary } from './node-process.adapter.js';
import { createNoopMasker, createSystemClock } from './support.adapter.js';
import { createWhisperTranscriber, createWhisperVad } from './whisper.adapter.js';

/** Where models are looked for: REELSMITH_MODELS_DIR first, then Application Support. */
export function defaultModelDirs(env: NodeJS.ProcessEnv = process.env, home = homedir()): string[] {
  const fromEnv = env.REELSMITH_MODELS_DIR;
  const standard = join(home, 'Library', 'Application Support', 'Reelsmith', 'models');
  return fromEnv === undefined || fromEnv === '' ? [standard] : [fromEnv, standard];
}

export interface NodeDepsOptions {
  readonly modelDirs?: readonly string[];
  readonly settings?: Partial<AnalyzeSettings>;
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
    stills: createFfmpegStillExtractor({ runner, ffmpeg }),
    transcriber: createWhisperTranscriber({ runner, whisperCli }),
    vad: createWhisperVad({ runner, vadTool }),
    masker: createNoopMasker(),
    models: createFsModelStore({ dirs: options.modelDirs ?? defaultModelDirs() }),
    store: createJsonAnalysisStore(),
    clock: createSystemClock(),
    ...(options.settings ? { settings: options.settings } : {}),
  };
}
