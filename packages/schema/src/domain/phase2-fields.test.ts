import { describe, expect, it } from 'vitest';
import { parsedAnalysis, parsedPlan, planInput } from '../../test/fixtures.js';
import { canvasSize, CanvasSchema } from './canvas.js';
import { checkPlanAgainstAnalysis } from './check-plan-against-analysis.js';
import { EditPlanSchema } from './edit-plan.js';
import { checkPlanShape } from './plan-shape-rules.js';
import { FaceTrackSchema } from './face-track.js';
import { StyleProfileSchema } from './style-profile.js';

const visual = {
  id: 'viz-1',
  template: 'stat-counter',
  anchor: { startWord: 8, endWord: 9 },
  layout: 'full-screen' as const,
  data: { value: 3, unit: 'x', label: 'growth' },
};

function move(id: string, startMs: number, endMs: number) {
  return { id, range: { startMs, endMs } };
}

describe('Phase 2 plan fields', () => {
  it('leaves a v1 plan without them exactly as before', () => {
    const plan = EditPlanSchema.parse(planInput);

    expect(Object.keys(plan)).not.toContain('visuals');
    expect(Object.keys(plan)).not.toContain('camera');
    expect(Object.keys(plan)).not.toContain('grade');
    expect(Object.keys(plan)).not.toContain('reframe');
    expect(plan.audio).toEqual({});
  });

  it.each(['face', 'center'] as const)('keeps reframe %s', (reframe) => {
    expect(parsedPlan({ reframe }).reframe).toBe(reframe);
  });

  it('rejects an unknown reframe mode', () => {
    const result = EditPlanSchema.safeParse({ ...planInput, reframe: 'left' });

    expect(result.success).toBe(false);
  });

  it('fills defaults for visuals, camera, sfx, grade and profileId', () => {
    const plan = parsedPlan({
      style: { id: 'billboard', profileId: 'creator-a' },
      visuals: [visual],
      camera: { moves: [move('zoom-1', 600, 1100)] },
      audio: { sfx: [{ id: 'whoosh-1', trackId: 'whoosh', atMs: 5000 }] },
      grade: { lutId: 'warm-01' },
    });

    expect(plan.visuals?.[0]?.theme).toBe('style-default');
    expect(plan.camera?.moves[0]).toMatchObject({ kind: 'punch-in', target: 'face', scale: 1.15 });
    expect(plan.audio.sfx?.[0]?.gainDb).toBe(-6);
    expect(plan.grade?.strength).toBe(1);
    expect(plan.style.profileId).toBe('creator-a');
  });

  it('rejects unknown keys inside the new objects', () => {
    const result = EditPlanSchema.safeParse({ ...planInput, camera: { moves: [], speed: 2 } });

    expect(result.success).toBe(false);
  });
});

describe('canvasSize', () => {
  it('gives a size for every canvas, 1080 px on the short side or more', () => {
    for (const canvas of CanvasSchema.options) {
      const { width, height } = canvasSize(canvas);
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(1080);
    }
    expect(canvasSize('9:16')).toEqual({ width: 1080, height: 1920 });
  });
});

describe('Phase 2 shape rules', () => {
  it('reports an id shared by a visual and a cut', () => {
    const plan = parsedPlan({ visuals: [{ ...visual, id: 'cut-gap' }] });

    expect(checkPlanShape(plan)).toEqual([
      expect.objectContaining({ code: 'DUPLICATE_ID', path: 'visuals[0].id' }),
    ]);
  });

  it('reports overlapping and unsorted camera moves', () => {
    const overlap = parsedPlan({ camera: { moves: [move('a', 0, 500), move('b', 400, 900)] } });
    const unsorted = parsedPlan({ camera: { moves: [move('a', 600, 900), move('b', 0, 300)] } });

    expect(checkPlanShape(overlap)).toEqual([
      expect.objectContaining({ code: 'CAMERA_OVERLAP', path: 'camera.moves[1].range.startMs' }),
    ]);
    expect(checkPlanShape(unsorted)).toEqual([
      expect.objectContaining({ code: 'CAMERA_NOT_SORTED' }),
    ]);
  });
});

describe('Phase 2 analysis checks', () => {
  it('reports a visual past the last word, a camera move and a sound past the clip end', () => {
    const plan = parsedPlan({
      visuals: [{ ...visual, anchor: { startWord: 8, endWord: 10 } }],
      camera: { moves: [move('zoom-1', 7000, 9000)] },
      audio: { sfx: [{ id: 'hit-1', trackId: 'hit', atMs: 8000 }] },
    });

    expect(checkPlanAgainstAnalysis(plan, parsedAnalysis())).toEqual([
      expect.objectContaining({ code: 'WORD_OUT_OF_RANGE', path: 'visuals[0].anchor.endWord' }),
      expect.objectContaining({ code: 'OUT_OF_RANGE', path: 'camera.moves[0].range.endMs' }),
      expect.objectContaining({ code: 'OUT_OF_RANGE', path: 'audio.sfx[0].atMs' }),
    ]);
  });

  it('warns when a sound starts inside a cut', () => {
    const plan = parsedPlan({ audio: { sfx: [{ id: 'hit-1', trackId: 'hit', atMs: 3000 }] } });

    expect(checkPlanAgainstAnalysis(plan, parsedAnalysis())).toEqual([
      expect.objectContaining({ code: 'SFX_CUT', severity: 'warning' }),
    ]);
  });
});

describe('StyleProfileSchema', () => {
  it('accepts a profile learned from three reels', () => {
    const profile = StyleProfileSchema.parse({
      version: 1,
      id: 'creator-a',
      name: 'Creator A',
      reels: 3,
      cuts: { perMinute: 22, medianShotMs: 2400 },
      captions: { yFraction: 0.62, case: 'upper' },
      music: { present: true, bpm: 104 },
    });

    expect(profile.captions.case).toBe('upper');
  });
});

describe('FaceTrackSchema', () => {
  it('accepts samples with and without a face', () => {
    const track = FaceTrackSchema.parse({
      version: 1,
      samples: [{ atMs: 0, box: { x: 0.4, y: 0.2, w: 0.2, h: 0.15 } }, { atMs: 33 }],
    });

    expect(track.samples[1]?.box).toBeUndefined();
  });
});
