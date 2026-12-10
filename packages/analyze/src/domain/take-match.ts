/*
 * Ported from kurbaitaev/ghost-editor, scripts/takes.py (wsim, sw).
 * Copyright (c) 2026 kurbaitaev. Licensed under the MIT License:
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software
 * and associated documentation files (the "Software"), to deal in the Software without
 * restriction, including without limitation the rights to use, copy, modify, merge, publish,
 * distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
 * Software is furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or
 * substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
 * BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
 * NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
 * DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 *
 * Modified by Reelsmith: rewritten in TypeScript; words compare by retakeKey (any script, not only
 * Latin and Cyrillic); the character ratio is an LCS ratio instead of difflib's; one alignment per
 * call (no masking loop).
 */

/** Two spoken words are the same word, a near form (same first 4 letters) or unrelated (0). */
export function wordSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length >= 4 && b.length >= 4 && a.slice(0, 4) === b.slice(0, 4)) return 0.8;
  const ratio = lcsRatio(a, b);
  return ratio >= 0.72 ? ratio : 0;
}

/** 2 × common subsequence ÷ total length, like difflib's ratio for short words. */
function lcsRatio(a: string, b: string): number {
  if (a.length === 0 || b.length === 0) return 0;
  let previous = new Array<number>(b.length + 1).fill(0);
  for (const ca of a) {
    const row = [0];
    for (let j = 1; j <= b.length; j++) {
      const same = ca === b[j - 1];
      row.push(same ? (previous[j - 1] ?? 0) + 1 : Math.max(previous[j] ?? 0, row[j - 1] ?? 0));
    }
    previous = row;
  }
  return (2 * (previous[b.length] ?? 0)) / (a.length + b.length);
}

/** One aligned pair: an index into each sequence; undefined on the side that has no word. */
export interface AlignedPair {
  readonly a?: number;
  readonly b?: number;
  readonly matched: boolean;
}

export interface Alignment {
  readonly score: number;
  readonly pairs: readonly AlignedPair[];
}

/** A word matched counts 2 × its similarity; a word missing from b −0.8, an extra word in b −0.6. */
const MISSING = 0.8;
const EXTRA = 0.6;
const MISMATCH = 1;

type Step = 'stop' | 'diag' | 'up' | 'left';

/**
 * Smith-Waterman local alignment of two token lists (fuzzy word equality), so a take with a
 * stumble, an extra word or a missing word still lines up with another take of the sentence.
 */
export function alignTakes(a: readonly string[], b: readonly string[]): Alignment {
  const sim = a.map((ta) => b.map((tb) => wordSimilarity(ta, tb)));
  const score = a.map(() => new Array<number>(b.length).fill(0));
  const step = a.map(() => new Array<Step>(b.length).fill('stop'));
  let best = { score: 0, i: -1, j: -1 };
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      const cell = bestStep({ score, sim, at: [i, j] });
      (score[i] as number[])[j] = cell.score;
      (step[i] as Step[])[j] = cell.step;
      if (cell.score > best.score) best = { score: cell.score, i, j };
    }
  }
  return { score: best.score, pairs: traceBack({ step, sim, from: [best.i, best.j] }) };
}

interface Grid {
  readonly score: readonly (readonly number[])[];
  readonly sim: readonly (readonly number[])[];
  readonly at: readonly [number, number];
}

function cellAt(grid: readonly (readonly number[])[], i: number, j: number): number {
  return i < 0 || j < 0 ? 0 : (grid[i]?.[j] ?? 0);
}

function bestStep({ score, sim, at: [i, j] }: Grid): { score: number; step: Step } {
  const s = cellAt(sim, i, j);
  const diag = cellAt(score, i - 1, j - 1) + (s > 0 ? 2 * s : -MISMATCH);
  const up = cellAt(score, i - 1, j) - MISSING;
  const left = cellAt(score, i, j - 1) - EXTRA;
  const top = Math.max(0, diag, up, left);
  if (top === 0) return { score: 0, step: 'stop' };
  if (top === diag) return { score: top, step: 'diag' };
  return top === up ? { score: top, step: 'up' } : { score: top, step: 'left' };
}

interface Trace {
  readonly step: readonly (readonly Step[])[];
  readonly sim: readonly (readonly number[])[];
  readonly from: readonly [number, number];
}

function traceBack({ step, sim, from }: Trace): AlignedPair[] {
  const pairs: AlignedPair[] = [];
  let [i, j] = from;
  while (i >= 0 && j >= 0) {
    const move = step[i]?.[j] ?? 'stop';
    if (move === 'stop') break;
    if (move === 'diag') {
      pairs.push({ a: i, b: j, matched: cellAt(sim, i, j) > 0 });
      i -= 1;
      j -= 1;
    } else if (move === 'up') {
      pairs.push({ a: i, matched: false });
      i -= 1;
    } else {
      pairs.push({ b: j, matched: false });
      j -= 1;
    }
  }
  return pairs.reverse();
}
