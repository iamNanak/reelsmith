import { canvasSize, type Canvas, type EditPlan, type Visual } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createRenderer } from '../src/create-renderer.js';
import type { Rect } from '../src/domain/geometry.js';
import type { VisualFrameFn, VisualFrameRequest } from '../src/ports/visual-frames.port.js';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import { onCanvas } from './fixtures/phase2-scenes.js';
import { fixtureAnalysis, fixturePlan, STYLES_DIR } from './render-harness.js';

/**
 * Captions and visuals on a real captioned frame (frame 20: a caption page lit). Stand-in
 * visual frames: an opaque black full-screen card, and a lower plate that sits just above the
 * caption box render passes in.
 */

function planWith(layout: Visual['layout']): EditPlan {
  const visual: Visual = {
    id: 'v',
    template: 'stand-in',
    anchor: { startWord: 0, endWord: 1 },
    layout,
    data: {},
    theme: 'style-default',
  };
  return { ...fixturePlan, visuals: [visual] };
}

const fullScreenCard: VisualFrameFn = ({ size }) => ({
  items: [{ kind: 'rect', x: 0, y: 0, ...size, fill: '#000000FF' }],
});

const plateAboveCaptions: VisualFrameFn = ({ size, captionBox }) => {
  const bottom = captionBox?.y ?? size.height;
  const plate = { x: 0, y: bottom - 300, width: size.width, height: 280 };
  return { items: [{ kind: 'rect', ...plate, fill: '#FF00FFFF' }] };
};

async function frame20(canvas: Canvas, plan: EditPlan, frames?: VisualFrameFn) {
  const asked: VisualFrameRequest[] = [];
  const recording: VisualFrameFn | undefined =
    frames && ((request) => (asked.push(request), frames(request)));
  const renderer = createRenderer({
    stylesDir: STYLES_DIR,
    ...(recording === undefined ? {} : { visualFrames: recording }),
  });
  const sink = recordingSink();
  const size = canvasSize(canvas);
  const result = await renderer.render({
    plan: onCanvas(canvas, plan),
    analysis: fixtureAnalysis,
    source: syntheticSource({ frameCount: 21, size, mask: false }),
    sink,
  });
  if (!result.ok || sink.last.frame === undefined) throw new Error('render failed');
  const issues = result.value.issues.map((issue) => issue.code);
  return {
    pixels: sink.last.frame,
    width: size.width,
    captionBox: asked.at(-1)?.captionBox,
    issues,
  };
}

type Frame = Awaited<ReturnType<typeof frame20>>;

function inside(box: Rect, x: number, y: number): boolean {
  return x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height;
}

/** Counts bright pixels (caption text) inside and outside `box`. */
function brightPixels(frame: Frame, box: Rect): { inside: number; outside: number } {
  const count = { inside: 0, outside: 0 };
  for (let i = 0; i < frame.pixels.length; i += 4) {
    const bright = (frame.pixels[i] ?? 0) > 200 && (frame.pixels[i + 1] ?? 0) > 180;
    if (!bright) continue;
    const p = i / 4;
    if (inside(box, p % frame.width, Math.floor(p / frame.width))) count.inside += 1;
    else count.outside += 1;
  }
  return count;
}

function sameInside(a: Frame, b: Frame, box: Rect): boolean {
  for (let y = Math.max(0, box.y); y < box.y + box.height; y += 1) {
    const start = (y * a.width + Math.max(0, box.x)) * 4;
    const end = (y * a.width + Math.min(a.width, box.x + box.width)) * 4;
    if (Buffer.compare(a.pixels.subarray(start, end), b.pixels.subarray(start, end)) !== 0) {
      return false;
    }
  }
  return true;
}

describe.each<Canvas>(['9:16', '16:9'])(
  'captions and visuals at %s',
  { timeout: 60_000 },
  (canvas) => {
    it('draws the captions on top of a full-screen card, inside the caption box', async () => {
      const card = await frame20(canvas, planWith('full-screen'), fullScreenCard);
      const box = card.captionBox;
      expect(box).toBeDefined();
      const bright = brightPixels(card, box ?? { x: 0, y: 0, width: 0, height: 0 });
      expect(bright.inside).toBeGreaterThan(500);
      expect(bright.outside).toBe(0);
    });

    it('leaves the caption pixels untouched by a lower plate laid out above them', async () => {
      const bare = await frame20(canvas, fixturePlan);
      const plate = await frame20(canvas, planWith('lower-plate'), plateAboveCaptions);
      const box = plate.captionBox ?? { x: 0, y: 0, width: 0, height: 0 };
      expect(box.height).toBeGreaterThan(0);
      expect(sameInside(bare, plate, box)).toBe(true);
      expect(Buffer.compare(bare.pixels, plate.pixels)).not.toBe(0);
    });
  },
);

describe('a behind-speaker visual with no room clear of the speaker', { timeout: 60_000 }, () => {
  const inFront: VisualFrameFn = ({ size }) => ({
    items: [{ kind: 'rect', x: 0, y: 0, width: size.width, height: 200, fill: '#FF00FFFF' }],
    inFront: true,
  });

  it('is drawn over the speaker, with a warning', async () => {
    const frame = await frame20('9:16', planWith('behind-speaker'), inFront);
    expect(frame.issues).toContain('VISUAL_OVER_SPEAKER');
    expect(frame.issues).toContain('VISUAL_SPEAKER_UNKNOWN');
    expect([...frame.pixels.subarray(0, 3)]).toEqual([255, 0, 255]);
  });
});
