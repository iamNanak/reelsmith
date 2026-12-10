/*
 * Sound effects set against THIS clip's voice (Ghost Editor's rule): the voice's peak is the
 * p95 of 50 ms peak windows over the kept words, and each hit's peak sits a fixed step under
 * it by role. The final loudness pass is one linear gain, so the steps survive it.
 */

/** How loud a sound sits: ui ticks well under the voice, impacts close to it. */
export type SfxRole = 'ui' | 'whoosh' | 'impact';

/** Each role's peak under the voice's p95 peak, dB. */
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

/** A typical voice peak after the reel is normalised, for clips with no voice to measure. */
export const FALLBACK_VOICE_PEAK_DB = -10;

const WINDOW_MS = 50;
/** p95 under this is room noise, not a voice. */
const SILENT_DB = -60;
const MAX_GAIN_DB = 6;

export interface VoiceSamples {
  /** Mono floats, one channel of the stereo the reel mix makes. */
  readonly samples: Float32Array;
  readonly sampleRate: number;
  /** Source ranges of the kept words. */
  readonly ranges: readonly { readonly startMs: number; readonly endMs: number }[];
}

function windowPeaks(voice: VoiceSamples): number[] {
  const size = Math.round((voice.sampleRate * WINDOW_MS) / 1000);
  const peaks: number[] = [];
  for (const range of voice.ranges) {
    const end = Math.min(voice.samples.length, Math.floor((range.endMs * voice.sampleRate) / 1000));
    for (
      let i = Math.floor((range.startMs * voice.sampleRate) / 1000);
      i + size <= end;
      i += size
    ) {
      let peak = 0;
      for (let j = i; j < i + size; j += 1) peak = Math.max(peak, Math.abs(voice.samples[j] ?? 0));
      peaks.push(peak);
    }
  }
  return peaks;
}

/** The voice's p95 peak in dBFS, or undefined when no kept word is long enough or it is silence. */
export function voicePeakDb(voice: VoiceSamples): number | undefined {
  const peaks = windowPeaks(voice).sort((a, b) => a - b);
  const p95 = peaks[Math.min(peaks.length - 1, Math.floor(peaks.length * 0.95))];
  if (p95 === undefined || p95 <= 0) return undefined;
  const db = 20 * Math.log10(p95);
  return db < SILENT_DB ? undefined : db;
}

export interface LevelRequest {
  readonly voicePeakDb: number;
  readonly category: string;
  readonly mixPeakDb: number;
  /** The plan's `gainDb`; its default puts the sound at its role's level. */
  readonly planGainDb: number;
  readonly levels?: Partial<SfxLevels>;
}

/** The gain that puts the sound's peak its role's step under the voice, plus the plan's trim. */
export function voiceMatchedGainDb(req: LevelRequest): number {
  const levels = { ...DEFAULT_SFX_LEVELS, ...req.levels };
  const trim = req.planGainDb - PLAN_SFX_DEFAULT_GAIN_DB;
  const gain = req.voicePeakDb + levels[roleOf(req.category)] - req.mixPeakDb + trim;
  return Math.round(Math.min(MAX_GAIN_DB, gain) * 100) / 100;
}
