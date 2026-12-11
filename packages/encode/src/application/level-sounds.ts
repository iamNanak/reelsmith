import type { Timeline } from '@reelsmith/schema';
import { K_RATE, kWeight } from '../domain/k-loudness.js';
import type { ReelAudioSpec } from '../domain/reel-audio.js';
import type { PlacedSound } from '../domain/sfx-chain.js';
import {
  FALLBACK_VOICE,
  voiceLoudnessAt,
  voiceMatchedGainDb,
  voicePeakDb,
  type SfxLevels,
  type Voice,
} from '../domain/sfx-levels.js';
import { runTool, type ToolDeps } from './run-tool.js';

export interface LevelSoundsRequest {
  readonly audio: ReelAudioSpec;
  /** Its kept words are where the voice is measured. */
  readonly timeline: Timeline;
  /** Steps under the voice by role; defaults ui −14, whoosh −12, impact −8 dB. */
  readonly sfxLevels?: Partial<SfxLevels>;
  readonly signal?: AbortSignal;
}

/**
 * The clip's voice as one channel of the stereo the reel mix makes (a mono clip is upmixed
 * −3 dB, the same as the sounds), decoded at 48 kHz for the K-weighting filter.
 */
async function decodeVoice(
  deps: ToolDeps,
  req: LevelSoundsRequest,
): Promise<Float32Array | undefined> {
  const chain = `aresample=${String(K_RATE)},aformat=sample_fmts=flt:channel_layouts=stereo,pan=mono|c0=c0`;
  const args = ['-hide_banner', '-nostdin', '-v', 'error', '-i', req.audio.sourcePath];
  args.push('-map', '0:a:0', '-af', chain, '-f', 'f32le', '-');
  const options = req.signal === undefined ? {} : { signal: req.signal };
  const run = await runTool(deps, { tool: 'ffmpeg', args, options });
  if (!run.ok) return undefined;
  const bytes = run.value.stdout;
  // Copy so the floats start on a 4-byte boundary.
  return new Float32Array(new Uint8Array(bytes).buffer, 0, Math.floor(bytes.length / 4));
}

/** The clip's voice ready to measure, or undefined when it has none to decode. */
export async function measureVoice(
  deps: ToolDeps,
  req: LevelSoundsRequest,
): Promise<Voice | undefined> {
  if (!req.audio.sourceHasAudio) return undefined;
  const samples = await decodeVoice(deps, req);
  if (samples === undefined) return undefined;
  const words = req.timeline.words.map((word) => word.source);
  return { samples, weighted: kWeight(samples), words };
}

/** What the voice is around one sound: its short-term loudness there and its p95 peak. */
function voiceAround(voice: Voice | undefined, peakDb: number | undefined, sourceMs: number) {
  if (voice === undefined)
    return { voiceLufs: FALLBACK_VOICE.lufs, voicePeakDb: FALLBACK_VOICE.peakDb };
  return {
    voiceLufs: voiceLoudnessAt(voice, sourceMs),
    voicePeakDb: peakDb ?? FALLBACK_VOICE.peakDb,
  };
}

/**
 * Sets each sound effect's gain against the voice around it (sounds whose index has no
 * loudness play at the plan's gain as before). Ducks nothing: voice and music stay as they are.
 */
export async function levelSounds(deps: ToolDeps, req: LevelSoundsRequest): Promise<ReelAudioSpec> {
  const sounds = req.audio.sounds ?? [];
  if (!sounds.some((sound) => sound.level !== undefined)) return req.audio;
  const voice = await measureVoice(deps, req);
  const peakDb = voice === undefined ? undefined : voicePeakDb(voice);
  const levelled = sounds.map((sound): PlacedSound => {
    if (sound.level === undefined) return sound;
    const gainDb = voiceMatchedGainDb({
      ...voiceAround(voice, peakDb, sound.sourceMs ?? 0),
      ...sound.level,
      planGainDb: sound.gainDb,
      ...(req.sfxLevels === undefined ? {} : { levels: req.sfxLevels }),
    });
    return { ...sound, gainDb };
  });
  return { ...req.audio, sounds: levelled };
}
