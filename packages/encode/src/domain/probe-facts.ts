import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';

export interface Fraction {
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
  readonly colorTransfer?: string;
  readonly avgFrameRate?: Fraction;
  readonly rFrameRate?: Fraction;
  readonly frameCount?: number;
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
  /** First video stream only (`-map 0:v:0`); cover art and data streams are ignored. */
  readonly video?: VideoFacts;
  readonly audio?: AudioFacts;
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

function videoFacts(stream: Json, formatMs: number): VideoFacts {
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
    colorTransfer: str(stream.color_transfer),
    avgFrameRate: fraction(stream.avg_frame_rate),
    rFrameRate: fraction(stream.r_frame_rate),
    frameCount: num(stream.nb_frames),
    durationMs: seconds(stream.duration) ?? formatMs,
  });
}

function audioFacts(stream: Json, formatMs: number): AudioFacts {
  return defined<AudioFacts>({
    codec: str(stream.codec_name) ?? 'unknown',
    sampleRate: num(stream.sample_rate) ?? 0,
    channels: num(stream.channels) ?? 0,
    durationMs: seconds(stream.duration) ?? formatMs,
  });
}

const corrupt = (): EngineError =>
  engineError(
    'INPUT_CORRUPT',
    'ffprobe could not describe the file.',
    'Re-export or re-download the clip, then try again.',
  );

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
  const video = streams.find((s) => s.codec_type === 'video');
  const audio = streams.find((s) => s.codec_type === 'audio');
  return ok(
    defined<ProbeFacts>({
      formatName: str(json.format.format_name) ?? 'unknown',
      durationMs,
      video: video === undefined ? undefined : videoFacts(video, durationMs),
      audio: audio === undefined ? undefined : audioFacts(audio, durationMs),
    }),
  );
}
