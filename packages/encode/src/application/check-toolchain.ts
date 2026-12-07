import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { videoEncoderArgs, type EncoderId } from '../domain/encoder-args.js';
import {
  listedVideoEncoders,
  parseToolchain,
  type HostOs,
  type ToolchainInfo,
} from '../domain/toolchain.js';
import { runTool, stdoutText, type ToolDeps } from './run-tool.js';

/** A few black frames through the real reel settings: proves the encoder opens on this machine. */
function probeArgs(encoder: EncoderId): string[] {
  return [
    ...['-hide_banner', '-nostdin', '-v', 'error'],
    ...['-f', 'lavfi', '-i', 'color=c=black:s=256x256:r=30:d=0.2', '-frames:v', '3'],
    ...videoEncoderArgs(encoder, { num: 30, den: 1 }),
    ...['-f', 'null', '-'],
  ];
}

async function firstWorkingEncoder(
  deps: ToolDeps,
  candidates: readonly EncoderId[],
  signal?: AbortSignal,
): Promise<Result<EncoderId, EngineError>> {
  const options = signal === undefined ? {} : { signal };
  const failures: string[] = [];
  for (const encoder of candidates) {
    const run = await runTool(deps, { tool: 'ffmpeg', args: probeArgs(encoder), options });
    if (run.ok) return ok(encoder);
    if (run.error.code === 'ABORTED') return run;
    failures.push(`${encoder}: ${run.error.message}`);
  }
  return err(
    engineError(
      'TOOL_MISSING',
      `This ffmpeg lists ${candidates.join(' and ')} but none of them would start (${failures.join('; ')}).`,
      'Update the graphics driver, or install an FFmpeg build with OpenH264 (libopenh264).',
    ),
  );
}

/**
 * Confirms ffmpeg is installed with an allowed H.264 encoder for this OS (VideoToolbox, Media
 * Foundation or OpenH264), AAC and every filter we use, and that the chosen encoder opens.
 */
export async function checkToolchain(
  deps: ToolDeps & { readonly os: HostOs },
  signal?: AbortSignal,
): Promise<Result<ToolchainInfo, EngineError>> {
  const options = signal === undefined ? {} : { signal };
  const listings: string[] = [];
  for (const flag of ['-version', '-encoders', '-filters']) {
    const result = await runTool(deps, { tool: 'ffmpeg', args: ['-hide_banner', flag], options });
    if (!result.ok) return result;
    listings.push(stdoutText(result.value));
  }
  const [version = '', encoders = '', filters = ''] = listings;
  const { os } = deps;
  const parsed = parseToolchain({ version, encoders, filters }, os);
  if (!parsed.ok) return parsed;
  const video = await firstWorkingEncoder(deps, listedVideoEncoders(encoders, os), signal);
  return video.ok ? ok({ ...parsed.value, videoEncoder: video.value }) : video;
}
