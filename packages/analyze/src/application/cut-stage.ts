import {
  ok,
  type Cut,
  type EngineError,
  type Result,
  type TimeRange,
  type TranscriptWord,
} from '@reelsmith/schema';
import { findBestTakes, type TakeGroup } from '../domain/best-takes.js';
import { cutNotes, type CutNotes } from '../domain/cut-notes.js';
import type { Pcm } from '../domain/pcm.js';
import { cutProposals, finishCuts, keptRanges, tightTakeCuts } from '../domain/suggest-cuts.js';
import { snapCutEdges, tightenPauses } from '../domain/voice-edges.js';
import { levelsDb, voiceThreshold, type VoiceLevels } from '../domain/voice-levels.js';
import type { AnalyzeDeps, AnalyzeSettings } from './analyze-deps.js';
import { restartCheck, type RestartCheckResult } from './restart-check.js';
import type { LocatedModel } from './speech-stage.js';

export interface CutStageInput {
  readonly deps: AnalyzeDeps;
  readonly settings: AnalyzeSettings;
  readonly words: readonly TranscriptWord[];
  readonly deadAir: readonly TimeRange[];
  readonly durationMs: number;
  readonly language: string;
  /** The extracted audio and the model that transcribed it; absent for a clip without audio. */
  readonly audio?: { readonly wavPath: string; readonly whisper: LocatedModel };
  readonly dir: string;
  /** A long source: takes are compared once its clips are cut out, not across the whole talk. */
  readonly long?: boolean;
  readonly onWarning?: (warning: EngineError) => void;
  readonly signal?: AbortSignal;
}

export interface CutStageResult {
  readonly cuts: Cut[];
  readonly notes: CutNotes;
}

/**
 * Suggested cuts: dead air, fillers, retakes and the best take per sentence; then, when the
 * audio can be read, hidden restarts, edges set from the voice and the optional pace cuts.
 */
export async function cutStage(input: CutStageInput): Promise<Result<CutStageResult, EngineError>> {
  // Comparing every sentence with every other is quadratic: far too slow over a whole talk.
  const takes = input.long === true ? [] : findBestTakes(input.words);
  const base = cutProposals({ ...input, takes });
  const pcm = await readPcm(input);
  if (pcm === undefined) {
    return ok({ cuts: finishCuts(base, input.durationMs), notes: cutNotes({ takes }) });
  }
  const levels = levelsDb(pcm.samples, pcm.sampleRate);
  const thresholdDb = voiceThreshold(levels, input.settings.voiceThresholdDb);
  const voice = { pcm, levels, thresholdDb };
  const restarts = await runRestartCheck({
    input,
    voice,
    kept: keptRanges(finishCuts(base, input.durationMs), input.durationMs),
  });
  if (!restarts.ok) return restarts;
  const tight = tightTakeCuts(input.words, takes);
  const merged = finishCuts([...base, ...tight, ...restarts.value.proposals], input.durationMs);
  return ok(finish({ input, voice, merged, takes, restarts: restarts.value }));
}

interface Voice {
  readonly pcm: Pcm;
  readonly levels: VoiceLevels;
  readonly thresholdDb: number;
}

async function readPcm(input: CutStageInput): Promise<Pcm | undefined> {
  if (input.deps.pcm === undefined || input.audio === undefined) return undefined;
  const read = await input.deps.pcm.read({ path: input.audio.wavPath });
  if (!read.ok) input.onWarning?.(read.error);
  return read.ok ? read.value : undefined;
}

interface CheckInput {
  readonly input: CutStageInput;
  readonly voice: Voice;
  readonly kept: readonly TimeRange[];
}

/** Only ABORTED fails the analysis; any other failure skips the check and says why. */
async function runRestartCheck({
  input,
  voice,
  kept,
}: CheckInput): Promise<Result<RestartCheckResult, EngineError>> {
  const { deps, audio } = input;
  if (!input.settings.restartCheck || deps.pcm === undefined || audio === undefined) {
    return ok({ proposals: [], notes: [], skipped: 'turned off' });
  }
  if (input.words.length === 0) return ok({ proposals: [], notes: [], skipped: 'no speech' });
  const checked = await restartCheck({
    ...voice,
    files: deps.pcm,
    transcriber: deps.transcriber,
    kept,
    words: input.words,
    durationMs: input.durationMs,
    whisper: audio.whisper,
    language: input.language,
    dir: input.dir,
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  });
  if (checked.ok || checked.error.code === 'ABORTED') return checked;
  input.onWarning?.(checked.error);
  return ok({ proposals: [], notes: [], skipped: checked.error.message });
}

interface FinishInput {
  readonly input: CutStageInput;
  readonly voice: Voice;
  readonly merged: readonly Cut[];
  readonly takes: readonly TakeGroup[];
  readonly restarts: RestartCheckResult;
}

function finish({ input, voice, merged, takes, restarts }: FinishInput): CutStageResult {
  const { words, durationMs } = input;
  const { levels, thresholdDb } = voice;
  const snapped = snapCutEdges({
    cuts: merged,
    words,
    levels,
    thresholdDb,
    options: input.settings.edges,
  });
  const cuts = finishCuts(snapped, durationMs);
  const kept = keptRanges(cuts, durationMs);
  const tighten = tightenPauses({
    kept,
    words,
    levels,
    thresholdDb,
    options: input.settings.tighten,
  });
  const edgesMoved = snapped.reduce(
    (sum, cut, k) =>
      sum +
      Number(cut.range.startMs !== merged[k]?.range.startMs) +
      Number(cut.range.endMs !== merged[k]?.range.endMs),
    0,
  );
  const notes = cutNotes({
    takes,
    restarts: restarts.notes,
    tighten,
    voiceThresholdDb: thresholdDb,
    edgesMoved,
    ...(restarts.skipped === undefined ? {} : { restartCheckSkipped: restarts.skipped }),
    ...(restarts.partsHeard === undefined ? {} : { restartPartsHeard: restarts.partsHeard }),
  });
  return { cuts, notes };
}
