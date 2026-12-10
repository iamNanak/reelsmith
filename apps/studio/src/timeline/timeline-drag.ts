// 1:1 drags with pointer capture: range edges, whole ranges and points, snapped to word edges.
// The grab offset is kept (movement is measured from pointer-down); past the clip's ends the item
// rubber-bands, and on release it springs (with a little bounce) to where the edit landed.
import type { TimeRange } from '@reelsmith/schema';
import { animate } from 'motion';
import { SPRING_RELEASE, prefersReducedMotion } from '../ui/motion.js';
import { dragRange, type DragHandle } from './drag.js';
import { msToPx, pxToMs, rubberBand } from './scale.js';
import type { TrackItem } from './tracks.js';

const SNAP_PX = 8;
const CLICK_SLOP_PX = 3;
const BAND_PX = 80;

export interface DragContext {
  readonly pxPerMs: number;
  readonly durationMs: number;
  readonly edges: readonly number[];
  /** Called once on release with the new range; resolves false if the edit was refused. */
  readonly commit: (item: TrackItem, range: TimeRange) => Promise<boolean>;
  /** A press without movement. */
  readonly click: (item: TrackItem, event: PointerEvent) => void;
}

interface Geometry {
  readonly x: number;
  readonly width: number;
}

interface Session {
  readonly node: HTMLElement;
  readonly item: TrackItem;
  readonly ctx: DragContext;
  readonly handle: DragHandle | undefined;
  readonly originX: number;
  moved: boolean;
  range: TimeRange;
}

function geometry(range: TimeRange, pxPerMs: number): Geometry {
  return {
    x: msToPx(range.startMs, pxPerMs),
    width: Math.max(4, msToPx(range.endMs - range.startMs, pxPerMs)),
  };
}

function place(node: HTMLElement, g: Geometry): void {
  node.style.transform = `translateX(${String(g.x)}px)`;
  node.style.width = `${String(g.width)}px`;
}

/** Pixel overshoot past the clip's ends, for the rubber band. */
function overshootPx(s: Session, deltaMs: number): number {
  const start = s.item.range.startMs + deltaMs;
  const end = s.item.range.endMs + deltaMs;
  if (s.handle !== 'end' && start < 0) return msToPx(start, s.ctx.pxPerMs);
  if (s.handle !== 'start' && end > s.ctx.durationMs)
    return msToPx(end - s.ctx.durationMs, s.ctx.pxPerMs);
  return 0;
}

function handleOf(target: EventTarget | null, item: TrackItem): DragHandle | undefined {
  const named = (target as HTMLElement | null)?.dataset['handle'];
  if (named === 'start' || named === 'end') return named;
  return item.editable === 'none' ? undefined : 'move';
}

function move(s: Session, e: PointerEvent): void {
  const dx = e.clientX - s.originX;
  if (!s.moved && Math.abs(dx) < CLICK_SLOP_PX) return;
  if (s.handle === undefined) return;
  s.moved = true;
  const deltaMs = pxToMs(dx, s.ctx.pxPerMs);
  const snapThresholdMs = pxToMs(SNAP_PX, s.ctx.pxPerMs);
  const { ctx, item } = s;
  s.range = dragRange({
    range: item.range,
    handle: s.handle,
    deltaMs,
    durationMs: ctx.durationMs,
    edges: ctx.edges,
    snapThresholdMs,
  });
  if (item.editable === 'point') {
    s.range = {
      startMs: s.range.startMs,
      endMs: s.range.startMs + (item.range.endMs - item.range.startMs),
    };
  }
  const g = geometry(s.range, ctx.pxPerMs);
  place(s.node, { ...g, x: g.x + rubberBand(overshootPx(s, deltaMs), BAND_PX) });
  s.node.dataset['time'] =
    `${(s.range.startMs / 1000).toFixed(2)}–${(s.range.endMs / 1000).toFixed(2)} s`;
}

export function startDrag(
  event: PointerEvent,
  req: { node: HTMLElement; item: TrackItem; ctx: DragContext },
): void {
  const { node } = req;
  const s: Session = {
    ...req,
    handle: handleOf(event.target, req.item),
    originX: event.clientX,
    moved: false,
    range: req.item.range,
  };
  node.setPointerCapture(event.pointerId);
  node.classList.add('is-dragging');
  const onMove = (e: PointerEvent): void => {
    move(s, e);
  };
  const onUp = (e: PointerEvent): void => {
    node.removeEventListener('pointermove', onMove);
    node.removeEventListener('pointerup', onUp);
    node.removeEventListener('pointercancel', onUp);
    node.classList.remove('is-dragging');
    delete node.dataset['time'];
    if (s.moved) void settle(s);
    else s.ctx.click(s.item, e);
  };
  node.addEventListener('pointermove', onMove);
  node.addEventListener('pointerup', onUp);
  node.addEventListener('pointercancel', onUp);
}

/** Springs to the dragged range, commits it, and springs back if the edit was refused. */
async function settle(s: Session): Promise<void> {
  springPlace(s.node, geometry(s.range, s.ctx.pxPerMs));
  const unchanged =
    s.range.startMs === s.item.range.startMs && s.range.endMs === s.item.range.endMs;
  const ok = unchanged || (await s.ctx.commit(s.item, s.range));
  if (!ok) springPlace(s.node, geometry(s.item.range, s.ctx.pxPerMs));
}

function springPlace(node: HTMLElement, g: Geometry): void {
  if (prefersReducedMotion()) {
    place(node, g);
    return;
  }
  node.style.width = `${String(g.width)}px`;
  animate(node, { x: [currentX(node), g.x] }, SPRING_RELEASE);
}

function currentX(node: HTMLElement): number {
  const match = /translateX\((-?[\d.]+)px\)/.exec(node.style.transform);
  return match === null ? 0 : Number(match[1]);
}
