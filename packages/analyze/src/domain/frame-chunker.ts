/** Splits a byte stream of raw video into whole frames of a fixed size. */
export interface FrameChunker {
  /** Adds bytes; returns every frame that is now complete, in order. */
  push(chunk: Uint8Array): Uint8Array[];
  /** Bytes held back that do not yet make a whole frame. */
  pending(): number;
}

export function createFrameChunker(frameBytes: number): FrameChunker {
  if (!Number.isInteger(frameBytes) || frameBytes <= 0) {
    throw new RangeError(`frameBytes must be a positive integer, got ${String(frameBytes)}`);
  }
  let held = new Uint8Array(0);
  return {
    push(chunk) {
      const bytes = held.length === 0 ? chunk : concat(held, chunk);
      const frames: Uint8Array[] = [];
      let offset = 0;
      while (bytes.length - offset >= frameBytes) {
        frames.push(bytes.slice(offset, offset + frameBytes));
        offset += frameBytes;
      }
      held = bytes.slice(offset);
      return frames;
    },
    pending: () => held.length,
  };
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}
