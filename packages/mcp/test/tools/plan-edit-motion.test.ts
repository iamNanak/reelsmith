import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createFakeMusicLibrary } from '../../src/adapters/fakes/fake-engine.adapter.js';
import { createVizVisualCatalog } from '../../src/adapters/viz-visual-catalog.adapter.js';
import type { MusicLibrary } from '../../src/ports/catalog.port.js';
import { startHarness, type Harness, type HarnessOptions } from '../harness.js';

/** The motion Phase 1 warnings plan_edit adds on top of the craft, pacing and opening checks. */
const MOTION_CODES = [
  'NO_HOOK',
  'COVER_TEXT_WORDS',
  'COVER_OUTSIDE_CROP',
  'LOOP_BREAKER',
  'CUT_OFF_BEAT',
  'GRADE_STRONG_ON_SKIN',
];

let h: Harness | undefined;

afterEach(async () => {
  await h?.close();
  h = undefined;
});

interface Setup {
  readonly h: Harness;
  readonly clipPath: string;
  readonly analysisId: string;
}

async function setup(options: HarnessOptions = {}): Promise<Setup> {
  h = await startHarness(options);
  const clipPath = await h.clip('take1.mov', 'original bytes');
  const analysisId = String((await h.call('analyze', { clipPath })).structured['analysisId']);
  return { h, clipPath, analysisId };
}

/** The warning codes plan_edit gives the example plan with these fields replaced. */
async function warningCodes(s: Setup, over: Record<string, unknown> = {}): Promise<string[]> {
  const result = await s.h.call('plan_edit', { plan: s.h.plan(s.clipPath, s.analysisId, over) });
  expect(result.isError).toBe(false);
  return (result.structured['warnings'] as { code: string }[]).map((issue) => issue.code);
}

const motionOnly = (codes: readonly string[]) => codes.filter((c) => MOTION_CODES.includes(c));

/** The example plan's style with a hook card. */
const withHook = (hook: Record<string, unknown>) => ({
  style: { id: 'billboard', slots: { hook } },
});

/** The fake library, with a clear beat on lofi-warm-01 so cuts are checked against it. */
function clearBeatMusic(): MusicLibrary {
  const library = createFakeMusicLibrary();
  return {
    ...library,
    listTracks: async () =>
      (await library.listTracks()).map((track) => ({ ...track, beatStrength: 2 })),
  };
}

describe('plan_edit motion checks', () => {
  it('gives a clean plan none of the motion warnings', async () => {
    const s = await setup();
    expect(motionOnly(await warningCodes(s))).toEqual([]);
  });

  it('warns NO_HOOK when the first change comes after the first second', async () => {
    const s = await setup();
    // A big word at 1.25 s: too late for a hook, early enough that HOOK_STILL stays quiet.
    const featured = [{ id: 'f-this', anchor: { startWord: 3, endWord: 3 } }];
    const style = { id: 'billboard', slots: { featured } };
    expect(await warningCodes(s, { style })).toContain('NO_HOOK');
  });

  it('warns COVER_TEXT_WORDS for a long hook card', async () => {
    const s = await setup();
    const hook = { text: 'Nobody ever tells you this about running a store' };
    expect(await warningCodes(s, withHook(hook))).toContain('COVER_TEXT_WORDS');
  });

  it('warns COVER_OUTSIDE_CROP for a hook card above the 1:1 crop', async () => {
    const s = await setup();
    const hook = { text: 'Nobody tells you', position: 'top' };
    const codes = await warningCodes(s, withHook(hook));
    expect(codes).toContain('COVER_OUTSIDE_CROP');
    expect(codes).not.toContain('COVER_TEXT_WORDS');
  });

  it('warns LOOP_BREAKER for a short reel that ends on a visual', async () => {
    const s = await setup();
    const visual = {
      id: 'viz-1',
      template: 'stat-counter',
      anchor: { startWord: 17, endWord: 19 },
      layout: 'lower-plate',
      data: { value: 100, label: 'first orders' },
    };
    expect(await warningCodes(s, { visuals: [visual] })).toContain('LOOP_BREAKER');
  });

  // The example plan has two cuts; both miss the beat, so two thirds (rounded up) are off.
  it("warns CUT_OFF_BEAT when most cuts miss the music's clear beat", async () => {
    const s = await setup({ overrides: { music: clearBeatMusic() } });
    expect(await warningCodes(s)).toContain('CUT_OFF_BEAT');
  });

  it("warns GRADE_STRONG_ON_SKIN for a strong LUT over the analysis' big face", async () => {
    const s = await setup();
    const samples = Array.from({ length: 90 }, (_, k) => ({
      atMs: k * 100,
      box: { x: 0.3, y: 0.2, w: 0.4, h: 0.4 },
    }));
    const dir = join(s.h.home, '.work', s.analysisId);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'face-track.json'), JSON.stringify({ version: 1, samples }));
    const strong = await warningCodes(s, { grade: { lutId: 'warm', strength: 0.9 } });
    expect(strong).toContain('GRADE_STRONG_ON_SKIN');
    const mild = await warningCodes(s, { grade: { lutId: 'warm', strength: 0.5 } });
    expect(mild).not.toContain('GRADE_STRONG_ON_SKIN');
  });
});

