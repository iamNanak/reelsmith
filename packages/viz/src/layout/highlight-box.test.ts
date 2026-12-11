import { describe, expect, it } from 'vitest';
import { validateVisual } from '../application/validate-visual.js';
import { visualFrame } from '../application/visual-frame.js';
import { canvasSize } from '@reelsmith/schema';
import { visualOf, WINDOW, WORDS } from '../../test/support/frames.js';

const frame = (template: string, data: Record<string, unknown>, theme: string) =>
  visualFrame({
    visual: visualOf(template, data, 'behind-speaker'),
    theme: { id: theme },
    size: canvasSize('9:16'),
    atMs: WINDOW.endMs - 1,
    window: WINDOW,
    words: WORDS,
  }).items;

describe('paper theme', () => {
  it('sets the key word in dark ink on one yellow box', () => {
    const items = frame('key-word', { word: 'No digital replicas' }, 'paper');
    const boxes = items.filter((i) => i.kind === 'rect' && i.fill === 'accent');
    const inks = items.flatMap((i) => (i.kind === 'text' ? [i.color] : []));
    expect(boxes.length).toBe(inks.length);
    expect(new Set(inks)).toEqual(new Set(['text']));
  });

  it('keeps every box inside the safe area, even for a full-width phrase', () => {
    const visual = { ...visualOf('key-word', { word: 'No digital replicas' }, 'behind-speaker') };
    const errors = validateVisual({ ...visual, theme: 'paper' });
    expect(errors.filter((e) => e.severity === 'error')).toEqual([]);
  });

  it('boxes a counter’s number but not its label', () => {
    const items = frame('stat-counter', { value: 15, label: 'image references' }, 'paper');
    expect(items.filter((i) => i.kind === 'rect' && i.fill === 'accent')).toHaveLength(1);
  });

  it('leaves the other themes as they were', () => {
    const items = frame('key-word', { word: 'No digital replicas' }, 'style-default');
    expect(items.some((i) => i.kind === 'rect')).toBe(false);
    expect(items.every((i) => i.kind !== 'text' || i.color === 'accent')).toBe(true);
  });
});
