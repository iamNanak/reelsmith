import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { enlargement } from '../domain/broll-layout.js';
import type { BrollMediaMap } from '../domain/broll-media.js';
import type { Size } from '../domain/geometry.js';
import type { DecodedPicture, ImageDecoder } from '../ports/image-decoder.port.js';
import type { RgbaImage } from '../ports/surface.port.js';

export interface BrollArt {
  readonly picture: DecodedPicture;
  readonly backdrop?: RgbaImage;
}

export interface WantedArt {
  readonly id: string;
  readonly box: Size;
  readonly mode: 'cover' | 'contain';
  /** Fit layouts: the blurred copy that fills the frame behind the picture. */
  readonly backdrop?: { readonly size: Size; readonly blurPx: number; readonly darken: number };
}

type Loaded = Result<ReadonlyMap<string, BrollArt>, EngineError>;

/** The most the decoder is asked for: twice the box's long side. */
const CAP_FACTOR = 2;

/**
 * Cover needs the picture scaled so it fills the box; contain only needs it to fit. The decoder
 * never scales up, so a small picture comes back whole.
 */
export function decodeTarget(image: Size, box: Size, mode: 'cover' | 'contain'): Size {
  if (mode === 'contain') return box;
  const scale = Math.min(1, enlargement(image, box, 'cover'));
  const whole = { width: Math.ceil(image.width * scale), height: Math.ceil(image.height * scale) };
  const cap = CAP_FACTOR * Math.max(box.width, box.height);
  const shrink = Math.min(1, cap / Math.max(whole.width, whole.height));
  const capped = {
    width: Math.ceil(whole.width * shrink),
    height: Math.ceil(whole.height * shrink),
  };
  // The decoder fits inside maxSize keeping the aspect and never scales up, so a cap that would
  // leave either side smaller than the box (a 20000x1000 panorama) is skipped: covering the box
  // matters more than the memory saved. Asking for at least the box size costs nothing.
  const short =
    capped.width < Math.min(whole.width, box.width) ||
    capped.height < Math.min(whole.height, box.height);
  const size = short ? whole : capped;
  return { width: Math.max(size.width, box.width), height: Math.max(size.height, box.height) };
}

function problem(code: string, message: string, hint: string): Loaded {
  return err(engineError(code, message, hint));
}

const size = (s: Size): string => `${String(s.width)}x${String(s.height)}`;

/** Memoises decoder calls by what they were asked, so equal asks run once. */
function memo<T>(): (key: string, run: () => Promise<T>) => Promise<T> {
  const seen = new Map<string, T>();
  return async (key, run) => {
    const hit = seen.get(key);
    if (hit !== undefined) return hit;
    const value = await run();
    seen.set(key, value);
    return value;
  };
}

interface Memos {
  readonly decoder: ImageDecoder;
  readonly pictures: ReturnType<typeof memo<Result<DecodedPicture, EngineError>>>;
  readonly backdrops: ReturnType<typeof memo<Result<RgbaImage, EngineError>>>;
}

async function loadOne(
  memos: Memos,
  want: WantedArt,
  media: BrollMediaMap[string] & object,
): Promise<Result<BrollArt, EngineError>> {
  const { decoder, pictures, backdrops } = memos;
  const target = decodeTarget(media, want.box, want.mode);
  const key = `${media.path}|${size(target)}`;
  const picture = await pictures(key, () => decoder.decode({ path: media.path, maxSize: target }));
  if (!picture.ok) return err(picture.error);
  if (want.backdrop === undefined) return ok({ picture: picture.value });
  const { size: to, blurPx, darken } = want.backdrop;
  const bKey = `${key}|${size(to)}|${String(blurPx)}|${String(darken)}`;
  const backdrop = await backdrops(bKey, () =>
    decoder.blurredBackdrop({ image: picture.value.image, size: to, blurPx, darken }),
  );
  if (!backdrop.ok) return err(backdrop.error);
  return ok({ picture: picture.value, backdrop: backdrop.value });
}

/** Decodes each wanted picture once per file and box size, plus its backdrop when asked. */
export async function loadBrollArt(
  deps: { readonly decoder: ImageDecoder },
  req: { readonly wanted: readonly WantedArt[]; readonly media: BrollMediaMap },
): Promise<Loaded> {
  const memos: Memos = { decoder: deps.decoder, pictures: memo(), backdrops: memo() };
  const out = new Map<string, BrollArt>();
  for (const want of req.wanted) {
    const media = req.media[want.id];
    if (media === undefined) {
      return problem(
        'BROLL_MEDIA_MISSING',
        `B-roll "${want.id}" has no media facts.`,
        'This is a wiring bug.',
      );
    }
    if (media.kind === 'video') {
      return problem(
        'BROLL_VIDEO_NOT_YET',
        `B-roll "${want.id}" is a video.`,
        'Use a picture for now.',
      );
    }
    const art = await loadOne(memos, want, media);
    if (!art.ok) return err(art.error);
    out.set(want.id, art.value);
  }
  return ok(out);
}
