import type { Band } from './bar-detect.js';
import { coverFit, type Size } from './cover-fit.js';
import { cropAt, type CropPath, type CropPoint } from './crop-path.js';
import type { FaceSample } from './face-centres.js';

/**
 * Blur-fill for barred clips: the real picture (the band) is cut out, scaled up FILL_ZOOM times
 * past "fit inside the canvas" (never past "cover the canvas") and centred, over a blurred,
 * darkened copy of itself that covers the whole canvas.
 */
export interface FillLayout {
  /** The source display size the face track's fractions refer to. */
  readonly display: Size;
  readonly band: Band;
  /** The sharp picture's size on the canvas. */
  readonly picture: Size;
  /** Its top-left corner on the canvas. */
  readonly at: CropPoint;
}

/** The layout plus the crop over the scaled band (it follows the face, like auto-reframe). */
export interface Fill {
  readonly layout: FillLayout;
  readonly path: CropPath;
  /** What fills the canvas around the picture; absent means the blurred copy. */
  readonly backdrop?: 'white';
}

/** How much larger than "fit inside" the picture is drawn: 16:9 on 9:16 fills 63% of the height. */
export const FILL_ZOOM = 2;
/** On white the picture keeps a 4:3 house crop: a 16:9 band drawn the full canvas width. */
const HOUSE_ZOOM = 4 / 3;

const evenDown = (v: number): number => 2 * Math.floor(v / 2);

function zoomedLayout(
  display: Size,
  band: Band,
  frame: { canvas: Size; zoom: number },
): FillLayout {
  const { canvas, zoom } = frame;
  const fit = Math.min(canvas.width / band.width, canvas.height / band.height);
  const cover = Math.max(canvas.width / band.width, canvas.height / band.height);
  const scale = Math.min(fit * zoom, cover);
  const picture = {
    width: Math.min(canvas.width, evenDown(band.width * scale)),
    height: Math.min(canvas.height, evenDown(band.height * scale)),
  };
  const at = {
    x: evenDown((canvas.width - picture.width) / 2),
    y: evenDown((canvas.height - picture.height) / 2),
  };
  return { display, band, picture, at };
}

export function fillLayout(display: Size, band: Band, canvas: Size): FillLayout {
  return zoomedLayout(display, band, { canvas, zoom: FILL_ZOOM });
}

/** The white-backdrop layout: footage kept horizontal, centred on a plain white canvas. */
export function houseLayout(display: Size, band: Band, canvas: Size): FillLayout {
  return zoomedLayout(display, band, { canvas, zoom: HOUSE_ZOOM });
}

/**
 * The picture to keep on white: the detected bars' band, else the whole frame when the clip is
 * wider than the canvas (landscape on a portrait canvas). Undefined → frame the clip as usual.
 */
export function houseBand(
  detected: Band | undefined,
  display: Size,
  canvas: Size,
): Band | undefined {
  if (detected !== undefined) return detected;
  const wider = display.width * canvas.height > display.height * canvas.width;
  const portrait = canvas.height > canvas.width;
  return wider && portrait ? { x: 0, y: 0, ...display } : undefined;
}

export const bandSize = (layout: FillLayout): Size => ({
  width: layout.band.width,
  height: layout.band.height,
});

/** The fixed centre crop of the scaled band: no face track, or the plan asked for `center`. */
export function centreFillPath(layout: FillLayout): CropPath {
  const fit = coverFit(bandSize(layout), layout.picture);
  return {
    scaled: { width: fit.scaleWidth, height: fit.scaleHeight },
    start: { x: fit.cropX, y: fit.cropY },
    moves: [],
  };
}

/** Face-track samples (fractions of the display) → fractions of the band, for reframePath. */
export function bandSamples(samples: readonly FaceSample[], layout: FillLayout): FaceSample[] {
  const { band, display } = layout;
  const fx = display.width / band.width;
  const fy = display.height / band.height;
  return samples.map(({ atMs, box }) => {
    if (box === undefined) return { atMs };
    const x = (box.x * display.width - band.x) / band.width;
    const y = (box.y * display.height - band.y) / band.height;
    return { atMs, box: { x, y, w: box.w * fx, h: box.h * fy } };
  });
}

export interface FillCrop {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** The sharp picture on the canvas: render's camera pushes in inside it, not past it. */
  readonly picture: { x: number; y: number; width: number; height: number };
}

/**
 * Output frame `index` as render's frame crop: the whole display frame scaled to
 * `width`×`height` with the canvas origin at (`x`, `y`), so a display point (u, v) lands at
 * (u·width − x, v·height − y). Faces, masks and cues then line up with no render change.
 */
export function fillCrop(fill: Fill, index: number): FillCrop {
  const { band, display, at, picture } = fill.layout;
  const kx = fill.path.scaled.width / band.width;
  const ky = fill.path.scaled.height / band.height;
  const crop = cropAt(fill.path, index);
  return {
    x: band.x * kx + crop.x - at.x,
    y: band.y * ky + crop.y - at.y,
    width: display.width * kx,
    height: display.height * ky,
    picture: { ...at, ...picture },
  };
}
