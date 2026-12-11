import { buildTimeline, ok, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { fixtureAnalysis, fixturePlan } from '../../test/render-harness.js';
import type { ImageDecoder } from '../ports/image-decoder.port.js';
import { createStageBackdrops, stageLook } from './stage-backdrops.js';
import {
  sequenceWindows,
  setUpStages,
  stageAt,
  stagedToFrame,
  stagePicturePaths,
  stagePictures,
  wideWindows,
} from './stage-setup.js';

const SIZE = { width: 1080, height: 1920 };

function plan(more: Partial<EditPlan>): EditPlan {
  return { ...fixturePlan, cuts: [], ...more };
}

const stage = (id: string, startWord: number, endWord: number) => ({
  id,
  anchor: { startWord, endWord },
});

describe('setUpStages', () => {
  it('schedules kept stages in time order, alternating the speaker’s place', () => {
    const p = plan({ stages: [stage('late', 13, 15), stage('early', 1, 3)] });
    const stages = setUpStages(p, buildTimeline(p, fixtureAnalysis), { size: SIZE });
    expect(stages.map((s) => [s.id, s.place.position, s.backdrop])).toEqual([
      ['early', 'center', 'white'],
      ['late', 'right', 'white'],
    ]);
    expect(stageAt(stages, 1_000)?.id).toBe('early');
    expect(stageAt(stages, 5_500)).toBeUndefined();
  });
});

describe('stagedToFrame', () => {
  it('moves face points onto the stage only while it is on', () => {
    const p = plan({
      stages: [{ ...stage('s', 1, 3), speaker: { position: 'center', scale: 0.5 } }],
    });
    const timeline = buildTimeline(p, fixtureAnalysis);
    const stages = setUpStages(p, timeline, { size: SIZE });
    const toFrame = stagedToFrame((pt) => pt, { stages, timeline, size: SIZE });
    expect(toFrame({ x: 540, y: 0 }, 1_000)).toEqual({ x: 540, y: 960 });
    expect(toFrame({ x: 540, y: 0 }, 6_000)).toEqual({ x: 540, y: 0 });
    const window = stages[0]?.window ?? { startMs: 0, endMs: 0 };
    expect(toFrame({ x: 540, y: 0 }, window.endMs + 500)).toBeUndefined();
  });
});

describe('stage pictures', () => {
  it('takes image B-roll and photo visuals, and the nearest one per stage', () => {
    const p = plan({
      broll: [{ id: 'b', path: '/b.jpg', anchor: { startWord: 13, endWord: 15 }, layout: 'full' }],
      visuals: [
        {
          id: 'v',
          template: 'photo',
          anchor: { startWord: 4, endWord: 5 },
          layout: 'full-screen',
          data: { image: '/v.jpg' },
          theme: 'cover',
        },
      ],
      stages: [
        { ...stage('s1', 1, 3), backdrop: 'broll' },
        { ...stage('s2', 17, 19), backdrop: 'broll' },
        { ...stage('s3', 9, 10), backdrop: 'speaker' },
        stage('s4', 11, 12),
      ],
    });
    const timeline = buildTimeline(p, fixtureAnalysis);
    const media = { b: { kind: 'image' as const, path: '/real/b.jpg', width: 10, height: 10 } };
    const pictures = stagePictures(p, timeline, media);
    expect(pictures.map((x) => x.path)).toEqual(['/real/b.jpg', '/v.jpg']);
    const paths = stagePicturePaths(setUpStages(p, timeline, { size: SIZE }), pictures);
    expect([...paths]).toEqual([
      ['s1', '/v.jpg'],
      ['s2', '/real/b.jpg'],
    ]);
  });
});

describe('createStageBackdrops', () => {
  const image = { width: 1, height: 1, data: new Uint8Array([9, 9, 9, 255]) };
  const out = { width: 1, height: 1, data: new Uint8Array([1, 2, 3, 255]) };

  it('blurs each picture once, from just before its stage, and lets go after it', async () => {
    const calls: unknown[] = [];
    const decoder = {
      blurredBackdrop: (req: unknown) => {
        calls.push(req);
        return Promise.resolve(ok(out));
      },
    } as unknown as ImageDecoder;
    const stages = [
      { id: 's1', window: { startMs: 2_000, endMs: 3_000 } },
      { id: 's2', window: { startMs: 4_000, endMs: 5_000 } },
    ] as unknown as Parameters<typeof createStageBackdrops>[1];
    const paths = new Map([
      ['s1', '/a.jpg'],
      ['s2', '/a.jpg'],
    ]);
    const images = { image: (ref: string) => (ref === '/a.jpg' ? image : undefined) };
    const store = createStageBackdrops({ decoder, images, size: SIZE }, stages, paths);
    await store.prepare(0);
    expect(calls).toHaveLength(0);
    await store.prepare(600);
    await store.prepare(2_000);
    expect(store.get('s1')).toBe(out);
    await store.prepare(4_500);
    expect(store.get('s2')).toBe(out);
    expect(calls).toEqual([{ image, size: SIZE, ...stageLook(SIZE) }]);
    await store.prepare(5_000);
    expect(store.get('s2')).toBeUndefined();
  });
});

describe('white pages', () => {
  const visual = (id: string, template: string, data: Record<string, unknown>) => ({
    id,
    template,
    anchor: { startWord: 1, endWord: 3 },
    layout: 'full-screen' as const,
    data,
    theme: 'style-default',
  });

  it('finds wide pictures and the math stage, not filled pictures', () => {
    const p = plan({
      visuals: [
        visual('wide', 'photo', { image: '/a.jpg', frame: 'wide' }),
        visual('fill', 'photo', { image: '/a.jpg' }),
        visual('sum', 'math-stage', {}),
      ],
    });
    expect(wideWindows(p, buildTimeline(p, fixtureAnalysis))).toHaveLength(2);
  });

  it('finds no white page in a plan without one', () => {
    const p = plan({ visuals: [visual('fill', 'photo', { image: '/a.jpg' })] });
    expect(wideWindows(p, buildTimeline(p, fixtureAnalysis))).toEqual([]);
    expect(sequenceWindows([])).toEqual([]);
  });

  it('finds picture sequences among the B-roll', () => {
    const at = (layout: string) => ({ item: { layout } as never, startMs: 1_000, endMs: 2_000 });
    expect(sequenceWindows([at('sequence'), at('full')])).toEqual([
      { startMs: 1_000, endMs: 2_000 },
    ]);
  });
});
