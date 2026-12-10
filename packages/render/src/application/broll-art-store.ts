import { err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { BrollMediaMap } from '../domain/broll-media.js';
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

/**
 * B-roll pictures decoded shortly before they are drawn and let go after their last draw
 * (final review I2: decoding every picture up front held 40 photos at once, ~1.9 GB). The
 * decoder calls, their sizes and therefore the pixels are the same as decoding them all first.
 */
export interface BrollArtStore {
  /** The art of a B-roll being drawn now; undefined outside its range. */
  get(id: string): BrollArt | undefined;
  /**
   * Called once per output frame, in order, before the frame is drawn: starts the decodes due
   * within PREFETCH_MS, waits for the ones on screen at `atMs`, lets go of the finished ones.
   */
  prepare(atMs: number): Promise<Result<true, EngineError>>;
}

/** How long before its first draw a picture starts decoding, so the frame loop rarely waits. */
export const PREFETCH_MS = 1500;

type Call<T> = ArtCall & { pending?: Promise<Result<T, EngineError>>; done?: true };

interface StoreDeps {
  readonly decoder: ImageDecoder;
  /** Told about every image let go, so the compositor can drop its upload too. */
  readonly release?: (image: RgbaImage) => void;
}

class ArtStore implements BrollArtStore {
  private readonly pictures = new Map<string, Call<DecodedPicture>>();
  private readonly backdrops = new Map<string, Call<RgbaImage>>();
  private readonly ready = new Map<string, BrollArt>();

  constructor(
    private readonly deps: StoreDeps,
    private readonly plans: readonly ArtPlan[],
  ) {
    for (const [key, call] of artCalls(plans)) {
      const isBackdrop = plans.some((plan) => plan.backdropKey === key);
      (isBackdrop ? this.backdrops : this.pictures).set(key, { ...call });
    }
  }

  get(id: string): BrollArt | undefined {
    return this.ready.get(id);
  }

  async prepare(atMs: number): Promise<Result<true, EngineError>> {
    for (const plan of this.plans) {
      if (atMs < plan.want.range.startMs - PREFETCH_MS || atMs >= plan.want.range.endMs) continue;
      this.start(plan);
    }
    for (const plan of this.plans) {
      const { range, id } = plan.want;
      if (atMs < range.startMs || atMs >= range.endMs || this.ready.has(id)) continue;
      const art = await this.artOf(plan);
      if (!art.ok) return art;
      this.ready.set(id, art.value);
    }
    await this.releaseBefore(atMs);
    return ok(true);
  }

  private start(plan: ArtPlan): void {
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
    for (const plan of this.plans) {
      if (atMs >= plan.want.range.endMs) this.ready.delete(plan.want.id);
    }
    const release = this.deps.release ?? (() => undefined);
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

/**
 * The store for this render's placed B-roll, or BROLL_MEDIA_MISSING / BROLL_VIDEO_NOT_YET
 * before any decode.
 */
export function createBrollArtStore(
  deps: StoreDeps,
  req: { readonly wanted: readonly WantedArt[]; readonly media: BrollMediaMap },
): Result<BrollArtStore, EngineError> {
  const plans = planBrollArt(req.wanted, req.media);
  return plans.ok ? ok(new ArtStore(deps, plans.value)) : plans;
}
