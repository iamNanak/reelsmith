import {
  makeShareCopy,
  type ShareCopyRequest,
  type ShareCopyResult,
} from './application/encode-share-copy.js';
import { ok, type EngineError, type Result } from '@reelsmith/schema';
import { createFfprobeSourceProbe } from './adapters/ffprobe-source-probe.adapter.js';
import { createFolderAssetLibrary } from './adapters/folder-asset-library.adapter.js';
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
import { inspectClip, type ClipInfo, type InspectClipRequest } from './application/inspect-clip.js';
import { openClipFrames, type ClipFrames } from './application/open-clip-frames.js';
import { openReelEncoder, type ReelEncoderRequest } from './application/open-reel-encoder.js';
import {
  openSourceFrames,
  type FrameSource,
  type SourceFramesRequest,
} from './application/open-source-frames.js';
import type { FrameSink } from './application/reel-sink.js';
import type { ToolDeps } from './application/run-tool.js';
import type { OutputEncoders } from './domain/encoder-args.js';
import { hostOs, type HostOs, type ToolchainInfo } from './domain/toolchain.js';
import type { AssetLibrary } from './ports/asset-library.port.js';
import type { FaceTrackReader } from './ports/face-track-reader.port.js';
import type { OutputFs } from './ports/output-fs.port.js';

export interface EncodeDeps extends ToolDeps {
  readonly fs: OutputFs;
  /** LUTs and sound effects by id; default: the bundled `packages/encode/assets`. */
  readonly assets?: AssetLibrary;
  /** face-track.json reader for auto-reframe; default: from disk. */
  readonly faceTracks?: FaceTrackReader;
  /** Picks the allowed encoders; default: this machine's OS. */
  readonly os?: HostOs;
}

export interface Encode {
  checkToolchain(signal?: AbortSignal): Promise<Result<ToolchainInfo, EngineError>>;
  /** Kept source frames as canvas-size RGBA for render (alpha = person mask), graded. */
  openSourceFrames(req: SourceFramesRequest): Result<FrameSource, EngineError>;
  /** Rendered RGBA frames in → verified MP4 out (written as `.part`, renamed on close). */
  openReelEncoder(req: ReelEncoderRequest): Promise<Result<FrameSink, EngineError>>;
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
  openClipFrames(signal?: AbortSignal): ClipFrames;
  /** A B-roll clip's length and shape, and the start of its liveliest stretch. */
  inspectClip(req: InspectClipRequest): Promise<Result<ClipInfo, EngineError>>;
  /** A copy under 28 MB of a finished reel, only when the reel is bigger (warnings, never errors). */
  makeShareCopy(req: ShareCopyRequest): Promise<Result<ShareCopyResult, EngineError>>;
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

/**
 * Binds encode's use cases to their dependencies. Called once by the mcp composition root
 * with platform's ProcessRunner, binary paths from findBinary, and an OutputFs. The encoders
 * come from the first toolchain check (VideoToolbox, Media Foundation or OpenH264 by OS).
 */
export function createEncode(deps: EncodeDeps): Encode {
  const reelDeps = {
    ...deps,
    probe: createFfprobeSourceProbe(deps),
    assets: deps.assets ?? createFolderAssetLibrary(),
    faceTracks: deps.faceTracks ?? createFsFaceTrackReader(),
  };
  const toolchain = onceToolchain(deps);
  return {
    checkToolchain: toolchain,
    openSourceFrames: (req) => openSourceFrames(reelDeps, req),
    openReelEncoder: async (req) => {
      const encoders = await encodersFrom(toolchain);
      return encoders.ok
        ? openReelEncoder({ ...reelDeps, encoders: encoders.value }, req)
        : encoders;
    },
    encodeSourceReel: async (req) => {
      const encoders = await encodersFrom(toolchain);
      return encoders.ok
        ? encodeSourceReel({ ...reelDeps, encoders: encoders.value }, req)
        : encoders;
    },
    grabFrames: (req) => grabFrames(reelDeps, req),
    openClipFrames: (signal) => openClipFrames(reelDeps, signal),
    inspectClip: (req) => inspectClip(reelDeps, req),
    makeBackdrop: async (req) => {
      const encoders = await encodersFrom(toolchain);
      return encoders.ok ? makeBackdrop({ ...reelDeps, encoders: encoders.value }, req) : encoders;
    },
    makeShareCopy: async (req) => {
      const encoders = await encodersFrom(toolchain);
      return encoders.ok ? makeShareCopy({ ...reelDeps, encoders: encoders.value }, req) : encoders;
    },
  };
}
