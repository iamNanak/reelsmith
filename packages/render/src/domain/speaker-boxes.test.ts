import { describe, expect, it } from 'vitest';
import { speakerBoxes } from './speaker-boxes.js';

const frame = { width: 1920, height: 1080 };
const source = { width: 1920, height: 1080 };
const face = { x: 0.4, y: 0.1, w: 0.2, h: 0.4 };

describe('speakerBoxes', () => {
  it('is empty when no face was seen in the range', () => {
    const samples = [{ atMs: 0 }, { atMs: 5000, box: face }];
    expect(speakerBoxes({ samples, range: { startMs: 0, endMs: 1000 }, source, frame })).toEqual(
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
      source,
      frame,
    });
    // Faces span x 768–1248, y 108–540 (480 × 432 px).
    expect(head).toEqual({ x: 576, y: 0, width: 864, height: 540 + 108 });
    expect(body?.y).toBe(Math.round(540 + 0.2 * 432));
    expect(body?.y && body.y + body.height).toBe(1080);
    expect(body?.x).toBe(288);
    expect(body && body.x + body.width).toBe(1728);
  });

  it('maps faces through the same cover fit as the footage', () => {
    const portrait = { width: 1080, height: 1920 };
    const samples = [{ atMs: 0, box: { x: 0.25, y: 0.25, w: 0.5, h: 0.25 } }];
    const [head] = speakerBoxes({
      samples,
      range: { startMs: 0, endMs: 10 },
      source,
      frame: portrait,
    });
    // 16:9 source cover-fitted into 9:16: scaled 16/9, centre 1080 px of 3413 kept.
    expect(head?.x).toBe(0);
    expect(head && head.x + head.width).toBe(1080);
  });
});
