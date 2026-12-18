import type { CanvasSize } from '@reelsmith/schema';
import type { DisplayColor, DisplayItem, DisplayList, ThemeToken } from '../../src/index.js';
import { safeBox } from '../../src/domain/safe-area.js';

/**
 * Test-only rasteriser: turns a display list into an SVG file, standing in for render until it
 * paints display lists itself. Not part of the package API.
 */

const PROOF_PALETTE: Readonly<Record<ThemeToken, string>> = {
  accent: '#ffc83dff',
  neutral: '#8a93a3ff',
  text: '#ffffffff',
  background: '#12151cff',
  win: '#2fd06aff',
  lose: '#ff5050ff',
};

function color(value: DisplayColor): string {
  const hex = value.startsWith('#') ? value : PROOF_PALETTE[value as ThemeToken];
  return hex.slice(0, 7);
}

function alpha(value: DisplayColor, opacity: number | undefined): number {
  const hex = value.startsWith('#') ? value : PROOF_PALETTE[value as ThemeToken];
  return (parseInt(hex.slice(7, 9), 16) / 255) * (opacity ?? 1);
}

function escape(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function pathSvg(item: Extract<DisplayItem, { kind: 'path' }>): string {
  const fill = item.fill === undefined ? 'none' : color(item.fill);
  const fillOpacity = item.fill === undefined ? 0 : alpha(item.fill, item.opacity);
  let stroke = '';
  if (item.stroke !== undefined) {
    const s = item.stroke;
    stroke = ` stroke="${color(s.color)}" stroke-opacity="${String(alpha(s.color, item.opacity))}" stroke-width="${String(s.widthPx)}" stroke-linecap="${s.cap ?? 'butt'}"`;
    if (s.join !== undefined) stroke += ` stroke-linejoin="${s.join}"`;
    if (item.trim !== undefined) {
      const length = Math.max(0, item.trim.end - item.trim.start);
      stroke += ` pathLength="1" stroke-dasharray="${String(length)} 2" stroke-dashoffset="${String(-item.trim.start)}"`;
    }
  }
  return `<path d="${item.d}" fill="${fill}" fill-opacity="${String(fillOpacity)}"${stroke}/>`;
}

function itemShape(item: DisplayItem): string {
  switch (item.kind) {
    case 'rect':
      return `<rect x="${String(item.x)}" y="${String(item.y)}" width="${String(item.width)}" height="${String(item.height)}" rx="${String(item.radius ?? 0)}" fill="${color(item.fill)}" fill-opacity="${String(alpha(item.fill, item.opacity))}"/>`;
    case 'path':
      return pathSvg(item);
    case 'text': {
      const anchor = { left: 'start', center: 'middle', right: 'end' }[item.align];
      const baseline = item.y + item.font.sizePx * 0.8;
      return `<text x="${String(item.x)}" y="${String(baseline)}" font-family="${item.font.family}, Helvetica, Arial, sans-serif" font-weight="${String(item.font.weight)}" font-size="${String(item.font.sizePx)}" text-anchor="${anchor}" fill="${color(item.color)}" fill-opacity="${String(alpha(item.color, item.opacity))}">${escape(item.text)}</text>`;
    }
    case 'image':
      return `<rect x="${String(item.x)}" y="${String(item.y)}" width="${String(item.width)}" height="${String(item.height)}" fill="#4a5568" fill-opacity="${String(item.opacity ?? 1)}"${item.fit === 'contain' ? ' preserveAspectRatio="xMidYMid meet"' : ''}/><text x="${String(item.x + 12)}" y="${String(item.y + 40)}" font-size="28" fill="#fff">${escape(item.ref)}</text>`;
  }
}

/** Scale about the item's origin, then move by dx, dy; no transform draws the item as is. */
function itemSvg(item: DisplayItem): string {
  const t = item.transform;
  const shape = itemShape(item);
  if (t === undefined) return shape;
  const move = `translate(${String(t.dx ?? 0)} ${String(t.dy ?? 0)})`;
  const scale = `translate(${String(t.originX)} ${String(t.originY)}) scale(${String(t.scale)}) translate(${String(-t.originX)} ${String(-t.originY)})`;
  return `<g transform="${move} ${scale}">${shape}</g>`;
}

/** Placeholder footage, the visual, then the unsafe zones outlined in red. */
export function displayListToSvg(list: DisplayList, size: CanvasSize): string {
  const safe = safeBox(size);
  const footage = `<defs><linearGradient id="f" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="#3b4a5a"/><stop offset="1" stop-color="#1d2630"/></linearGradient></defs><rect width="${String(size.width)}" height="${String(size.height)}" fill="url(#f)"/>`;
  const zone = `<rect x="${String(safe.x)}" y="${String(safe.y)}" width="${String(safe.width)}" height="${String(safe.height)}" fill="none" stroke="#ff4d4d" stroke-opacity="0.6" stroke-width="3" stroke-dasharray="16 10"/>`;
  const body = list.items.map(itemSvg).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${String(size.width)}" height="${String(size.height)}" viewBox="0 0 ${String(size.width)} ${String(size.height)}">\n${footage}\n${body}\n${zone}\n</svg>\n`;
}
