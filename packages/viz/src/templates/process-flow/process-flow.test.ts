import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { arrangement } from '../../../test/support/arrangement.js';
import { frameAt, ofKind, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';

type Layout = 'full-screen' | 'split' | 'behind-speaker';
const flow = (data: Record<string, unknown>, layout: Layout = 'full-screen') =>
  visualOf('process-flow', data, layout);
const nodes = (...labels: string[]) => labels.map((label) => ({ label }));
const visual = flow({ nodes: nodes('Record', 'Edit plan', 'Render') });

describe('process-flow', () => {
  it('shows the first node alone early and every node and arrow by the stressed word', () => {
    expect(texts(frameAt(visual, 1000))).toEqual(['Record']);
    const settled = frameAt(visual, SETTLE_AT_MS);
    expect(texts(settled)).toEqual(['Record', 'Edit plan', 'Render']);
    const shafts = ofKind(settled, 'path').filter((p) => p.trim !== undefined);
    expect(shafts.map((p) => p.trim?.end)).toEqual([1, 1]);
  });

  it('draws the arrows on with trim instead of growing their paths', () => {
    const mid = ofKind(frameAt(visual, 1400), 'path').find((p) => p.trim !== undefined);
    expect(mid?.trim?.end).toBeGreaterThan(0);
    expect(mid?.trim?.end).toBeLessThan(1);
    expect(mid?.d).toBe(ofKind(frameAt(visual, SETTLE_AT_MS), 'path')[0]?.d);
  });

  it('highlights the last node, or the one flagged', () => {
    const fills = (v = visual) =>
      ofKind(frameAt(v, SETTLE_AT_MS), 'rect')
        .filter((r) => r.width < 1080)
        .map((r) => r.fill);
    expect(fills()).toEqual(['neutral', 'neutral', 'accent']);
    const flagged = flow({
      nodes: [{ label: 'A' }, { label: 'B', highlight: true }, { label: 'C' }],
    });
    expect(fills(flagged)).toEqual(['neutral', 'accent', 'neutral']);
  });

  it('stacks the nodes in a column on 9:16 and a row on 16:9', () => {
    const boxes = (canvas: '9:16' | '16:9') =>
      ofKind(frameAt(visual, SETTLE_AT_MS, canvas), 'rect').filter((r) => r.fill !== 'background');
    expect(arrangement(boxes('9:16'))).toBe('column');
    expect(arrangement(boxes('16:9'))).toBe('row');
  });

  it('allows 2 to 5 nodes and one highlight', () => {
    expect(validateVisual(flow({ nodes: nodes('Only') }))[0]?.path).toBe('data.nodes');
    expect(
      validateVisual(flow({ nodes: nodes('a', 'b', 'c', 'd', 'e', 'f') }))[0]?.message,
    ).toContain('at most 5 nodes');
    const two = flow({
      nodes: [
        { label: 'A', highlight: true },
        { label: 'B', highlight: true },
      ],
    });
    expect(validateVisual(two)[0]?.code).toBe('TOO_MANY_HIGHLIGHTS');
  });

  it('reports five long nodes that do not fit a split', () => {
    const long = flow(
      {
        title: 'The whole pipeline',
        nodes: nodes(
          'Record the raw take',
          'Write the edit plan',
          'Cut every pause',
          'Render',
          'Post it',
        ),
      },
      'split',
    );
    expect(validateVisual(long).map((i) => i.code)).toContain('TOO_DENSE');
  });
});
