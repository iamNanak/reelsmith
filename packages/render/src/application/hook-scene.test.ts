import { readFileSync } from 'node:fs';
import { canvasSize, engineError, err, ok, type Timeline } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { billboardExample } from '../../test/fixtures/billboard-example.js';
import { captionLookFor, DEFAULT_CAPTION_DESIGN } from '../domain/caption-paint.js';
import { captionBlockTop } from '../domain/caption-placement.js';
import { frameLayout } from '../domain/frame-layout.js';
import type { HookCue } from '../domain/hook-cue.js';
import { hookDesignedCentreY } from '../domain/hook-design.js';
import type { FaceTrackSource } from '../ports/face-track-source.port.js';
import { setUpHookScene, type HookSceneInput } from './hook-scene.js';
import type { PreparedCue } from './prepare-cues.js';

const PILLS = new URL(
  '../../test/fixtures/static-style/presets-fixture/hooks/pills.json',
  import.meta.url,
);
const template: unknown = JSON.parse(readFileSync(PILLS, 'utf8'));
const DESIGN = { width: 1080, height: 1920 };
const timeline: Timeline = billboardExample().timeline;

const HOOK: HookCue = {
  preset: 'pills',
  text: 'WAIT',
  palette: 'white',
  colors: {},
  position: 'auto',
  positions: [
    { name: 'low', y: 1400 },
    { name: 'upper', y: 520 },
  ],
  captions: 'hide',
  maxLines: 3,
  lineStepPx: 132,
};

function hookCue(hook: HookCue): PreparedCue {
  const schedule = { visibleFromMs: 0, visibleToMs: 3300 } as PreparedCue['schedule'];
  return { key: 'hook/hook', schedule, lottie: template, template, layer: 'front', hook };
}

const NO_FACE: FaceTrackSource = {
  read: () => Promise.resolve(err(engineError('FACE_TRACK_UNREADABLE', 'no file'))),
};

function input(cues: readonly PreparedCue[], canvas: '9:16' | '16:9' = '9:16'): HookSceneInput {
  const layout = frameLayout(canvasSize(canvas), DESIGN);
  return {
    cues,
    timeline,
    designSize: DESIGN,
    layout,
    look: captionLookFor(layout, DEFAULT_CAPTION_DESIGN),
    captions: true,
    coverCrop: true,
    toFrame: () => undefined,
    faceTracks: NO_FACE,
  };
}

