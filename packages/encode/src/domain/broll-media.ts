import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { swapsSides, type Orientation } from './exif-orientation.js';
import type { ProbeFacts, VideoFacts } from './probe-facts.js';

/** What the render needs to place one B-roll file. */
export interface BrollMediaFacts {
  readonly kind: 'image' | 'video';
  /** Decodable: the file itself, or the cached PNG for a HEIC. */
  readonly path: string;
  /** Display size, after rotation. */
  readonly width: number;
  readonly height: number;
  /** Video only. */
  readonly durationMs?: number;
}

/** A clip of at least this length is a video even when its format also holds pictures. */
const VIDEO_MIN_MS = 100;
const IMAGE_FORMATS = new Set(['image2', 'png', 'webp', 'gif', 'apng']);

const isImageFormat = (formatName: string): boolean =>
  formatName.split(',').some((name) => IMAGE_FORMATS.has(name) || name.endsWith('_pipe'));

export const brollUnsupported = (path: string, why: string): EngineError =>
  engineError(
    'BROLL_UNSUPPORTED',
    `B-roll file ${path} ${why}.`,
    'Use a JPEG, PNG, WebP, GIF, MP4 or MOV file.',
  );

/** Frames the video stream holds, when the probe says. */
const frameTotal = (facts: ProbeFacts): number | undefined =>
  facts.video?.frameCount ?? facts.video?.packetCount;

const lengthMs = (facts: ProbeFacts): number => facts.video?.durationMs ?? facts.durationMs;

function isStill(facts: ProbeFacts): boolean {
  const frames = frameTotal(facts);
  const few = frames === undefined ? lengthMs(facts) < VIDEO_MIN_MS : frames <= 1;
  return few && isImageFormat(facts.formatName);
}

const isMoving = (facts: ProbeFacts): boolean =>
  (frameTotal(facts) ?? 0) > 1 || lengthMs(facts) >= VIDEO_MIN_MS;

/**
 * A picture's upright size. FFmpeg keeps a JPEG's EXIF orientation off the stream (only the
 * decoded frame carries it), so the stored size is turned here, as the decoder turns the pixels.
 */
function uprightSize(video: VideoFacts, orientation: Orientation | undefined) {
  if (orientation === undefined) return { width: video.displayWidth, height: video.displayHeight };
  const turned = swapsSides(orientation);
  return {
    width: turned ? video.height : video.width,
    height: turned ? video.width : video.height,
  };
}

/** Sorts a probed B-roll file into image or video, or says why it cannot be used. */
export function classifyBrollMedia(
  facts: ProbeFacts,
  file: { readonly path: string; readonly orientation?: Orientation | undefined },
): Result<BrollMediaFacts, EngineError> {
  const { video } = facts;
  const { path } = file;
  if (video === undefined) return err(brollUnsupported(path, 'has no picture (audio only?)'));
  const [width, height] = [video.displayWidth, video.displayHeight];
  if (width <= 0 || height <= 0) return err(brollUnsupported(path, 'has no readable picture size'));
  if (isStill(facts)) return ok({ kind: 'image', path, ...uprightSize(video, file.orientation) });
  if (isMoving(facts)) {
    return ok({ kind: 'video', path, width, height, durationMs: lengthMs(facts) });
  }
  return err(brollUnsupported(path, 'is too short to use as a video'));
}
