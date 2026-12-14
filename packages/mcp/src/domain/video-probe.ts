import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { z } from 'zod';

export interface VideoInfo {
  readonly videoId: string;
  readonly title: string;
  readonly channel: string;
  /** 0 when yt-dlp gave no duration. */
  readonly durationSec: number;
  readonly liveStatus: string;
  readonly availability: string;
  readonly ageLimit: number;
  readonly licence?: string;
  readonly estimatedBytes?: number;
}

const size = z.number().nonnegative().nullish();

const formatSchema = z.object({
  filesize: size,
  filesize_approx: size,
  tbr: size,
});

/** The parts of `yt-dlp -J` we use. Extra fields are ignored; optional ones may be missing. */
const probeSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  channel: z.string().nullish(),
  uploader: z.string().nullish(),
  duration: z.number().nonnegative().nullish(),
  live_status: z.string().nullish(),
  availability: z.string().nullish(),
  age_limit: z.number().nullish(),
  license: z.string().nullish(),
  filesize: size,
  filesize_approx: size,
  requested_formats: z.array(formatSchema).nullish(),
});

type Probe = z.infer<typeof probeSchema>;

function formatBytes(format: z.infer<typeof formatSchema>, durationSec: number): number {
  const exact = format.filesize ?? format.filesize_approx;
  if (exact !== undefined && exact !== null) return exact;
  return format.tbr ? ((format.tbr * 1000) / 8) * durationSec : 0;
}

function estimateBytes(probe: Probe, durationSec: number): number | undefined {
  const formats = probe.requested_formats ?? [];
  const total =
    formats.length > 0
      ? formats.reduce((sum, f) => sum + formatBytes(f, durationSec), 0)
      : (probe.filesize ?? probe.filesize_approx ?? 0);
  return total > 0 ? total : undefined;
}

function unreadable(): EngineError {
  return engineError(
    'DOWNLOAD_FAILED',
    'yt-dlp returned unreadable video details.',
    'Update yt-dlp (brew upgrade yt-dlp, pip install -U yt-dlp, or yt-dlp -U) and try again.',
  );
}

/** Reads the JSON that `yt-dlp -J` printed into the few fields we need. */
export function parseProbe(json: unknown): Result<VideoInfo, EngineError> {
  const parsed = probeSchema.safeParse(json);
  if (!parsed.success) return err(unreadable());
  const p = parsed.data;
  const durationSec = p.duration ?? 0;
  const estimatedBytes = estimateBytes(p, durationSec);
  return ok({
    videoId: p.id,
    title: p.title,
    channel: p.channel ?? p.uploader ?? '',
    durationSec,
    liveStatus: p.live_status ?? 'not_live',
    availability: p.availability ?? 'public',
    ageLimit: p.age_limit ?? 0,
    ...(p.license ? { licence: p.license } : {}),
    ...(estimatedBytes === undefined ? {} : { estimatedBytes }),
  });
}

const LIVE = new Set(['is_live', 'is_upcoming', 'post_live']);
const MEMBERS = new Set(['premium_only', 'subscriber_only']);

/** Why this video cannot be downloaded at all, from its details alone. */
export function refusalOf(info: VideoInfo): EngineError | undefined {
  if (LIVE.has(info.liveStatus)) {
    return engineError(
      'LINK_LIVE',
      'This is a live stream (or one that has not started or just ended).',
      'Try again after the stream ends and YouTube has finished processing it.',
    );
  }
  if (info.availability === 'private') {
    return engineError(
      'LINK_PRIVATE',
      'This video is private.',
      'Only its owner can open it. Ask for an unlisted or public link.',
    );
  }
  if (MEMBERS.has(info.availability)) {
    return engineError(
      'LINK_MEMBERS_ONLY',
      'This video is only for channel members or paying viewers.',
      'Reelsmith cannot sign in. Use a public video, or save the file yourself and open it from this computer.',
    );
  }
  if (info.availability === 'needs_auth' || info.ageLimit > 0) {
    return engineError(
      'LINK_SIGN_IN',
      'This video needs a signed-in YouTube account.',
      'Reelsmith never signs in or reads browser cookies. Use another video, or save the file yourself and open it from this computer.',
    );
  }
  if (info.durationSec < 1) {
    return engineError(
      'LINK_NO_DURATION',
      'YouTube gave no length for this video.',
      'It may be a stream or a broken upload. Try another video.',
    );
  }
  return undefined;
}
