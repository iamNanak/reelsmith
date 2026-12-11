import {
  makeShareCopy,
  type ShareCopyRequest,
  type ShareCopyResult,
} from './application/encode-share-copy.js';
import { ok, type EngineError, type Result } from '@reelsmith/schema';
import { cutSpan, type CutSpanRequest, type CutSpanResult } from './application/cut-span.js';
import { createFfprobeSourceProbe } from './adapters/ffprobe-source-probe.adapter.js';
import { createFolderAssetLibrary } from './adapters/folder-asset-library.adapter.js';
import { createNodeFileHead } from './adapters/node-file-head.adapter.js';
import { createFsFaceTrackReader } from './adapters/fs-face-track-reader.adapter.js';
import { checkToolchain } from './application/check-toolchain.js';
import {
  encodeSourceReel,
  type SourceReelRequest,
  type SourceReelResult,
} from './application/encode-source-reel.js';
import {
  grabFrames,
  type GrabbedFrame,
  type GrabFramesRequest,
} from './application/grab-frames.js';
import {
  makeBackdrop,
  type BackdropRequest,
  type BackdropResult,
} from './application/make-backdrop.js';
import { probeBroll, type BrollProbeRequest } from './application/probe-broll.js';
import {
  openOverlayEncoder,
  type OverlayEncoderRequest,
} from './application/open-overlay-encoder.js';
import { inspectClip, type ClipInfo, type InspectClipRequest } from './application/inspect-clip.js';
import {
  openClipFrames,
  type ClipFrames,
  type ClipFramesOptions,
} from './application/open-clip-frames.js';
import { openBrollClip, type BrollClipFrames } from './application/open-broll-clip.js';
import type { BrollClipRequest } from './domain/broll-clip-command.js';
import { openReelEncoder, type ReelEncoderRequest } from './application/open-reel-encoder.js';
import {
  renderReelAudio,
  type ReelAudioMaster,
  type ReelAudioRequest,
} from './application/render-reel-audio.js';
import {
  openDraftEncoder,
  type DraftEncoderRequest,
  type DraftSink,
} from './application/open-draft-encoder.js';
import {
  openSourceFrames,
  type FrameSource,
  type SourceFramesRequest,
} from './application/open-source-frames.js';
import type { FrameSink } from './application/reel-sink.js';
import { createSourceMemo } from './application/source-memo.js';
import type { ToolDeps } from './application/run-tool.js';
import type { OutputEncoders } from './domain/encoder-args.js';
import { hostOs, type HostOs, type ToolchainInfo } from './domain/toolchain.js';
import type { AssetLibrary } from './ports/asset-library.port.js';
import type { BrollMediaFacts } from './domain/broll-media.js';
import type { FaceTrackReader } from './ports/face-track-reader.port.js';
import type { FileHead } from './ports/file-head.port.js';
import type { SourceProbe } from './ports/source-probe.port.js';
import type { OutputFs } from './ports/output-fs.port.js';

export interface EncodeDeps extends ToolDeps {
  readonly fs: OutputFs;
  /** LUTs and sound effects by id; default: the bundled `packages/encode/assets`. */
  readonly assets?: AssetLibrary;
  /** face-track.json reader for auto-reframe; default: from disk. */
  readonly faceTracks?: FaceTrackReader;
  /** Picks the allowed encoders; default: this machine's OS. */
  readonly os?: HostOs;
  /** B-roll file head reads and cache folder; default: from disk. */
  readonly fileHead?: FileHead;
}

export interface Encode {
  checkToolchain(signal?: AbortSignal): Promise<Result<ToolchainInfo, EngineError>>;
  /** Kept source frames as canvas-size RGBA for render (alpha = person mask), graded. */
  openSourceFrames(req: SourceFramesRequest): Result<FrameSource, EngineError>;
  /** Rendered RGBA frames in → verified MP4 out (written as `.part`, renamed on close). */
  openReelEncoder(req: ReelEncoderRequest): Promise<Result<FrameSink, EngineError>>;
  /** Draft window: RGBA frames in → silent, downscaled, fragmented MP4 out, with its MIME type. */
  openDraftEncoder(req: DraftEncoderRequest): Promise<Result<DraftSink, EngineError>>;
  /** The reel's mixed, levelled audio alone as a fragmented m4a (the draft preview's master). */
  renderReelAudio(req: ReelAudioRequest): Promise<Result<ReelAudioMaster, EngineError>>;
  /** Transparent RGBA frames in → verified ProRes 4444 `.mov` with alpha out (no sound). */
  openOverlayEncoder(req: OverlayEncoderRequest): Result<FrameSink, EngineError>;
  /** Clip + cuts → finished reel without a render pass (also the fallback path). */
  encodeSourceReel(req: SourceReelRequest): Promise<Result<SourceReelResult, EngineError>>;
  /** Up to 8 JPEG stills (≤ 400 KB each) of a clip or reel, in request order. */
  grabFrames(req: GrabFramesRequest): Promise<Result<GrabbedFrame[], EngineError>>;
  /** Story mode: a no-footage clip (turning gradient + silence or the user's voiceover). */
  makeBackdrop(req: BackdropRequest): Promise<Result<BackdropResult, EngineError>>;
  /**
   * Video B-roll frames for one render (muted, decoded frame by frame, cropped to each box);
   * close it when the render ends.
   */
  openClipFrames(signal?: AbortSignal, options?: ClipFramesOptions): ClipFrames;
  /** A B-roll clip's length and shape, and the start of its liveliest stretch. */
  inspectClip(req: InspectClipRequest): Promise<Result<ClipInfo, EngineError>>;
  /** A copy under 28 MB of a finished reel, only when the reel is bigger (warnings, never errors). */
  makeShareCopy(req: ShareCopyRequest): Promise<Result<ShareCopyResult, EngineError>>;
  /** One B-roll file: image or video facts; a HEIC is converted to a cached PNG on macOS. */
  probeBroll(req: BrollProbeRequest): Promise<Result<BrollMediaFacts, EngineError>>;
  /** One span of a long source as its own MP4: stream copy from a near keyframe, else re-encode. */
  cutSpan(req: CutSpanRequest): Promise<Result<CutSpanResult, EngineError>>;
  /** One B-roll clip window as RGBA frames on the reel's grid, fitted to the box, muted. */
  openBrollClip(req: BrollClipRequest): Promise<Result<BrollClipFrames, EngineError>>;
}

