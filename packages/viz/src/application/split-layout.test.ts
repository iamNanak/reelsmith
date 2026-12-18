import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { listTemplates } from './templates.js';
import { validateVisual } from './validate-visual.js';

describe('split layout fits every template that declares it', () => {
  const split = listTemplates().filter((t) => t.layouts.includes('split'));
  for (const canvas of ['9:16', '1:1'] as const) {
    it.each(split.map((t) => t.id))(`%s fits the top half on ${canvas}`, (id) => {
      const template = split.find((t) => t.id === id);
      // One word, except scene: its example puts a piece on the visual's second word.
      const visual = {
        template: id,
        anchor: { startWord: 0, endWord: id === 'scene' ? 1 : 0 },
        layout: 'split' as const,
        data: { ...template?.example },
        theme: 'style-default',
      };
      expect(validateVisual(visual, { size: canvasSize(canvas) })).toEqual([]);
    });
  }
});

describe('face-circle layout fits every template that declares it', () => {
  const circled = listTemplates().filter((t) => t.layouts.includes('face-circle'));
  for (const canvas of ['9:16', '4:5'] as const) {
    it.each(circled.map((t) => t.id))(`%s fits above the circle on ${canvas}`, (id) => {
      const template = circled.find((t) => t.id === id);
      const visual = {
        template: id,
        anchor: { startWord: 0, endWord: 0 },
        layout: 'face-circle' as const,
        data: { ...template?.example },
        theme: 'style-default',
      };
      expect(validateVisual(visual, { size: canvasSize(canvas) })).toEqual([]);
    });
  }
});
