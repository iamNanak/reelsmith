import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { syntheticSource } from '../../test/fakes/fake-frames.js';
import { createFakePainter } from '../../test/fakes/fake-painter.js';
import { createFakeSurface } from '../../test/fakes/fake-surface.js';
import {
  captionLookFor,
  captionPaintAt,
  captionPaintFor,
  captionTextArea,
  DEFAULT_CAPTION_DESIGN,
} from '../domain/caption-paint.js';
import { frameLayout } from '../domain/frame-layout.js';
import { unionRect } from '../domain/geometry.js';
import type { EmojiFrameRequest } from '../ports/emoji-frames.port.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import { createPasses, type PassInput } from './frame-passes.js';

const rate = { num: 10, den: 1 };
const image = { width: 2, height: 2, data: new Uint8Array(16).fill(255) };

async function firstFrame(): Promise<RgbaFrame> {
  for await (const frame of syntheticSource({ frameCount: 1, mask: false }).frames()) return frame;
  throw new Error('no frame');
}

function passes(extra: Partial<PassInput>) {
  const surface = createFakeSurface({ width: 1080, height: 1920 });
  const draw = createPasses({
    surface,
    painter: createFakePainter(),
    rate,
    cues: [],
    captions: { pages: [], layouts: [] },
    look: captionLookFor(frameLayout(canvasSize('9:16'), canvasSize('9:16'))),
    maskReady: false,
    skipSpeakerOverOwnFootage: true,
    ...extra,
  });
  return { surface, draw };
}

function emojis(frames: (req: EmojiFrameRequest) => ReturnType<PassInputFrames>) {
  return {
    frames,
    images: { image: (ref: string) => (ref === 'emoji:1f525' ? image : undefined) },
    scheduled: [{ pop: { word: 3, atMs: 1000, emoji: '1f525' } }],
  };
}
type PassInputFrames = NonNullable<PassInput['emojis']>['frames'];

const drawn = () => ({
  items: [{ kind: 'image' as const, ref: 'emoji:1f525', x: 500, y: 1000, width: 100, height: 100 }],
});

describe('createPasses with emoji pops', () => {
  it('draws a pop as a layer over the footage only while it is on', async () => {
    const asked: number[] = [];
    const { surface, draw } = passes({
      emojis: emojis((req) => {
        asked.push(req.atMs);
        return drawn();
      }),
    });
    const frame = await firstFrame();
    draw.draw(frame, 0);
    expect(surface.calls).toEqual(['frame']);
    draw.draw(frame, 10);
    expect(surface.calls.slice(1)).toEqual(['frame', 'layer']);
    expect(asked).toEqual([1000]);
  });

  it('places each pop by the caption page on screen when it pops', async () => {
    const asked: EmojiFrameRequest[] = [];
    const unit = {
      words: [3],
      text: 'Hi',
      emphasis: false,
      startMs: 900,
      endMs: 1100,
      highlightEndMs: 1100,
    };
    const metrics = { ascent: 88, capHeight: 62, descent: 18 };
    const one = { fontPx: 88, metrics, issues: [], lines: [{ width: 90, pieces: [] }] };
    const two = { ...one, lines: [...one.lines, { width: 300, pieces: [] }] };
    const captions = {
      pages: [
        { lines: [[unit]], startMs: 0, endMs: 900 },
        { lines: [[unit]], startMs: 900, endMs: 2000 },
      ],
      layouts: [two, one],
    };
    const look = captionLookFor(frameLayout(canvasSize('9:16'), canvasSize('9:16')));
    const { draw } = passes({
      look,
      captions,
      emojis: emojis((req) => (asked.push(req), drawn())),
    });
    draw.draw(await firstFrame(), 10);
    expect(asked[0]?.captionBox).toEqual(captionPaintFor(one, undefined, look).box);
  });

  it('reports pops viz found no room for', async () => {
    const { draw } = passes({ emojis: emojis(() => ({ items: [], noRoom: true })) });
    draw.draw(await firstFrame(), 10);
    expect(draw.emojiNoRoom).toEqual([3]);
  });
});

