import { fileURLToPath } from 'node:url';
import { canvasSize, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createRenderer } from '../src/create-renderer.js';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import { fixtureAnalysis, fixturePlan } from './render-harness.js';

const STYLES = fileURLToPath(new URL('../../../styles', import.meta.url));
const SIZE = canvasSize('9:16');
/** Mural's keyword pill colour, #FFE14D, give or take antialiasing. */
const PILL = [255, 225, 77];

/** The Mural keyword preset with every word emphasised, so a pill is on screen at once. */
function keywordPlan(): EditPlan {
  const emphasis = fixtureAnalysis.transcript.words.map((_, i) => i);
  const captions = { ...fixturePlan.captions, preset: 'keyword', emphasis };
  return { ...fixturePlan, captions, style: { ...fixturePlan.style, id: 'mural' } };
}

async function lastFrame(): Promise<Uint8Array> {
  const sink = recordingSink();
  const result = await createRenderer({ stylesDir: STYLES }).render({
    plan: keywordPlan(),
    analysis: fixtureAnalysis,
    source: syntheticSource({ frameCount: 41, size: SIZE, mask: false }),
    sink,
  });
  if (!result.ok) throw new Error(result.error.message);
  if (sink.last.frame === undefined) throw new Error('no frame');
  return sink.last.frame;
}

const near = (frame: Uint8Array, i: number, rgb: readonly number[]) =>
  rgb.every((c, k) => Math.abs((frame[i + k] ?? 0) - c) < 24);

/** Per row, the x of every pill-yellow pixel. */
function pillRows(frame: Uint8Array): Map<number, number[]> {
  const rows = new Map<number, number[]>();
  for (let i = 0; i < frame.length; i += 4) {
    if (!near(frame, i, PILL)) continue;
    const y = Math.floor(i / 4 / SIZE.width);
    rows.set(y, [...(rows.get(y) ?? []), (i / 4) % SIZE.width]);
  }
  return rows;
}

/** Inside the pills' bounding box: how much is pill yellow and how much is dark ink. */
function pillShares(frame: Uint8Array): { yellow: number; dark: number } {
  const rows = pillRows(frame);
  let yellow = 0;
  let dark = 0;
  for (const [y, xs] of rows) {
    for (let x = Math.min(...xs); x <= Math.max(...xs); x += 1) {
      const i = (y * SIZE.width + x) * 4;
      if (near(frame, i, PILL)) yellow += 1;
      else if ((frame[i] ?? 0) < 80 && (frame[i + 1] ?? 0) < 80) dark += 1;
    }
  }
  const all = Math.max(1, yellow + dark);
  return { yellow: yellow / all, dark: dark / all };
}

describe('Mural keyword preset', { timeout: 120_000 }, () => {
  it('draws the word on its pill without the stroke, so the letters stay apart', async () => {
    const shares = pillShares(await lastFrame());
    expect(shares.yellow + shares.dark).toBeGreaterThan(0);
    // With the 5 px dark stroke under the dark text, the glyphs merged into one dark blob.
    expect(shares.dark).toBeLessThan(0.6);
  });
});
