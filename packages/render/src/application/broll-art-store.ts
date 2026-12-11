import {
  engineError,
  err,
  ok,
  type EngineError,
  type FrameRate,
  type Result,
} from '@reelsmith/schema';
import type { BrollMediaMap } from '../domain/broll-media.js';
import { frameIndexAtMs } from '../domain/frame-clock.js';
import type { BrollClipSource } from '../ports/broll-clip.port.js';
import type { DecodedPicture, ImageDecoder } from '../ports/image-decoder.port.js';
import type { RgbaImage } from '../ports/surface.port.js';
import {
  artCalls,
  planBrollArt,
  type ArtCall,
  type ArtPlan,
  type BrollArt,
  type WantedArt,
} from './broll-art.js';
import { ClipArt, firstImageOf } from './broll-clip-art.js';

export { CLIP_BACKDROP_EVERY } from './broll-clip-art.js';

/**
 * B-roll pictures decoded shortly before they are drawn and let go after their last draw
 * (final review I2: decoding every picture up front held 40 photos at once, ~1.9 GB). The
 * decoder calls, their sizes and therefore the pixels are the same as decoding them all first.
 * Clips (video, animated GIF/WebP) get one reader per item, opened the same PREFETCH_MS early
 * and closed after their range, on abort, on a failed frame or on close().
 */
export interface BrollArtStore {
  /** The art of a B-roll being drawn now; undefined outside its range. */
  get(id: string): BrollArt | undefined;
  /**
   * Called once per output frame, in order, before the frame is drawn: starts the decodes due
   * within PREFETCH_MS, waits for the ones on screen at `atMs`, lets go of the finished ones.
   */
  prepare(atMs: number): Promise<Result<true, EngineError>>;
  /** Closes every clip reader still open: the render is over, finished or not. */
  close(): Promise<void>;
}

/** How long before its first draw a picture starts decoding, so the frame loop rarely waits. */
export const PREFETCH_MS = 1500;

type Call<T> = ArtCall & { pending?: Promise<Result<T, EngineError>>; done?: true };

export interface StoreDeps {
  readonly decoder: ImageDecoder;
  /** Reads B-roll clips; a plan with a clip and no source is BROLL_CLIPS_MISSING. */
  readonly clips?: BrollClipSource;
  /** Told about every image let go, so the compositor can drop its upload too. */
  readonly release?: (image: RgbaImage) => void;
}

export interface StoreRequest {
  readonly wanted: readonly WantedArt[];
  readonly media: BrollMediaMap;
  /** The reel's frame rate: clip image k is output frame (range start's frame) + k. */
  readonly rate: FrameRate;
  /** Aborting closes every open clip reader (and is passed to each). */
  readonly signal?: AbortSignal;
}

class ArtStore implements BrollArtStore {
  private readonly pictures = new Map<string, Call<DecodedPicture>>();
  private readonly backdrops = new Map<string, Call<RgbaImage>>();
  private readonly ready = new Map<string, BrollArt>();
  private readonly clips = new Map<string, ClipArt>();

  constructor(
    private readonly deps: StoreDeps,
    private readonly plans: readonly ArtPlan[],
    private readonly req: StoreRequest,
  ) {
    for (const [key, call] of artCalls(plans)) {
      const isBackdrop = plans.some((plan) => plan.backdropKey === key);
      (isBackdrop ? this.backdrops : this.pictures).set(key, { ...call });
    }
    const { clips } = deps;
    const { rate, signal } = req;
    // prepareBrollPasses warms the store up at the earliest start, before the frame loop.
    const earliestMs = Math.min(...req.wanted.map((w) => w.range.startMs));
    for (const plan of plans) {
      if (plan.clip === undefined || clips === undefined) continue;
      const firstImage = firstImageOf(plan.want.range.startMs, earliestMs, rate);
      const clipDeps = { clips, decoder: deps.decoder, rate, firstImage };
      this.clips.set(
        plan.want.id,
        new ClipArt({ ...clipDeps, ...(signal ? { signal } : {}) }, plan),
      );
    }
    signal?.addEventListener('abort', this.onAbort, { once: true });
  }

  private readonly onAbort = (): void => {
    void this.close();
  };

  get(id: string): BrollArt | undefined {
    return this.ready.get(id);
  }

  async prepare(atMs: number): Promise<Result<true, EngineError>> {
    for (const plan of this.plans) {
      if (atMs < plan.want.range.startMs - PREFETCH_MS || atMs >= plan.want.range.endMs) continue;
      this.start(plan);
    }
    for (const plan of this.plans) {
      const { range } = plan.want;
      if (atMs < range.startMs || atMs >= range.endMs) continue;
      const art = await this.readyAt(plan, atMs);
      if (!art.ok) {
        await this.close();
        return art;
      }
    }
    await this.releaseBefore(atMs);
    return ok(true);
  }

  /** A picture is readied once; a clip moves to the image of this frame every frame. */
  private async readyAt(plan: ArtPlan, atMs: number): Promise<Result<true, EngineError>> {
    const { id } = plan.want;
    const clip = this.clips.get(id);
    if (clip === undefined && this.ready.has(id)) return ok(true);
    const art = clip === undefined ? await this.artOf(plan) : await this.clipAt(clip, atMs);
    if (!art.ok) return art;
    this.ready.set(id, art.value);
    return ok(true);
  }

