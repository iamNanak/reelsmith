import { describe, expect, it } from 'vitest';
import { sourceToFrameAt } from './camera-view.js';
import { speakerBoxes, speakerFigure } from './speaker-boxes.js';

const frame = { width: 1920, height: 1080 };
const source = { width: 1920, height: 1080 };
const face = { x: 0.4, y: 0.1, w: 0.2, h: 0.4 };
const toFrame = sourceToFrameAt({ source, frame });

describe('speakerBoxes', () => {
  it('is empty when no face was seen in the range', () => {
    const samples = [{ atMs: 0 }, { atMs: 5000, box: face }];
    expect(speakerBoxes({ samples, range: { startMs: 0, endMs: 1000 }, toFrame, frame })).toEqual(
      [],
    );
  });

  it('gives a head box around the faces seen and a body box down to the frame bottom', () => {
    const moved = { ...face, x: 0.45 };
    const samples = [
      { atMs: 100, box: face },
      { atMs: 200, box: moved },
      { atMs: 9000, box: { ...face, x: 0 } },
    ];
    const [head, body] = speakerBoxes({
      samples,
      range: { startMs: 0, endMs: 1000 },
      toFrame,
      frame,
    });
    // Faces span x 768–1248, y 108–540 (480 × 432 px).
    expect(head).toEqual({ x: 576, y: 0, width: 864, height: 540 + 108 });
    expect(body?.y).toBe(Math.round(540 + 0.2 * 432));
    expect(body?.y && body.y + body.height).toBe(1080);
    expect(body?.x).toBe(288);
    expect(body && body.x + body.width).toBe(1728);
  });

  it('also gives the faces themselves, without hair room', () => {
    const samples = [
      { atMs: 100, box: face },
      { atMs: 200, box: { ...face, x: 0.45 } },
    ];
    const figure = speakerFigure({ samples, range: { startMs: 0, endMs: 1000 }, toFrame, frame });
    expect(figure.face).toEqual({ x: 768, y: 108, width: 480, height: 432 });
  });

  it('maps faces through the same cover fit as the footage', () => {
    const portrait = { width: 1080, height: 1920 };
    const samples = [{ atMs: 0, box: { x: 0.25, y: 0.25, w: 0.5, h: 0.25 } }];
    const [head] = speakerBoxes({
      samples,
      range: { startMs: 0, endMs: 10 },
      toFrame: sourceToFrameAt({ source, frame: portrait }),
      frame: portrait,
    });
    // 16:9 source cover-fitted into 9:16: scaled 16/9, centre 1080 px of 3413 kept.
    expect(head?.x).toBe(0);
    expect(head && head.x + head.width).toBe(1080);
  });

  it("maps faces through encode's reframe crop when it moved", () => {
    const portrait = { width: 1080, height: 1920 };
    const samples = [{ atMs: 0, box: { x: 0.1, y: 0.25, w: 0.1, h: 0.25 } }];
    // Scaled to 3414×1920 and cut from x 200: face x 341–683 lands on 141–483, where the
    // centre crop (x 1167) would put it off the frame's left edge.
    const crops = [{ x: 200, y: 0, width: 3414, height: 1920 }];
    const reframed = sourceToFrameAt({
      source,
      frame: portrait,
      crops: { list: crops, rate: { num: 30, den: 1 }, toOutputMs: (ms) => ms },
    });
    const range = { startMs: 0, endMs: 10 };
    const [head] = speakerBoxes({ samples, range, toFrame: reframed, frame: portrait });
    expect(head?.x).toBe(Math.round(141.4 - 0.4 * 341.4));
    expect(head && head.x + head.width).toBe(Math.round(482.8 + 0.4 * 341.4));
  });
});
