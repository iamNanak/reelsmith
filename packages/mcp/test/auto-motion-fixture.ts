import {
  buildTimeline,
  isAccentKind,
  parseEditPlan,
  toOutputMs,
  type Analysis,
  type CameraMove,
  type EditPlan,
  type TranscriptWord,
} from '@reelsmith/schema';
import type { BeatTrack } from '../src/domain/auto-motion-beats.js';
import type { MotionIntensity } from '../src/domain/auto-motion-profile.js';
import type { SoundOption } from '../src/domain/auto-motion-sound-pick.js';
import { applyAutoMotion } from '../src/domain/auto-motion.js';
import { exampleAnalysis } from './fixtures.js';

/** A 40 s talking-head script for the auto-motion tests, with its analysis and plan helpers. */
export const SCRIPT =
  'A 100-minute film just opened across China, not one actor was on set. It is called Sanxingdui, a film from Bona. Because the big screen is brutal. Even Vidu leans on 15 references. Consistency is still the fight. Every frame needs the same face, the same light. Send this to a friend who thinks it is solved.';

/** Words 700 ms apart, so the script runs about 40 s. */
export function words(): TranscriptWord[] {
  return SCRIPT.split(' ').map((text, i) => {
    const startMs = i * 700;
    return { i, text, range: { startMs, endMs: startMs + 600 }, confidence: 0.98, filler: false };
  });
}

export const WORDS = words();
export const DURATION = WORDS.length * 700;
const base = exampleAnalysis();
export const ANALYSIS: Analysis = {
  ...base,
  media: { ...base.media, durationMs: DURATION },
  transcript: { ...base.transcript, words: WORDS },
};

export function plan(over: Record<string, unknown> = {}): EditPlan {
  const parsed = parseEditPlan({
    version: 1,
    source: { kind: 'clip', path: ANALYSIS.media.path, analysisId: ANALYSIS.id },
    canvases: ['9:16'],
    style: { id: 'mural', slots: { featured: [cue('f-100', 1), cue('f-15', 37)] } },
    captions: { enabled: true, emphasis: [1, 26, 37, 43] },
    ...over,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
}

export function cue(id: string, word: number) {
  return { id, anchor: { startWord: word, endWord: word } };
}

/** A small kit like encode's: categories, peaks, and the old ids as aliases. */
export const SOUNDS: readonly SoundOption[] = [
  { id: 'whoosh-1', category: 'whoosh', peakAtMs: 85 },
  { id: 'whoosh-2', category: 'whoosh', peakAtMs: 95 },
  { id: 'swoosh-1', category: 'swoosh', peakAtMs: 185 },
  { id: 'swoosh-2', category: 'swoosh', peakAtMs: 65 },
  { id: 'impact-1', category: 'impact', peakAtMs: 55 },
  { id: 'impact-2', category: 'impact', peakAtMs: 35 },
  { id: 'pop-1', category: 'pop', peakAtMs: 5 },
  { id: 'pop-2', category: 'pop', peakAtMs: 5 },
  { id: 'whoosh', category: 'whoosh', peakAtMs: 85, aliasOf: 'whoosh-1' },
  { id: 'ding', category: 'ding', peakAtMs: 5, aliasOf: 'ding-1' },
];

export function run(
  p: EditPlan,
  intensity: MotionIntensity = 'normal',
  extra: { sounds?: readonly SoundOption[]; tracks?: readonly BeatTrack[] } = {},
): EditPlan {
  const sounds = extra.sounds ?? SOUNDS;
  return applyAutoMotion({
    plan: p,
    analysis: ANALYSIS,
    intensity,
    sounds,
    tracks: extra.tracks ?? [],
  });
}

export const moves = (p: EditPlan): CameraMove[] => p.camera?.moves ?? [];
export const bases = (p: EditPlan) => moves(p).filter((m) => !isAccentKind(m.kind));
export const accents = (p: EditPlan) => moves(p).filter((m) => isAccentKind(m.kind));

/** The longest stretch of the reel with no base move on, in output ms. */
export function longestStill(p: EditPlan): number {
  const timeline = buildTimeline(p, ANALYSIS);
  const covered = bases(p)
    .map((m) => [
      toOutputMs(timeline, m.range.startMs) ?? 0,
      toOutputMs(timeline, m.range.endMs) ?? 0,
    ])
    .sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
  let reach = 0;
  let longest = 0;
  for (const [start = 0, end = 0] of covered) {
    longest = Math.max(longest, start - reach);
    reach = Math.max(reach, end);
  }
  return Math.max(longest, timeline.durationMs - reach);
}
