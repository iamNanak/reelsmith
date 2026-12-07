import type { Analysis, EditPlan } from '@reelsmith/schema';
import { billboardExample } from './billboard-example.js';

/**
 * The docs/examples billboard clip said `repeats` times in a row (9 s each), with no cuts and
 * featured words 0, 7 and 12 of every repeat, on the fixture style. 4 repeats = 36 s, so a
 * 900-frame (30 s at 30 fps) render has cues and captions all the way through.
 */
const CLIP_MS = 9000;

export function longExample(repeats: number): { plan: EditPlan; analysis: Analysis } {
  const { plan, analysis } = billboardExample();
  const base = analysis.transcript.words;
  const words = Array.from({ length: repeats }, (_, r) =>
    base.map((word) => ({
      ...word,
      i: word.i + r * base.length,
      range: { startMs: word.range.startMs + r * CLIP_MS, endMs: word.range.endMs + r * CLIP_MS },
    })),
  ).flat();
  const featured = Array.from({ length: repeats }, (_, r) =>
    [0, 7, 12].map((word) => ({
      id: `f-${String(r)}-${String(word)}`,
      anchor: { startWord: word + r * base.length, endWord: word + r * base.length },
    })),
  ).flat();
  return {
    plan: {
      ...plan,
      cuts: [],
      captions: { ...plan.captions, overrides: [] },
      style: { id: 'billboard-fixture', slots: { featured } },
    },
    analysis: {
      ...analysis,
      media: { ...analysis.media, durationMs: CLIP_MS * repeats },
      transcript: { ...analysis.transcript, words },
    },
  };
}
