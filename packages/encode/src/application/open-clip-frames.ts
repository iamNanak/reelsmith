import { stillColour, type StillColour } from '@reelsmith/platform';
import type { FrameRate } from '@reelsmith/schema';
import { clipFrameIndex, clipFramesArgs } from '../domain/clip-frames.js';
import type { SourceProbe } from '../ports/source-probe.port.js';
import { linkedAbort } from './frame-stream.js';
import type { ToolDeps } from './run-tool.js';

/* Structurally identical to render's ClipFrames port; encode never imports render. */
export interface ClipFrameRequest {
  readonly ref: string;
  readonly frameMs: number;
  readonly width: number;
  readonly height: number;
}

export interface ClipImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

export interface ClipFrames {
  load(requests: readonly ClipFrameRequest[], rate: FrameRate): Promise<void>;
  frame(request: ClipFrameRequest): ClipImage | undefined;
  close(): Promise<void>;
}

export interface ClipFramesDeps extends ToolDeps {
  readonly probe: SourceProbe;
}

export interface ClipFramesOptions {
  /**
   * The furthest jump ahead a reader decodes through instead of seeking again (default 45).
   * Infinity always reads forward, so a frame never depends on where the render started.
   */
  readonly maxSkipFrames?: number;
}

/** Frames ffmpeg may decode ahead of the render: memory is (2 + 1) frames per clip on screen. */
const READ_AHEAD_FRAMES = 2;
/** Further ahead than this, a fresh seek is cheaper than decoding every frame between. */
const MAX_SKIP_FRAMES = 45;

interface ClipFacts {
  readonly colour: StillColour;
  /** The last time a seek still lands on a frame. */
  readonly lastMs: number;
}

interface Reader {
  readonly startMs: number;
  readonly rate: FrameRate;
  readonly frames: AsyncIterator<Uint8Array>;
  readonly stop: AbortController;
  /** Index of the frame in `current`; -1 before the first. */
  index: number;
  current?: Uint8Array;
  ended: boolean;
}

const keyOf = (r: ClipFrameRequest): string => `${String(r.width)}x${String(r.height)}|${r.ref}`;

function sameRate(a: FrameRate, b: FrameRate): boolean {
  return a.num * b.den === b.num * a.den;
}

async function advance(reader: Reader, target: number): Promise<void> {
  try {
    while (!reader.ended && reader.index < target) {
      const next = await reader.frames.next();
      if (next.done === true) {
        reader.ended = true;
        return;
      }
      reader.current = next.value;
      reader.index += 1;
    }
  } catch {
    // A decoder that fails mid-clip holds its last frame (or none: reported as missing).
    reader.ended = true;
  }
}

function stopReader(reader: Reader): void {
  reader.stop.abort();
  void reader.frames.return?.();
}

/** Each distinct clip box once, so two items never drive one decoder side by side. */
function distinct(requests: readonly ClipFrameRequest[]): ClipFrameRequest[] {
  return [...new Map(requests.map((request) => [keyOf(request), request])).values()];
}

class ClipDecoders implements ClipFrames {
  private readonly readers = new Map<string, Reader>();
  private readonly facts = new Map<string, Promise<ClipFacts | undefined>>();
  private readonly maxSkipFrames: number;

  constructor(
    private readonly deps: ClipFramesDeps,
    private readonly signal: AbortSignal | undefined,
    options: ClipFramesOptions,
  ) {
    this.maxSkipFrames = options.maxSkipFrames ?? MAX_SKIP_FRAMES;
  }

  async load(requests: readonly ClipFrameRequest[], rate: FrameRate): Promise<void> {
    const wanted = new Set(requests.map(keyOf));
    for (const [key, reader] of this.readers) {
      if (wanted.has(key)) continue;
      stopReader(reader);
      this.readers.delete(key);
    }
    await Promise.all(distinct(requests).map((request) => this.loadOne(request, rate)));
  }

  frame(request: ClipFrameRequest): ClipImage | undefined {
    const data = this.readers.get(keyOf(request))?.current;
    return data === undefined ? undefined : { width: request.width, height: request.height, data };
  }

  close(): Promise<void> {
    for (const reader of this.readers.values()) stopReader(reader);
    this.readers.clear();
    return Promise.resolve();
  }

  private async loadOne(request: ClipFrameRequest, rate: FrameRate): Promise<void> {
    const clip = await this.factsOf(request.ref);
    if (clip === undefined) return;
    const key = keyOf(request);
    const target = (r: Reader): number => clipFrameIndex(r.startMs, request.frameMs, rate);
    let reader = this.readers.get(key);
    const { maxSkipFrames } = this;
    if (reader === undefined || !onTrack(reader, { target: target(reader), rate, maxSkipFrames })) {
      if (reader !== undefined) stopReader(reader);
      reader = this.open(request, rate, clip);
      this.readers.set(key, reader);
    }
    await advance(reader, target(reader));
  }

  /** One probe per clip: its colours, and how far a seek can go and still find a frame. */
  private factsOf(ref: string): Promise<ClipFacts | undefined> {
    let found = this.facts.get(ref);
    if (found === undefined) {
      found = this.deps.probe.probe(ref, this.signal).then((probed) => {
        if (!probed.ok || probed.value.video === undefined) return undefined;
        const { video } = probed.value;
        const lengthMs = video.durationMs ?? probed.value.durationMs;
        return { colour: stillColour(video), lastMs: Math.max(0, lengthMs - 100) };
      });
      this.facts.set(ref, found);
    }
    return found;
  }

  private open(request: ClipFrameRequest, rate: FrameRate, clip: ClipFacts): Reader {
    const startMs = Math.min(Math.max(0, request.frameMs), clip.lastMs);
    const size = { width: request.width, height: request.height };
    const args = clipFramesArgs({ path: request.ref, startMs, size, rate, colour: clip.colour });
    const stop = linkedAbort(this.signal);
    const reading = this.deps.runner.spawnFrames(
      { file: this.deps.ffmpegPath, args },
      { signal: stop.signal, frameBytes: size.width * size.height * 4, ahead: READ_AHEAD_FRAMES },
    );
    // A failed decode just ends the frames; the render reports the clip as missing.
    void reading.done();
    const frames = reading.frames()[Symbol.asyncIterator]();
    return { startMs, rate, frames, stop, index: -1, ended: false };
  }
}

interface Track {
  readonly target: number;
  readonly rate: FrameRate;
  readonly maxSkipFrames: number;
}

/** The reader can reach `target` by reading forward a little: same rate, not behind it. */
function onTrack(reader: Reader, { target, rate, maxSkipFrames }: Track): boolean {
  return (
    sameRate(reader.rate, rate) &&
    target >= Math.max(0, reader.index) &&
    target - reader.index <= maxSkipFrames
  );
}

/**
 * Video B-roll frames through ffmpeg: one decoder per clip on screen, reading forward frame by
 * frame at the reel's rate, cropped to the box. A decoder starts again with a fresh seek when
 * the render goes back or jumps far ahead, and stops as soon as its clip leaves the screen.
 * Past the clip's end its last frame holds; an unreadable clip gives no frames.
 */
export function openClipFrames(
  deps: ClipFramesDeps,
  signal?: AbortSignal,
  options: ClipFramesOptions = {},
): ClipFrames {
  return new ClipDecoders(deps, signal, options);
}
