import type { Canvas, EditPlan } from '@reelsmith/schema';
import type { DisplayItem, VisualFrameFn } from '../../src/ports/visual-frames.port.js';
import { fixturePlan } from '../render-harness.js';

/** Plans and a stand-in viz frame function for the Phase 2 passes (canvases, camera, visuals). */

export function onCanvas(canvas: Canvas, plan: EditPlan = fixturePlan): EditPlan {
  return { ...plan, canvases: [canvas] };
}

/** A 1.3× punch-in on the face over the first 2 s (source = output there). */
export const punchInPlan: EditPlan = {
  ...fixturePlan,
  camera: {
    moves: [
      {
        id: 'p1',
        range: { startMs: 0, endMs: 2000 },
        kind: 'punch-in',
        target: 'face',
        scale: 1.3,
      },
    ],
  },
};

/** A lower-plate counter on words 0–1. */
export const visualPlan: EditPlan = {
  ...fixturePlan,
  visuals: [
    {
      id: 'v-orders',
      template: 'counter',
      anchor: { startWord: 0, endWord: 1 },
      layout: 'lower-plate',
      data: { value: 100 },
      theme: 'style-default',
    },
  ],
};

/** Until @reelsmith/viz lands: a card, a self-drawing underline and a counter, in canvas px. */
export const standInVisualFrames: VisualFrameFn = ({ size, atMs, window }) => {
  const t = Math.min(1, Math.max(0, (atMs - window.startMs + 200) / 500));
  const width = Math.round(size.width * 0.6);
  const x = Math.round((size.width - width) / 2);
  const y = Math.round(size.height * 0.08);
  const items: DisplayItem[] = [
    { kind: 'rect', x, y, width, height: 180, radius: 24, fill: 'background', opacity: t },
    {
      kind: 'text',
      text: `${String(Math.round(100 * t))} orders`,
      x: size.width / 2,
      y: y + 30,
      font: { family: 'Inter', weight: 800, sizePx: 80 },
      align: 'center',
      color: 'text',
      opacity: t,
    },
    {
      kind: 'path',
      d: `M ${String(x + 40)} ${String(y + 150)} L ${String(x + width - 40)} ${String(y + 150)}`,
      stroke: { color: 'accent', widthPx: 8, cap: 'round' },
      trim: { start: 0, end: t },
    },
  ];
  return { items };
};
