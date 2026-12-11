import type { CanvasSize, FrameRate, TimelineSegment } from '@reelsmith/schema';
import { frameSpans } from '../frame-spans.js';
import { msToFrame, SAMPLE_RATE } from '../rational.js';
import { editorRate, type EditorRate } from './interchange-time.js';

/** The clip the reel was cut from, as analyze saw it. */
export interface ProjectSource {
  readonly path: string;
  /** Display size (after rotation). */
  readonly width: number;
  readonly height: number;
  readonly durationMs: number;
  readonly hasAudio: boolean;
}

/** The graphics-only video, the same size, rate and length as the reel. */
export interface ProjectOverlay {
  readonly path: string;
}

/** One subtitle cue in output time. */
export interface ProjectCaption {
  readonly startMs: number;
  readonly endMs: number;
  readonly text: string;
}

export interface ProjectRequest {
  /** Project and sequence name (the reel's file name without extension). */
  readonly name: string;
  readonly source: ProjectSource;
  /** The reel's exact frame rate (the source's, kept). */
  readonly rate: FrameRate;
  /** The reel's canvas size. */
  readonly size: CanvasSize;
  /** The timeline's kept segments, as the reel was encoded from them. */
  readonly segments: readonly TimelineSegment[];
  readonly overlay?: ProjectOverlay;
  readonly captions: readonly ProjectCaption[];
}

/** One kept span in whole frames: where it starts in the sequence, how long, from where. */
export interface LaidSpan {
  readonly offset: number;
  readonly duration: number;
  /** First source frame (frames since the start of the file, on the same grid). */
  readonly sourceIn: number;
}

/** A caption in whole sequence frames. */
export interface LaidCaption {
  readonly offset: number;
  readonly duration: number;
  readonly text: string;
}

/** The format-neutral cut both XML writers read: everything already in whole frames. */
export interface ProjectLayout {
  readonly name: string;
  readonly rate: EditorRate;
  readonly size: CanvasSize;
  readonly source: ProjectSource;
  /** The source's length in frames on the sequence grid. */
  readonly sourceFrames: number;
  readonly spans: readonly LaidSpan[];
  /** Sequence length in frames: the reel's frame count. */
  readonly duration: number;
  readonly overlay?: ProjectOverlay;
  readonly captions: readonly LaidCaption[];
}

function laidCaptions(captions: readonly ProjectCaption[], rate: FrameRate, duration: number) {
  return captions.flatMap((caption) => {
    const start = Math.max(0, msToFrame(caption.startMs, rate));
    const end = Math.min(duration, msToFrame(caption.endMs, rate));
    const text = caption.text.trim();
    return end > start && text !== '' ? [{ offset: start, duration: end - start, text }] : [];
  });
}

/**
 * The reel's cut laid out on its own frame grid with the same `frameSpans` the encoder used, so
 * the editor's cut points land on exactly the frames the reel kept.
 */
export function projectLayout(req: ProjectRequest): ProjectLayout {
  const plan = frameSpans(req.segments, { rate: req.rate, sampleRate: SAMPLE_RATE });
  const spans = plan.spans.map((span) => ({
    offset: span.outputStartFrame,
    duration: span.endFrame - span.startFrame,
    sourceIn: span.startFrame,
  }));
  const sourceFrames = Math.ceil((req.source.durationMs * req.rate.num) / (req.rate.den * 1000));
  return {
    name: req.name,
    rate: editorRate(req.rate),
    size: req.size,
    source: req.source,
    sourceFrames,
    spans,
    duration: plan.frameCount,
    ...(req.overlay === undefined ? {} : { overlay: req.overlay }),
    captions: laidCaptions(req.captions, req.rate, plan.frameCount),
  };
}
