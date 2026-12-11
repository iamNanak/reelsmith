import { createHash } from 'node:crypto';
import { buildTimeline } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createRenderer } from '../../src/create-renderer.js';
import { recordingSink, syntheticSource } from '../fakes/fake-frames.js';
import { fixtureAnalysis, fixturePlan, STYLES_DIR } from '../render-harness.js';

/**
 * A style without captions.json must render exactly as before per-style caption looks and
 * Lottie text fit existed. The hash was captured on main (fc3f3b8) before that work, then
 * re-pinned for smart captions (auto highlight, clause and cut page breaks, adaptive scrim).
 * Pixels from the native compositor can differ between CPU architectures, so the pin is kept
 * per platform; CI's integration job runs on macos-15 (arm64).
 */
const PINNED: Readonly<Record<string, string>> = {
  'darwin-arm64': '967347d2debe2e6d75ef9381bda85a22d0375252fecce15aa5070a48d5078d8d',
};

const platform = `${process.platform}-${process.arch}`;
const pinned = PINNED[platform];

describe.skipIf(pinned === undefined)('default caption look is byte-identical', () => {
  it('renders the whole fixture plan to the pinned frame hashes', async () => {
    const renderer = createRenderer({ stylesDir: STYLES_DIR });
    const { durationMs } = buildTimeline(fixturePlan, fixtureAnalysis);
    const sink = recordingSink();
    const result = await renderer.render({
      plan: fixturePlan,
      analysis: fixtureAnalysis,
      source: syntheticSource({ frameCount: Math.ceil((durationMs * 30) / 1000) }),
      sink,
    });
    if (!result.ok) throw new Error(result.error.message);
    const hash = createHash('sha256').update(sink.hashes.join('')).digest('hex');
    process.stderr.write(`${platform} frames=${String(sink.hashes.length)} hash=${hash}\n`);
    expect(hash).toBe(pinned);
  }, 300_000);
});
