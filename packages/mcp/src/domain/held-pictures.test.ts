import { buildTimeline, parseEditPlan, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { ANALYSIS } from '../../test/auto-motion-fixture.js';
import { heldPictureRanges } from './held-pictures.js';

function plan(over: Record<string, unknown>): EditPlan {
  const parsed = parseEditPlan({
    version: 1,
    source: { kind: 'clip', path: ANALYSIS.media.path, analysisId: ANALYSIS.id },
    canvases: ['9:16'],
    style: { id: 'mural', slots: {} },
    ...over,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
}

const visual = (id: string, startWord: number, layout: string) => ({
  id,
  template: 'key-word',
  anchor: { startWord, endWord: startWord + 3 },
  layout,
  data: { word: 'x' },
});

describe('heldPictureRanges', () => {
  it('gives full-screen visuals and covering photos, with their lead-in and hold', () => {
    const p = plan({
      visuals: [visual('cover', 10, 'full-screen'), visual('plate', 30, 'lower-plate')],
      broll: [
        { id: 'photo', path: '/p/a.jpg', anchor: { startWord: 20, endWord: 22 }, layout: 'full' },
        {
          id: 'small',
          path: '/p/b.jpg',
          anchor: { startWord: 40, endWord: 42 },
          layout: 'overlay',
        },
      ],
    });
    const words = ANALYSIS.transcript.words;
    const at = (i: number) => words[i]?.range ?? { startMs: 0, endMs: 0 };
    expect(heldPictureRanges(p, buildTimeline(p, ANALYSIS))).toEqual([
      { startMs: at(10).startMs - 200, endMs: at(13).endMs + 800 },
      { startMs: at(20).startMs - 200, endMs: at(22).endMs + 800 },
    ]);
  });

  it('gives a still-picture collage: it fills the frame above the captions', () => {
    const p = plan({
      broll: [
        {
          id: 'grid',
          path: '/p/a.jpg',
          extraPaths: ['/p/b.jpg', '/p/c.jpg'],
          anchor: { startWord: 20, endWord: 22 },
          layout: 'collage',
        },
      ],
    });
    const words = ANALYSIS.transcript.words;
    const at = (i: number) => words[i]?.range ?? { startMs: 0, endMs: 0 };
    expect(heldPictureRanges(p, buildTimeline(p, ANALYSIS))).toEqual([
      { startMs: at(20).startMs - 200, endMs: at(22).endMs + 800 },
    ]);
  });
});
