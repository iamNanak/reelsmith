import type { DisplayItem } from '../../domain/display-list.js';
import type { Box } from '../../domain/safe-area.js';
import type { FrameContext } from '../../domain/template.js';
import { bodyFont } from '../../domain/theme.js';
import { circlePathData } from '../../layout/shapes.js';
import { estimateTextWidth } from '../../domain/text-fit.js';
import { textBlock } from '../../layout/text-items.js';

export interface Chrome {
  readonly items: DisplayItem[];
  /** Where the screen content goes. */
  readonly content: Box;
  /** Corner radius of the content, in px. */
  readonly radius: number;
  /** Drawn after the content (a phone's notch sits over the screen). */
  readonly overlay?: DisplayItem[];
}

interface Row {
  readonly outer: Box;
  /** One bar row's height: the unit the dots and pill are sized from. */
  readonly bar: number;
  readonly rowTwo: boolean;
}

const DOTS = ['#ff5f57ff', '#febc2eff', '#28c840ff'] as const;

/** Height of one bar row: tall enough for the address text at the preferred size. */
function barHeight(ctx: FrameContext): number {
  return Math.round(ctx.bodyPx * 2.2);
}

/** Pill padding and the pill's side margin on a narrow canvas, in px. */
function narrowGap(bar: number): number {
  return Math.max(4, Math.round(bar * 0.05));
}

/**
 * The dots and the address share one row when the url fits beside them at the minimum text size.
 * On a narrow canvas (9:16) they do not, so the pill gets its own full-width row under the dots.
 */
function stacked(outer: Box, bar: number, urlWidth: number | undefined): boolean {
  if (urlWidth === undefined) return false;
  const left = bar * 0.18 + 3 * bar * 0.13 + bar * 0.02;
  const room = outer.width - left - bar * 0.12 - 2 * Math.round(bar * 0.64 * 0.15);
  return urlWidth > room;
}

/** Frame size for a screen: 4:3-ish, as large as the box allows. */
export function browserOuter(box: Box): Box {
  const height = Math.min(box.height, Math.round(box.width * 0.8));
  const width = Math.min(box.width, Math.round(height / 0.8));
  return {
    x: box.x + Math.round((box.width - width) / 2),
    y: box.y + Math.round((box.height - height) / 2),
    width,
    height,
  };
}

function dots(outer: Box, bar: number, rowTwo: boolean): DisplayItem[] {
  return DOTS.map((fill, i): DisplayItem => ({
    kind: 'path',
    d: circlePathData(
      outer.x + bar * 0.18 + i * bar * 0.13,
      outer.y + (rowTwo ? bar * 0.3 : bar / 2),
      bar * 0.045,
    ),
    fill,
  }));
}

function address(row: Row, ctx: FrameContext, url?: string): DisplayItem[] {
  const { outer, bar, rowTwo } = row;
  const gap = narrowGap(bar);
  const left = rowTwo ? outer.x + gap : outer.x + bar * 0.18 + 3 * bar * 0.13 + bar * 0.02;
  const pill: Box = {
    x: left,
    y: outer.y + (rowTwo ? bar * 0.6 : bar * 0.18),
    width: outer.x + outer.width - (rowTwo ? gap : bar * 0.12) - left,
    height: bar * 0.64,
  };
  const items: DisplayItem[] = [
    { kind: 'rect', ...pill, fill: '#ffffffff', radius: Math.round(pill.height / 2) },
  ];
  if (url === undefined) return items;
  const pad = rowTwo ? gap : Math.round(pill.height * 0.15);
  const block = textBlock(ctx, {
    text: url,
    path: 'data.url',
    x: pill.x + pad,
    y: 0,
    maxWidth: pill.width - 2 * pad,
    preferredPx: ctx.bodyPx,
    font: bodyFont(ctx.theme),
    color: '#555555ff',
  });
  const top = pill.y + (pill.height - block.height) / 2;
  return [...items, ...block.items.map((item) => ({ ...item, y: item.y + top }))];
}

/** A generic browser window: three dots, an address pill and the page below. No brand marks. */
export function browserChrome(screen: Box, ctx: FrameContext, url?: string): Chrome {
  const outer = browserOuter(screen);
  const row = barHeight(ctx);
  const urlWidth = url === undefined ? undefined : estimateTextWidth(url, ctx.minTextPx);
  const rowTwo = stacked(outer, row, urlWidth);
  const bar = rowTwo ? Math.round(row * 1.4) : row;
  const radius = Math.round(outer.width * 0.02);
  const items: DisplayItem[] = [
    { kind: 'rect', ...outer, fill: '#ffffffff', radius },
    { kind: 'rect', ...outer, height: bar, fill: '#eceff1ff', radius },
    { kind: 'rect', ...outer, y: outer.y + bar / 2, height: bar / 2, fill: '#eceff1ff' },
    ...dots(outer, row, rowTwo),
    ...address({ outer, bar: row, rowTwo }, ctx, url),
  ];
  const content: Box = {
    x: outer.x,
    y: outer.y + bar,
    width: outer.width,
    height: outer.height - bar,
  };
  return { items, content, radius };
}