type ToolchainCheck = (signal?: AbortSignal) => Promise<Result<ToolchainInfo, EngineError>>;

/** Checks the toolchain once per Encode; a failed check is retried next time. */
function onceToolchain(deps: EncodeDeps): ToolchainCheck {
  const os = deps.os ?? hostOs(process.platform);
  let cached: Promise<Result<ToolchainInfo, EngineError>> | undefined;
  return (signal) => {
    cached ??= checkToolchain({ ...deps, os }, signal).then((result) => {
      if (!result.ok) cached = undefined;
      return result;
    });
    return cached;
  };
}

async function encodersFrom(check: ToolchainCheck): Promise<Result<OutputEncoders, EngineError>> {
  const toolchain = await check();
  if (!toolchain.ok) return toolchain;
  return ok({ video: toolchain.value.videoEncoder, audio: toolchain.value.audioEncoder });
}

function brollProber(deps: EncodeDeps, probe: SourceProbe): Encode['probeBroll'] {
  const fileHead = deps.fileHead ?? createNodeFileHead();
  const os = deps.os ?? hostOs(process.platform);
  return (req) => probeBroll({ runner: deps.runner, probe, fileHead, os }, req);
}

function reelDepsOf(deps: EncodeDeps) {
  return {
    ...deps,
    probe: createFfprobeSourceProbe(deps),
    assets: deps.assets ?? createFolderAssetLibrary(),
    faceTracks: deps.faceTracks ?? createFsFaceTrackReader(),
    memo: createSourceMemo(),
  };
}

type ReelDeps = ReturnType<typeof reelDepsOf>;

/** A use case that needs the output encoders, run once the toolchain check found them. */
function withEncoders<R, T>(
  bound: { readonly toolchain: ToolchainCheck; readonly reelDeps: ReelDeps },
  run: (deps: ReelDeps & { encoders: OutputEncoders }, req: R) => Promise<Result<T, EngineError>>,
): (req: R) => Promise<Result<T, EngineError>> {
  return async (req) => {
    const encoders = await encodersFrom(bound.toolchain);
    return encoders.ok ? run({ ...bound.reelDeps, encoders: encoders.value }, req) : encoders;
  };
}

/**
 * Binds encode's use cases to their dependencies. Called once by the mcp composition root
 * with platform's ProcessRunner, binary paths from findBinary, and an OutputFs. The encoders
 * come from the first toolchain check (VideoToolbox, Media Foundation or OpenH264 by OS).
 */
export function createEncode(deps: EncodeDeps): Encode {
  const reelDeps = reelDepsOf(deps);
  const toolchain = onceToolchain(deps);
  const bound = { toolchain, reelDeps };
  return {
    checkToolchain: toolchain,
    openSourceFrames: (req) => openSourceFrames(reelDeps, req),
    openReelEncoder: withEncoders(bound, openReelEncoder),
    openDraftEncoder: withEncoders(bound, openDraftEncoder),
    renderReelAudio: withEncoders(bound, renderReelAudio),
    openOverlayEncoder: (req) => openOverlayEncoder(reelDeps, req),
    encodeSourceReel: withEncoders(bound, encodeSourceReel),
    grabFrames: (req) => grabFrames(reelDeps, req),
    probeBroll: brollProber(deps, reelDeps.probe),
    openBrollClip: (req) => openBrollClip(reelDeps, req),
    openClipFrames: (signal, options) => openClipFrames(reelDeps, signal, options),
    inspectClip: (req) => inspectClip(reelDeps, req),
    makeBackdrop: withEncoders(bound, makeBackdrop),
    makeShareCopy: withEncoders(bound, makeShareCopy),
    cutSpan: withEncoders(bound, cutSpan),
  };
}