describe('createPasses with emoji placement "caption"', () => {
  const metrics = { ascent: 88, capHeight: 62, descent: 18 };
  const unit = (words: number[], emphasis = false) => ({
    words,
    text: 'Hi',
    emphasis,
    startMs: 900,
    endMs: 1100,
    highlightEndMs: 1100,
  });
  const keyed = unit([3], true);
  const other = unit([2]);
  const layout = {
    fontPx: 88,
    metrics,
    issues: [],
    lines: [
      { width: 300, pieces: [{ unit: other, text: 'So', x: 100, width: 300 }] },
      { width: 200, pieces: [{ unit: keyed, text: 'Hi', x: 150, width: 200 }] },
    ],
  };
  const page = { lines: [[other], [keyed]], startMs: 900, endMs: 1500 };
  const scheduled = [
    { pop: { word: 3, atMs: 1000, emoji: '1f525' }, exitByMs: 3000 },
    { pop: { word: 9, atMs: 3000, emoji: '1f525' } },
  ];
  const ask = (extra: Partial<PassInput>) => {
    const asked: EmojiFrameRequest[] = [];
    const frames = (req: EmojiFrameRequest) => (asked.push(req), drawn());
    const base = emojis(frames);
    const { draw } = passes({
      ...extra,
      emojis: { ...base, scheduled, placement: 'caption' },
    });
    return { asked, draw };
  };

  it('caption emoji exits when its page ends', async () => {
    const { asked, draw } = ask({ captions: { pages: [page], layouts: [layout] } });
    draw.draw(await firstFrame(), 10);
    expect(asked[0]?.exitByMs).toBe(1500);
    expect(asked[0]?.beside).toBeDefined();
  });

  it('captions off → no beside, auto spot used', async () => {
    const { asked, draw } = ask({});
    draw.draw(await firstFrame(), 10);
    expect(asked[0]?.beside).toBeUndefined();
    expect(asked[0]?.exitByMs).toBe(3000);
  });

  it('keyword pill page: beside box includes the pill pad', async () => {
    const pill = { kind: 'keyword', style: 'pill', color: '#FF3B30' } as const;
    const look = captionLookFor(frameLayout(canvasSize('9:16'), canvasSize('9:16')), {
      ...DEFAULT_CAPTION_DESIGN,
      highlight: pill,
    });
    const { asked, draw } = ask({ look, captions: { pages: [page], layouts: [layout] } });
    draw.draw(await firstFrame(), 10);
    const beside = asked[0]?.beside;
    if (beside === undefined) throw new Error('expected a beside box');
    const pitch = Math.round(88 * look.lineHeight);
    const row = {
      x: Math.round(captionTextArea(look).x + 150),
      y: look.bottomY - pitch,
      width: 200,
      height: pitch,
    };
    const [plate] = captionPaintAt(layout, look, { unit: keyed, popScale: 1 }).plates;
    if (plate === undefined) throw new Error('expected the key word pill');
    // The second line's row, grown to the pill, which reaches past the text at both sides.
    expect(beside).toEqual(unionRect([row, plate.rect]));
    expect(beside.x).toBeLessThan(row.x);
    expect(beside.x + beside.width).toBeGreaterThan(row.x + row.width);
    const plain = ask({ captions: { pages: [page], layouts: [layout] } });
    plain.draw.draw(await firstFrame(), 10);
    const base = captionLookFor(frameLayout(canvasSize('9:16'), canvasSize('9:16')));
    expect(plain.asked[0]?.beside).toEqual({
      x: Math.round(captionTextArea(base).x + 150),
      y: base.bottomY - pitch,
      width: 200,
      height: pitch,
    });
  });
});

describe('createPasses with transitions', () => {
  it('leaves the frame alone without a rig, and passes the rig its frame and context', async () => {
    const seen: number[] = [];
    const frame = await firstFrame();
    const flashed = { ...frame, data: new Uint8Array(frame.data.length).fill(255) };
    const { surface, draw } = passes({
      transitions: {
        schedule: [],
        apply: (f, ctx) => {
          seen.push(ctx.index);
          return { frame: ctx.index === 1 ? flashed : f, ctx };
        },
      },
    });
    draw.draw(frame, 0);
    draw.draw(frame, 1);
    expect(seen).toEqual([0, 1]);
    expect(surface.read()[0]).toBe(255);
  });
});
