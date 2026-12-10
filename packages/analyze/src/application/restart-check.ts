import {
  ok,
  type EngineError,
  type Result,
  type TimeRange,
  type TranscriptWord,
} from '@reelsmith/schema';
import { markFillers } from '../domain/fillers.js';
import {
  findHiddenRestarts,
  longWordNotes,
  restartPieces,
  type HeardPart,
  type RestartNote,
} from '../domain/hidden-restarts.js';
import { findModel } from '../domain/model-catalog.js';
import { slicePcm, type Pcm } from '../domain/pcm.js';
import type { CutProposal } from '../domain/suggest-cuts.js';
import { tokensToWords } from '../domain/tokens-to-words.js';
import { voicedMs, type VoiceLevels } from '../domain/voice-levels.js';
import type { PcmFiles } from '../ports/media.port.js';
import type { Transcriber } from '../ports/speech.port.js';
import type { LocatedModel } from './speech-stage.js';

/** Room around each part, as subcheck.py cuts it. */
const PAD_BEFORE_MS = 50;
const PAD_AFTER_MS = 80;
/** whisper-cli skips audio under 1 s, so short parts are padded with silence. */
const MIN_SLICE_MS = 1100;
/** About a minute of extra whisper runs; past this the check is skipped and says so. */
export const MAX_RESTART_PARTS = 120;

export interface RestartCheckInput {
  readonly files: PcmFiles;
  readonly transcriber: Transcriber;
  readonly pcm: Pcm;
  readonly levels: VoiceLevels;
  readonly thresholdDb: number;
  readonly kept: readonly TimeRange[];
  readonly words: readonly TranscriptWord[];
  readonly durationMs: number;
  readonly whisper: LocatedModel;
  /** Transcript language tag, e.g. "en" or "hi-Latn". */
  readonly language: string;
  readonly dir: string;
  readonly signal?: AbortSignal;
}

export interface RestartCheckResult {
  readonly proposals: readonly CutProposal[];
  readonly notes: readonly RestartNote[];
  /** Parts transcribed on their own. */
  readonly partsHeard?: number;
  readonly skipped?: string;
}

/**
 * Splits each kept piece at its pauses and transcribes every part on its own: whole-file
 * whisper merges a quick restart into one clean sentence, a part on its own does not.
 */
export async function restartCheck(
  input: RestartCheckInput,
): Promise<Result<RestartCheckResult, EngineError>> {
  const keptWords = input.words.filter((word) =>
    input.kept.some((r) => word.range.startMs >= r.startMs && word.range.endMs <= r.endMs),
  );
  const longWords = longWordNotes(keptWords, (within) => voicedMs({ ...input, within }));
  const pieces = restartPieces(input);
  const count = pieces.reduce((sum, piece) => sum + piece.parts.length, 0);
  if (count > MAX_RESTART_PARTS) {
    const skipped = `${String(count)} parts to re-transcribe, over the ${String(MAX_RESTART_PARTS)} limit.`;
    return ok({ proposals: [], notes: longWords, skipped });
  }
  const heard: HeardPart[][] = [];
  for (const piece of pieces) {
    const parts = await hearAll(input, piece.parts);
    if (!parts.ok) return parts;
    heard.push(parts.value);
  }
  const found = findHiddenRestarts({
    pieces: heard,
    words: input.words,
    durationMs: input.durationMs,
  });
  return ok({
    proposals: found.proposals,
    notes: [...found.notes, ...longWords],
    partsHeard: count,
  });
}

async function hearAll(
  input: RestartCheckInput,
  ranges: readonly TimeRange[],
): Promise<Result<HeardPart[], EngineError>> {
  const path = `${input.dir}/restart-part.wav`;
  const parts: HeardPart[] = [];
  try {
    for (const range of ranges) {
      const part = await hear({ input, range, path });
      if (!part.ok) return part;
      parts.push(part.value);
    }
    return ok(parts);
  } finally {
    await input.files.remove({ path });
  }
}

interface HearRequest {
  readonly input: RestartCheckInput;
  readonly range: TimeRange;
  readonly path: string;
}

async function hear({ input, range, path }: HearRequest): Promise<Result<HeardPart, EngineError>> {
  const sliceFrom = Math.max(0, range.startMs - PAD_BEFORE_MS);
  const slice = slicePcm(input.pcm, {
    range: { startMs: sliceFrom, endMs: range.endMs + PAD_AFTER_MS },
    minMs: MIN_SLICE_MS,
  });
  const written = await input.files.write({ path, pcm: slice });
  if (!written.ok) return written;
  const raw = await input.transcriber.transcribe({
    wavPath: path,
    modelPath: input.whisper.path,
    language: whisperLanguage(input),
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  });
  if (!raw.ok) return raw;
  const words = tokensToWords(raw.value.tokens).map((word, i) => ({
    i,
    text: word.text,
    range: { startMs: sliceFrom + word.startMs, endMs: sliceFrom + word.endMs },
    confidence: word.confidence,
    filler: false,
  }));
  return ok({ range, words: markFillers(words, input.language) });
}

function whisperLanguage({ whisper, language }: RestartCheckInput): string {
  if (findModel(whisper.id)?.englishOnly === true) return 'en';
  const base = language.split('-')[0] ?? '';
  return base.length < 2 || base === 'und' ? 'auto' : base;
}