  /** Never rejects, so an abort listener or render-job's finally cannot replace the result. */
  async close(): Promise<void> {
    this.req.signal?.removeEventListener('abort', this.onAbort);
    await Promise.all([...this.clips.values()].map(this.closeClip));
  }

  /** A reader that fails to stop is not a render failure: its frames are no longer needed. */
  private readonly closeClip = (clip: ClipArt): Promise<void> =>
    clip.close(this.release).catch(() => undefined);

  private readonly release = (image: RgbaImage): void => {
    this.deps.release?.(image);
  };

  private clipAt(clip: ClipArt, atMs: number): Promise<Result<BrollArt, EngineError>> {
    const { rate } = this.req;
    const k = frameIndexAtMs(rate, atMs) - frameIndexAtMs(rate, clip.plan.want.range.startMs);
    return clip.at(k);
  }

  private start(plan: ArtPlan): void {
    const clip = this.clips.get(plan.want.id);
    if (clip !== undefined) {
      clip.start();
      return;
    }
    // Not awaited: the decodes run while earlier frames are drawn (started() marks them handled).
    void this.picture(plan);
    if (plan.backdropKey !== undefined) void this.backdrop(plan);
  }

  private picture(plan: ArtPlan): Promise<Result<DecodedPicture, EngineError>> {
    return started(this.pictures.get(plan.pictureKey), () =>
      this.deps.decoder.decode({ path: plan.path, maxSize: plan.target }),
    );
  }

  private backdrop(plan: ArtPlan): Promise<Result<RgbaImage, EngineError>> {
    const look = plan.want.backdrop;
    if (look === undefined) throw new Error('backdrop asked for a picture without one');
    return started(this.backdrops.get(plan.backdropKey ?? ''), async () => {
      const picture = await this.picture(plan);
      if (!picture.ok) return picture;
      const { size, blurPx, darken } = look;
      return this.deps.decoder.blurredBackdrop({
        image: picture.value.image,
        size,
        blurPx,
        darken,
      });
    });
  }

  private async artOf(plan: ArtPlan): Promise<Result<BrollArt, EngineError>> {
    const picture = await this.picture(plan);
    if (!picture.ok) return err(picture.error);
    if (plan.backdropKey === undefined) return ok({ picture: picture.value });
    const backdrop = await this.backdrop(plan);
    if (!backdrop.ok) return err(backdrop.error);
    return ok({ picture: picture.value, backdrop: backdrop.value });
  }

  /** Lets go of every item past its range, and every decode past its last item's end. */
  private async releaseBefore(atMs: number): Promise<void> {
    const over = this.plans.filter((plan) => atMs >= plan.want.range.endMs);
    for (const plan of over) this.ready.delete(plan.want.id);
    const clips = over.flatMap((plan) => this.clips.get(plan.want.id) ?? []);
    await Promise.all(clips.map(this.closeClip));
    const { release } = this;
    for (const call of finished(this.pictures, atMs)) {
      const result = await call;
      if (result.ok) release(result.value.image);
    }
    for (const call of finished(this.backdrops, atMs)) {
      const result = await call;
      if (result.ok) release(result.value);
    }
  }
}

/** The call's decode, started on first ask; a released call is a bug (its items are over). */
function started<T>(
  call: Call<T> | undefined,
  run: () => Promise<Result<T, EngineError>>,
): Promise<Result<T, EngineError>> {
  if (call === undefined) throw new Error('B-roll art asked for an unplanned decode');
  if (call.done === true) throw new Error(`B-roll art "${call.key}" asked for after release`);
  if (call.pending === undefined) {
    call.pending = run();
    // Prefetched and not yet awaited: a thrown bug must not count as unhandled meanwhile.
    void call.pending.catch(() => undefined);
  }
  return call.pending;
}

/** The started calls whose last item has ended by `atMs`, marked done and forgotten. */
function finished<T>(calls: Map<string, Call<T>>, atMs: number): Promise<Result<T, EngineError>>[] {
  const out: Promise<Result<T, EngineError>>[] = [];
  for (const call of calls.values()) {
    if (call.done === true || atMs < call.untilMs) continue;
    call.done = true;
    if (call.pending !== undefined) out.push(call.pending);
    delete call.pending;
  }
  return out;
}

const clipsMissing = (id: string): EngineError =>
  engineError(
    'BROLL_CLIPS_MISSING',
    `B-roll "${id}" is a clip, but this render engine has no clip reader.`,
    'This is a wiring bug: give the renderer a brollClips source.',
  );

/**
 * The store for this render's placed B-roll, or BROLL_MEDIA_MISSING / BROLL_CLIPS_MISSING
 * before any decode.
 */
export function createBrollArtStore(
  deps: StoreDeps,
  req: StoreRequest,
): Result<BrollArtStore, EngineError> {
  const plans = planBrollArt(req.wanted, req.media, req.rate);
  if (!plans.ok) return plans;
  const clip = plans.value.find((plan) => plan.clip !== undefined);
  if (clip !== undefined && deps.clips === undefined) return err(clipsMissing(clip.want.id));
  return ok(new ArtStore(deps, plans.value, req));
}
