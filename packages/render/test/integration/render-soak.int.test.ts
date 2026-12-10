import { ok } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createRenderer } from '../../src/create-renderer.js';
import type { FrameSink } from '../../src/ports/frame.port.js';
import { syntheticSource } from '../fakes/fake-frames.js';
import { longExample } from '../fixtures/long-example.js';
import { STYLES_DIR } from '../render-harness.js';

/**
 * Long runs on the real engine: memory stays flat (0006 point 4) and speed. Uses the 36 s
 * long example, so cues and captions are on screen throughout the first 1,080 frames.
 */
const renderer = createRenderer({ stylesDir: STYLES_DIR });
const MB = 1024 * 1024;

function countingSink(onWrite: (index: number) => void): FrameSink {
  let index = 0;
  return {
    write: () => {
      onWrite(index);
      index += 1;
      return Promise.resolve();
    },
    close: () => Promise.resolve(ok({ outputPath: '/tmp/soak.mp4' })),
    abort: () => Promise.resolve(),
  };
}

async function render(frameCount: number, onWrite: (index: number) => void) {
  const { plan, analysis } = longExample(4);
  const result = await renderer.render({
    plan,
    analysis,
    source: syntheticSource({ frameCount }),
    sink: countingSink(onWrite),
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

describe('render soak (real engine)', () => {
  it('keeps RSS flat over 1,800 frames', async () => {
    const rss: number[] = [];
    await render(1800, (index) => {
      if (index % 300 === 299) rss.push(process.memoryUsage().rss / MB);
    });
    process.stderr.write(`RSS MB at every 300 frames: ${rss.map(Math.round).join(', ')}\n`);
    // Caches, fonts and buffers fill during the first ~600 frames (CI: +120–160 MB between
    // frame 300 and 600, then flat), so the baseline is the frame-600 reading; a leak still
    // shows as growth over the remaining 1,200 frames.
    const afterWarmUp = rss[1] ?? 0;
    expect((rss.at(-1) ?? 0) - afterWarmUp).toBeLessThan(150);
  }, 600_000);

  it('renders 900 frames at a usable speed', async () => {
    const startedAt = performance.now();
    const report = await render(900, () => undefined);
    const seconds = (performance.now() - startedAt) / 1000;
    const fps = 900 / seconds;
    process.stderr.write(`900 frames in ${seconds.toFixed(1)} s = ${fps.toFixed(1)} fps\n`);
    expect(report.frames).toBe(900);
    // 0006's bar is 20 fps on a quiet machine; this floor only catches big regressions.
    expect(fps).toBeGreaterThan(10);
  }, 600_000);
});
