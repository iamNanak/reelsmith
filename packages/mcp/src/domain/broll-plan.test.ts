import type { EditPlan, TranscriptWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { brollContext, photoVisual, shortTitle, wideUpscale } from './broll-plan.js';

const words: TranscriptWord[] = [0, 1, 2, 3, 4].map((i) => ({
  i,
  text: `w${String(i)}`,
  range: { startMs: i * 1000, endMs: i * 1000 + 800 },
  confidence: 1,
  filler: false,
}));

const plan = {
  cuts: [{ id: 'c1', range: { startMs: 1000, endMs: 2000 }, reason: 'manual' }],
  captions: { enabled: true, emphasis: [], overrides: [], replace: [{ from: 'VDU', to: 'Vidu' }] },
  visuals: [
    {
      id: 'v',
      template: 'stat-counter',
      anchor: { startWord: 3, endWord: 4 },
      layout: 'full-screen',
      data: {},
      theme: 't',
    },
  ],
} as unknown as EditPlan;

describe('brollContext', () => {
  it('keeps the transcript as spoken without a plan', () => {
    expect(brollContext(words)).toEqual({ words, avoid: [], replace: [] });
  });

  it('moves words to output time, and avoids cut words and other visuals', () => {
    const ctx = brollContext(words, plan);
    expect(ctx.words.map((w) => w.range.startMs)).toEqual([0, 1000, 1000, 2000, 3000]);
    expect(ctx.avoid).toEqual([
      { startWord: 3, endWord: 4 },
      { startWord: 1, endWord: 1 },
    ]);
    expect(ctx.replace).toEqual([{ from: 'VDU', to: 'Vidu' }]);
  });
});

describe('photoVisual', () => {
  const pick = { id: 'openverse:x', startWord: 12, endWord: 15 };

  it('puts a wide picture in the split and a tall one full-screen, moves taking turns', () => {
    const wide = photoVisual(pick, { path: '/p/a.jpg', width: 1024, height: 683 }, 0);
    expect(wide).toEqual({
      id: 'broll-12',
      template: 'photo',
      anchor: { startWord: 12, endWord: 15 },
      layout: 'split',
      data: { image: '/p/a.jpg', move: 'push-in' },
      theme: 'style-default',
    });
    const tall = photoVisual(pick, { path: '/p/b.jpg', width: 683, height: 1024 }, 1);
    expect(tall).toMatchObject({ layout: 'full-screen', data: { move: 'pan-right' } });
  });

  it('keeps the layout and move the agent asked for', () => {
    const asked = photoVisual(
      { ...pick, layout: 'full-screen', move: 'pull-out' },
      { path: '/p/a.jpg' },
      0,
    );
    expect(asked).toMatchObject({ layout: 'full-screen', data: { move: 'pull-out' } });
  });
});

describe('shortTitle', () => {
  it('keeps short titles and cuts long ones at 70 characters', () => {
    expect(shortTitle('Sanxingdui Bronze Mask')).toBe('Sanxingdui Bronze Mask');
    const long = shortTitle('x'.repeat(200));
    expect(long).toHaveLength(68);
    expect(long.endsWith('…')).toBe(true);
  });
});

describe('wide pictures (documentary)', () => {
  const pick = { id: 'p', startWord: 1, endWord: 2, frame: 'wide' as const };

  it('stays full-screen and still, framed wide on white', () => {
    const v = photoVisual(pick, { path: '/a.jpg', width: 1920, height: 1080 }, 0);
    expect(v).toMatchObject({ layout: 'full-screen', data: { image: '/a.jpg', frame: 'wide' } });
    expect(v.data).not.toHaveProperty('move');
  });

  it('measures how far the 4:3 crop is enlarged to fill 1080 px', () => {
    expect(wideUpscale({ width: 1920, height: 1080 }, 1080)).toBeCloseTo(0.75, 2);
    expect(wideUpscale({ width: 1280, height: 720 }, 1080)).toBeCloseTo(1.125, 2);
    expect(wideUpscale({ width: 640, height: 360 }, 1080)).toBeCloseTo(2.25, 2);
    expect(wideUpscale({}, 1080)).toBeUndefined();
  });
});
