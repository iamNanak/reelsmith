import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseEditPlan } from '@reelsmith/schema';
import { createFsClipStore } from '../../src/adapters/fs-clip-store.adapter.js';
import { clipFrameTimes } from '../../src/domain/clip-frames.js';
import {
  checkTitle,
  clipCuts,
  clipPlan,
  coverPlan,
  coverWindow,
  featuredCues,
} from '../../src/domain/clip-plan.js';
import {
  applyClipUpdates,
  byRank,
  hashtag,
  mergeClips,
  shotsIn,
  type ClipRecord,
} from '../../src/domain/clip-record.js';
import { clipNamePath, coverPathFor, takenReelNames } from '../../src/domain/naming.js';
import { timedWords } from '../clip-words.js';
import { exampleAnalysis } from '../fixtures.js';

const words = timedWords(
  'Why do 9 of 10 stores fail? Shopify says pricing. We test prices weekly. Then we grow.',
);
const analysis = {
  ...exampleAnalysis(),
  media: { ...exampleAnalysis().media, durationMs: 9000 },
  transcript: { language: 'en', model: 'test', words },
  suggestedCuts: [
    { id: 'cut-1', range: { startMs: 3500, endMs: 3700 }, reason: 'dead-air' as const },
    { id: 'cut-2', range: { startMs: 100, endMs: 200 }, reason: 'filler' as const },
  ],
};

const grade = { points: 80, grade: 'B+', reason: 'r' };
const clip: ClipRecord = {
  id: 'c7-13',
  startWord: 7,
  endWord: 13,
  startMs: 2700,
  endMs: 5500,
  score: 80,
  grades: {
    hook: grade,
    flow: grade,
    value: grade,
    energy: grade,
    visual: grade,
    trend: { points: undefined, grade: '—', reason: 'r' },
  },
  rank: 80,
  text: 'Shopify says pricing. We test prices weekly.',
  length: 'auto',
  shots: [0],
};

describe('clipCuts', () => {
  it('cuts the head and tail, and keeps suggested cuts inside the clip when asked', () => {
    expect(clipCuts(clip, analysis, true)).toEqual([
      { id: 'clip-head', range: { startMs: 0, endMs: 2700 }, reason: 'manual' },
      { id: 'cut-1', range: { startMs: 3500, endMs: 3700 }, reason: 'dead-air' },
      { id: 'clip-tail', range: { startMs: 5500, endMs: 9000 }, reason: 'manual' },
    ]);
    expect(clipCuts({ startMs: 0, endMs: 9000 }, analysis, false)).toEqual([]);
  });
});

describe('clipPlan', () => {
  it('is a valid edit plan with the title as hook card and featured words', () => {
    const whole = { ...clip, startMs: 0, startWord: 0, endWord: words.length - 1, endMs: 9000 };
    const plan = clipPlan({
      clip: whole,
      analysis,
      styleId: 'mural',
      canvases: ['9:16', '16:9'],
      title: 'Pricing beats luck',
      featured: true,
      trimFillers: true,
    });
    const parsed = parseEditPlan(plan);
    expect(parsed.ok ? [] : parsed.error).toEqual([]);
    const slots = (plan['style'] as { slots: Record<string, unknown> }).slots;
    expect(slots['hook']).toEqual({ text: 'Pricing beats luck' });
    expect((slots['featured'] as unknown[]).length).toBeGreaterThan(0);
    expect(plan['canvases']).toEqual(['9:16', '16:9']);
  });

  it('leaves out slots the style does not have', () => {
    const plan = clipPlan({
      clip,
      analysis,
      styleId: 's',
      canvases: ['1:1'],
      featured: false,
      trimFillers: false,
      reframe: 'center',
    });
    expect(plan['style']).toEqual({ id: 's', slots: {} });
    expect(plan['reframe']).toBe('center');
  });

  it('picks one short featured word per beat, never glue', () => {
    const cues = featuredCues(words);
    expect(cues[0]).toEqual({ id: 'f-4', anchor: { startWord: 4, endWord: 4 } });
  });
});

describe('titles', () => {
  it('fits the hook card', () => {
    expect(checkTitle('Short and sharp')).toBeUndefined();
    expect(checkTitle('  ')).toBe('The title is empty.');
    expect(checkTitle('x'.repeat(61))).toContain('61 characters');
  });
});

describe('cover', () => {
  it('opens the window about 1.5 s before the keyframe, never inside a word', () => {
    // 4000 - 1500 = 2500 falls inside "Shopify" (2400–2700): the window starts at its start.
    expect(coverWindow(analysis, 4000)).toEqual({ startMs: 2400, endMs: 6400, grabMs: 1600 });
    expect(coverWindow(analysis, 500).startMs).toBe(0);
  });

  it('keeps the hook, drops captions, music, visuals and camera, and cuts to the window', () => {
    const parsed = parseEditPlan(
      clipPlan({
        clip,
        analysis,
        styleId: 'mural',
        canvases: ['9:16'],
        title: 'T',
        featured: true,
        trimFillers: true,
      }),
    );
    if (!parsed.ok) throw new Error('plan');
    const plan = { ...parsed.value, camera: { moves: [] }, visuals: [] };
    const cover = coverPlan(plan, { startMs: 2400, endMs: 6400, grabMs: 1600 }, analysis);
    expect(cover.captions.enabled).toBe(false);
    expect(cover.camera).toBeUndefined();
    expect(cover.visuals).toBeUndefined();
    expect(cover.cuts.map((c) => c.id)).toEqual(['cover-head', 'cover-tail']);
    expect(cover.style.slots['hook']).toEqual({ text: 'T', captions: 'hide' });
  });
});

