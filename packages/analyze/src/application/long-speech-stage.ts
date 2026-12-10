import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import {
  chunkPath,
  chunkRecord,
  readChunkRecord,
  type ChunkRecord,
} from '../domain/chunk-record.js';
import { clipToOwned, ownedRange, planChunks, type ChunkWindow } from '../domain/chunks.js';
import { union } from '../domain/gaps.js';
import { dropHallucinations } from '../domain/hallucinations.js';
import { mergeChunkWords } from '../domain/seam-merge.js';
import { tokensToWords } from '../domain/tokens-to-words.js';
import type { PartStore } from '../ports/parts.port.js';
import {
  transcribeRequest,
  transcriptOf,
  withSignal,
  type SpeechInput,
  type SpeechResult,
} from './speech-stage.js';

type ProgressFn = (p: { stage: string; percent: number; note?: string }) => void;

export interface LongSpeechInput extends Omit<SpeechInput, 'wavPath'> {
  /** The source video; each chunk's audio is cut from it. */
  readonly source: string;
  /** The analysis folder: chunk WAVs (deleted when done) and chunk JSONs go in `chunks/`. */
  readonly dir: string;
  readonly parts: PartStore;
  readonly onProgress?: ProgressFn;
}

/** Transcription runs between these job percentages. */
const FROM_PERCENT = 20;
const TO_PERCENT = 65;

/**
 * A long source, chunk by chunk: one 10-minute WAV at a time (memory stays flat), whisper and
 * VAD on it, words saved per chunk (a stopped run resumes), then joined across the seams.
 * The language whisper detects in the first chunk is kept for the rest.
 */
export async function longSpeechStage(
  input: LongSpeechInput,
): Promise<Result<SpeechResult, EngineError>> {
  const windows = planChunks(input.durationMs);
  const records: ChunkRecord[] = [];
  let language = input.language;
  for (const window of windows) {
    if (input.signal?.aborted === true)
      return err(engineError('ABORTED', 'Analysis was cancelled.'));
    const share = (TO_PERCENT - FROM_PERCENT) / windows.length;
    input.onProgress?.({
      stage: `transcribe ${String(window.index + 1)}/${String(windows.length)}`,
      percent: FROM_PERCENT + share * window.index,
    });
    const record = await chunkStage({ ...input, language }, window);
    if (!record.ok) return record;
    records.push(record.value);
    if (language === 'auto') language = record.value.language;
  }
  return ok(joinChunks(records, windows, input));
}

async function chunkStage(
  input: LongSpeechInput,
  window: ChunkWindow,
): Promise<Result<ChunkRecord, EngineError>> {
  const jsonPath = chunkPath(input.dir, window.index, 'json');
  const model = input.whisper.id;
  const saved = readChunkRecord(await input.parts.read(jsonPath), { window, model });
  if (saved !== undefined) return ok(saved);
  const wavPath = chunkPath(input.dir, window.index, 'wav');
  const audio = await input.deps.audio.extract({
    input: input.source,
    output: wavPath,
    range: { startMs: window.startMs, endMs: window.endMs },
    ...withSignal(input.signal),
  });
  if (!audio.ok) return audio;
  const heard = await hearChunk({ ...input, wavPath }, window);
  await input.parts.remove(wavPath);
  if (!heard.ok) return heard;
  await input.parts.write(jsonPath, heard.value);
  return heard;
}

/**
 * Whisper and VAD on one chunk's WAV, shifted to source time. No text context between windows:
 * on a 10-minute chunk one hallucination otherwise repeats to the chunk's end (measured: 340 s
 * of "[NON-ENGLISH SPEECH]" after a Hindi stretch with whisper-base.en).
 */
async function hearChunk(
  input: SpeechInput,
  window: ChunkWindow,
): Promise<Result<ChunkRecord, EngineError>> {
  const [transcribed, detected] = await Promise.all([
    input.deps.transcriber.transcribe({ ...transcribeRequest(input), maxContext: 0 }),
    input.deps.vad.detect({
      wavPath: input.wavPath,
      modelPath: input.vadModel.path,
      ...withSignal(input.signal),
    }),
  ]);
  if (!transcribed.ok) return transcribed;
  if (!detected.ok) return detected;
  const shift = <T extends { startMs: number; endMs: number }>(item: T): T => ({
    ...item,
    startMs: item.startMs + window.startMs,
    endMs: item.endMs + window.startMs,
  });
  const timing = input.settings.dtw ? 'dtw' : 'offsets';
  const speech = detected.value.map(shift);
  const words = tokensToWords(transcribed.value.tokens, { timing }).map(shift);
  return ok(
    chunkRecord({
      window,
      model: input.whisper.id,
      language: transcribed.value.language,
      words: dropHallucinations(words, { speech }),
      speech,
    }),
  );
}

function joinChunks(
  records: readonly ChunkRecord[],
  windows: readonly ChunkWindow[],
  input: LongSpeechInput,
): SpeechResult {
  const words = mergeChunkWords(records.map((r) => ({ window: r.window, words: r.words })));
  const speech = union(records.flatMap((r, k) => clipToOwned(r.speech, ownedRange(windows, k))));
  return {
    transcript: transcriptOf({
      words,
      language: records[0]?.language ?? input.language,
      model: input.whisper.id,
      durationMs: input.durationMs,
    }),
    speech,
  };
}
