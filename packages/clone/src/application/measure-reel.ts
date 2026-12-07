import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { ReelMeasurement } from '../domain/build-profile.js';
import { readCaptionBands, type ReelCaptions } from '../domain/caption-position.js';
import { detectCuts } from '../domain/cut-detect.js';
import { estimateTempo, type TempoEstimate } from '../domain/tempo.js';
import type { ReelFacts } from '../domain/media-output.js';
import type { CloneDeps, CloneSettings } from './clone-deps.js';

export interface MeasureContext {
  readonly deps: CloneDeps;
  readonly settings: CloneSettings;
  readonly signal?: AbortSignal;
}

function withSignal<T extends object>(request: T, signal: AbortSignal | undefined) {
  return signal === undefined ? request : { ...request, signal };
}

async function measureCuts(ctx: MeasureContext, path: string) {
  const scores = await ctx.deps.scenes.score(withSignal({ path }, ctx.signal));
  return scores.ok ? ok(detectCuts(scores.value, ctx.settings.cuts)) : scores;
}

async function measureCaptions(
  ctx: MeasureContext,
  path: string,
  facts: ReelFacts,
): Promise<Result<ReelCaptions, EngineError>> {
  const { framesPerReel, frameWidth, frameHeight } = ctx.settings;
  const everyMs = Math.max(1, facts.durationMs / framesPerReel);
  const request = { path, everyMs, width: frameWidth, height: frameHeight };
  const frames = await ctx.deps.frames.sample(withSignal(request, ctx.signal));
  return frames.ok ? ok(readCaptionBands(frames.value)) : frames;
}

async function measureMusic(
  ctx: MeasureContext,
  path: string,
  facts: ReelFacts,
): Promise<Result<TempoEstimate, EngineError>> {
  if (!facts.hasAudio) return ok({ present: false, periodicity: 0 });
  const { sampleRate, maxAudioMs } = ctx.settings;
  const pcm = await ctx.deps.audio.decode(
    withSignal({ path, sampleRate, maxMs: maxAudioMs }, ctx.signal),
  );
  return pcm.ok ? ok(estimateTempo(pcm.value, ctx.settings.tempo)) : pcm;
}

/** Cuts, caption bands and tempo of one reel. Any tool failure fails the reel. */
export async function measureReel(
  ctx: MeasureContext,
  path: string,
): Promise<Result<ReelMeasurement, EngineError>> {
  const facts = await ctx.deps.probe.probe(withSignal({ path }, ctx.signal));
  if (!facts.ok) return facts;
  if (!facts.value.hasVideo) {
    return err(engineError('CLIP_NO_VIDEO', `${path} has no video stream.`, 'Give a video reel.'));
  }
  const cuts = await measureCuts(ctx, path);
  if (!cuts.ok) return cuts;
  const captions = await measureCaptions(ctx, path, facts.value);
  if (!captions.ok) return captions;
  const music = await measureMusic(ctx, path, facts.value);
  if (!music.ok) return music;
  return ok({
    path,
    durationMs: facts.value.durationMs,
    cutsMs: cuts.value,
    captions: captions.value,
    music: music.value,
  });
}
