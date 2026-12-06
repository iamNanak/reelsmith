import { describe, expect, it } from 'vitest';
import type { FrameSpan } from './frame-spans.js';
import { renderExpr, selectExpr } from './select-expr.js';

function span(startFrame: number, endFrame: number): FrameSpan {
  return { startFrame, endFrame, outputStartFrame: 0, sourceStartSample: 0, sampleCount: 0 };
}

describe('selectExpr', () => {
  it('keeps each span as an inclusive frame range', () => {
    const expr = selectExpr([span(0, 60), span(90, 150)]);
    expect(expr).toEqual({
      kind: 'sum',
      terms: [
        { kind: 'between', from: 0, to: 59 },
        { kind: 'between', from: 90, to: 149 },
      ],
    });
    expect(renderExpr(expr)).toBe('between(n,0,59)+between(n,90,149)');
  });

  it('merges spans that touch, so the expression stays short', () => {
    const expr = selectExpr([span(0, 30), span(30, 60), span(61, 70)]);
    expect(renderExpr(expr)).toBe('between(n,0,59)+between(n,61,69)');
  });

  it('renders a single span without a sum', () => {
    expect(renderExpr(selectExpr([span(5, 6)]))).toBe('between(n,5,5)');
  });

  it('selects nothing for no spans', () => {
    expect(renderExpr(selectExpr([]))).toBe('0');
  });
});
