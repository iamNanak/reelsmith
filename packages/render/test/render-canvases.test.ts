import { canvasSize, CanvasSchema, ok, type Canvas, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { Rect } from '../src/domain/geometry.js';
import type { FrameCrop } from '../src/ports/frame.port.js';
import type { VisualFrameRequest } from '../src/ports/visual-frames.port.js';
import { createFakePainter } from './fakes/fake-painter.js';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import { fakeHarness, fixtureAnalysis, fixturePlan, job } from './render-harness.js';

// Each test runs whole render jobs (Lottie, captions, CanvasKit text); under machine load the
// default 5 s is not enough, so this file alone gets a longer per-test timeout.
const HEAVY = { timeout: 60_000 };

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

describe('render on every canvas', HEAVY, () => {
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

describe('render with a camera move', HEAVY, () => {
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

describe('render with data visuals', HEAVY, () => {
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

  it("passes the request's music beats to every visual frame, and none without them", async () => {
    const asked: VisualFrameRequest[] = [];
    const harness = fakeHarness({
      visualFrames: (request) => {
        asked.push(request);
        return { items: [] };
      },
    });
    const run = (beats: { beatsMs?: readonly number[] }) =>
      job(harness)({
        plan: withVisual,
        analysis: fixtureAnalysis,
        source: syntheticSource({ frameCount: 1 }),
        sink: recordingSink(),
        ...beats,
      });
    await run({ beatsMs: [500, 1000] });
    expect(asked.map((request) => request.beatsMs)).toEqual([[500, 1000]]);
    await run({});
    expect(asked[1]).not.toHaveProperty('beatsMs');
  });
});

describe('captions and the face on 16:9', HEAVY, () => {
  /** The fixture clip is 1080×1920: on 16:9 it is cover-fitted and its middle band shown. */
  const face = { version: 1, samples: [{ atMs: 0, box: { x: 0.35, y: 0.45, w: 0.3, h: 0.2 } }] };

  async function captionBoxes(
    canvas: Canvas,
    faceTrackPath?: string,
    extra: { crops?: readonly FrameCrop[]; plan?: EditPlan } = {},
  ): Promise<Rect[]> {
    const { crops, plan = fixturePlan } = extra;
    const boxes: Rect[] = [];
    const harness = fakeHarness({
      faceTracks: { read: () => Promise.resolve(ok(face)) },
      createPainter: ({ size }) => {
        const painter = createFakePainter(size);
        return Promise.resolve({
          ...painter,
          paintCaption: (paint) => {
            boxes.push(paint.box);
            return painter.paintCaption(paint);
          },
        });
      },
    });
    const result = await job(harness)({
      plan: on(canvas, plan),
      analysis: fixtureAnalysis,
      ...(faceTrackPath === undefined ? {} : { faceTrackPath }),
      source: syntheticSource({
        frameCount: 21,
        size: canvasSize(canvas),
        ...(crops === undefined ? {} : { crops }),
      }),
      sink: recordingSink(),
    });
    expect(result.ok).toBe(true);
    return boxes;
  }

  /** Encode's face reframe on 16:9: the 1080×1920 clip scaled to 1920×3413, cut from row `y`. */
  const cropsAt = (y: number): FrameCrop[] =>
    Array.from({ length: 21 }, () => ({ x: 0, y, width: 1920, height: 3413 }));

  it('places the face from the reframe crop, not the centre crop', async () => {
    // Cut from row 1700, face rows 0.45–0.65 land on −164…518: clear of the captions (702–832),
    // so they stay where the style puts them. The centre crop would put the face on them.
    const plain = await captionBoxes('16:9');
    const reframed = await captionBoxes('16:9', '/work/a1/face-track.json', {
      crops: cropsAt(1700),
    });
    expect(reframed).toEqual(plain);
  });

  it('moves the captions off a face the reframe crop brings onto them', async () => {
    // Cut from row 1000, the face lands on 536…1218, over the captions, so they go just above
    // it, lower than above the centre-crop face (370).
    const reframed = await captionBoxes('16:9', '/work/a1/face-track.json', {
      crops: cropsAt(1000),
    });
    const bottom = (box: Rect | undefined) => (box === undefined ? NaN : box.y + box.height);
    expect(bottom(reframed[0])).toBeLessThanOrEqual(536);
    expect(bottom(reframed[0])).toBeGreaterThan(370);
  });

  it('moves the captions above a face that covers the caption band', async () => {
    // Face rows 0.45–0.65 of the clip land on frame rows 370–1053; captions sit at 702–832.
    const plain = await captionBoxes('16:9');
    const moved = await captionBoxes('16:9', '/work/a1/face-track.json');
    const bottom = (box: Rect | undefined) => (box === undefined ? NaN : box.y + box.height);
    expect(plain.length).toBeGreaterThan(0);
    expect(bottom(moved[0])).toBeLessThanOrEqual(370);
    expect(bottom(plain[0])).toBeGreaterThan(370);
  });

  it('face avoidance still moves captions after a bottomY tweak', async () => {
    // The tweak moves the band up the design canvas; the face still covers it on 16:9, so
    // keepCaptionsOffFace moves the tweaked look above the face as it does the style's own.
    const tweaked = {
      ...fixturePlan,
      captions: { ...fixturePlan.captions, tweaks: { bottomY: 1400 } },
    };
    const bottom = (box: Rect | undefined) => (box === undefined ? NaN : box.y + box.height);
    const untweaked = await captionBoxes('16:9');
    const plain = await captionBoxes('16:9', undefined, { plan: tweaked });
    const moved = await captionBoxes('16:9', '/work/a1/face-track.json', { plan: tweaked });
    expect(bottom(plain[0])).toBeLessThan(bottom(untweaked[0]));
    expect(bottom(plain[0])).toBeGreaterThan(370);
    expect(bottom(moved[0])).toBeLessThanOrEqual(370);
  });

  it('keeps 9:16 captions where the style puts them, face track or not', async () => {
    expect(await captionBoxes('9:16', '/work/a1/face-track.json')).toEqual(
      await captionBoxes('9:16'),
    );
  });
});
