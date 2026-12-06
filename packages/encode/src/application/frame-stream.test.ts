import { describe, expect, it } from 'vitest';
import { fixedSizeFrames } from './frame-stream.js';

async function* chunks(...parts: number[][]): AsyncGenerator<Uint8Array> {
  await Promise.resolve();
  for (const part of parts) yield new Uint8Array(part);
}

async function collect(stream: AsyncIterable<Uint8Array>): Promise<number[][]> {
  const frames: number[][] = [];
  for await (const frame of stream) frames.push([...frame]);
  return frames;
}

describe('fixedSizeFrames', () => {
  it('reassembles frames split across and inside chunks', async () => {
    const frames = await collect(fixedSizeFrames(chunks([1, 2], [3, 4, 5, 6, 7], [8, 9]), 3));
    expect(frames).toEqual([
      [1, 2, 3],
      [4, 5, 6],
      [7, 8, 9],
    ]);
  });

  it('yields independent buffers (the consumer may keep them)', async () => {
    const kept: Uint8Array[] = [];
    for await (const frame of fixedSizeFrames(chunks([1, 2, 3, 4]), 2)) kept.push(frame);
    expect(kept.map((f) => [...f])).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });

  it('throws when the stream stops mid-frame', async () => {
    await expect(collect(fixedSizeFrames(chunks([1, 2, 3, 4]), 3))).rejects.toThrow(/mid-frame/);
  });
});
