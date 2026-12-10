import { CHUNK_SAMPLES, FRAME_DIFF_KEY, PEAK_KEY } from './output-qa-command.js';
import { SAMPLE_RATE } from './rational.js';

/** A stretch of the reel in ms; `endMs` is the reel's end when the detector never closed it. */
export interface Stretch {
  readonly startMs: number;
  readonly endMs: number;
}

/** One reel frame's difference to the frame before (scdet's mafd, % of full scale). */
export interface FrameDiff {
  readonly ms: number;
  readonly diff: number;
}

/** The peak of one 10 ms chunk of source audio, by the chunk's first sample. */
export interface ChunkPeak {
  readonly sample: number;
  readonly db: number;
}

/** What the output QA pass printed, in the reel's time. */
export interface QaLog {
  readonly black: readonly Stretch[];
  readonly silent: readonly Stretch[];
  readonly frameDiffs: readonly FrameDiff[];
  readonly edgePeaks: readonly ChunkPeak[];
  /** The loudest sample of the source audio read (volumedetect), dBFS. */
  readonly sourcePeakDb?: number;
}

/** Digital silence: ffmpeg prints -inf, which is kept as this floor. */
export const FLOOR_DB = -120;

const NUM = String.raw`(-?inf|-?\d+(?:\.\d+)?(?:e[-+]?\d+)?)`;
const BLACK = new RegExp(String.raw`black_start:${NUM}\s+black_end:${NUM}`);
const SILENCE_START = new RegExp(String.raw`silence_start:\s*${NUM}`);
const SILENCE_END = new RegExp(String.raw`silence_end:\s*${NUM}`);
const MAX_VOLUME = new RegExp(String.raw`max_volume:\s*${NUM} dB`);
/** `[Parsed_metadata_5 @ 0x…] frame:12 pts:12 pts_time:0.48`: the filter, then the time. */
const PTS_TIME = new RegExp(String.raw`^\[([^\]]+)\].*\bpts_time:\s*${NUM}`);
const keyLine = (key: string): RegExp =>
  new RegExp(String.raw`^\[([^\]]+)\].*${key.replace(/\./g, '\\.')}=${NUM}`);
const DIFF = keyLine(FRAME_DIFF_KEY);
const PEAK = keyLine(PEAK_KEY);

function num(text: string | undefined): number {
  if (text === undefined) return Number.NaN;
  return text.endsWith('inf') ? FLOOR_DB : Math.max(FLOOR_DB, Number(text));
}

const ms = (seconds: number): number => Math.max(0, Math.round(seconds * 1000));

interface Reader {
  readonly black: Stretch[];
  readonly silent: Stretch[];
  silenceStart?: number | undefined;
  readonly frameDiffs: FrameDiff[];
  readonly edgePeaks: ChunkPeak[];
  /** The last `pts_time` per filter instance: its value line follows. */
  readonly times: Map<string, number>;
  sourcePeakDb?: number;
}

function readStretch(reader: Reader, line: string): void {
  const black = BLACK.exec(line);
  if (black !== null) reader.black.push({ startMs: ms(num(black[1])), endMs: ms(num(black[2])) });
  const opened = SILENCE_START.exec(line);
  if (opened !== null) reader.silenceStart ??= ms(num(opened[1]));
  const closed = SILENCE_END.exec(line);
  if (closed !== null) {
    reader.silent.push({ startMs: reader.silenceStart ?? 0, endMs: ms(num(closed[1])) });
    reader.silenceStart = undefined;
  }
  const volume = MAX_VOLUME.exec(line);
  if (volume !== null) reader.sourcePeakDb = num(volume[1]);
}

/** The time of the value on this line: the `pts_time` its filter printed just before. */
function valueAt(reader: Reader, match: RegExpExecArray | null): [number, number] | undefined {
  const at = match?.[1] === undefined ? undefined : reader.times.get(match[1]);
  return at === undefined || match === null ? undefined : [at, num(match[2])];
}

/** Metadata printers write `pts_time:` on one line and the value on the next. */
function readFrame(reader: Reader, line: string): void {
  const time = PTS_TIME.exec(line);
  if (time?.[1] !== undefined) reader.times.set(time[1], num(time[2]));
  const diff = valueAt(reader, DIFF.exec(line));
  if (diff !== undefined) reader.frameDiffs.push({ ms: ms(diff[0]), diff: diff[1] });
  const peak = valueAt(reader, PEAK.exec(line));
  if (peak !== undefined) {
    const chunk = Math.round((peak[0] * SAMPLE_RATE) / CHUNK_SAMPLES);
    reader.edgePeaks.push({ sample: chunk * CHUNK_SAMPLES, db: peak[1] });
  }
}

/** Parses the pass's stderr lines; `durationMs` closes a silence still open at the end. */
export function parseQaLog(lines: readonly string[], durationMs: number): QaLog {
  const reader: Reader = { black: [], silent: [], frameDiffs: [], edgePeaks: [], times: new Map() };
  for (const line of lines) {
    readStretch(reader, line);
    readFrame(reader, line);
  }
  if (reader.silenceStart !== undefined) {
    reader.silent.push({ startMs: reader.silenceStart, endMs: durationMs });
  }
  return {
    black: reader.black,
    silent: reader.silent,
    frameDiffs: reader.frameDiffs,
    edgePeaks: reader.edgePeaks,
    ...(reader.sourcePeakDb === undefined ? {} : { sourcePeakDb: reader.sourcePeakDb }),
  };
}
