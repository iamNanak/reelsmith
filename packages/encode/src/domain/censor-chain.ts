import type { TimeRange } from '@reelsmith/schema';
import { filter, type Filter } from './filter-graph.js';
import type { FrameSpanPlan } from './frame-spans.js';
import { SAMPLE_RATE } from './rational.js';

export type CensorMode = 'bleep' | 'mute';

/** A stretch of the OUTPUT audio to hide, in seconds. */
export interface CensorSpan {
  readonly startS: number;
  readonly endS: number;
}

/** Ramp at each edge of a hidden word: short enough not to leak the word, long enough not to click. */
const RAMP_S = 0.005;
const BLEEP_HZ = 1000;
/** −20 dBFS peak: about the level of normal speech before loudnorm lifts both together. */
const BLEEP_AMPLITUDE = 0.1;

function round(value: number): number {
  return Number(value.toFixed(6));
}

/** One source range on each kept span it overlaps, as output seconds. */
function onSpans(plan: FrameSpanPlan, range: TimeRange, padMs: number): CensorSpan[] {
  const from = Math.round(((range.startMs - padMs) * SAMPLE_RATE) / 1000);
  const to = Math.round(((range.endMs + padMs) * SAMPLE_RATE) / 1000);
  const out: CensorSpan[] = [];
  let outputSample = 0;
  for (const span of plan.spans) {
    const start = Math.max(from, span.sourceStartSample);
    const end = Math.min(to, span.sourceStartSample + span.sampleCount);
    if (end > start) {
      const offset = outputSample - span.sourceStartSample;
      out.push({ startS: (start + offset) / SAMPLE_RATE, endS: (end + offset) / SAMPLE_RATE });
    }
    outputSample += span.sampleCount;
  }
  return out;
}

function merge(spans: readonly CensorSpan[]): CensorSpan[] {
  const sorted = [...spans].sort((a, b) => a.startS - b.startS);
  const merged: CensorSpan[] = [];
  for (const span of sorted) {
    const last = merged.at(-1);
    if (last !== undefined && span.startS <= last.endS) {
      merged[merged.length - 1] = { startS: last.startS, endS: Math.max(last.endS, span.endS) };
    } else {
      merged.push(span);
    }
  }
  return merged.map((s) => ({ startS: round(s.startS), endS: round(s.endS) }));
}

/**
 * Source word times → the output stretches to hide, padded so a word's soft edges go too.
 * Words that were cut vanish; a word cut in half is hidden where it is kept.
 */
export function censorOutputSpans(
  plan: FrameSpanPlan,
  ranges: readonly TimeRange[],
  options: { readonly padMs: number },
): CensorSpan[] {
  return merge(ranges.flatMap((range) => onSpans(plan, range, options.padMs)));
}

/** 0 inside the span, 1 outside, with a linear ramp of RAMP_S at each edge. */
function gate(span: CensorSpan): string {
  const mid = round((span.startS + span.endS) / 2);
  const half = round((span.endS - span.startS) / 2);
  return `clip((abs(t-${String(mid)})-${String(half)})/${String(RAMP_S)},0,1)`;
}

/**
 * One per-sample filter that hides every span: speech times the gate, plus (bleep) a tone
 * times the gate's complement, so the tone fills exactly the hole. aeval evaluates per sample,
 * where `volume`'s expressions only change once per audio frame (about 21 ms).
 */
export function censorFilter(spec: {
  readonly mode: CensorMode;
  readonly spans: readonly CensorSpan[];
}): Filter {
  const gates = spec.spans.map(gate);
  const g = gates.length === 1 ? (gates[0] ?? '1') : `(${gates.join('*')})`;
  const speech = `val(ch)*${g}`;
  const exprs =
    spec.mode === 'mute'
      ? speech
      : `${speech}+${String(BLEEP_AMPLITUDE)}*sin(2*PI*${String(BLEEP_HZ)}*t)*(1-${g})`;
  return filter('aeval', { exprs, c: 'same' });
}
