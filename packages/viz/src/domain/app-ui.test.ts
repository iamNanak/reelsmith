import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { DisplayItem } from './display-list.js';
import { appUiIssues } from './app-ui.js';

const frame = { layout: 'full-screen' as const, size: canvasSize('9:16'), appUi: { top: 0.15 } };
const font = { family: 'Inter', sizePx: 80, weight: 700 };

function text(y: number): DisplayItem {
  return { kind: 'text', text: 'Hi', x: 540, y, font, color: 'text', align: 'center' };
}

describe('appUiIssues', () => {
  it('warns when a text item starts above the 15% line (y 288 on 1080x1920)', () => {
    expect(appUiIssues([text(287)], frame).map((i) => i.code)).toEqual(['VISUAL_UNDER_APP_UI']);
    expect(appUiIssues([text(288)], frame)).toEqual([]);
  });

  it('ignores shapes: a box above the line with its text below is silent', () => {
    const box: DisplayItem = {
      kind: 'rect',
      x: 100,
      y: 100,
      width: 300,
      height: 300,
      fill: 'accent',
    };
    expect(appUiIssues([box, text(400)], frame)).toEqual([]);
  });

  it('checks lower-plate, and skips split and behind-speaker', () => {
    expect(appUiIssues([text(100)], { ...frame, layout: 'lower-plate' })).toHaveLength(1);
    expect(appUiIssues([text(100)], { ...frame, layout: 'split' })).toEqual([]);
    expect(appUiIssues([text(100)], { ...frame, layout: 'face-circle' })).toEqual([]);
    expect(appUiIssues([text(100)], { ...frame, layout: 'behind-speaker' })).toEqual([]);
  });

  it('leaves out the lower-plate advice when the visual is already a lower-plate', () => {
    const [plate] = appUiIssues([text(100)], { ...frame, layout: 'lower-plate' });
    expect(plate?.hint).not.toContain('lower-plate');
    const [full] = appUiIssues([text(100)], frame);
    expect(full?.hint).toContain('lower-plate');
  });
});
