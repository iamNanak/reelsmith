import { engineError, err, ok, type CameraMove, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { billboardExample } from '../../test/fixtures/billboard-example.js';
import type { FaceTrackSource } from '../ports/face-track-source.port.js';
import { setUpCamera } from './camera-setup.js';

const { plan, analysis, timeline } = billboardExample();
const FRAME = { width: 1080, height: 1920 };

function moveTo(target: CameraMove['target']): EditPlan {
  const move: CameraMove = {
    id: 'm1',
    range: { startMs: 1000, endMs: 2000 },
    kind: 'punch-in',
    target,
    scale: 1.5,
  };
  return { ...plan, camera: { moves: [move] } };
}

function tracks(value: unknown): FaceTrackSource & { reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    read(path) {
      reads.push(path);
      return Promise.resolve(
        value === undefined ? err(engineError('FACE_TRACK_UNREADABLE', 'gone')) : ok(value),
      );
    },
  };
}

const FACE_LEFT = {
  version: 1,
  samples: [0, 1000, 2000].map((atMs) => ({ atMs, box: { x: 0.1, y: 0.1, w: 0.2, h: 0.1 } })),
};

async function setup(target: CameraMove['target'], source: FaceTrackSource, path?: string) {
  return setUpCamera({
    plan: moveTo(target),
    analysis,
    timeline,
    frame: FRAME,
    faceTracks: source,
    ...(path === undefined ? {} : { faceTrackPath: path }),
  });
}

describe('setUpCamera', () => {
  it('has no view without camera moves', async () => {
    const camera = await setUpCamera({
      plan,
      analysis,
      timeline,
      frame: FRAME,
      faceTracks: tracks(undefined),
    });
    expect(camera.rig.viewAt(1500)).toBeUndefined();
    expect(camera.issues).toEqual([]);
  });

  it('aims a face move at the smoothed face track', async () => {
    const source = tracks(FACE_LEFT);
    const camera = await setup('face', source, '/w/a/face-track.json');
    expect(source.reads).toEqual(['/w/a/face-track.json']);
    expect(camera.issues).toEqual([]);
    // Face centre (0.2, 0.15) of a 1080×1920 source → (216, 288); clamped to the top-left.
    expect(camera.rig.viewAt(1500)).toEqual({ x: 0, y: 0, width: 720, height: 1280 });
    expect(camera.rig.viewAt(2500)).toBeUndefined();
  });

  it('falls back to the frame centre with FACE_TRACK_MISSING when there is no track', async () => {
    const camera = await setup('face', tracks(undefined));
    expect(camera.rig.viewAt(1500)).toEqual({ x: 180, y: 320, width: 720, height: 1280 });
    expect(camera.issues.map((issue) => [issue.severity, issue.code])).toEqual([
      ['warning', 'FACE_TRACK_MISSING'],
    ]);
  });

  it('warns on an unreadable or invalid track, or one that never saw a face', async () => {
    for (const value of [undefined, { version: 9 }, { version: 1, samples: [{ atMs: 0 }] }]) {
      const camera = await setup('face', tracks(value), '/f.json');
      expect(camera.issues.map((issue) => issue.code)).toEqual(['FACE_TRACK_MISSING']);
      expect(camera.rig.viewAt(1500)?.x).toBe(180);
    }
  });

  it("aims through the frame's own crop when encode reframed it", async () => {
    // Face centre (0.2, 0.15) on a source scaled to 3414×1920 and cropped at x 400:
    // (683 − 400, 288) → the 720×1280 view is clamped to the left edge, y from the top.
    const camera = await setup('face', tracks(FACE_LEFT), '/f.json');
    const crop = { x: 400, y: 0, width: 3414, height: 1920 };
    expect(camera.rig.viewAt(1500, crop)).toEqual({ x: 0, y: 0, width: 720, height: 1280 });
    const right = { x: 0, y: 0, width: 5400, height: 1920 };
    // 0.2 × 5400 = 1080 → the view's centre is clamped to the right edge (x 360).
    expect(camera.rig.viewAt(1500, right)?.x).toBe(360);
  });

  it('pushes in inside the picture of a blur-filled clip instead of growing it', async () => {
    // Face centre (0.2, 0.15) → (216, 288), above the 1080×912 picture at y 504: the 720×608
    // inner view is clamped to the picture's top-left, then drawn back over the picture only.
    const camera = await setup('face', tracks(FACE_LEFT), '/f.json');
    const picture = { x: 0, y: 504, width: 1080, height: 912 };
    const crop = { x: 0, y: 0, width: 1080, height: 1920, picture };
    expect(camera.rig.viewAt(1500, crop)).toEqual({
      x: 0,
      y: 168,
      width: 720,
      height: 1280,
      clip: picture,
    });
  });

  it("aims through encode's centre crop on a 16:9 clip when the plan says reframe center", async () => {
    // encode: 1920×1080 → cover 3414×1920, centre crop at x 1167, frames carry no crop.
    const wide = { ...analysis, media: { ...analysis.media, width: 1920, height: 1080 } };
    const face = {
      version: 1,
      samples: [0, 1000, 2000].map((atMs) => ({ atMs, box: { x: 0.5, y: 0.4, w: 0.1, h: 0.1 } })),
    };
    const camera = await setUpCamera({
      plan: { ...moveTo('face'), reframe: 'center' },
      analysis: wide,
      timeline,
      frame: FRAME,
      faceTracks: tracks(face),
      faceTrackPath: '/f.json',
    });
    const encodeX = 0.55 * 3414 - 1167;
    expect(camera.rig.viewAt(1500)?.x).toBeCloseTo(encodeX - 360, 0);
    expect(camera.rig.viewAt(1500)?.width).toBe(720);
  });

  it('never reads the track for a fixed target', async () => {
    const source = tracks(FACE_LEFT);
    const camera = await setup({ x: 1, y: 1 }, source, '/f.json');
    expect(source.reads).toEqual([]);
    expect(camera.rig.viewAt(1000)).toEqual({ x: 360, y: 640, width: 720, height: 1280 });
  });
});

