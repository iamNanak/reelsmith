import { createHash } from 'node:crypto';
import { canvasSize, type Canvas, type VizSpec } from '@reelsmith/schema';
import { visualFrame, type VisualFrameRequest } from '../../src/index.js';
import { PROOF_CASES, type ProofCase } from './proof-visuals.js';

const CANVASES: readonly Canvas[] = ['9:16', '16:9'];
/** Times through each visual's life, in ms from its first word: lead-in, entry, settle, hold, exit. */
const OFFSETS_MS = [-200, -100, 0, 50, 100, 200, 300, 600, 1200, 1500, 1700, 1900, 2100];

/** Captions low on a 9:16 canvas, as render places them. */
const CAPTIONS = { x: 90, y: 1250, width: 900, height: 260 };

function windowOf(proof: ProofCase): { startMs: number; endMs: number } {
  return {
    startMs: proof.words[0]?.output.startMs ?? 0,
    endMs: proof.words.at(-1)?.output.endMs ?? 0,
  };
}

type FrameAsk = Omit<VisualFrameRequest, 'atMs'>;

/** One proof visual on one canvas; on 9:16 also with captions low on the frame. */
function onCanvas(proof: ProofCase, visual: VizSpec, canvas: Canvas) {
  const key = `${proof.name}/${visual.layout}/${canvas}`;
  const size = canvasSize(canvas);
  const request: FrameAsk = {
    visual,
    theme: { id: 'proof' },
    size,
    window: windowOf(proof),
    words: proof.words,
  };
  const plain = { key, request };
  if (canvas !== '9:16') return [plain];
  return [plain, { key: `${key}/captions`, request: { ...request, captionBox: CAPTIONS } }];
}

/** Every proof case (and its split twin) on every canvas, as frame requests minus the time. */
export function snapshotRequests(): { key: string; request: FrameAsk }[] {
  return PROOF_CASES.flatMap((proof) => {
    const split: VizSpec = { ...proof.visual, layout: 'split' };
    return [proof.visual, split].flatMap((visual) =>
      CANVASES.flatMap((canvas) => onCanvas(proof, visual, canvas)),
    );
  });
}

/**
 * Numbers rounded to 0.01 before hashing. Map paths come from d3-geo trigonometry, whose last
 * bits differ between macOS arm64 and Linux/Windows x64, so exact hashes only hold on one OS.
 */
function rounded(_key: string, value: unknown): unknown {
  return typeof value === 'number' ? Math.round(value * 100) / 100 : value;
}

/** A short hash of each frame of one request, keyed by its ms offset from the first word. */
export function frameHashes(request: FrameAsk): Record<string, string> {
  const out: Record<string, string> = {};
  for (const offset of OFFSETS_MS) {
    const list = visualFrame({ ...request, atMs: request.window.startMs + offset });
    out[String(offset)] = createHash('sha256')
      .update(JSON.stringify(list, rounded))
      .digest('hex')
      .slice(0, 12);
  }
  return out;
}
