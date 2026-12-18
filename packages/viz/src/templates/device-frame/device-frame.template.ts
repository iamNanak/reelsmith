import type { DisplayItem, DisplayPath } from '../../domain/display-list.js';
import { easedProgress } from '../../domain/motion.js';
import type { Box } from '../../domain/safe-area.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { circlePathData } from '../../layout/shapes.js';
import { browserChrome, type Chrome } from './browser-chrome.js';
import { phoneChrome } from './phone-chrome.js';
import { DeviceFrameSlots, isVideoMedia, type DeviceFrameData } from './slots.schema.js';

/** The cursor glides in over this long before the click lands. */
export const CURSOR_MS = 600;
/** The click ripple grows and fades over this long. */
export const RIPPLE_MS = 800;
const CURSOR_FILL = '#1a73e8cc';

function content(data: DeviceFrameData, chrome: Chrome, ctx: FrameContext): DisplayItem {
  const base = {
    kind: 'image' as const,
    ref: data.media,
    ...chrome.content,
    radius: chrome.radius,
  };
  if (isVideoMedia(data.media)) {
    const frameMs = (data.startMs ?? 0) + Math.max(0, ctx.motion.localMs);
    return { ...base, cover: { zoom: 1, x: 0.5, y: 0.5 }, frameMs };
  }
  const y = (data.scroll ?? 0) * ctx.motion.value;
  return { ...base, cover: { zoom: 1, x: 0.5, y } };
}

function clickPoint(click: { x: number; y: number }, screen: Box): { x: number; y: number } {
  return { x: screen.x + click.x * screen.width, y: screen.y + click.y * screen.height };
}

/** The cursor dot glides in from below the screen's middle, then stays on the click point. */
function cursor(target: { x: number; y: number }, screen: Box, ctx: FrameContext): DisplayItem[] {
  const { localMs, settleMs } = ctx.motion;
  if (localMs < settleMs - CURSOR_MS) return [];
  const p = easedProgress(localMs, settleMs - CURSOR_MS, settleMs);
  const fromX = screen.x + screen.width / 2;
  const fromY = screen.y + screen.height;
  const x = fromX + (target.x - fromX) * p;
  const y = fromY + (target.y - fromY) * p;
  const path: DisplayPath = {
    kind: 'path',
    d: circlePathData(x, y, ctx.bodyPx * 0.22),
    fill: CURSOR_FILL,
  };
  return [path];
}

/** A ring that grows from 0.3 to 1.3 body-text sizes and fades out, starting at settle. */
function ripple(target: { x: number; y: number }, ctx: FrameContext): DisplayItem[] {
  const t = (ctx.motion.localMs - ctx.motion.settleMs) / RIPPLE_MS;
  if (t <= 0 || t >= 1) return [];
  const path: DisplayPath = {
    kind: 'path',
    d: circlePathData(target.x, target.y, (0.3 + t) * ctx.bodyPx),
    stroke: { color: 'accent', widthPx: Math.max(2, Math.round(ctx.bodyPx * 0.12)) },
    opacity: 1 - t,
  };
  return [path];
}

function frame(data: DeviceFrameData, ctx: FrameContext): DisplayItem[] {
  const chrome =
    data.device === 'browser' ? browserChrome(ctx.box, ctx, data.url) : phoneChrome(ctx.box);
  const items = [...chrome.items, content(data, chrome, ctx), ...(chrome.overlay ?? [])];
  if (data.click === undefined) return items;
  const target = clickPoint(data.click, chrome.content);
  return [...items, ...cursor(target, chrome.content, ctx), ...ripple(target, ctx)];
}

export const deviceFrameTemplate = defineTemplate<DeviceFrameData>({
  id: 'device-frame',
  summary:
    'A screenshot or screen recording inside a clean browser or phone frame, with an optional slow scroll (images) and a click ripple. Use phone for portrait recordings, browser for landscape. Data: device, media, startMs?, url?, scroll? (0–1), click? {x, y}',
  layouts: ['full-screen', 'split', 'face-circle'],
  slots: DeviceFrameSlots,
  example: {
    device: 'browser',
    media: '/clips/pricing.png',
    url: 'example.com/plans',
    scroll: 0.3,
    click: { x: 0.5, y: 0.4 },
  },
  frame,
});
