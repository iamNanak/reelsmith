import { boxesOverlap, type Box } from './safe-area.js';

/** The box grown by `by` px on every side. */
export function growBox(box: Box, by: number): Box {
  return { x: box.x - by, y: box.y - by, width: box.width + 2 * by, height: box.height + 2 * by };
}

function stripsAround(area: Box, box: Box): Box[] {
  const right = area.x + area.width;
  const boxRight = Math.max(area.x, box.x + box.width);
  return [
    { ...area, width: Math.min(area.width, box.x - area.x) },
    { ...area, x: boxRight, width: right - boxRight },
    { ...area, height: Math.min(area.height, box.y - area.y) },
  ];
}

/** The strip shortened to end above every box it runs into; undefined if a box is beside its top. */
function clearOf(strip: Box, boxes: readonly Box[]): Box | undefined {
  let height = strip.height;
  for (const box of boxes) {
    if (!boxesOverlap({ ...strip, height }, box)) continue;
    if (box.y <= strip.y) return undefined;
    height = box.y - strip.y;
  }
  return { ...strip, height };
}

/**
 * Room for a behind-speaker visual where the speaker is not: strips of `area` to the left,
 * right and above each speaker box, cut short where another speaker box starts below, all
 * `gap` px clear of every box. Largest first.
 */
export function roomBeside(area: Box, speakers: readonly Box[], gap: number): Box[] {
  const keepOut = speakers.map((box) => growBox(box, gap));
  return keepOut
    .flatMap((box) => stripsAround(area, box))
    .filter((strip) => strip.width > 0 && strip.height > 0)
    .map((strip) => clearOf(strip, keepOut))
    .filter((strip): strip is Box => strip !== undefined && strip.height > 0)
    .sort((a, b) => b.width * b.height - a.width * a.height);
}

/** The strips of `area` above, below, left and right of `box`. */
function stripsAll(area: Box, box: Box): Box[] {
  const bottom = area.y + area.height;
  const right = area.x + area.width;
  const boxBottom = Math.max(area.y, box.y + box.height);
  const boxRight = Math.max(area.x, box.x + box.width);
  return [
    { ...area, height: Math.min(area.height, box.y - area.y) },
    { ...area, y: boxBottom, height: bottom - boxBottom },
    { ...area, width: Math.min(area.width, box.x - area.x) },
    { ...area, x: boxRight, width: right - boxRight },
  ];
}

/**
 * Room clear of the faces (a visual may sit over the body, never the face): the strips of
 * `area` above, below and beside each face, `gap` px clear of every face. Largest first.
 */
export function roomAroundFaces(area: Box, faces: readonly Box[], gap: number): Box[] {
  const keepOut = faces.map((box) => growBox(box, gap));
  return keepOut
    .flatMap((box) => stripsAll(area, box))
    .filter((strip) => strip.width > 0 && strip.height > 0)
    .filter((strip) => !keepOut.some((box) => boxesOverlap(strip, box)))
    .sort((a, b) => b.width * b.height - a.width * a.height);
}
