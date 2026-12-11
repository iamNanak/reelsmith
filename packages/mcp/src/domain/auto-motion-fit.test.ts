import {
  parseEditPlan,
  type Analysis,
  type EditPlan,
  type TranscriptWord,
} from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { exampleAnalysis } from '../../test/fixtures.js';
import { fitAutoMovesToVisuals } from './auto-motion-fit.js';

/** Thirty words, 700 ms apart. */
const WORDS: TranscriptWord[] = Array.from({ length: 30 }, (_, i) => ({
  i,
  text: `word${String(i)}`,
  range: { startMs: i * 700, endMs: i * 700 + 600 },
  confidence: 0.98,
  filler: false,
}));
const base = exampleAnalysis();
const ANALYSIS: Analysis = {
  ...base,
  media: { ...base.media, durationMs: 30 * 700 },
  transcript: { ...base.transcript, words: WORDS },
};

const visual = (startWord: number, endWord: number, layout: string) => ({
  id: `v-${String(startWord)}`,
  template: 'photo',
  anchor: { startWord, endWord },
  layout,
  data: { image: '/tmp/a.jpg' },
  theme: 'style-default',
});

function plan(moves: unknown[], visuals: unknown[]): EditPlan {
  const parsed = parseEditPlan({
    version: 1,
    source: { kind: 'clip', path: ANALYSIS.media.path, analysisId: ANALYSIS.id },
    canvases: ['9:16'],
    style: { id: 'mural', slots: {} },
    captions: { enabled: true, emphasis: [] },
    camera: { moves },
    visuals,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
}

const zoom = (id: string, startMs: number, endMs: number) => ({
  id,
  kind: 'zoom',
  range: { startMs, endMs },
  target: 'face',
  scale: 1.15,
});
const hit = (id: string, startMs: number) => ({
  id,
  kind: 'hit',
  range: { startMs, endMs: startMs + 400 },
  target: 'face',
  scale: 1.06,
});

describe('fitAutoMovesToVisuals', () => {
  it('trims an auto base move to its longest piece clear of a split', () => {
    // Split over words 10–14: 7000–10_400 ms.
    const out = fitAutoMovesToVisuals(
      plan([zoom('auto-cam-1', 5000, 12_000)], [visual(10, 14, 'split')]),
      ANALYSIS,
    );
    expect(out.camera?.moves.map((m) => m.range)).toEqual([{ startMs: 5000, endMs: 7000 }]);
  });

  it('drops an auto move with too little left, and an accent on a visual entrance', () => {
    const out = fitAutoMovesToVisuals(
      plan(
        [zoom('auto-cam-1', 6500, 10_000), hit('auto-cam-2', 6800), hit('auto-cam-3', 14_000)],
        [visual(10, 14, 'full-screen')],
      ),
      ANALYSIS,
    );
    expect(out.camera?.moves.map((m) => m.id)).toEqual(['auto-cam-3']);
  });

  it("never touches the user's own moves, nor a plan whose moves are clear", () => {
    const own = plan([zoom('cam-mine', 5000, 12_000)], [visual(10, 14, 'split')]);
    expect(fitAutoMovesToVisuals(own, ANALYSIS)).toBe(own);
    const clear = plan([zoom('auto-cam-1', 0, 5000)], [visual(10, 14, 'split')]);
    expect(fitAutoMovesToVisuals(clear, ANALYSIS)).toBe(clear);
  });

  it('leaves auto moves under a lower-plate visual alone', () => {
    const plate = plan([zoom('auto-cam-1', 5000, 12_000)], [visual(10, 14, 'lower-plate')]);
    expect(fitAutoMovesToVisuals(plate, ANALYSIS)).toBe(plate);
  });
});
