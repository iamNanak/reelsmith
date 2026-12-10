import { describe, expect, it } from 'vitest';
import { sceneDetectArgs } from './shot-args.js';
import {
  bestFaceKeyframe,
  buildShotSpans,
  keyframeTimes,
  parseSceneChanges,
  type Shot,
} from './shots.js';

const SCDET_OUTPUT = `frame:0    pts:19219   pts_time:19.219
lavfi.scd.mafd=24.136
lavfi.scd.score=23.883
lavfi.scd.time=19.219
frame:1    pts:28328   pts_time:28.328
lavfi.scd.mafd=23.040
lavfi.scd.score=22.968
lavfi.scd.time=28.328
`;

describe('parseSceneChanges', () => {
  it('reads scdet times in ms, sorted', () => {
    expect(parseSceneChanges(SCDET_OUTPUT)).toEqual([19_219, 28_328]);
  });

  it('ignores a cut at 0 and lines that are not times', () => {
    expect(parseSceneChanges('lavfi.scd.time=0.000\r\nnoise\nlavfi.scd.time=abc\n')).toEqual([]);
  });
});

describe('buildShotSpans', () => {
  it('covers the clip with one shot per cut', () => {
    expect(buildShotSpans([19_219, 28_328], 60_000)).toEqual([
      { startMs: 0, endMs: 19_219 },
      { startMs: 19_219, endMs: 28_328 },
      { startMs: 28_328, endMs: 60_000 },
    ]);
  });

  it('is one shot without cuts', () => {
    expect(buildShotSpans([], 5000)).toEqual([{ startMs: 0, endMs: 5000 }]);
  });

  it('folds flashes shorter than 0.8 s into the shot before', () => {
    expect(buildShotSpans([4000, 4300, 9700], 10_000)).toEqual([
      { startMs: 0, endMs: 4000 },
      { startMs: 4000, endMs: 10_000 },
    ]);
  });
});

describe('keyframeTimes', () => {
  it('takes the middle of a short shot without faces', () => {
    expect(keyframeTimes({ startMs: 2000, endMs: 6000 })).toEqual([{ atMs: 4000 }]);
  });

  it('takes one keyframe per 10 s of a long shot', () => {
    expect(keyframeTimes({ startMs: 0, endMs: 25_000 }).map((k) => k.atMs)).toEqual([
      4167, 12_500, 20_833,
    ]);
  });

  it('prefers the biggest, most central face', () => {
    const samples = [
      { atMs: 1500, box: { x: 0, y: 0, w: 0.1, h: 0.1 } },
      { atMs: 2500, box: { x: 0.35, y: 0.2, w: 0.3, h: 0.3 } },
      { atMs: 3000 },
    ];
    expect(keyframeTimes({ startMs: 0, endMs: 4000 }, samples)).toEqual([
      { atMs: 2500, face: 0.09 },
    ]);
  });
});

describe('bestFaceKeyframe', () => {
  const shots: Shot[] = [
    {
      index: 0,
      startMs: 0,
      endMs: 4000,
      keyframes: [{ atMs: 2000, path: '/k/a.jpg', face: 0.02 }],
    },
    {
      index: 1,
      startMs: 4000,
      endMs: 9000,
      keyframes: [{ atMs: 6000, path: '/k/b.jpg', face: 0.1 }],
    },
  ];

  it('picks the biggest face inside the span', () => {
    expect(bestFaceKeyframe(shots, { startMs: 0, endMs: 9000 })?.path).toBe('/k/b.jpg');
    expect(bestFaceKeyframe(shots, { startMs: 0, endMs: 5000 })?.path).toBe('/k/a.jpg');
  });

  it('is undefined when no keyframe falls inside', () => {
    expect(bestFaceKeyframe(shots, { startMs: 9000, endMs: 9500 })).toBeUndefined();
  });
});

describe('sceneDetectArgs', () => {
  it('runs scdet on a small copy and prints only scene changes to stdout', () => {
    const args = sceneDetectArgs('/c/take.mov');
    expect(args).toContain('/c/take.mov');
    expect(args.join(' ')).toContain('scdet=threshold=10:sc_pass=1,metadata=mode=print:file=-');
    expect(args.slice(-3)).toEqual(['-f', 'null', '-']);
  });
});
