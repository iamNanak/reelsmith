import {
  engineError,
  err,
  ok,
  type Analysis,
  type EngineError,
  type Result,
  type TimeRange,
} from '@reelsmith/schema';
import { languageTag, markFillers } from '../domain/fillers.js';
import { dropHallucinations } from '../domain/hallucinations.js';
import { findModel } from '../domain/model-catalog.js';
import { normalizeWords } from '../domain/normalize-words.js';
import { tokensToWords, type RawWord } from '../domain/tokens-to-words.js';
import type { ModelStore } from '../ports/model-store.port.js';
import type { RawTranscript, TranscribeRequest } from '../ports/speech.port.js';
import type { AnalyzeDeps, AnalyzeSettings } from './analyze-deps.js';

export interface LocatedModel {
  readonly id: string;
  readonly path: string;
}

/** The first model of the list that is on disk; the error of the preferred one otherwise. */
export async function locateFirst(
  store: ModelStore,
  ids: readonly string[],
): Promise<Result<LocatedModel, EngineError>> {
  let firstError: EngineError | undefined;
  for (const id of ids) {
    const located = await store.locate(id);
    if (located.ok) {
      return ok({ id, path: located.value });
    }
    firstError ??= located.error;
  }
  return err(firstError ?? engineError('MODEL_MISSING', 'No model is configured.'));
}

export interface SpeechInput {
  readonly deps: AnalyzeDeps;
  readonly settings: AnalyzeSettings;
  readonly wavPath: string;
  readonly whisper: LocatedModel;
  readonly vadModel: LocatedModel;
  readonly language: string;
  readonly durationMs: number;
  readonly signal?: AbortSignal;
}

export interface SpeechResult {
  readonly transcript: Analysis['transcript'];
  readonly speech: TimeRange[];
}

/** Whisper and VAD in parallel, then the pure word pipeline. */
export async function speechStage(input: SpeechInput): Promise<Result<SpeechResult, EngineError>> {
  const [transcribed, detected] = await Promise.all([
    input.deps.transcriber.transcribe(transcribeRequest(input)),
    input.deps.vad.detect({
      wavPath: input.wavPath,
      modelPath: input.vadModel.path,
      ...withSignal(input.signal),
    }),
  ]);
  if (!transcribed.ok) {
    return transcribed;
  }
  if (!detected.ok) {
    return detected;
  }
  return ok(toSpeechResult({ raw: transcribed.value, speech: detected.value, input }));
}

export function withSignal(signal: AbortSignal | undefined): { signal?: AbortSignal } {
  return signal === undefined ? {} : { signal };
}

/** Whisper's request for one WAV: English-only models get 'en', DTW and prompt from settings. */
export function transcribeRequest(input: SpeechInput): TranscribeRequest {
  const { settings, whisper } = input;
  const entry = findModel(whisper.id);
  const language = entry?.englishOnly === true ? 'en' : input.language;
  const prompt = language === 'en' ? settings.englishPrompt : undefined;
  const dtwPreset = settings.dtw ? entry?.dtwPreset : undefined;
  return {
    wavPath: input.wavPath,
    modelPath: whisper.path,
    language,
    ...(dtwPreset === undefined ? {} : { dtwPreset }),
    ...(prompt === undefined ? {} : { prompt }),
    ...withSignal(input.signal),
  };
}

interface Assemble {
  readonly raw: RawTranscript;
  readonly speech: TimeRange[];
  readonly input: SpeechInput;
}

function toSpeechResult({ raw, speech, input }: Assemble): SpeechResult {
  const timing = input.settings.dtw ? 'dtw' : 'offsets';
  const spoken = dropHallucinations(tokensToWords(raw.tokens, { timing }), { speech });
  return {
    transcript: transcriptOf({
      words: spoken,
      language: raw.language,
      model: input.whisper.id,
      durationMs: input.durationMs,
    }),
    speech,
  };
}

/** Cleaned whisper words → the analysis transcript: normalised, language-tagged, fillers marked. */
export function transcriptOf(input: {
  readonly words: readonly RawWord[];
  readonly language: string;
  readonly model: string;
  readonly durationMs: number;
}): Analysis['transcript'] {
  const normalized = normalizeWords(input.words, { durationMs: input.durationMs });
  const tag = languageTag(
    input.language,
    normalized.map((word) => word.text),
  );
  return { language: tag, model: input.model, words: markFillers(normalized, tag) };
}
