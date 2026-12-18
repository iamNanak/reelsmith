import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { syntheticSource } from '../../test/fakes/fake-frames.js';
import { createFakePainter } from '../../test/fakes/fake-painter.js';
import { createFakeSurface } from '../../test/fakes/fake-surface.js';
import { captionLookFor } from '../domain/caption-paint.js';
import { frameLayout } from '../domain/frame-layout.js';
import { layoutHookHeader } from '../domain/hook-header.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import { createPasses, type PassInput } from './frame-passes.js';
import { passIssues } from './pass-issues.js';
import type { HookHeaderDraw } from './passes/hook-header-pass.js';

async function firstFrame(): Promise<RgbaFrame> {
  for await (const frame of syntheticSource({ frameCount: 1, mask: false }).frames()) return frame;
  throw new Error('no frame');
}

const layout = layoutHookHeader({
  ...{ image: true, count: true, textTopY: 1000, safeTop: 0, centreX: 540 },
  ...{ maxWidth: 900, minTextPx: 77 },
});
if (layout === undefined) throw new Error('no layout');

const HOOK: HookHeaderDraw = {
  header: { layout, exit: { fromMs: 2800, toMs: 3300 } },
  cue: {
    image: { kind: 'emoji', code: '1f525' },
    count: { from: 0, to: 4500, grouping: 'western' },
    colors: { plate: '#111111', text: '#FFFFFF' },
  },
  visibleFromMs: 0,
  visibleToMs: 3300,
  measure: (text, fontPx) => text.length * fontPx * 0.5,
  font: { family: 'RS Latin', weight: 700 },
};

function passes(extra: Partial<PassInput> = {}) {
  const surface = createFakeSurface({ width: 1080, height: 1920 });
  const draw = createPasses({
    surface,
    painter: createFakePainter(),
    rate: { num: 30, den: 1 },
    cues: [],
    captions: { pages: [], layouts: [] },
    look: captionLookFor(frameLayout(canvasSize('9:16'), canvasSize('9:16'))),
    maskReady: false,
    skipSpeakerOverOwnFootage: true,
    ...extra,
  });
  return { surface, draw };
}

const codes = (input: ReturnType<typeof passes>) =>
  passIssues(input.draw).map((issue) => issue.code);

describe('createPasses with a hook header', () => {
  it('no header on the cue → pass not created: frames and issues as before', async () => {
    const plain = passes();
    plain.draw.draw(await firstFrame(), 30);
    expect(plain.surface.calls).toEqual(['frame']);
    expect(codes(plain)).toEqual([]);
  });

  it('draws the header over the footage while the hook shows', async () => {
    const shown = passes({ hookHeader: { hook: HOOK, images: { image: () => undefined } } });
    shown.draw.draw(await firstFrame(), 30);
    expect(shown.surface.calls).toEqual(['frame', 'layer']);
  });

  it('reports a missing picture once as HOOK_IMAGE_MISSING with the emoji pack hint', async () => {
    const shown = passes({ hookHeader: { hook: HOOK, images: { image: () => undefined } } });
    const frame = await firstFrame();
    for (const index of [15, 30, 45]) shown.draw.draw(frame, index);
    const issues = passIssues(shown.draw).filter((issue) => issue.code === 'HOOK_IMAGE_MISSING');
    expect(issues).toHaveLength(1);
    expect(issues[0]?.severity).toBe('warning');
    expect(issues[0]?.path).toBe('style.slots.hook.image');
    expect(issues[0]?.hint).toContain('emoji:noto');
  });
});
