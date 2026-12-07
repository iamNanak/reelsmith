import type { StreamColour } from '@reelsmith/platform';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { classifyTransfer, type Transfer } from './colour.js';
import {
  parseCount,
  parseFraction,
  ProbeJsonSchema,
  secondsToMs,
  type Fraction,
  type ProbeJson,
  type ProbeStream,
} from './probe-json.js';
import { displayRotation, swapsAxes, type DisplayRotation } from './rotation.js';

/** What analyze needs to know about a clip, read from ffprobe JSON. */
export interface ProbeFacts {
  readonly durationMs: number;
  /** Display size: stored size with rotation applied. */
  readonly width: number;
  readonly height: number;
  readonly rotation: DisplayRotation;
  readonly avgFrameRate?: Fraction;
  readonly rFrameRate?: Fraction;
  readonly frameCount?: number;
  readonly hasAudio: boolean;
  readonly transfer: Transfer;
  /** Colour tags and coded height: how stills read the clip's YUV (platform's stillColour). */
  readonly streamColour: StreamColour;
  readonly videoCodec: string;
  readonly containerFormat: string;
}

const CORRUPT_HINT = 'Open the clip in a video player; if it plays, re-export it as MP4 or MOV.';

function corrupt(message: string): Result<never, EngineError> {
  return err(engineError('INPUT_CORRUPT', message, CORRUPT_HINT));
}

/** Turns raw ffprobe JSON into ProbeFacts; CLIP_NO_VIDEO without video, else INPUT_CORRUPT. */
export function parseProbe(json: unknown): Result<ProbeFacts, EngineError> {
  const parsed = ProbeJsonSchema.safeParse(json);
  if (!parsed.success) {
    return corrupt('ffprobe output was not in the expected shape.');
  }
  const video = firstVideoStream(parsed.data);
  if (video === undefined) {
    return err(
      engineError(
        'CLIP_NO_VIDEO',
        'The file has no video stream (audio only?).',
        'Pass a video clip, not an audio file.',
      ),
    );
  }
  if (video.width === undefined || video.height === undefined) {
    return corrupt('The clip has no readable video stream.');
  }
  const durationMs = secondsToMs(parsed.data.format?.duration) ?? secondsToMs(video.duration);
  if (durationMs === undefined) {
    return corrupt('The clip duration could not be read.');
  }
  return ok(toFacts({ json: parsed.data, video, durationMs }));
}

function firstVideoStream(json: ProbeJson): ProbeStream | undefined {
  return json.streams.find(
    (stream) => stream.codec_type === 'video' && stream.disposition?.attached_pic !== 1,
  );
}

interface FactsInput {
  readonly json: ProbeJson;
  readonly video: ProbeStream;
  readonly durationMs: number;
}

function toFacts({ json, video, durationMs }: FactsInput): ProbeFacts {
  const rotation = displayRotation(video);
  const storedWidth = video.width ?? 0;
  const storedHeight = video.height ?? 0;
  const swap = swapsAxes(rotation);
  return {
    durationMs,
    width: swap ? storedHeight : storedWidth,
    height: swap ? storedWidth : storedHeight,
    rotation,
    ...optional('avgFrameRate', parseFraction(video.avg_frame_rate)),
    ...optional('rFrameRate', parseFraction(video.r_frame_rate)),
    ...optional('frameCount', parseCount(video.nb_frames)),
    hasAudio: json.streams.some((stream) => stream.codec_type === 'audio'),
    transfer: classifyTransfer(video.color_transfer),
    streamColour: {
      ...optional('colorSpace', video.color_space),
      ...optional('colorRange', video.color_range),
      ...optional('colorTransfer', video.color_transfer),
      height: storedHeight,
    },
    videoCodec: video.codec_name ?? 'unknown',
    containerFormat: json.format?.format_name ?? 'unknown',
  };
}

/** Spreads `{key: value}` only when value is defined (exactOptionalPropertyTypes). */
function optional<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, V>);
}
