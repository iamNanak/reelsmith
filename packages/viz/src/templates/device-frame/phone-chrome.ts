import type { DisplayItem } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import type { Chrome } from './browser-chrome.js';

/** A tall phone body (about 9:19) as large as the box allows, centred in it. */
export function phoneOuter(box: Box): Box {
  const width = Math.min(box.width, Math.round(box.height * 0.49));
  const height = Math.min(box.height, Math.round(width / 0.49));
  return {
    x: box.x + Math.round((box.width - width) / 2),
    y: box.y + Math.round((box.height - height) / 2),
    width,
    height,
  };
}

/** A generic phone: dark rounded body, the screen inset, a notch pill. No brand marks. */
export function phoneChrome(outer: Box): Chrome {
  const body = phoneOuter(outer);
  const bodyRadius = Math.round(body.width * 0.12);
  const inset = Math.max(2, Math.round(body.width * 0.04));
  const content: Box = {
    x: body.x + inset,
    y: body.y + inset,
    width: body.width - 2 * inset,
    height: body.height - 2 * inset,
  };
  const radius = Math.max(1, bodyRadius - inset);
  const notchWidth = Math.round(content.width * 0.28);
  const notchHeight = Math.max(2, Math.round(content.height * 0.03));
  const items: DisplayItem[] = [{ kind: 'rect', ...body, fill: '#111111ff', radius: bodyRadius }];
  const overlay: DisplayItem[] = [
    {
      kind: 'rect',
      x: content.x + Math.round((content.width - notchWidth) / 2),
      y: content.y + Math.round(content.height * 0.012),
      width: notchWidth,
      height: notchHeight,
      fill: '#111111ff',
      radius: Math.round(notchHeight / 2),
    },
  ];
  return { items, content, radius, overlay };
}
