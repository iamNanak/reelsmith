/*
 * Sound effects set against THIS clip's voice by loudness: each hit's loudness (its active
 * part, K-weighted) sits a fixed step under the voice's short-term loudness around it, by role
 * (Ghost Editor's steps), so a dense swoosh and a short click sound equally far under the voice.
 * A ceiling keeps any hit's peak under the voice's p95 peak. The final loudness pass is one
 * linear gain, so the steps survive it.
 */
import { K_RATE, lufs, meanSquare } from './k-loudness.js';

/** How loud a sound sits: ui ticks well under the voice, impacts close to it. */
export type SfxRole = 'ui' | 'whoosh' | 'impact';

/** Each role's loudness under the voice's short-term loudness, dB. */
export type SfxLevels = Readonly<Record<SfxRole, number>>;

export const DEFAULT_SFX_LEVELS: SfxLevels = { ui: -14, whoosh: -12, impact: -8 };

const ROLE_OF: Readonly<Record<string, SfxRole>> = {
  whoosh: 'whoosh',
  swoosh: 'whoosh',
  riser: 'whoosh',
  impact: 'impact',
  pop: 'ui',
  'ui-click': 'ui',
  tick: 'ui',
  ding: 'ui',
};

/** A category the index does not know sits with the quietest role. */
export const roleOf = (category: string): SfxRole => ROLE_OF[category] ?? 'ui';

/** `audio.sfx[].gainDb`'s schema default: at it a sound plays at its role's level. */
export const PLAN_SFX_DEFAULT_GAIN_DB = -6;

/** A plain phone voice before the reel is normalised, for clips with no voice to measure. */
export const FALLBACK_VOICE = { lufs: -20, peakDb: -6 } as const;

/** BS.1770's short-term window: 3 s, centred on the hit. */
const SHORT_TERM_MS = 3000;
/** Under this the window is a pause, not speech: use the voice's overall level instead. */
const SILENT_LUFS = -50;
/**
 * Moves every hit by the same amount so their average sits where the peak-matched mix put it
 * (heard and approved on the avatar proof, 8 hits); only the spread between sounds changes.
 */
export const LOUDNESS_CALIBRATION_DB = -0.65;
const PEAK_WINDOW_MS = 50;
const MAX_GAIN_DB = 6;

/** The clip's voice: one channel of the reel's stereo mix at 48 kHz, raw and K-weighted. */
export interface Voice {
  readonly samples: Float32Array;
  readonly weighted: Float32Array;
  /** Source ranges of the kept words. */
  readonly words: readonly { readonly startMs: number; readonly endMs: number }[];
}

const at = (ms: number): number => (ms * K_RATE) / 1000;

/** Loudness of the kept words together; undefined when there are none or it is silence. */
export function wordsLoudness(voice: Voice): number | undefined {
  let sum = 0;
  let count = 0;
  for (const word of voice.words) {
    const n = Math.max(0, Math.floor(at(word.endMs)) - Math.floor(at(word.startMs)));
    sum += meanSquare(voice.weighted, at(word.startMs), at(word.endMs)) * n;
    count += n;
  }
  const value = count === 0 ? -Infinity : lufs(sum / count);
  return value < SILENT_LUFS ? undefined : value;
}

/** The voice's short-term loudness around a source moment, or its words' level in a pause. */
export function voiceLoudnessAt(voice: Voice, sourceMs: number): number {
  const half = SHORT_TERM_MS / 2;
  const value = lufs(meanSquare(voice.weighted, at(sourceMs - half), at(sourceMs + half)));
  if (value >= SILENT_LUFS) return value;
  return wordsLoudness(voice) ?? FALLBACK_VOICE.lufs;
}

/** p95 of 50 ms peak windows over the kept words, dBFS: the ceiling no hit may pass. */
export function voicePeakDb(voice: Pick<Voice, 'samples' | 'words'>): number | undefined {
  const size = at(PEAK_WINDOW_MS);
  const peaks: number[] = [];
  for (const word of voice.words) {
    const end = Math.min(voice.samples.length, Math.floor(at(word.endMs)));
    for (let i = Math.floor(at(word.startMs)); i + size <= end; i += size) {
      peaks.push(windowPeak(voice.samples, i, i + size));
    }
  }
  peaks.sort((a, b) => a - b);
  const p95 = peaks[Math.min(peaks.length - 1, Math.floor(peaks.length * 0.95))];
  return p95 === undefined || p95 <= 0 ? undefined : 20 * Math.log10(p95);
}

function windowPeak(samples: Float32Array, from: number, to: number): number {
  let peak = 0;
  for (let i = from; i < to; i += 1) peak = Math.max(peak, Math.abs(samples[i] ?? 0));
  return peak;
}

export interface LevelRequest {
  /** The voice's short-term loudness around the hit, LUFS. */
  readonly voiceLufs: number;
  readonly voicePeakDb: number;
  readonly category: string;
  /** The sound's loudness over its active part, LUFS. */
  readonly activeLufs: number;
  /** The sound's peak on one channel of the mix, dBFS. */
  readonly mixPeakDb: number;
  /** The plan's `gainDb`; its default puts the sound at its role's level. */
  readonly planGainDb: number;
  readonly levels?: Partial<SfxLevels>;
}

/**
 * The gain that puts the sound's loudness its role's step under the voice around it, plus the
 * plan's trim, but never so loud that its peak passes the voice's peak.
 */
export function voiceMatchedGainDb(req: LevelRequest): number {
  const levels = { ...DEFAULT_SFX_LEVELS, ...req.levels };
  const trim = req.planGainDb - PLAN_SFX_DEFAULT_GAIN_DB;
  const step = levels[roleOf(req.category)] + LOUDNESS_CALIBRATION_DB;
  const byLoudness = req.voiceLufs + step - req.activeLufs + trim;
  const ceiling = req.voicePeakDb - req.mixPeakDb;
  return Math.round(Math.min(MAX_GAIN_DB, byLoudness, ceiling) * 100) / 100;
}
