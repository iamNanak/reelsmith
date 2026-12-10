import {
  AnalysisSchema,
  ANALYSIS_VERSION,
  ok,
  type Analysis,
  type Cut,
  type EngineError,
  type Result,
  type TimeRange,
} from '@reelsmith/schema';
import { findDeadAir } from '../domain/gaps.js';
import { analysisIdOf, buildMediaInfo, isLongSource } from '../domain/media-info.js';
import type { PartStore } from '../ports/parts.port.js';
import { DEFAULT_SETTINGS, type AnalyzeDeps, type AnalyzeSettings } from './analyze-deps.js';
import { cutStage } from './cut-stage.js';
import { longSpeechStage } from './long-speech-stage.js';
import { checkCachedMask } from './mask-stage.js';
import {
  locateFirst,
  speechStage,
  withSignal,
  type LocatedModel,
  type SpeechResult,
} from './speech-stage.js';
import { longVisualStage, visualStage, type Visuals } from './visual-stage.js';

export type ProgressFn = (p: { stage: string; percent: number; note?: string }) => void;

export interface AnalyzeRequest {
  /** Absolute, already resolved by mcp. */
  readonly path: string;
  /** The analysis is written to `<workDir>/<analysisId>/`. */
  readonly workDir: string;
  /** Whisper language code or 'auto' (default). */
  readonly language?: string;
  readonly onProgress?: ProgressFn;
  /** Problems that did not stop the analysis, e.g. person masks could not be made. */
  readonly onWarning?: (warning: EngineError) => void;
  readonly signal?: AbortSignal;
}

export interface Analyzer {
  analyzeClip(req: AnalyzeRequest): Promise<Result<Analysis, EngineError>>;
}

const NO_SPEECH: SpeechResult = {
  transcript: { language: 'und', model: 'none', words: [] },
  speech: [],
};

/** Without a part store a long run keeps nothing between runs (tests, fake mode). */
const NO_PARTS: PartStore = {
  read: () => Promise.resolve(undefined),
  write: () => Promise.resolve(),
  remove: () => Promise.resolve(),
};

interface Models {
  readonly whisper: LocatedModel;
  readonly vad: LocatedModel;
}

/** probe → models → speech (whisper ∥ VAD) → cuts → stills → masks → assemble → save. */
export function createAnalyzer(deps: AnalyzeDeps): Analyzer {
  const settings: AnalyzeSettings = { ...DEFAULT_SETTINGS, ...deps.settings };
  return { analyzeClip: (req) => run({ deps, settings, req }) };
}

interface RunContext {
  readonly deps: AnalyzeDeps;
  readonly settings: AnalyzeSettings;
  readonly req: AnalyzeRequest;
}

async function run(ctx: RunContext): Promise<Result<Analysis, EngineError>> {
  const { deps, req } = ctx;
  const progress = (stage: string, percent: number) => req.onProgress?.({ stage, percent });
  progress('probe', 0);
  const media = await probeStage(ctx);
  if (!media.ok) {
    return media;
  }
  const long = isLongSource(media.value.durationMs);
  const models = media.value.hasAudio ? await modelStage(ctx, long) : ok(undefined);
  if (!models.ok) {
    return models;
  }
  const id = analysisIdOf({
    sha256: media.value.sha256,
    model: models.value?.whisper.id ?? 'none',
    pipelineVersion: ctx.settings.pipelineVersion,
  });
  const dir = `${req.workDir}/${id}`;
  const cached = await deps.store.load({ id, dir });
  if (cached.ok && isReusable(cached.value, ctx)) {
    const checked = await checkCachedMask({ deps, req, cached: cached.value, dir });
    if (checked.ok) progress('done', 100);
    return checked;
  }
  return analyseFresh({ ctx, media: media.value, models: models.value, id, dir });
}

/**
 * A cached analysis is reused for the same path, unless it lacks a now-wired face track. A long
 * source never has one: its clips get theirs when they are cut out (clip_to_plan).
 */
function isReusable(cached: Analysis, { deps, req }: RunContext): boolean {
  const faced =
    deps.faces === undefined || cached.faces !== undefined || isLongSource(cached.media.durationMs);
  return cached.media.path === req.path && faced;
}

async function probeStage({
  deps,
  req,
}: RunContext): Promise<Result<Analysis['media'], EngineError>> {
  const signal = withSignal(req.signal);
  const file = await deps.files.inspect({ path: req.path, ...signal });
  if (!file.ok) {
    return file;
  }
  const facts = await deps.probe.probe({ path: req.path, ...signal });
  if (!facts.ok) {
    return facts;
  }
  return buildMediaInfo({ path: req.path, facts: facts.value, file: file.value });
}

async function modelStage(
  { deps, settings, req }: RunContext,
  long: boolean,
): Promise<Result<Models, EngineError>> {
  const pick = long ? settings.longWhisperModels : settings.whisperModels;
  const whisper = await locateFirst(deps.models, pick(req.language ?? 'auto'));
  if (!whisper.ok) {
    return whisper;
  }
  const vad = await locateFirst(deps.models, settings.vadModels);
  return vad.ok ? ok({ whisper: whisper.value, vad: vad.value }) : vad;
}

