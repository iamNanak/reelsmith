import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { listTemplates } from './templates.js';
import { validateVisual } from './validate-visual.js';

describe('split layout fits every template that declares it', () => {
  const split = listTemplates().filter((t) => t.layouts.includes('split'));
  for (const canvas of ['9:16', '1:1'] as const) {
    it.each(split.map((t) => t.id))(`%s fits the top half on ${canvas}`, (id) => {
      const template = split.find((t) => t.id === id);
      const visual = {
        template: id,
        anchor: { startWord: 0, endWord: 0 },
        layout: 'split' as const,
        data: { ...template?.example },
        theme: 'style-default',
      };
      expect(validateVisual(visual, { size: canvasSize(canvas) })).toEqual([]);
    });
  }
});
