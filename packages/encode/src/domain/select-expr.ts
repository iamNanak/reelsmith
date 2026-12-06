import type { FrameSpan } from './frame-spans.js';

/**
 * A tiny expression tree for FFmpeg's `select` filter. Kept as data so tests compare
 * structure; `renderExpr` produces the raw text, which FilterGraphBuilder then escapes.
 */
export type SelectExpr =
  | { readonly kind: 'const'; readonly value: 0 | 1 }
  | { readonly kind: 'between'; readonly from: number; readonly to: number }
  | { readonly kind: 'sum'; readonly terms: readonly SelectExpr[] };

function mergeTouching(spans: readonly FrameSpan[]): { from: number; to: number }[] {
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
export function selectExpr(spans: readonly FrameSpan[]): SelectExpr {
  const terms: SelectExpr[] = mergeTouching(spans).map(({ from, to }) => ({
    kind: 'between',
    from,
    to,
  }));
  if (terms.length === 0) return { kind: 'const', value: 0 };
  const [only] = terms;
  return terms.length === 1 && only !== undefined ? only : { kind: 'sum', terms };
}

export function renderExpr(expr: SelectExpr): string {
  switch (expr.kind) {
    case 'const':
      return String(expr.value);
    case 'between':
      return `between(n,${String(expr.from)},${String(expr.to)})`;
    case 'sum':
      return expr.terms.map(renderExpr).join('+');
  }
}
