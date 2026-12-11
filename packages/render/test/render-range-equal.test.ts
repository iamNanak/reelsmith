import type { FrameRate } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createRenderer } from '../src/create-renderer.js';
import type { FrameSink, FrameSource, RgbaFrame } from '../src/ports/frame.port.js';
import { fixtureAnalysis, fixturePlan, STYLES_DIR } from './render-harness.js';

const RATE: FrameRate = { num: 30, den: 1 };
const FRAMES = 120;
const SIZE = { width: 1080, height: 1920 };

/** Solid footage at one grey level. */
function solid(level: number): RgbaFrame {
  const data = new Uint8Array(SIZE.width * SIZE.height * 4).fill(level);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { ...SIZE, data };
}

const BRIGHT = solid(235);
const DARK = solid(15);

/**
 * Odd frames bright, even frames dark: a caption page's scrim (measured once, on its first
 * scrim frame) differs with the frame it is measured on, so a range that skipped the warm-up
 * would not match the full render.
 */
const source: FrameSource = {
  frameRate: RATE,
  frameCount: FRAMES,
  async *frames(only) {
    for (const index of only ?? Array.from({ length: FRAMES }, (_, i) => i)) {
      yield await Promise.resolve(index % 2 === 1 ? BRIGHT : DARK);
    }
  },
};

function keepingSink(kept: Uint8Array[]): FrameSink {
  return {
    write: (frame) => {
      kept.push(frame);
      return Promise.resolve();
    },
    close: () => Promise.resolve({ ok: true, value: { outputPath: '/tmp/reel.mp4' } }),
    abort: () => Promise.resolve(),
  };
}

async function render(
  frames?: { indices: number[] },
  transitions: 'none' | 'auto' = 'none',
): Promise<Uint8Array[]> {
  const kept: Uint8Array[] = [];
  const result = await createRenderer({ stylesDir: STYLES_DIR }).render({
    plan: fixturePlan,
    analysis: fixtureAnalysis,
    source,
    sink: keepingSink(kept),
    transitions,
    ...(frames === undefined ? {} : { frames }),
  });
  if (!result.ok) throw new Error(result.error.message);
  return kept;
}

const stride2 = (first: number, last: number) =>
  Array.from({ length: Math.floor((last - first) / 2) + 1 }, (_, k) => first + 2 * k);

/** The frames of `indices` whose drawn bytes differ from the full render's same frame. */
function unequalFrames(full: Uint8Array[], drawn: Uint8Array[], indices: number[]): number[] {
  return indices.filter((index, k) => {
    const a = full[index];
    const b = drawn[k];
    return a === undefined || b === undefined || Buffer.compare(a, b) !== 0;
  });
}

const WINDOWS = [
  [30, 58],
  [21, 59],
  [44, 88],
  [71, 119],
] as const;

describe('a draft range draws its frames exactly as the full render (real engine)', () => {
  for (const transitions of ['none', 'auto'] as const) {
    it(`every frame of stride-2 windows is byte-equal (transitions ${transitions})`, async () => {
      const full = await render(undefined, transitions);
      expect(full).toHaveLength(FRAMES);
      for (const [first, last] of WINDOWS) {
        const indices = stride2(first, last);
        const drawn = await render({ indices }, transitions);
        expect(drawn).toHaveLength(indices.length);
        const unequal = unequalFrames(full, drawn, indices);
        expect({ first, unequal }).toEqual({ first, unequal: [] });
      }
    }, 120_000);
  }

  it('the transitions change the frames (the auto case is not the none case)', async () => {
    const plain = await render(undefined, 'none');
    const moved = await render(undefined, 'auto');
    expect(unequalFrames(plain, moved, stride2(0, FRAMES - 1)).length).toBeGreaterThan(0);
  }, 120_000);
});