describe('setUpCamera with accents', () => {
  const punchIn: CameraMove = {
    id: 'base',
    range: { startMs: 1000, endMs: 2000 },
    kind: 'punch-in',
    target: { x: 0.5, y: 0.5 },
    scale: 1.5,
  };

  function hit(at: number, target: CameraMove['target'] = 'face', scale = 1.1): CameraMove {
    return {
      id: `hit-${String(at)}`,
      range: { startMs: at, endMs: at + 400 },
      kind: 'hit',
      target,
      scale,
    };
  }

  async function rigFor(moves: CameraMove[], source = tracks(undefined), path?: string) {
    return setUpCamera({
      plan: { ...plan, camera: { moves } },
      analysis,
      timeline,
      frame: FRAME,
      faceTracks: source,
      ...(path === undefined ? {} : { faceTrackPath: path }),
    });
  }

  it("multiplies an accent into a punch-in and keeps the punch-in's aim", async () => {
    // The accent aims at the top-left, but inside the punch-in the punch-in's centre aim wins.
    const camera = await rigFor([punchIn, hit(1500, { x: 0, y: 0 })]);
    expect(camera.issues).toEqual([]);
    const view = camera.rig.viewAt(1500);
    expect(view?.width).toBeCloseTo(1080 / 1.65, 6);
    expect(view?.x).toBeCloseTo((1080 - 1080 / 1.65) / 2, 6);
    expect(camera.rig.viewAt(1499)?.width).toBeCloseTo(720, 6);
  });

  it('aims an accent alone at the face, read from the source moment after the cuts', async () => {
    const source = tracks(FACE_LEFT);
    const camera = await rigFor([hit(1000)], source, '/f.json');
    expect(source.reads).toEqual(['/f.json']);
    const view = camera.rig.viewAt(1000);
    expect(view?.width).toBeCloseTo(1080 / 1.1, 6);
    expect(view).toMatchObject({ x: 0, y: 0 });
    expect(camera.rig.viewAt(1400)).toBeUndefined();
  });

  it('uses the frame centre and FACE_TRACK_MISSING when an accent has no face track', async () => {
    const camera = await rigFor([hit(1000)]);
    expect(camera.issues.map((issue) => issue.code)).toEqual(['FACE_TRACK_MISSING']);
    const view = camera.rig.viewAt(1000);
    expect(view?.x).toBeCloseTo((1080 - 1080 / 1.1) / 2, 6);
  });

  it('never zooms past 2', async () => {
    const camera = await rigFor([{ ...punchIn, scale: 2 }, hit(1500, 'face', 1.12)]);
    expect(camera.rig.viewAt(1500)?.width).toBeCloseTo(540, 6);
  });

  it('gives the same view for the same instant every time', async () => {
    const a = await rigFor([punchIn, hit(1200)]);
    const b = await rigFor([punchIn, hit(1200)]);
    for (const ms of [1100, 1200, 1250, 1599]) {
      expect(a.rig.viewAt(ms)).toEqual(b.rig.viewAt(ms));
    }
  });
});
