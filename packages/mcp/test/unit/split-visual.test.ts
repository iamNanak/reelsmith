import type { Canvas, Visual } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createVizVisualCatalog } from '../../src/adapters/viz-visual-catalog.adapter.js';
import { visualIssues } from '../../src/domain/visual-issues.js';
import { examplePlan } from '../fixtures.js';

const split: Visual = {
  id: 'hook',
  template: 'stat-counter',
  anchor: { startWord: 1, endWord: 4 },
  layout: 'split',
  data: { value: 3_200_000, label: 'people watched the launch' },
  theme: 'style-default',
};

describe('a split visual in plan_edit', () => {
  const catalog = createVizVisualCatalog();
  const canvases: Canvas[] = ['9:16', '1:1', '16:9'];

  it('validates on 9:16 and 1:1, and on 16:9 where it falls back to full-screen', async () => {
    for (const canvas of canvases) {
      const captionBox = await catalog.captionBox('mural', canvas);
      const frame = captionBox === undefined ? { canvas } : { canvas, captionBox };
      expect(catalog.validate(split, frame), canvas).toEqual([]);
    }
  });

  it('raises no visual issues across all three canvases of one plan', async () => {
    const plan = examplePlan({ canvases, visuals: [split] });
    const boxes = new Map<Canvas, Awaited<ReturnType<typeof catalog.captionBox>>>();
    for (const canvas of canvases) boxes.set(canvas, await catalog.captionBox('mural', canvas));
    const issues = visualIssues(plan, (visual, canvas) => {
      const captionBox = boxes.get(canvas);
      return catalog.validate(
        visual,
        captionBox === undefined ? { canvas } : { canvas, captionBox },
      );
    });
    expect(issues).toEqual([]);
  });

  it('lists split among every template layout list_assets prints', () => {
    for (const template of catalog.listTemplates()) expect(template.layouts).toContain('split');
  });
});
