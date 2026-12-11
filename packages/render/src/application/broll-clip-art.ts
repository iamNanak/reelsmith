import {
  engineError,
  err,
  ok,
  type EngineError,
  type FrameRate,
  type Result,
} from '@reelsmith/schema';
import { firstFrameAtOrAfter, frameIndexAtMs, frameStartMs } from '../domain/frame-clock.js';
import type { BrollClipFrames, BrollClipSource } from '../ports/broll-clip.port.js';
import type { ImageDecoder } from '../ports/image-decoder.port.js';
import type { RgbaImage } from '../ports/surface.port.js';
import type { ArtPlan, BrollArt } from './broll-art.js';
import { ABORTED, carriedError } from './render-timeline.js';

/** A fit clip's blurred backdrop is made again every this many clip frames, not every frame. */
export const CLIP_BACKDROP_EVERY = 4;

export interface ClipDeps {
  readonly clips: BrollClipSource;
  readonly decoder: ImageDecoder;
  readonly rate: FrameRate;
  readonly signal?: AbortSignal;
  /**
   * The first clip image the full render draws (see firstImageOf; default 0): group 0's
   * backdrop is blurred from it, so a render starting anywhere matches the full render.
   */
  readonly firstImage?: number;
}

/**
 * The first clip image a full render asks for. Image 0 is the frame on screen at the window's
 * start; when that start falls between frames, the frame loop's first frame inside the window
 * is image 1. The B-roll warm-up (prepareBrollPasses) asks for the earliest start itself, so a
 * clip starting there is asked for image 0 first. The first frame is found exactly as the store
 * skips frames (`atMs < range.startMs`), so a start a hair above a grid point (float noise)
 * skips that grid frame too.
 */
export function firstImageOf(startMs: number, earliestMs: number, rate: FrameRate): number {
  if (startMs === earliestMs) return 0;
  let first = firstFrameAtOrAfter(rate, startMs);
  while (frameStartMs(rate, first) < startMs) first += 1;
  return first - frameIndexAtMs(rate, startMs);
}

type Opened = Result<{ reader: BrollClipFrames; images: AsyncIterator<RgbaImage> }, EngineError>;

const unsupported = (path: string, why: string): EngineError =>
  engineError('BROLL_UNSUPPORTED', `B-roll clip ${path} ${why}.`, 'Try another clip.');

/** A thrown reader failure as an EngineError: its own when it carries one. */
function failureOf(path: string, thrown: unknown): EngineError {
  const carried = carriedError(thrown);
  if (carried !== undefined) return carried;
  const why = thrown instanceof Error ? thrown.message : String(thrown);
  return unsupported(path, `could not be read (${why})`);
}

/**
 * True when any pixel is not fully opaque (an animated GIF/WebP with transparency). Checked on
 * a looping clip's first frame only (see ClipArt.hasAlpha): scanning every pixel of every frame
 * cost a full pass per output frame.
 */
function anyTransparent(image: RgbaImage): boolean {
  for (let i = 3; i < image.data.length; i += 4) if (image.data[i] !== 255) return true;
  return false;
}

/**
 * One clip window's reader (decision: one per item, even for two items on one file). Opened
 * before its window, advanced to the image of the output frame being drawn, holding only that
 * image; when the reader ends early its last image is held.
 */
export class ClipArt {
  private opening?: Promise<Opened>;
  private reader?: BrollClipFrames;
  /** Index of `image` in the reader: -1 before the first. */
  private index = -1;
  private image?: RgbaImage;
  private ended = false;
  private backdrop?: { readonly image: RgbaImage; readonly group: number };
  private closed = false;
  /** The first images.next(), started in open() so FFmpeg starts during the prefetch. */
  private first?: Promise<IteratorResult<RgbaImage>>;
  /** Whether the clip's pictures have alpha, decided on its first image. */
  private transparent?: boolean;

  constructor(
    private readonly deps: ClipDeps,
    readonly plan: ArtPlan,
  ) {}

  /** Starts opening the reader (not awaited: it runs while earlier frames are drawn). */
  start(): void {
    if (this.opening !== undefined || this.closed) return;
    this.opening = this.open();
    void this.opening.catch(() => undefined);
  }

  /** The art for clip image `k` (0 = the frame at the range start's grid index). */
  async at(k: number): Promise<Result<BrollArt, EngineError>> {
    this.start();
    if (this.closed || this.opening === undefined) return err(ABORTED);
    const opened = await this.opening;
    if (!opened.ok) return opened;
    const { images } = opened.value;
    // The backdrop first: it may need an earlier image (its group's first) than image k.
    const backdrop = await this.backdropAt(images, k);
    if (!backdrop.ok) return backdrop;
    const image = await this.advance(images, k);
    if (!image.ok) return image;
    const picture = { image: image.value, hasAlpha: this.hasAlpha(image.value) };
    const art = { picture, clip: true as const };
    return ok(backdrop.value === undefined ? art : { ...art, backdrop: backdrop.value });
  }

