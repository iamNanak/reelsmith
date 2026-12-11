import { describe, expect, it } from 'vitest';
import { parseTextLines } from '../../src/domain/frame-text.js';

describe('parseTextLines', () => {
  it('reads one line of boxes per frame, clamped to the frame', () => {
    const out = [
      '{"boxes":[{"x":0.3,"y":0.59,"w":0.45,"h":0.024,"text":"what we can","confidence":1}]}',
      '{"boxes":[]}',
      '',
    ].join('\n');
    expect(parseTextLines(out, 2)).toEqual([
      [{ x: 0.3, y: 0.59, width: 0.45, height: 0.024, text: 'what we can', confidence: 1 }],
      [],
    ]);
    expect(parseTextLines('{"boxes":[{"x":-1,"y":2,"w":0.1,"h":0.1}]}', 1)?.[0]?.[0]).toMatchObject(
      { x: 0, y: 1, text: '', confidence: 0 },
    );
  });

  it('gives up when the lines do not match the frames sent or are not JSON', () => {
    expect(parseTextLines('{"boxes":[]}', 2)).toBeUndefined();
    expect(parseTextLines('oops', 1)).toBeUndefined();
    expect(parseTextLines('{"nope":1}', 1)).toBeUndefined();
  });
});
