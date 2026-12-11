import type { FrameSpan } from './frame-spans.js';

/**
 * A tiny expression tree for FFmpeg's `select` filter. Kept as data so tests compare
 * structure; `renderExpr` produces the raw text, which FilterGraphBuilder then escapes.
 */
export type SelectExpr =
  | { readonly kind: 'const'; readonly value: 0 | 1 }
  | { readonly kind: 'between'; readonly from: number; readonly to: number }
  | { readonly kind: 'sum'; readonly terms: readonly SelectExpr[] };

/** The only span fields a select needs (a window's clipped spans carry no audio samples). */
type SpanFrames = Pick<FrameSpan, 'startFrame' | 'endFrame'>;

function mergeTouching(spans: readonly SpanFrames[]): { from: number; to: number }[] {
  const ranges: { from: number; to: number }[] = [];
  for (const span of spans) {
    const last = ranges.at(-1);
    if (last !== undefined && span.startFrame <= last.to + 1) {
      last.to = Math.max(last.to, span.endFrame - 1);
    } else {
      ranges.push({ from: span.startFrame, to: span.endFrame - 1 });
    }
  }
  return ranges;
}

/** Keeps exactly the frames of the spans: frame n passes when the sum is non-zero. */
export function selectExpr(spans: readonly SpanFrames[]): SelectExpr {
  const terms: SelectExpr[] = mergeTouching(spans).map(({ from, to }) => ({
    kind: 'between',
    from,
    to,
  }));
  if (terms.length === 0) return { kind: 'const', value: 0 };
  const [only] = terms;
  return terms.length === 1 && only !== undefined ? only : { kind: 'sum', terms };
}

/** What a `between` tests: the frame number `n`, or the grid `pts` plus a fixed offset. */
interface SelectOn {
  readonly variable: 'n' | 'pts';
  readonly offset: number;
}

export function renderExprOn(expr: SelectExpr, on: SelectOn): string {
  switch (expr.kind) {
    case 'const':
      return String(expr.value);
    case 'between':
      return `between(${on.variable},${String(expr.from + on.offset)},${String(expr.to + on.offset)})`;
    case 'sum':
      return expr.terms.map((term) => renderExprOn(term, on)).join('+');
  }
}

export function renderExpr(expr: SelectExpr): string {
  return renderExprOn(expr, { variable: 'n', offset: 0 });
}