  /**
   * Stops the reader; the images it still holds are handed to `release`. An open reader is
   * told to stop at once (before any await), so an abort stops every reader synchronously.
   */
  async close(release: (image: RgbaImage) => void): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    const held = [this.image, this.backdrop?.image];
    delete this.image;
    delete this.backdrop;
    for (const image of held) if (image !== undefined) release(image);
    if (this.reader !== undefined) {
      await this.reader.close();
      return;
    }
    // Still opening: stop it once it has opened.
    // An adapter that throws instead of returning a Result must not reject an abort listener.
    const opened = await this.opening?.catch(() => undefined);
    if (opened?.ok === true) await opened.value.reader.close();
  }

  private async open(): Promise<Opened> {
    const { want, path, clip } = this.plan;
    if (clip === undefined) throw new Error(`B-roll "${want.id}" is not a clip`);
    const { signal } = this.deps;
    const req = {
      path,
      trimStartMs: clip.trimStartMs,
      rate: this.deps.rate,
      frames: clip.frames,
      box: want.box,
      mode: want.mode,
      loop: clip.loop,
      ...(want.focus === undefined ? {} : { focus: want.focus }),
      ...(signal === undefined ? {} : { signal }),
    };
    const reader = await this.deps.clips.open(req);
    if (!reader.ok) return reader;
    // Closed while opening (an abort): close() stops the reader; never start reading it.
    if (this.closed) {
      // Opened after close(): close() saw no reader, so it is stopped here, once.
      await reader.value.close();
      return err(ABORTED);
    }
    this.reader = reader.value;
    const images = reader.value.frames()[Symbol.asyncIterator]();
    // Pull the first image now: the reader starts FFmpeg on its first next(), so the prefetch
    // overlaps its start-up with earlier frames. advance() awaits this pending pull first.
    this.first = images.next();
    void this.first.catch(() => undefined);
    return ok({ reader: reader.value, images });
  }

  /**
   * Video from FFmpeg is opaque, so only a looping (animated GIF/WebP) clip can have alpha, and
   * that is decided once, on its first image: a GIF whose transparency starts after its first
   * frame draws without the solid fill behind it. Pictures (the napi decoder) are not affected.
   */
  private hasAlpha(image: RgbaImage): boolean {
    if (this.plan.clip?.loop !== true) return false;
    this.transparent ??= anyTransparent(image);
    return this.transparent;
  }

  /** The prefetched first pull once, then the reader's next image. */
  private pull(images: AsyncIterator<RgbaImage>): Promise<IteratorResult<RgbaImage>> {
    const { first } = this;
    if (first === undefined) return images.next();
    delete this.first;
    return first;
  }

  /** Reads forward to image k, skipping frames prepare jumped over; holds the last at the end. */
  private async advance(
    images: AsyncIterator<RgbaImage>,
    k: number,
  ): Promise<Result<RgbaImage, EngineError>> {
    while (this.index < k && !this.ended) {
      try {
        const next = await this.pull(images);
        if (next.done === true) this.ended = true;
        else {
          this.image = next.value;
          this.index += 1;
        }
      } catch (thrown) {
        return err(failureOf(this.plan.path, thrown));
      }
    }
    if (this.image === undefined) return err(unsupported(this.plan.path, 'gave no frames to show'));
    return ok(this.image);
  }

  /**
   * The fit backdrop, blurred again when k enters a new group of CLIP_BACKDROP_EVERY frames,
   * always from the group's first image the full render draws (image g × 4, or firstImage for
   * group 0): a render that starts mid-group (a draft range) blurs the same image as the full
   * render, which reads every frame and so sits on it already.
   */
  private async backdropAt(
    images: AsyncIterator<RgbaImage>,
    k: number,
  ): Promise<Result<RgbaImage | undefined, EngineError>> {
    const look = this.plan.want.backdrop;
    if (look === undefined) return ok(undefined);
    const group = Math.floor(k / CLIP_BACKDROP_EVERY);
    if (this.backdrop?.group === group) return ok(this.backdrop.image);
    const from = Math.max(group * CLIP_BACKDROP_EVERY, this.deps.firstImage ?? 0);
    const first = await this.advance(images, from);
    if (!first.ok) return first;
    const made = await this.deps.decoder.blurredBackdrop({ image: first.value, ...look });
    if (!made.ok) return made;
    this.backdrop = { image: made.value, group };
    return ok(made.value);
  }
}
