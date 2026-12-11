import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';

interface Fraction {
  readonly num: number;
  readonly den: number;
}

export interface VideoFacts {
  readonly codec: string;
  /** Coded size. */
  readonly width: number;
  readonly height: number;
  /** Size as shown: after rotation and sample aspect ratio. */
  readonly displayWidth: number;
  readonly displayHeight: number;
  readonly rotation: 0 | 90 | 180 | 270;
  readonly pixFmt: string;
  readonly bitDepth: number;
  readonly colorSpace?: string;
  /** ffprobe `color_range`: tv (limited) or pc (full); absent when untagged. */
  readonly colorRange?: string;
  readonly colorTransfer?: string;
  readonly avgFrameRate?: Fraction;
  readonly rFrameRate?: Fraction;
  readonly frameCount?: number;
  /** Packets read by `-count_packets`; only probed when duration and frameCount are unknown. */
  readonly packetCount?: number;
  /**
   * The video stream's own length (`duration`, else the Matroska `DURATION` tag). Absent when
   * the file does not say; callers then use the format duration, which may be the audio's.
   */
  readonly durationMs?: number;
}

export interface AudioFacts {
  readonly codec: string;
  readonly sampleRate: number;
  readonly channels: number;
  readonly durationMs?: number;
}

/** What encode needs to know about a media file, from `ffprobe -show_format -show_streams`. */
export interface ProbeFacts {
  readonly formatName: string;
  readonly durationMs: number;
  /** The file's size in bytes (`format.size`), when ffprobe reports it. */
  readonly sizeBytes?: number;
  /**
   * The first video stream that is not cover art (`attached_pic`), as `-map 0:V:0` picks it;
   * data streams are ignored.
   */
  readonly video?: VideoFacts;
  readonly audio?: AudioFacts;
  /** A video stream is cover art (`disposition.attached_pic`): an audio file, not a clip. */
  readonly attachedPicture?: true;
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function num(value: unknown): number | undefined {
  const parsed = typeof value === 'string' ? Number(value) : value;
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : undefined;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' && value !== 'unknown' ? value : undefined;
}

function fraction(value: unknown): Fraction | undefined {
  const match = typeof value === 'string' ? /^(\d+)[/:](\d+)$/.exec(value) : null;
  const [n, d] = [Number(match?.[1]), Number(match?.[2])];
  return n > 0 && d > 0 ? { num: n, den: d } : undefined;
}

const seconds = (value: unknown): number | undefined => {
  const s = num(value);
  return s === undefined ? undefined : Math.round(s * 1000);
};

/** Matroska/WebM per-stream `tags.DURATION`, e.g. "00:01:11.700000000". */
function tagDurationMs(stream: Json): number | undefined {
  const tag = isObject(stream.tags) ? stream.tags.DURATION : undefined;
  const match = typeof tag === 'string' ? /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(tag) : null;
  if (match === null) return undefined;
  const [hours, minutes, secs] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return Math.round((hours * 3600 + minutes * 60 + secs) * 1000);
}

const streamMs = (stream: Json): number | undefined =>
  seconds(stream.duration) ?? tagDurationMs(stream);

function rotationOf(stream: Json): VideoFacts['rotation'] {
  const list = Array.isArray(stream.side_data_list) ? (stream.side_data_list as unknown[]) : [];
  const degrees =
    list
      .filter(isObject)
      .map((entry) => num(entry.rotation))
      .find((r) => r !== undefined) ?? 0;
  const normal = (((Math.round(degrees / 90) * 90) % 360) + 360) % 360;
  return normal as VideoFacts['rotation'];
}

function bitDepthOf(stream: Json, pixFmt: string): number {
  const fromFormat = /p(\d{2})(le|be)$/.exec(pixFmt)?.[1];
  return num(stream.bits_per_raw_sample) ?? (fromFormat === undefined ? 8 : Number(fromFormat));
}

/** Copies only defined optional fields (exactOptionalPropertyTypes). */
function defined<T extends object>(value: { [K in keyof T]-?: T[K] | undefined }): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

function videoFacts(stream: Json): VideoFacts {
  const [width, height] = [num(stream.width) ?? 0, num(stream.height) ?? 0];
  const sar = fraction(stream.sample_aspect_ratio) ?? { num: 1, den: 1 };
  const rotation = rotationOf(stream);
  const shownWidth = Math.round((width * sar.num) / sar.den);
  const sideways = rotation === 90 || rotation === 270;
  const pixFmt = str(stream.pix_fmt) ?? 'unknown';
  return defined<VideoFacts>({
    codec: str(stream.codec_name) ?? 'unknown',
    width,
    height,
    displayWidth: sideways ? height : shownWidth,
    displayHeight: sideways ? shownWidth : height,
    rotation,
    pixFmt,
    bitDepth: bitDepthOf(stream, pixFmt),
    colorSpace: str(stream.color_space),
    colorRange: str(stream.color_range),
    colorTransfer: str(stream.color_transfer),
    avgFrameRate: fraction(stream.avg_frame_rate),
    rFrameRate: fraction(stream.r_frame_rate),
    frameCount: num(stream.nb_frames),
    packetCount: num(stream.nb_read_packets),
    durationMs: streamMs(stream),
  });
}

function audioFacts(stream: Json, formatMs: number): AudioFacts {
  return defined<AudioFacts>({
    codec: str(stream.codec_name) ?? 'unknown',
    sampleRate: num(stream.sample_rate) ?? 0,
    channels: num(stream.channels) ?? 0,
    durationMs: streamMs(stream) ?? formatMs,
  });
}

const corrupt = (): EngineError =>
  engineError(
    'INPUT_CORRUPT',
    'ffprobe could not describe the file.',
    'Re-export or re-download the clip, then try again.',
  );

const coverArt = (stream: Json): boolean =>
  isObject(stream.disposition) && num(stream.disposition.attached_pic) === 1;

/** The real video stream (not cover art) when there is one; `onlyCoverArt` when all are cover. */
function pickVideo(streams: Json[]): { video: Json | undefined; onlyCoverArt: boolean } {
  const videos = streams.filter((s) => s.codec_type === 'video');
  return {
    video: videos.find((s) => !coverArt(s)) ?? videos[0],
    onlyCoverArt: videos.length > 0 && videos.every(coverArt),
  };
}

export function parseProbeJson(text: string): Result<ProbeFacts, EngineError> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return err(corrupt());
  }
  if (!isObject(json) || !isObject(json.format)) return err(corrupt());
  const streams = Array.isArray(json.streams) ? json.streams.filter(isObject) : [];
  const durationMs = seconds(json.format.duration) ?? 0;
  const { video, onlyCoverArt } = pickVideo(streams);
  const audio = streams.find((s) => s.codec_type === 'audio');
  return ok(
    defined<ProbeFacts>({
      formatName: str(json.format.format_name) ?? 'unknown',
      durationMs,
      sizeBytes: num(json.format.size),
      video: video === undefined ? undefined : videoFacts(video),
      audio: audio === undefined ? undefined : audioFacts(audio, durationMs),
      attachedPicture: onlyCoverArt ? true : undefined,
    }),
  );
}

/**
 * WebM/MKV streams often have neither duration nor nb_frames; only then is the (demux-only)
 * packet count worth it. WebP never reports nb_frames, so it is counted to tell a still from
 * an animation.
 */
export function needsPacketCount(
  video: Pick<VideoFacts, 'durationMs' | 'frameCount'>,
  formatName = '',
): boolean {
  if (video.frameCount === undefined && formatName.startsWith('webp')) return true;
  return video.durationMs === undefined && video.frameCount === undefined;
}

/** `nb_read_packets` of the first stream in `ffprobe -count_packets … -of json` output. */
export function parsePacketCount(text: string): number | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  const streams = isObject(json) && Array.isArray(json.streams) ? json.streams : [];
  const first: unknown = streams[0];
  return isObject(first) ? num(first.nb_read_packets) : undefined;
}
