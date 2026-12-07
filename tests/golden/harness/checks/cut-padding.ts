// Cut padding: the brief wants 120–200 ms of air between a cut and the nearest kept word. Less
// clips breaths and word edges; more leaves the dead air the cut was meant to remove.
import { TRIM_CUT_ID } from '../recipe.js';
import { verdict, skipped, type CheckResult } from './check-result.js';

const MIN_PAD_MS = 120;
const MAX_PAD_MS = 200;

interface Span {
  readonly startMs: number;
  readonly endMs: number;
}

export interface PaddingInput {
  readonly cuts: readonly { readonly id: string; readonly range: Span }[];
  readonly words: readonly { readonly range: Span }[];
  readonly durationMs: number;
}

export interface CutPad {
  readonly cut: string;
  readonly edge: 'start' | 'end';
  readonly padMs: number;
}

function overlaps(a: Span, b: Span): boolean {
  return a.startMs < b.endMs && b.startMs < a.endMs;
}

/** Air at each cut edge that touches kept speech; clip start/end and the recipe trim are not cuts. */
export function measureCutPadding({ cuts, words, durationMs }: PaddingInput): CutPad[] {
  const kept = words.filter((word) => !cuts.some((cut) => overlaps(cut.range, word.range)));
  return cuts
    .filter((cut) => cut.id !== TRIM_CUT_ID)
    .flatMap((cut) => {
      const { startMs, endMs } = cut.range;
      const before = kept.findLast((word) => word.range.endMs <= startMs);
      const after = kept.find((word) => word.range.startMs >= endMs);
      const pads: CutPad[] = [];
      if (startMs > 0 && before !== undefined)
        pads.push({ cut: cut.id, edge: 'start', padMs: startMs - before.range.endMs });
      if (endMs < durationMs && after !== undefined)
        pads.push({ cut: cut.id, edge: 'end', padMs: after.range.startMs - endMs });
      return pads;
    });
}

export function checkCutPadding(pads: readonly CutPad[]): CheckResult {
  if (pads.length === 0) return skipped('cut-padding', 'no cut edges next to kept words');
  const outside = pads.filter((pad) => pad.padMs < MIN_PAD_MS || pad.padMs > MAX_PAD_MS);
  const range = `${String(MIN_PAD_MS)}–${String(MAX_PAD_MS)} ms`;
  const listed = outside
    .slice(0, 5)
    .map((pad) => `${pad.cut} ${pad.edge} ${String(pad.padMs)} ms`)
    .join(', ');
  const detail =
    outside.length === 0
      ? `every cut edge keeps ${range} of air`
      : `${String(outside.length)} cut edges outside ${range}: ${listed}`;
  const metrics = {
    edges: pads.length,
    minPadMs: Math.min(...pads.map((pad) => pad.padMs)),
    maxPadMs: Math.max(...pads.map((pad) => pad.padMs)),
  };
  return verdict('cut-padding', { pass: outside.length === 0, detail, metrics });
}
