import type { Timeline } from '@reelsmith/schema';
import type { ReelAudioSpec } from '../domain/reel-audio.js';
import type { PlacedSound } from '../domain/sfx-chain.js';
import {
  FALLBACK_VOICE_PEAK_DB,
  voiceMatchedGainDb,
  voicePeakDb,
  type SfxLevels,
} from '../domain/sfx-levels.js';
import { runTool, type ToolDeps } from './run-tool.js';

/** 16 kHz is enough to find a 50 ms window's peak and keeps a long clip's decode small. */
const VOICE_RATE = 16_000;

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
 * −3 dB, the same as the sounds), decoded at 16 kHz.
 */
async function decodeVoice(
  deps: ToolDeps,
  req: LevelSoundsRequest,
): Promise<Float32Array | undefined> {
  const chain = `aresample=${String(VOICE_RATE)},aformat=sample_fmts=flt:channel_layouts=stereo,pan=mono|c0=c0`;
  const args = ['-hide_banner', '-nostdin', '-v', 'error', '-i', req.audio.sourcePath];
  args.push('-map', '0:a:0', '-af', chain, '-f', 'f32le', '-');
  const options = req.signal === undefined ? {} : { signal: req.signal };
  const run = await runTool(deps, { tool: 'ffmpeg', args, options });
  if (!run.ok) return undefined;
  const bytes = run.value.stdout;
  // Copy so the floats start on a 4-byte boundary.
  return new Float32Array(new Uint8Array(bytes).buffer, 0, Math.floor(bytes.length / 4));
}

/** The voice's p95 peak over the kept words; the fallback when there is no voice to measure. */
export async function measureVoicePeak(deps: ToolDeps, req: LevelSoundsRequest): Promise<number> {
  if (!req.audio.sourceHasAudio) return FALLBACK_VOICE_PEAK_DB;
  const samples = await decodeVoice(deps, req);
  if (samples === undefined) return FALLBACK_VOICE_PEAK_DB;
  const ranges = req.timeline.words.map((word) => word.source);
  return voicePeakDb({ samples, sampleRate: VOICE_RATE, ranges }) ?? FALLBACK_VOICE_PEAK_DB;
}

/**
 * Sets each sound effect's gain against this clip's voice (sounds whose index has no peak play
 * at the plan's gain as before). Ducks nothing: the voice and music are left as they are.
 */
export async function levelSounds(deps: ToolDeps, req: LevelSoundsRequest): Promise<ReelAudioSpec> {
  const sounds = req.audio.sounds ?? [];
  if (!sounds.some((sound) => sound.level !== undefined)) return req.audio;
  const voice = await measureVoicePeak(deps, req);
  const levelled = sounds.map((sound): PlacedSound => {
    if (sound.level === undefined) return sound;
    const gainDb = voiceMatchedGainDb({
      voicePeakDb: voice,
      ...sound.level,
      planGainDb: sound.gainDb,
      ...(req.sfxLevels === undefined ? {} : { levels: req.sfxLevels }),
    });
    return { ...sound, gainDb };
  });
  return { ...req.audio, sounds: levelled };
}
