import {
  AnalysisSchema,
  ANALYSIS_VERSION,
  engineError,
  err,
  ok,
  type Analysis,
  type EngineError,
  type Result,
} from '@reelsmith/schema';
import { findDeadAir } from '../domain/gaps.js';
import { analysisIdOf, buildMediaInfo, pickStillTimes } from '../domain/media-info.js';
import { suggestCuts } from '../domain/suggest-cuts.js';
import { DEFAULT_SETTINGS, type AnalyzeDeps, type AnalyzeSettings } from './analyze-deps.js';
import {
  locateFirst,
  speechStage,
  withSignal,
  type LocatedModel,
  type SpeechResult,
} from './speech-stage.js';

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

const ABORTED = err(engineError('ABORTED', 'Analysis was cancelled.'));
const NO_SPEECH: SpeechResult = {
  transcript: { language: 'und', model: 'none', words: [] },
  speech: [],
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
  const models = media.value.hasAudio ? await modelStage(ctx) : ok(undefined);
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
  if (cached.ok && cached.value.media.path === req.path) {
    progress('done', 100);
    return cached;
  }
  return analyseFresh({ ctx, media: media.value, models: models.value, id, dir });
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

async function modelStage({
  deps,
  settings,
  req,
}: RunContext): Promise<Result<Models, EngineError>> {
  const whisper = await locateFirst(deps.models, settings.whisperModels(req.language ?? 'auto'));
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
  const visuals = await visualStage(input);
  if (!visuals.ok) {
    return visuals;
  }
  const analysis = assemble({ input, speech: speech.value, ...visuals.value });
  const saved = await ctx.deps.store.save({ analysis, dir });
  ctx.req.onProgress?.({ stage: 'done', percent: 100 });
  return saved.ok ? ok(analysis) : saved;
}

interface Visuals {
  readonly stills: Analysis['stills'];
  readonly person: Analysis['masks']['person'];
}

/** Stills, then person masks. */
async function visualStage(input: FreshInput): Promise<Result<Visuals, EngineError>> {
  const { ctx, media, dir } = input;
  const { deps, req } = ctx;
  if (req.signal?.aborted === true) {
    return ABORTED;
  }
  req.onProgress?.({ stage: 'stills', percent: 70 });
  const stills = await deps.stills.extract({
    input: req.path,
    atMs: pickStillTimes(media.durationMs),
    outDir: `${dir}/stills`,
    ...withSignal(req.signal),
  });
  if (!stills.ok) {
    return stills;
  }
  const person = await maskStage(input);
  return person.ok ? ok({ stills: stills.value, person: person.value }) : person;
}

/** A mask failure becomes 'unavailable' plus a warning; only a cancel stops the analysis. */
async function maskStage({
  ctx,
  media,
  dir,
}: FreshInput): Promise<Result<Visuals['person'], EngineError>> {
  const { deps, req } = ctx;
  req.onProgress?.({ stage: 'masks', percent: 80 });
  const person = await deps.masker.mask({
    input: req.path,
    outDir: dir,
    media,
    ...withSignal(req.signal),
  });
  if (person.ok || person.error.code === 'ABORTED') {
    return person;
  }
  req.onWarning?.(person.error);
  req.onProgress?.({
    stage: 'masks',
    percent: 90,
    note: `Person masks unavailable (${person.error.code}): ${person.error.message}`,
  });
  return ok('unavailable');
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
  return speechStage({
    deps,
    settings: ctx.settings,
    wavPath,
    whisper: models.whisper,
    vadModel: models.vad,
    language: req.language ?? 'auto',
    durationMs: media.durationMs,
    ...withSignal(req.signal),
  });
}

interface AssembleInput {
  readonly input: FreshInput;
  readonly speech: SpeechResult;
  readonly stills: Analysis['stills'];
  readonly person: Analysis['masks']['person'];
}

/** A schema failure here is a bug in analyze, so it throws instead of returning an error. */
function assemble({ input, speech, stills, person }: AssembleInput): Analysis {
  const { media } = input;
  const { words } = speech.transcript;
  const durationMs = media.durationMs;
  const voice = speech.speech
    .map((range) => ({ startMs: range.startMs, endMs: Math.min(range.endMs, durationMs) }))
    .filter((range) => range.endMs > range.startMs);
  const deadAir = findDeadAir({ words, speech: voice, durationMs });
  return AnalysisSchema.parse({
    version: ANALYSIS_VERSION,
    id: input.id,
    createdAt: input.ctx.deps.clock.now().toISOString(),
    media,
    transcript: speech.transcript,
    speech: voice,
    suggestedCuts: suggestCuts({ words, deadAir, durationMs }),
    stills,
    masks: { person },
  });
}
