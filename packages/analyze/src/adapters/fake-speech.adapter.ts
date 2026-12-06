import {
  engineError,
  err,
  ok,
  type EngineError,
  type Result,
  type TimeRange,
} from '@reelsmith/schema';
import type {
  RawTranscript,
  TranscribeRequest,
  Transcriber,
  VoiceActivityDetector,
} from '../ports/speech.port.js';

export interface FakeSpeechOptions {
  readonly transcript: RawTranscript;
  readonly speech: readonly TimeRange[];
  /** Model paths that "exist". */
  readonly models: readonly string[];
}

export interface FakeSpeech {
  readonly transcriber: Transcriber;
  readonly vad: VoiceActivityDetector;
  /** Every transcribe request, for assertions. */
  readonly requests: readonly TranscribeRequest[];
}

function guard(
  modelPath: string,
  models: readonly string[],
  signal: AbortSignal | undefined,
): Result<never, EngineError> | undefined {
  if (signal?.aborted === true) {
    return err(engineError('ABORTED', 'Analysis was cancelled.'));
  }
  return models.includes(modelPath)
    ? undefined
    : err(engineError('MODEL_MISSING', `No model at ${modelPath}.`));
}

/** Canned whisper and VAD results for tests and the mcp fake container. */
export function createFakeSpeech({ transcript, speech, models }: FakeSpeechOptions): FakeSpeech {
  const requests: TranscribeRequest[] = [];
  return {
    requests,
    transcriber: {
      transcribe: (req) => {
        requests.push(req);
        return Promise.resolve(guard(req.modelPath, models, req.signal) ?? ok(transcript));
      },
    },
    vad: {
      detect: ({ modelPath, signal }) =>
        Promise.resolve(
          guard(modelPath, models, signal) ?? ok(speech.map((range) => ({ ...range }))),
        ),
    },
  };
}
