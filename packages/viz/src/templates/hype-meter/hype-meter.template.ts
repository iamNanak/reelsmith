import type { DisplayItem } from '../../domain/display-list.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { bodyFont } from '../../domain/theme.js';
import { circlePathData } from '../../layout/shapes.js';
import { textBlock } from '../../layout/text-items.js';
import { HypeMeterSlots, type HypeMeterData } from './slots.schema.js';

const TIP_RADIUS_FACTOR = 0.75;

interface TrackGeometry {
  trackX: number;
  trackY: number;
  trackW: number;
  trackH: number;
  tipR: number;
}

function fillItems(data: HypeMeterData, ctx: FrameContext, g: TrackGeometry): DisplayItem[] {
  const fillW = g.trackW * (data.value / 100) * ctx.motion.value;
  if (fillW < 1) return [];
  const fill: DisplayItem = {
    kind: 'rect',
    x: g.trackX,
    y: g.trackY,
    width: fillW,
    height: g.trackH,
    fill: 'accent',
    radius: g.trackH / 2,
    gradient: { from: 'neutral', to: 'accent', angleDeg: 0 },
  };
  const tip: DisplayItem = {
    kind: 'path',
    d: circlePathData(g.trackX + fillW, g.trackY + g.trackH / 2, g.tipR),
    fill: 'text',
  };
  return [fill, tip];
}

function frame(data: HypeMeterData, ctx: FrameContext): DisplayItem[] {
  const { box } = ctx;
  const trackH = ctx.bodyPx * 0.8;
  const tipR = trackH * TIP_RADIUS_FACTOR;
  const gap = ctx.minTextPx * 0.5;
  const label = textBlock(ctx, {
    text: data.label,
    path: 'data.label',
    x: box.x + box.width / 2,
    y: 0,
    maxWidth: box.width,
    preferredPx: ctx.bodyPx,
    font: bodyFont(ctx.theme),
    align: 'center',
  });
  const blockH = label.height + gap + tipR * 2;
  const top = box.y + Math.max(0, (box.height - blockH) / 2);
  const labelItems = label.items.map((item) => ({ ...item, y: item.y + top }));
  // Inset so the round tip stays inside the box at both ends.
  const trackX = box.x + tipR;
  const trackW = box.width - tipR * 2;
  const trackY = top + label.height + gap + tipR - trackH / 2;
  const track: DisplayItem = {
    kind: 'rect',
    x: trackX,
    y: trackY,
    width: trackW,
    height: trackH,
    fill: 'neutral',
    opacity: 0.35,
    radius: trackH / 2,
  };
  return [track, ...fillItems(data, ctx, { trackX, trackY, trackW, trackH, tipR }), ...labelItems];
}

export const hypeMeterTemplate = defineTemplate({
  id: 'hype-meter',
  summary: 'A meter that fills to a level with a warm gradient. Data: label, value (0–100)',
  layouts: ['full-screen', 'lower-plate', 'top-card', 'behind-speaker', 'split', 'face-circle'],
  slots: HypeMeterSlots,
  example: { label: 'Hype', value: 90 },
  frame,
});