describe('clip records', () => {
  it('merges new finds but keeps the agent notes', () => {
    const merged = mergeClips([{ ...clip, title: 'Mine', score: 10 }], [clip]);
    expect(merged).toEqual([{ ...clip, title: 'Mine' }]);
  });

  it('applies updates, normalising hashtags, and names unknown ids', () => {
    const { clips, unknown } = applyClipUpdates(
      [clip],
      [
        {
          clipId: 'c7-13',
          hashtags: ['Retail', '#retail', 'small biz'],
          scenes: [{ atMs: 3000.4, note: ' desk ' }],
          rank: 2,
        },
        { clipId: 'c1-1', rank: 1 },
      ],
    );
    expect(unknown).toEqual(['c1-1']);
    expect(clips[0]).toMatchObject({
      hashtags: ['#retail', '#smallbiz'],
      scenes: { '3000': 'desk' },
      agentRank: 2,
    });
    expect(hashtag('!!')).toBe('#');
  });

  it('orders by the agent rank, then by rank', () => {
    const a = { ...clip, id: 'a', rank: 90 };
    const b = { ...clip, id: 'b', rank: 50, agentRank: 1 };
    const c = { ...clip, id: 'c', rank: 70 };
    expect([a, b, c].sort(byRank).map((x) => x.id)).toEqual(['b', 'a', 'c']);
  });

  it('finds the shots a span touches', () => {
    const shots = [
      { index: 0, startMs: 0, endMs: 3000 },
      { index: 1, startMs: 3000, endMs: 6000 },
      { index: 2, startMs: 6000, endMs: 9000 },
    ];
    expect(shotsIn(shots, { startMs: 2500, endMs: 6000 })).toEqual([0, 1]);
  });
});

describe('clipFrameTimes', () => {
  it('uses keyframes inside the clip, spread when there are too many', () => {
    const keys = [1000, 3000, 4000, 5000, 9000].map((atMs, shot) => ({ atMs, shot }));
    expect(clipFrameTimes(clip, keys, 8)).toEqual([
      { atMs: 3000, shot: 1 },
      { atMs: 4000, shot: 2 },
      { atMs: 5000, shot: 3 },
    ]);
    expect(clipFrameTimes(clip, keys, 2).map((t) => t.atMs)).toEqual([3000, 4000]);
  });

  it('spreads four frames over the clip without keyframes', () => {
    expect(clipFrameTimes({ startMs: 0, endMs: 4000 }, [], 8).map((t) => t.atMs)).toEqual([
      500, 1500, 2500, 3500,
    ]);
  });
});

describe('cover names', () => {
  it('sits beside the reel and keeps the reel name taken', () => {
    expect(coverPathFor('/r/take1 (2).mp4')).toBe('/r/take1 (2) cover.jpg');
    expect(clipNamePath('/x/talk.final.mov', 'c1-9')).toBe('/x/talk.final c1-9.mov');
    expect(clipNamePath('C:\\x\\talk', 'c1-9')).toBe('C:\\x\\talk c1-9');
    expect(takenReelNames(['talk cover.jpg']).has('talk.mp4')).toBe(true);
  });
});

describe('fs clip store', () => {
  it('saves clips and covers, and never writes an image outside the home folder', async () => {
    const home = await mkdtemp(join(tmpdir(), 'reelsmith-clipstore-'));
    const store = createFsClipStore(home);
    await store.saveClips('an-1', { version: 1, clips: [clip] });
    expect(await store.loadClips('an-1')).toEqual({ version: 1, clips: [clip] });
    expect(await store.loadClips('../x')).toBeUndefined();
    const info = { clipId: 'c1-2', cover: { keyframeMs: 5 } };
    await store.savePlanInfo({ analysisId: 'an-1', planId: 'pl-1', info });
    expect(await store.loadPlanInfo({ analysisId: 'an-1', planId: 'pl-1' })).toEqual(info);
    const outside = await store.writeImage('/tmp/elsewhere.jpg', new Uint8Array([1]));
    expect(outside.ok ? 'ok' : outside.error.code).toBe('PATH_OUTSIDE_HOME');
    const inside = join(home, 'a cover.jpg');
    expect((await store.writeImage(inside, new Uint8Array([255, 216]))).ok).toBe(true);
    expect([...(await readFile(inside))]).toEqual([255, 216]);
    await rm(home, { recursive: true, force: true });
  });
});

describe('featured cues under a hook card', () => {
  it('start after the hook holds, so none is hidden', () => {
    const plan = clipPlan({
      clip: { ...clip, startMs: 0, startWord: 0 },
      analysis,
      styleId: 'm',
      canvases: ['9:16'],
      title: 'T',
      featured: true,
      trimFillers: false,
    });
    const featured = (plan['style'] as { slots: { featured: { anchor: { startWord: number } }[] } })
      .slots.featured;
    for (const cue of featured)
      expect(words[cue.anchor.startWord]?.range.startMs).toBeGreaterThanOrEqual(3500);
  });
});
