import { describe, expect, it } from 'vitest';
import type { Rect, Size } from '../domain/geometry.js';
import type { RgbaFrame } from '../ports/frame.port.js';
import type { RgbaRegion, Surface } from '../ports/surface.port.js';
import { createNapiSurface, type CompositeKind } from './napi-surface.adapter.js';

/**
 * Equivalence fuzz: the same drawing goes to a surface with bands on and one with bands off
 * (today's whole-frame path, same napi build), and every read must match byte for byte.
 */

type Random = () => number;

function random(seed: number): Random {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

const int = (next: Random, below: number) => Math.floor(next() * below);

function bytes(next: Random, length: number, opaque: boolean): Uint8Array {
  const data = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) data[i] = int(next, 256);
  if (opaque) for (let i = 3; i < length; i += 4) data[i] = 255;
  return data;
}

/** Edge cases first (full frame, corners, full-width bottom, top row), then random boxes. */
function box(next: Random, size: Size): Rect {
  const { width: w, height: h } = size;
  const pick = int(next, 8);
  if (pick === 0) return { x: 0, y: 0, width: w, height: h };
  if (pick === 1) return { x: w - 1, y: h - 1, width: 1, height: 1 };
  if (pick === 2) return { x: 0, y: 0, width: 1, height: 1 };
  if (pick === 3) {
    const y = h - 1 - int(next, Math.ceil(h / 4));
    return { x: 0, y, width: w, height: h - y };
  }
  const x = int(next, w);
  const y = int(next, h);
  return { x, y, width: 1 + int(next, w - x), height: 1 + int(next, h - y) };
}

function region(next: Random, size: Size): RgbaRegion {
  const shape = box(next, size);
  return { box: shape, data: bytes(next, shape.width * shape.height * 4, false) };
}

interface Pair {
  readonly size: Size;
  readonly bands: Surface;
  readonly whole: Surface;
}

function both(pair: Pair, draw: (surface: Surface) => void): void {
  draw(pair.bands);
  draw(pair.whole);
}

/** One frame: footage, then layers and maybe its speaker cut-out in random order. */
function plainFrame(next: Random, pair: Pair, kept: RgbaRegion[]): void {
  const footage: RgbaFrame = {
    ...pair.size,
    data: bytes(next, pair.size.width * pair.size.height * 4, next() < 0.2),
  };
  both(pair, (s) => {
    s.drawFrame(footage);
  });
  const speakerAt = next() < 0.5 ? int(next, 4) : -1;
  const layers = int(next, 5);
  for (let i = 0; i <= layers; i += 1) {
    if (i === speakerAt) {
      both(pair, (s) => {
        s.drawMasked(footage);
      });
    }
    if (i === layers) break;
    // Reuse a region object from an earlier frame now and then (the layer upload cache).
    const reuse = kept.length > 0 && next() < 0.25 ? kept[int(next, kept.length)] : undefined;
    const layer = reuse ?? region(next, pair.size);
    kept.push(layer);
    both(pair, (s) => {
      s.drawLayer(layer);
    });
  }
}

const FRAMES: readonly ((next: Random, pair: Pair, kept: RgbaRegion[]) => void)[] = [plainFrame];

function runScenario(seed: number, size: Size, kinds: CompositeKind[]): void {
  const next = random(seed);
  const pair: Pair = {
    size,
    bands: createNapiSurface(size, { onComposite: (kind) => kinds.push(kind) }),
    whole: createNapiSurface(size, { bands: false }),
  };
  const kept: RgbaRegion[] = [];
  for (let frame = 0; frame < 4; frame += 1) {
    FRAMES[int(next, FRAMES.length)]?.(next, pair, kept);
    const banded = pair.bands.read();
    const whole = pair.whole.read();
    if (Buffer.compare(banded, whole) !== 0) {
      throw new Error(
        `seed ${String(seed)} ${JSON.stringify(size)} frame ${String(frame)} differs`,
      );
    }
  }
}

const SIZES: readonly Size[] = [
  { width: 16, height: 8 },
  { width: 37, height: 23 },
  { width: 108, height: 192 },
  { width: 120, height: 120 },
  { width: 192, height: 108 },
  { width: 108, height: 135 },
];

describe('napi surface: band compositing equals the whole-frame path', () => {
  it('matches byte for byte over 200 random small scenarios', () => {
    const kinds: CompositeKind[] = [];
    for (let seed = 1; seed <= 200; seed += 1) {
      runScenario(seed, SIZES[seed % SIZES.length] ?? { width: 16, height: 8 }, kinds);
    }
    // No vacuous pass: every path ran.
    for (const kind of ['footage', 'band', 'full'] as const) expect(kinds).toContain(kind);
  }, 60_000);

  it('matches byte for byte at 1080×1920', () => {
    const kinds: CompositeKind[] = [];
    for (const seed of [7, 99]) runScenario(seed, { width: 1080, height: 1920 }, kinds);
    expect(kinds).toContain('band');
  }, 60_000);
});
