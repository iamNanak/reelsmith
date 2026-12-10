// The source preview frames a barred clip the way the render does (encode's blur-fill): the
// real picture cut out of its bars, drawn FILL_ZOOM× "fit" and centred, over a blurred, darkened
// copy that covers the frame. Without it a clip with baked-in bars shows white or black bands.
import {
  barSampleSize,
  detectBand,
  FILL_BACKDROP,
  fillLayout,
  type Band,
  type GrayFrame,
} from '@reelsmith/encode/framing';

interface Size {
  readonly width: number;
  readonly height: number;
}

/** A box in percent of its parent. */
export interface PercentBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface FillBoxes {
  /** The sharp picture, in % of the frame. */
  readonly picture: PercentBox;
  /** The whole video element, in % of the picture box (the box clips it to the band). */
  readonly video: PercentBox;
}

const pct = (part: number, whole: number): number => Math.round((part / whole) * 10_000) / 100;

/** Where the picture box and the video go, centre crop (the render's crop follows the face). */
export function fillBoxes(req: { display: Size; band: Band; canvas: Size }): FillBoxes {
  const { display, band, canvas } = req;
  const layout = fillLayout(display, band, canvas);
  const { picture, at } = layout;
  const scale = Math.max(picture.width / band.width, picture.height / band.height);
  const drawn = { width: band.width * scale, height: band.height * scale };
  const x = -(drawn.width - picture.width) / 2 - band.x * scale;
  const y = -(drawn.height - picture.height) / 2 - band.y * scale;
  return {
    picture: {
      left: pct(at.x, canvas.width),
      top: pct(at.y, canvas.height),
      width: pct(picture.width, canvas.width),
      height: pct(picture.height, canvas.height),
    },
    video: {
      left: pct(x, picture.width),
      top: pct(y, picture.height),
      width: pct(display.width * scale, picture.width),
      height: pct(display.height * scale, picture.height),
    },
  };
}

/** RGBA pixels → one luma byte each (BT.601), the gray frames bar detection reads. */
export function grayOf(rgba: Uint8ClampedArray): Uint8Array {
  const out = new Uint8Array(rgba.length / 4);
  for (let p = 0; p < out.length; p += 1) {
    const r = rgba[p * 4] ?? 0;
    const g = rgba[p * 4 + 1] ?? 0;
    const b = rgba[p * 4 + 2] ?? 0;
    out[p] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }
  return out;
}

/** Sample frames spread over the clip, as the render samples them. */
const SAMPLES = 6;

function seek(video: HTMLVideoElement, seconds: number): Promise<void> {
  return new Promise((resolve) => {
    video.addEventListener(
      'seeked',
      () => {
        resolve();
      },
      { once: true },
    );
    video.currentTime = seconds;
  });
}

/** The clip's real picture when it has bars baked in, read from a hidden copy of the video. */
export async function detectSourceBand(url: string): Promise<Band | undefined> {
  const probe = document.createElement('video');
  probe.muted = true;
  probe.preload = 'auto';
  probe.src = url;
  await new Promise<void>((resolve, reject) => {
    probe.addEventListener(
      'loadeddata',
      () => {
        resolve();
      },
      { once: true },
    );
    probe.addEventListener(
      'error',
      () => {
        reject(new Error('preview probe failed'));
      },
      {
        once: true,
      },
    );
  });
  const display = { width: probe.videoWidth, height: probe.videoHeight };
  const size = barSampleSize(display);
  const ctx = sampleContext(size);
  const frames: GrayFrame[] = [];
  for (let k = 0; k < SAMPLES; k += 1) {
    await seek(probe, (probe.duration * (k + 0.5)) / SAMPLES);
    ctx.drawImage(probe, 0, 0, size.width, size.height);
    const { data } = ctx.getImageData(0, 0, size.width, size.height);
    frames.push({ width: size.width, height: size.height, data: grayOf(data) });
  }
  probe.removeAttribute('src');
  return detectBand(frames, display);
}

function sampleContext(size: Size): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx === null) throw new Error('no 2D canvas');
  return ctx;
}

/** The backdrop: the band covering a frame 1/divisor the size, blurred and darkened. */
function drawBackdrop(canvas: HTMLCanvasElement, req: { video: HTMLVideoElement; band: Band }) {
  const ctx = canvas.getContext('2d');
  if (ctx === null || req.video.readyState < 2) return;
  const { band } = req;
  const scale = Math.max(canvas.width / band.width, canvas.height / band.height);
  const w = canvas.width / scale;
  const h = canvas.height / scale;
  const x = band.x + (band.width - w) / 2;
  const y = band.y + (band.height - h) / 2;
  ctx.filter = `blur(${String(FILL_BACKDROP.sigma)}px) brightness(${String(FILL_BACKDROP.gain)})`;
  ctx.drawImage(req.video, x, y, w, h, 0, 0, canvas.width, canvas.height);
}

/** The 9:16 frame a source clip is previewed in (the render's default canvas). */
const PREVIEW_CANVAS: Size = { width: 1080, height: 1920 };

function place(el: HTMLElement, box: PercentBox | undefined): void {
  for (const side of ['left', 'top', 'width', 'height'] as const)
    el.style[side] = box === undefined ? '' : `${String(box[side])}%`;
}

export interface FillPreview {
  /** Goes first in the frame: the blurred backdrop, hidden until a fill is shown. */
  readonly backdrop: HTMLCanvasElement;
  /** Wraps the video: the frame without a fill, the sharp picture's box with one. */
  readonly picture: HTMLElement;
  /** Detects bars in a source clip and frames it as the render would; undefined clears. */
  show(url: string | undefined): void;
  /** Redraws the backdrop from the current video frame. */
  draw(): void;
}

export function createFillPreview(video: HTMLVideoElement): FillPreview {
  const backdrop = document.createElement('canvas');
  backdrop.className = 'player-backdrop';
  Object.assign(backdrop, backdropSize(PREVIEW_CANVAS));
  const picture = document.createElement('div');
  picture.className = 'player-picture';
  picture.append(video);
  let band: Band | undefined;
  let wanted: string | undefined;
  const apply = (found: Band | undefined): void => {
    band = found;
    const display = { width: video.videoWidth, height: video.videoHeight };
    const boxes =
      found === undefined ? undefined : fillBoxes({ display, band: found, canvas: PREVIEW_CANVAS });
    picture.classList.toggle('is-fill', boxes !== undefined);
    backdrop.hidden = boxes === undefined;
    place(picture, boxes?.picture);
    place(video, boxes?.video);
    if (found !== undefined) drawBackdrop(backdrop, { video, band: found });
  };
  backdrop.hidden = true;
  return {
    backdrop,
    picture,
    show(url) {
      wanted = url;
      apply(undefined);
      if (url === undefined) return;
      void detectSourceBand(url)
        .then((found) => {
          if (wanted === url) apply(found);
        })
        .catch(() => undefined);
    },
    draw() {
      if (band !== undefined) drawBackdrop(backdrop, { video, band });
    },
  };
}

/** The backdrop canvas size for a frame: 1/divisor of the canvas, as the render draws it. */
function backdropSize(canvas: Size): Size {
  return {
    width: Math.max(2, Math.round(canvas.width / FILL_BACKDROP.divisor)),
    height: Math.max(2, Math.round(canvas.height / FILL_BACKDROP.divisor)),
  };
}
