import { ok, type EngineError, type Result } from '@reelsmith/schema';
import type { ReelAudioSpec } from '../domain/reel-audio.js';
import { makeupGainDb } from '../domain/voice-chain.js';
import { measureVoice } from './measure-loudness.js';
import type { ToolDeps } from './run-tool.js';

/**
 * With a voice clean-up, measures the voice alone before and after it and sets the makeup
 * gain that keeps its loudness, so music sits under it exactly as it would without the
 * clean-up. Two audio-only passes of about a second each; nothing to do otherwise.
 */
export async function levelVoice(
  deps: ToolDeps,
  spec: ReelAudioSpec,
  signal?: AbortSignal,
): Promise<Result<ReelAudioSpec, EngineError>> {
  const enhance = spec.voice?.enhance;
  if (enhance === undefined || !spec.sourceHasAudio) return ok(spec);
  const dry = await measureVoice(deps, { ...spec, voice: {} }, signal);
  if (!dry.ok) return dry;
  const wet = await measureVoice(deps, { ...spec, voice: { enhance } }, signal);
  if (!wet.ok) return wet;
  const makeupDb = makeupGainDb({ dry: dry.value.inputI, wet: wet.value.inputI });
  return ok({ ...spec, voice: { ...spec.voice, makeupDb } });
}
