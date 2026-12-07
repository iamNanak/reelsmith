import { padAndClip, unionRect } from '../../src/domain/alpha-bounds.js';
import { resolveColor, type Rgba } from '../../src/domain/display-color.js';
import type { Rect, Size } from '../../src/domain/geometry.js';
import type { DisplayListPaint, PaintedList } from '../../src/ports/display-list-painter.port.js';
import { graphemeCount } from '../../src/domain/scripts.js';
import type { DisplayItem, DisplayPath, DisplayText } from '../../src/ports/visual-frames.port.js';

/**
 * Display lists without Skia: every item is a filled box in its colour (text is half its size
 * wide per character, a path is the box around its numbers, an image is its rect).
 */
interface Box {
  readonly rect: Rect;
  readonly rgba: Rgba;
}

function pathRect(d: string): Rect | undefined {
  const numbers = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const xs = numbers.filter((_, i) => i % 2 === 0);
  const ys = numbers.filter((_, i) => i % 2 === 1);
  if (xs.length === 0 || ys.length === 0) return undefined;
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return {
    x,
    y,
    width: Math.max(1, Math.max(...xs) - x),
    height: Math.max(1, Math.max(...ys) - y),
  };
}

function textBox(item: DisplayText, colors: Readonly<Record<string, string>>): Box | undefined {
  const rgba = resolveColor(item.color, colors, item.opacity);
  const width = graphemeCount(item.text) * item.font.sizePx * 0.5;
  const x = item.x - { left: 0, center: width / 2, right: width }[item.align];
  const rect = { x, y: item.y, width, height: item.font.sizePx };
  return rgba === undefined ? undefined : { rect, rgba };
}

function pathBox(item: DisplayPath, colors: Readonly<Record<string, string>>): Box | undefined {
  const rgba = resolveColor(item.stroke?.color ?? item.fill ?? '', colors, item.opacity);
  const rect = pathRect(item.d);
  return rgba === undefined || rect === undefined ? undefined : { rect, rgba };
}

function itemBox(item: DisplayItem, paint: DisplayListPaint, missing: string[]): Box | undefined {
  const colors = paint.theme.colors;
  if (item.kind === 'rect') {
    const rgba = resolveColor(item.fill, colors, item.opacity);
    return rgba === undefined ? undefined : { rect: item, rgba };
  }
  if (item.kind === 'text') return textBox(item, colors);
  if (item.kind === 'path') return pathBox(item, colors);
  if (paint.images.image(item.ref) === undefined) missing.push(item.ref);
  else return { rect: item, rgba: [255, 255, 255, 255] };
  return undefined;
}

function fillBoxes(boxes: readonly Box[], region: Rect): Uint8Array {
  const data = new Uint8Array(region.width * region.height * 4);
  for (const { rect, rgba } of boxes) {
    const left = Math.max(region.x, Math.round(rect.x));
    const right = Math.min(region.x + region.width, Math.round(rect.x + rect.width));
    const top = Math.max(region.y, Math.round(rect.y));
    const bottom = Math.min(region.y + region.height, Math.round(rect.y + rect.height));
    for (let y = top; y < bottom; y += 1) {
      for (let x = left; x < right; x += 1) {
        data.set(rgba, ((y - region.y) * region.width + (x - region.x)) * 4);
      }
    }
  }
  return data;
}

export function fakePaintDisplayList(paint: DisplayListPaint, size: Size): PaintedList {
  const missingImages: string[] = [];
  const boxes = paint.list.items.flatMap((item) => itemBox(item, paint, missingImages) ?? []);
  const bounds = boxes.reduce<Rect | undefined>((all, box) => unionRect(all, box.rect), undefined);
  const region = bounds === undefined ? undefined : padAndClip(bounds, 0, size);
  if (region === undefined) return { region: undefined, missingImages };
  return { region: { box: region, data: fillBoxes(boxes, region) }, missingImages };
}