interface FreshInput {
  readonly ctx: RunContext;
  readonly media: Analysis['media'];
  readonly models: Models | undefined;
  readonly id: string;
  readonly dir: string;
}

async function analyseFresh(input: FreshInput): Promise<Result<Analysis, EngineError>> {
  const { ctx, dir } = input;
  const speech = await runSpeech(input);
  if (!speech.ok) {
    return speech;
  }
  const { req } = ctx;
  const cuts = await runCuts(input, speech.value);
  if (!cuts.ok) {
    return cuts;
  }
  const stage = isLongSource(input.media.durationMs) ? longVisualStage : visualStage;
  const visuals = await stage({
    deps: ctx.deps,
    path: req.path,
    media: input.media,
    dir,
    ...(req.onProgress ? { onProgress: req.onProgress } : {}),
    ...(req.onWarning ? { onWarning: req.onWarning } : {}),
    ...withSignal(req.signal),
  });
  if (!visuals.ok) {
    return visuals;
  }
  const analysis = assemble({
    input,
    speech: speech.value,
    cuts: cuts.value.cuts,
    visuals: visuals.value,
  });
  const saved = await ctx.deps.store.save({ analysis, dir });
  const notes = saved.ok ? await ctx.deps.store.saveNotes({ notes: cuts.value.notes, dir }) : saved;
  req.onProgress?.({ stage: 'done', percent: 100 });
  return notes.ok ? ok(analysis) : notes;
}

/** Voice ranges clipped to the clip; whisper's VAD can run a little past the end. */
function voiceOf(speech: SpeechResult, durationMs: number): TimeRange[] {
  return speech.speech
    .map((range) => ({ startMs: range.startMs, endMs: Math.min(range.endMs, durationMs) }))
    .filter((range) => range.endMs > range.startMs);
}

function runCuts(input: FreshInput, speech: SpeechResult): ReturnType<typeof cutStage> {
  const { ctx, media, models, dir } = input;
  const { words } = speech.transcript;
  const durationMs = media.durationMs;
  ctx.req.onProgress?.({ stage: 'cuts', percent: 40 });
  return cutStage({
    deps: ctx.deps,
    settings: ctx.settings,
    words,
    deadAir: findDeadAir({ words, speech: voiceOf(speech, durationMs), durationMs }),
    durationMs,
    language: speech.transcript.language,
    // A long source is transcribed in parts and has no audio.wav to read voice edges from.
    ...(isLongSource(durationMs) ? { long: true } : {}),
    ...(models === undefined || isLongSource(durationMs)
      ? {}
      : { audio: { wavPath: `${dir}/audio.wav`, whisper: models.whisper } }),
    dir,
    ...(ctx.req.onWarning ? { onWarning: ctx.req.onWarning } : {}),
    ...withSignal(ctx.req.signal),
  });
}

async function runSpeech({
  ctx,
  media,
  models,
  dir,
}: FreshInput): Promise<Result<SpeechResult, EngineError>> {
  const { deps, req } = ctx;
  if (models === undefined) {
    return ok(NO_SPEECH);
  }
  const speechInput = {
    deps,
    settings: ctx.settings,
    whisper: models.whisper,
    vadModel: models.vad,
    language: req.language ?? 'auto',
    durationMs: media.durationMs,
    ...withSignal(req.signal),
  };
  if (isLongSource(media.durationMs)) {
    const parts = deps.parts ?? NO_PARTS;
    const progress = req.onProgress ? { onProgress: req.onProgress } : {};
    return longSpeechStage({ ...speechInput, source: req.path, dir, parts, ...progress });
  }
  const wavPath = `${dir}/audio.wav`;
  req.onProgress?.({ stage: 'audio', percent: 10 });
  const audio = await deps.audio.extract({
    input: req.path,
    output: wavPath,
    ...withSignal(req.signal),
  });
  if (!audio.ok) {
    return audio;
  }
  req.onProgress?.({ stage: 'transcribe', percent: 20 });
  return speechStage({ ...speechInput, wavPath });
}

interface AssembleInput {
  readonly input: FreshInput;
  readonly speech: SpeechResult;
  readonly cuts: readonly Cut[];
  readonly visuals: Visuals;
}

/** A schema failure here is a bug in analyze, so it throws instead of returning an error. */
function assemble({ input, speech, cuts, visuals }: AssembleInput): Analysis {
  const { media } = input;
  return AnalysisSchema.parse({
    version: ANALYSIS_VERSION,
    id: input.id,
    createdAt: input.ctx.deps.clock.now().toISOString(),
    media,
    transcript: speech.transcript,
    speech: voiceOf(speech, media.durationMs),
    suggestedCuts: cuts,
    stills: visuals.stills,
    masks: { person: visuals.person },
    ...(visuals.faces === undefined ? {} : { faces: visuals.faces }),
  });
}
