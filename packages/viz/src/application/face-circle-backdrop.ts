import type { DisplayItem } from '../domain/display-list.js';
import { faceCircleGeometry } from '../domain/face-circle.js';
import type { VisualFrameRequest } from './frame-context.js';

/**
 * The opaque designed backdrop of a face-circle, and a filled disc where the speaker's circle
 * goes, so a masked speaker sits on it. Render draws the face crop and ring on top.
 */
export function faceCircleBackdrop(request: VisualFrameRequest): DisplayItem[] {
  const { size, captionBox } = request;
  const circle = faceCircleGeometry(size, captionBox?.y)?.circle;
  const frame: DisplayItem = {
    kind: 'rect',
    x: 0,
    y: 0,
    width: size.width,
    height: size.height,
    fill: 'background',
  };
  if (circle === undefined) return [frame];
  return [frame, { kind: 'rect', ...circle, fill: 'neutral', radius: circle.width / 2 }];
}