describe('plan_edit app UI', () => {
  interface PlanIssueLike {
    readonly code: string;
    readonly path: string;
  }
  const visual = {
    id: 'viz-1',
    template: 'steps-list',
    anchor: { startWord: 10, endWord: 12 },
    layout: 'full-screen',
    data: { title: 'How we ship', steps: ['plan', 'build', 'test', 'ship', 'learn'] },
  };
  const underUi = async (canvases: string[]) => {
    const s = await setup();
    const plan = s.h.plan(s.clipPath, s.analysisId, { canvases, visuals: [visual] });
    const result = await s.h.call('plan_edit', { plan });
    // A plan with only warnings is saved and lists them under `warnings`.
    const { issues, warnings } = result.structured as Record<string, PlanIssueLike[] | undefined>;
    return [...(issues ?? []), ...(warnings ?? [])].filter(
      (issue) => issue.code === 'VISUAL_UNDER_APP_UI',
    );
  };

  it('warns VISUAL_UNDER_APP_UI when a full-screen visual on 9:16 reaches the top bar', async () => {
    expect(await underUi(['9:16'])).toEqual([
      expect.objectContaining({
        path: 'visuals[0].layout',
        severity: 'warning',
        message: expect.stringContaining('the top bar') as string,
      }),
    ]);
  });

  it('does not check app UI on 16:9 only', async () => {
    expect(await underUi(['16:9'])).toEqual([]);
  });
});

describe('plan_edit face-circle with high captions', () => {
  const visual = {
    id: 'viz-1',
    template: 'steps-list',
    anchor: { startWord: 10, endWord: 12 },
    layout: 'face-circle',
    data: { title: 'How we ship', steps: ['plan', 'build', 'ship'] },
  };
  /** plan_edit's warnings with render's 9:16 caption band starting at `top`. */
  const warningsAt = async (top: number) => {
    const band = { x: 100, y: top, width: 880, height: 300 };
    const visuals = createVizVisualCatalog({ captionBox: () => Promise.resolve(band) });
    const s = await setup({ overrides: { visuals } });
    const plan = s.h.plan(s.clipPath, s.analysisId, { visuals: [visual] });
    const result = await s.h.call('plan_edit', { plan });
    expect(result.isError).toBe(false);
    return result.structured['warnings'] as { code: string; message: string }[];
  };

  it('warns FACE_CIRCLE_FALLBACK when the captions start above the board limit (y 1203)', async () => {
    const warnings = await warningsAt(1202);
    const fallback = warnings.find((w) => w.code === 'FACE_CIRCLE_FALLBACK');
    expect(fallback?.message).toContain('On 9:16 the captions start at y 1202');
  });

  it('stays quiet when the captions start at the limit', async () => {
    const warnings = await warningsAt(1203);
    expect(warnings.map((w) => w.code)).not.toContain('FACE_CIRCLE_FALLBACK');
  });
});
