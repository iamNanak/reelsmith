import { describe, expect, it } from 'vitest';
import { growBox, roomBeside } from './speaker-room.js';

const area = { x: 100, y: 100, width: 1000, height: 600 };

describe('roomBeside', () => {
  it('offers the strips left, right and above a speaker, largest first, a gap away', () => {
    const head = { x: 500, y: 300, width: 200, height: 200 };
    expect(roomBeside(area, [head], 10)).toEqual([
      { x: 100, y: 100, width: 390, height: 600 },
      { x: 710, y: 100, width: 390, height: 600 },
      { x: 100, y: 100, width: 1000, height: 190 },
    ]);
  });

  it('stops a strip beside the head above the shoulders below it', () => {
    const head = { x: 500, y: 150, width: 200, height: 200 };
    const body = { x: 300, y: 400, width: 600, height: 400 };
    const room = roomBeside(area, [head, body], 0);
    expect(room).toContainEqual({ x: 100, y: 100, width: 400, height: 300 });
    expect(room).toContainEqual({ x: 900, y: 100, width: 200, height: 600 });
    for (const box of room) {
      expect(
        box.x + box.width <= head.x || box.x >= head.x + head.width || box.y + box.height <= head.y,
      ).toBe(true);
    }
  });

  it('has no room when the speaker fills the area', () => {
    expect(roomBeside(area, [growBox(area, 5)], 0)).toEqual([]);
  });
});
