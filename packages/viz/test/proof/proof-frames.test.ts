import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { canvasSize, type Canvas } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { validateVisual, visualFrame } from '../../src/index.js';
import { displayListToSvg } from './display-list-svg.js';
import { PROOF_CASES } from './proof-visuals.js';

/**
 * Proof frames: each template's settled frame at 9:16 and 16:9, rasterised to SVG by a test
 * helper until render paints display lists. Set VIZ_PROOF_DIR to write the files.
 */
const outDir = process.env['VIZ_PROOF_DIR'];
const CANVASES: readonly Canvas[] = ['9:16', '16:9'];

describe('proof frames', () => {
  for (const proof of PROOF_CASES) {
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