describe('setUpHookScene', () => {
  it('hides nothing and places nothing without a hook', async () => {
    const { key, schedule } = hookCue(HOOK);
    const featured: PreparedCue = { key, schedule, lottie: {}, template: {}, layer: 'back' };
    expect(await setUpHookScene(input([featured]))).toEqual({ captionHiddenRanges: [] });
  });

  it("hides captions over the hook's visible range only when it asks to", async () => {
    const hidden = await setUpHookScene(input([hookCue(HOOK)]));
    expect(hidden.captionHiddenRanges).toEqual([{ startMs: 0, endMs: 3300 }]);
    const shown = await setUpHookScene(input([hookCue({ ...HOOK, captions: 'show' })]));
    expect(shown.captionHiddenRanges).toEqual([]);
  });

  it('places by line count, in frame pixels on each canvas', async () => {
    const tall = (await setUpHookScene(input([hookCue(HOOK)]))).placer;
    expect(tall?.key).toBe('hook/hook');
    // No face: "low" (first) is used, as the hidden captions do not count; 1 line → + 132.
    expect(tall?.place(1).shiftPx).toBe(1400 - 959 + 132);
    // 2 lines at 1400 span 1268–1532, past the cover crop's bottom (1500): auto nudges the
    // centre up to 1368 (block 1236–1500) → + 66.
    expect(tall?.place(2).shiftPx).toBe(1368 - 959 + 66);
    expect(tall?.place(1).issues.map((issue) => issue.code)).toEqual(['CUE_PLACEMENT_NO_FACE']);
    const wide = await setUpHookScene(input([hookCue(HOOK)], '16:9'));
    const scale = frameLayout(canvasSize('16:9'), DESIGN).designScale;
    expect(wide.placer?.place(2).shiftPx).toBe(Math.round((1368 - 959 + 66) * scale));
  });

  it('without a 9:16 canvas (no cover crop) places exactly as with no band', async () => {
    const scene = { ...input([hookCue(HOOK)], '16:9'), coverCrop: false };
    const placed = (await setUpHookScene(scene)).placer?.place(2);
    const scale = frameLayout(canvasSize('16:9'), DESIGN).designScale;
    // 2-line "low" at 1400 (block 1268–1532) is not nudged to the band; no cover warning.
    expect(placed?.shiftPx).toBe(Math.round((1400 - 959 + 66) * scale));
    expect(placed?.issues.map((issue) => issue.code)).toEqual(['CUE_PLACEMENT_NO_FACE']);
  });

  it('keeps the hook above the caption block when captions show', async () => {
    const scene = input([hookCue({ ...HOOK, captions: 'show' })]);
    expect(captionBlockTop(scene.look)).toBeLessThan(1400 + 66);
    const placer = (await setUpHookScene(scene)).placer;
    expect(placer?.place(1).shiftPx).toBe(520 - 959 + 132);
  });

  it('uses the face track while the hook shows', async () => {
    // A head at rows ≈ 1280–1498 on 9:16 covers "low" (1334–1466): auto moves on to "upper".
    const samples = [{ atMs: 0, box: { x: 0.4, y: 0.7, w: 0.2, h: 0.08 } }];
    const faceTracks: FaceTrackSource = {
      read: () => Promise.resolve(ok({ version: 1, samples })),
    };
    const toFrame = (point: { x: number; y: number }) => ({
      x: point.x * 1080,
      y: point.y * 1920,
    });
    const scene = { ...input([hookCue(HOOK)]), faceTracks, toFrame, faceTrackPath: '/f.json' };
    const placed = (await setUpHookScene(scene)).placer?.place(1);
    expect(placed?.shiftPx).toBe(520 - 959 + 132);
    expect(placed?.issues).toEqual([]);
  });

  it('places no header without an image or a count', async () => {
    const placed = (await setUpHookScene(input([hookCue(HOOK)]))).placer?.place(1);
    expect(placed).not.toHaveProperty('header');
  });

  it('places the header above the text, in frame pixels, with the hook exit', async () => {
    const hook = { ...HOOK, image: { kind: 'emoji', code: '1f525' }, count: COUNT } as const;
    const scene = input([withExit(hookCue(hook))]);
    const { designDest, designScale } = scene.layout;
    const placed = (await setUpHookScene(scene)).placer?.place(1);
    // "low" (1400) still clears everything with the 462 px header above it: text top 1334.
    const number = placed?.header?.layout.number;
    expect(number?.top).toBeCloseTo(designDest.y + (1334 - 24 - 174) * designScale, 6);
    expect(placed?.header?.layout.image?.width).toBeCloseTo(240 * designScale, 6);
    expect(placed?.header?.exit).toEqual({ fromMs: 2800, toMs: 3300 });
  });

  it('drops the picture with a warning when a tall block leaves no room', async () => {
    const hook = { ...HOOK, lineStepPx: 450, image: { kind: 'emoji', code: '1f525' } } as const;
    const scene = { ...input([hookCue({ ...hook, count: COUNT })]), coverCrop: false };
    const placed = (await setUpHookScene(scene)).placer?.place(3);
    expect(placed?.header?.layout.image).toBeUndefined();
    expect(placed?.header?.layout.number).toBeDefined();
    expect(placed?.issues.map((issue) => issue.code)).toContain('HOOK_HEADER_DROPPED');
  });
});

const COUNT = { from: 0, to: 100, grouping: 'western' } as const;

describe('setUpHookScene header rounding', () => {
  it('moves the header by the same whole-pixel shift as the text, so the gap stays exact', async () => {
    const scene = input([hookCue({ ...HOOK, count: COUNT })], '16:9');
    const { designDest, designScale: s } = scene.layout;
    const placed = (await setUpHookScene(scene)).placer?.place(1);
    const number = placed?.header?.layout.number;
    const centreY = hookDesignedCentreY(template, HOOK.maxLines);
    if (placed === undefined || number === undefined || centreY === undefined) throw new Error();
    // One line of a three-line design: its centre sits one line step above the designed centre.
    const designedTop = centreY - 132 - 66;
    // The text's frame top: its designed top on this canvas, moved by the whole-pixel shift.
    const textTop = designDest.y + designedTop * s + placed.shiftPx;
    expect(number.top + number.height + 24 * s).toBeCloseTo(textTop, 6);
  });
});

describe('setUpHookScene header width', () => {
  it('drops a number too wide at the minimum text size when given the font measure', async () => {
    const wide = { from: 0, to: 999999999999, prefix: 'Rs ', suffix: ' views' } as const;
    const hook = { ...HOOK, count: { ...wide, grouping: 'indian' } } as const;
    const placer = (await setUpHookScene(input([hookCue(hook)]))).placer;
    const measure = (text: string, fontPx: number): number => text.length * fontPx * 0.5;
    expect(placer?.place(1).header?.layout.number).toBeDefined();
    const placed = placer?.place(1, measure);
    expect(placed?.header).toBeUndefined();
    const dropped = placed?.issues.filter((issue) => issue.code === 'HOOK_HEADER_DROPPED');
    expect(dropped?.map((issue) => issue.path)).toEqual(['style.slots.hook.count']);
  });
});

function withExit(cue: PreparedCue): PreparedCue {
  const timing = { anchorEndMs: 2800, endMs: 3300 };
  return { ...cue, schedule: { ...cue.schedule, ...timing } };
}
