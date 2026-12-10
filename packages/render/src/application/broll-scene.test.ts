import {
  engineError,
  err,
  ok,
  type BrollItem,
  type EditPlan,
  type Timeline,
} from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { sourceToFrameAt } from '../domain/camera-view.js';
import { BROLL_STYLE_DEFAULTS } from '../domain/broll-style.js';
import type { FaceTrackSource } from '../ports/face-track-source.port.js';
import { setUpBrollScene } from './broll-scene.js';
import type { PreparedRender } from './prepare-render.js';

const FRAME = { width: 1080, height: 1920 };
const timeline: Timeline = {
  durationMs: 10_000,
  segments: [{ sourceStartMs: 0, sourceEndMs: 10_000, outputStartMs: 0 }],
  words: Array.from({ length: 10 }, (_, i) => {
    const range = { startMs: i * 1000, endMs: i * 1000 + 900 };
    return { i, text: 'w', emphasis: false, source: range, output: range };
  }),
};
const prepared = {
  timeline,
  cues: [],
  brollStyle: BROLL_STYLE_DEFAULTS,
} as unknown as PreparedRender;

function item(id: string, layout: BrollItem['layout']): BrollItem {
  return { id, path: `/p/${id}.jpg`, anchor: { startWord: 2, endWord: 4 }, layout };
}

/** A face top-left of centre in every sample, or no file at all. */
function faces(seen: boolean): FaceTrackSource & { reads: number } {
  const samples = Array.from({ length: 11 }, (_, i) => ({
    atMs: i * 1000,
    box: { x: 0.3, y: 0.2, w: 0.2, h: 0.1 },
  }));
  const source = {
    reads: 0,
    read: () => {
      source.reads += 1;
      return Promise.resolve(
        seen ? ok({ version: 1, samples }) : err(engineError('FACE_TRACK_UNREADABLE', 'no file')),
      );
    },
  };
  return source;
}

function scene(broll: BrollItem[], faceTracks: FaceTrackSource) {
  return setUpBrollScene({
    plan: { broll } as unknown as EditPlan,
    prepared,
    frame: FRAME,
    toFrame: sourceToFrameAt({ source: FRAME, frame: FRAME }),
    faceTracks,
    faceTrackPath: '/a/face-track.json',
  });
}

describe('setUpBrollScene', () => {
  it('schedules the B-roll and reads no face track when no layout needs one', async () => {
    const track = faces(true);
    const setup = await scene([item('f', 'full'), item('c', 'card')], track);
    expect(setup.scheduled.map((s) => [s.item.id, s.startMs])).toEqual([
      ['f', 2000],
      ['c', 2000],
    ]);
    expect(track.reads).toBe(0);
    expect(setup.issues).toEqual([]);
  });

  it('gives an auto overlay the speaker boxes and a split the face aim', async () => {
    const setup = await scene([item('o', 'overlay'), item('s', 'split-top')], faces(true));
    expect(setup.speakers.get('o')?.length).toBeGreaterThan(0);
    expect(setup.speakers.has('s')).toBe(false);
    const aim = setup.aims.get('s');
    expect(aim?.x).toBeCloseTo(0.4);
    expect(aim?.y).toBeCloseTo(0.25);
  });

  it('a missing face track gives no speakers, the centre aim and one warning', async () => {
    const setup = await scene([item('o', 'overlay'), item('s', 'split-bottom')], faces(false));
    expect(setup.speakers.size).toBe(0);
    expect(setup.aims.get('s')).toEqual({ x: 0.5, y: 0.5 });
    expect(setup.issues.map((issue) => [issue.code, issue.path])).toEqual([
      ['FACE_TRACK_MISSING', 'broll'],
    ]);
  });
});
