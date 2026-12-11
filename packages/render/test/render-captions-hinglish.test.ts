import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import type { Analysis, EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createRenderer } from '../src/create-renderer.js';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import { fixtureAnalysis, fixturePlan, STYLES_DIR } from './render-harness.js';

/**
 * The hinglish-hindi-01 page "विकिपीटिया पे मुझे जाईए, तो / आप आप एसे क्यो बोलती है" on the
 * real engine. Its lines are wider than the 820 px safe box even at 77 px, so the layout used
 * to push the last word of each onto a line of its own (4 lines) and warn CAPTION_WORD_SPLIT.
 * Now the page is broken by width up front: at most 2 lines, no warning. Set
 * RENDER_STILLS_DIR=<folder> to save the still as hinglish-9x16.png.
 */
const WORDS = 'विकिपीटिया पे मुझे जाईए, तो आप आप एसे क्यो बोलती है'.split(' ');
const W = 1080;
const H = 1920;

const analysis: Analysis = {
  ...fixtureAnalysis,
  transcript: {
    ...fixtureAnalysis.transcript,
    language: 'hi',
    words: WORDS.map((text, i) => ({
      i,
      text,
      range: { startMs: i * 170, endMs: i * 170 + 150 },
      confidence: 0.9,
      filler: false,
    })),
  },
};

const FIRST = { startWord: 0, endWord: 0 };

function plan(captions: boolean): EditPlan {
  return {
    ...fixturePlan,
    cuts: [],
    captions: { enabled: captions, emphasis: [], overrides: [], replace: [] },
    // The same cue in both renders, so the frames differ only by the captions.
    style: {
      id: 'billboard-fixture',
      slots: { featured: [{ id: 'f-1', anchor: FIRST, text: 'wiki' }] },
    },
  };
}

/**
 * The last frame (1467 ms at 30 fps) lights "क्यो" (word 8), so the first page is on screen:
 * before the fix all 11 words on 4 lines, now "विकिपीटिया पे मुझे जाईए, / तो आप आप एसे क्यो".
 */
const FRAMES = 45;

async function lastFrame(captions: boolean) {
  const sink = recordingSink();
  const result = await createRenderer({ stylesDir: STYLES_DIR }).render({
    plan: plan(captions),
    analysis,
    source: syntheticSource({ frameCount: FRAMES }),
    sink,
  });
  if (!result.ok) throw new Error(result.error.message);
  if (sink.last.frame === undefined) throw new Error('no frame');
  return { frame: sink.last.frame, issues: result.value.issues };
}

/** First and last rows where the two frames differ: the caption's ink. */
function changedRows(a: Uint8Array, b: Uint8Array): { top: number; bottom: number } {
  let top = H;
  let bottom = -1;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] === b[i]) continue;
    const row = Math.floor(i / 4 / W);
    top = Math.min(top, row);
    bottom = Math.max(bottom, row);
  }
  return { top, bottom };
}

function save(frame: Uint8Array): void {
  const dir = process.env.RENDER_STILLS_DIR;
  if (dir === undefined) return;
  const image = createCanvas(W, H);
  const clamped = new Uint8ClampedArray(frame.buffer, frame.byteOffset, frame.byteLength);
  image.getContext('2d').putImageData(new ImageData(clamped, W, H), 0, 0);
  writeFileSync(join(dir, 'hinglish-9x16.png'), image.toBuffer('image/png'));
}

describe('hinglish caption page (real engine)', { timeout: 120_000 }, () => {
  it('draws the page on 2 lines, with no CAPTION_WORD_SPLIT', async () => {
    const shown = await lastFrame(true);
    const bare = await lastFrame(false);
    save(shown.frame);
    expect(shown.issues.map((issue) => issue.code)).not.toContain('CAPTION_WORD_SPLIT');
    const { top, bottom } = changedRows(shown.frame, bare.frame);
    // 2 lines at ≥ 77 px × 1.3 line height (≤ 115 px each at 88 px), never 3–4, plus the
    // adaptive scrim the bright synthetic footage gets: 0.7 × 88 px above and below.
    expect(bottom).toBeGreaterThan(top);
    expect(bottom - top).toBeLessThanOrEqual(2 * 115 + 2 * 62);
  });
});
