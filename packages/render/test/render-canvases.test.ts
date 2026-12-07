import { canvasSize, CanvasSchema, ok, type Canvas, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { VisualFrameRequest } from '../src/ports/visual-frames.port.js';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import { fakeHarness, fixtureAnalysis, fixturePlan, job } from './render-harness.js';

/** The render job on fake pixels, on every canvas, with the camera and visual passes. */
function on(canvas: Canvas, plan: EditPlan = fixturePlan): EditPlan {
  return { ...plan, canvases: [canvas] };
}

const punchIn: EditPlan = {
  ...fixturePlan,
  camera: {
    moves: [
      { id: 'p1', range: { startMs: 0, endMs: 100 }, kind: 'punch-in', target: 'face', scale: 1.3 },
    ],
  },
};

describe('render on every canvas', () => {
  it.each(CanvasSchema.options)('renders %s at its canvasSize', async (canvas) => {
    const harness = fakeHarness();
    const size = canvasSize(canvas);
    const sink = recordingSink();
    const result = await job(harness)({
      plan: on(canvas),
      analysis: fixtureAnalysis,
      source: syntheticSource({ frameCount: 3, size }),
      sink,
    });
    expect(result.ok).toBe(true);
    expect(harness.surfaces.map((s) => [s.width, s.height])).toEqual([[size.width, size.height]]);
    expect(sink.hashes).toHaveLength(3);
  });

  it('renders the canvas the request names, from those the plan lists', async () => {
    const harness = fakeHarness();
    const plan = { ...fixturePlan, canvases: ['9:16', '1:1'] as Canvas[] };
    const result = await job(harness)({
      plan,
      analysis: fixtureAnalysis,
      canvas: '1:1',
      source: syntheticSource({ frameCount: 1, size: canvasSize('1:1') }),
      sink: recordingSink(),
    });
    expect(result.ok).toBe(true);
    expect(harness.surfaces[0]?.height).toBe(1080);
  });

  it('fails CANVAS_NOT_IN_PLAN for a canvas the plan does not list', async () => {
    const sink = recordingSink();
    const result = await job(fakeHarness())({
      plan: fixturePlan,
      analysis: fixtureAnalysis,
      canvas: '16:9',
      source: syntheticSource({ frameCount: 1 }),
      sink,
    });
    expect(result.ok ? undefined : result.error.code).toBe('CANVAS_NOT_IN_PLAN');
    expect(sink.state.aborted).toBe(true);
  });
});

describe('render with a camera move', () => {
  it('punches in on the footage and speaker only while the move is on', async () => {
    const harness = fakeHarness();
    const result = await job(harness)({
      plan: punchIn,
      analysis: fixtureAnalysis,
      source: syntheticSource({ frameCount: 5 }),
      sink: recordingSink(),
    });
    const calls = harness.surfaces[0]?.calls ?? [];
    // 30 fps: frames 0–2 start before 100 ms, frames 3–4 do not.
    expect(calls.filter((call) => call === 'frame+camera')).toHaveLength(3);
    expect(calls.filter((call) => call === 'frame')).toHaveLength(2);
    expect(result.ok && result.value.issues.map((issue) => issue.code)).toEqual([
      'FACE_TRACK_MISSING',
    ]);
  });

  it('reads the face track the request names', async () => {
    const reads: string[] = [];
    const track = { version: 1, samples: [{ atMs: 0, box: { x: 0.4, y: 0.1, w: 0.2, h: 0.2 } }] };
    const harness = fakeHarness({
      faceTracks: {
        read: (path) => {
          reads.push(path);
          return Promise.resolve(ok(track));
        },
      },
    });
    const result = await job(harness)({
      plan: punchIn,
      analysis: fixtureAnalysis,
      faceTrackPath: '/work/a1/face-track.json',
      source: syntheticSource({ frameCount: 1 }),
      sink: recordingSink(),
    });
    expect(reads).toEqual(['/work/a1/face-track.json']);
    expect(result.ok && result.value.issues).toEqual([]);
  });
});

describe('render with data visuals', () => {
  const withVisual: EditPlan = {
    ...fixturePlan,
    visuals: [
      {
        id: 'v1',
        template: 'counter',
        anchor: { startWord: 0, endWord: 1 },
        layout: 'lower-plate',
        data: { value: 3 },
        theme: 'style-default',
      },
    ],
  };

  it('skips visuals with VISUALS_UNAVAILABLE when no visual engine is wired', async () => {
    const result = await job(fakeHarness())({
      plan: withVisual,
      analysis: fixtureAnalysis,
      source: syntheticSource({ frameCount: 1 }),
      sink: recordingSink(),
    });
    expect(result.ok && result.value.issues.map((issue) => issue.code)).toEqual([
      'VISUALS_UNAVAILABLE',
    ]);
  });

  it('asks the frame function for each frame at the canvas size and paints its list', async () => {
    const asked: VisualFrameRequest[] = [];
    const harness = fakeHarness({
      visualFrames: (request) => {
        asked.push(request);
        return { items: [{ kind: 'rect', x: 0, y: 0, width: 50, height: 50, fill: 'accent' }] };
      },
    });
    const size = canvasSize('4:5');
    const result = await job(harness)({
      plan: on('4:5', withVisual),
      analysis: fixtureAnalysis,
      source: syntheticSource({ frameCount: 2, size }),
      sink: recordingSink(),
    });
    expect(result.ok && result.value.issues).toEqual([]);
    expect(asked.map((request) => [request.atMs, request.size, request.window])).toEqual([
      [0, size, { startMs: 400, endMs: 1050 }],
      [100 / 3, size, { startMs: 400, endMs: 1050 }],
    ]);
    expect(harness.surfaces[0]?.calls.filter((call) => call === 'layer').length).toBeGreaterThan(1);
  });
});
