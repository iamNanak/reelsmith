import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { canvasSize, type Canvas } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { validateVisual, visualFrame } from '../../src/index.js';
import { displayListToSvg } from './display-list-svg.js';
import {
  FAMILY_PROOF_CASES,
  MID_ENTRANCE_OFFSET_MS,
  PROOF_CASES,
  SOURCE_CARD_PROOF_CASES,
} from './proof-visuals.js';
import { P2_PROOF_CASES } from './proof-visuals-p2.js';
import { P3_PROOF_CASES } from './proof-visuals-p3.js';
import { P3_BARS_PROOF_CASES } from './proof-visuals-p3-bars.js';
import { P3_LIST_PROOF_CASES } from './proof-visuals-p3-list.js';
import { P4_PROOF_CASES } from './proof-visuals-p4.js';

/**
 * Proof frames: each template's settled frame at 9:16 and 16:9, rasterised to SVG by a test
 * helper until render paints display lists. Set VIZ_PROOF_DIR to write the files.
 */
const outDir = process.env['VIZ_PROOF_DIR'];
const CANVASES: readonly Canvas[] = ['9:16', '16:9'];

describe('proof frames', () => {
  for (const proof of [
    ...PROOF_CASES,
    ...P4_PROOF_CASES,
    ...P2_PROOF_CASES,
    ...P3_PROOF_CASES,
    ...P3_BARS_PROOF_CASES,
    ...P3_LIST_PROOF_CASES,
    ...SOURCE_CARD_PROOF_CASES,
  ]) {
    for (const canvas of CANVASES) {
      it(`${proof.name} at ${canvas} validates and draws`, () => {
        const size = canvasSize(canvas);
        const window = {
          startMs: proof.words[0]?.output.startMs ?? 0,
          endMs: proof.words.at(-1)?.output.endMs ?? 0,
        };
        expect(validateVisual(proof.visual, { size })).toEqual([]);
        const settled = visualFrame({
          visual: proof.visual,
          theme: { id: 'proof' },
          size,
          atMs: window.endMs,
          window,
          words: proof.words,
        });
        expect(settled.items.length).toBeGreaterThan(1);
        if (outDir !== undefined) {
          mkdirSync(outDir, { recursive: true });
          const file = `${proof.name}-${canvas.replace(':', 'x')}.svg`;
          writeFileSync(join(outDir, file), displayListToSvg(settled, size));
        }
      });
    }
  }
});

describe('proof frames by motion family', () => {
  for (const proof of FAMILY_PROOF_CASES) {
    it(`${proof.name} differs mid-entrance from the no-family frame and settles the same`, () => {
      const size = canvasSize('9:16');
      const startMs = proof.words[0]?.output.startMs ?? 0;
      const window = { startMs, endMs: proof.words.at(-1)?.output.endMs ?? 0 };
      const ask = {
        visual: proof.visual,
        theme: { id: 'proof' },
        size,
        window,
        words: proof.words,
      };
      const mid = visualFrame({
        ...ask,
        family: proof.family,
        atMs: startMs + MID_ENTRANCE_OFFSET_MS,
      });
      const plain = visualFrame({ ...ask, atMs: startMs + MID_ENTRANCE_OFFSET_MS });
      expect(mid).not.toEqual(plain);
      const settledAt = window.endMs;
      const settled = visualFrame({ ...ask, family: proof.family, atMs: settledAt });
      expect(settled.items.length).toBeGreaterThan(1);
      if (outDir !== undefined) {
        mkdirSync(outDir, { recursive: true });
        writeFileSync(join(outDir, `${proof.name}-mid-9x16.svg`), displayListToSvg(mid, size));
        writeFileSync(
          join(outDir, `${proof.name}-settled-9x16.svg`),
          displayListToSvg(settled, size),
        );
      }
    });
  }
});
