import { readFile, rm } from 'node:fs/promises';
import {
  engineError,
  err,
  ok,
  type EngineError,
  type Result,
  type TimeRange,
} from '@reelsmith/schema';
import { union } from '../domain/gaps.js';
import type { ProcessRunner } from '@reelsmith/platform';
import type {
  TranscribeRequest,
  Transcriber,
  VoiceActivityDetector,
} from '../ports/speech.port.js';
import { isFile, toolError, WHISPER_INSTALL } from './tool-error.js';
import { parseWhisperJson } from './whisper-json.js';

export interface WhisperDeps {
  readonly runner: ProcessRunner;
  readonly whisperCli?: string;
  readonly vadTool?: string;
}

async function precheck(
  modelPath: string,
  signal: AbortSignal | undefined,
): Promise<Result<never, EngineError> | undefined> {
  if (signal?.aborted === true) {
    return err(engineError('ABORTED', 'Analysis was cancelled.'));
  }
  return (await isFile(modelPath))
    ? undefined
    : err(engineError('MODEL_MISSING', `No model file at ${modelPath}.`));
}

export function whisperArgs(req: TranscribeRequest, outBase: string): string[] {
  const args = [
    '-m',
    req.modelPath,
    '-f',
    req.wavPath,
    '-l',
    req.language,
    '-ojf',
    '-of',
    outBase,
    '-np',
  ];
  if (req.dtwPreset !== undefined) {
    // DTW timing is silently skipped while flash attention is on (whisper.cpp 1.9.5).
    args.push('-nfa', '--dtw', req.dtwPreset);
  }
  if (req.prompt !== undefined) {
    args.push('--prompt', req.prompt);
  }
  if (req.maxContext !== undefined) {
    args.push('-mc', String(req.maxContext));
  }
  return args;
}

const whisperContext = {
  tool: 'whisper-cli',
  install: WHISPER_INSTALL,
  exitCode: 'TRANSCRIBE_FAILED',
  exitMessage: 'whisper-cli failed.',
};

/** whisper-cli with full JSON output, read back as raw bytes. */
export function createWhisperTranscriber({
  runner,
  whisperCli = 'whisper-cli',
}: WhisperDeps): Transcriber {
  return {
    async transcribe(req) {
      const blocked = await precheck(req.modelPath, req.signal);
      if (blocked !== undefined) {
        return blocked;
      }
      const outBase = `${req.wavPath}.whisper`;
      const run = await runner.run(
        { file: whisperCli, args: whisperArgs(req, outBase) },
        req.signal ? { signal: req.signal } : {},
      );
      if (!run.ok) {
        return err(toolError(run.error, whisperContext));
      }
      const text = await readFile(`${outBase}.json`, 'latin1').catch(() => undefined);
      await rm(`${outBase}.json`, { force: true });
      const transcript = text === undefined ? undefined : parseWhisperJson(text, req.language);
      return transcript === undefined
        ? err(engineError('TRANSCRIBE_FAILED', 'whisper-cli wrote no readable JSON.'))
        : ok(transcript);
    },
  };
}

const SEGMENT_LINE = /start\s*=\s*([\d.]+)\s*,\s*end\s*=\s*([\d.]+)/;

/** Parses "Speech segment N: start = 77.00, end = 2582.00" lines (centiseconds). */
export function parseVadSegments(stdout: string): TimeRange[] {
  const ranges = stdout
    .split('\n')
    .map((line) => SEGMENT_LINE.exec(line))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => ({
      startMs: Math.round(Number(match[1]) * 10),
      endMs: Math.round(Number(match[2]) * 10),
    }))
    .filter((range) => range.endMs > range.startMs);
  return union(ranges);
}

/** whisper-vad-speech-segments (Silero) → speech ranges. */
export function createWhisperVad({
  runner,
  vadTool = 'whisper-vad-speech-segments',
}: WhisperDeps): VoiceActivityDetector {
  return {
    async detect({ wavPath, modelPath, signal }) {
      const blocked = await precheck(modelPath, signal);
      if (blocked !== undefined) {
        return blocked;
      }
      const args = ['-vm', modelPath, '-f', wavPath, '-np'];
      const run = await runner.run({ file: vadTool, args }, signal ? { signal } : {});
      if (!run.ok) {
        return err(
          toolError(run.error, {
            ...whisperContext,
            tool: 'whisper-vad-speech-segments',
            exitCode: 'VAD_FAILED',
            exitMessage: 'Voice activity detection failed.',
          }),
        );
      }
      return ok(parseVadSegments(new TextDecoder().decode(run.value.stdout)));
    },
  };
}
