import { ok, type EngineError, type Result } from '@reelsmith/schema';
import { runTool, stdoutText, type ToolDeps } from '../application/run-tool.js';
import {
  needsPacketCount,
  parsePacketCount,
  parseProbeJson,
  type ProbeFacts,
} from '../domain/probe-facts.js';
import type { SourceProbe } from '../ports/source-probe.port.js';

type Probed = Result<ProbeFacts, EngineError>;

/**
 * When the video stream has neither a duration nor nb_frames (common in WebM/MKV), counts its
 * packets (demux only, no decode: ~40 ms for a 72 s clip). MP4/MOV never pay for this.
 * A failed count leaves the facts as they were.
 */
async function withPacketCount(
  deps: ToolDeps,
  probed: ProbeFacts,
  file: { readonly path: string; readonly signal?: AbortSignal | undefined },
): Promise<Probed> {
  const { video } = probed;
  const { path, signal } = file;
  if (video === undefined || !needsPacketCount(video, probed.formatName)) return ok(probed);
  const args = ['-v', 'error', '-count_packets', '-select_streams', 'v:0'];
  args.push('-show_entries', 'stream=nb_read_packets', '-of', 'json', '-i', path);
  const options = signal === undefined ? {} : { signal };
  const counted = await runTool(deps, { tool: 'ffprobe', args, options });
  if (!counted.ok) return counted.error.code === 'ABORTED' ? counted : ok(probed);
  const packetCount = parsePacketCount(stdoutText(counted.value));
  return ok(packetCount === undefined ? probed : { ...probed, video: { ...video, packetCount } });
}

/** SourceProbe backed by `ffprobe -show_format -show_streams -of json`. */
export function createFfprobeSourceProbe(deps: ToolDeps): SourceProbe {
  return {
    async probe(path, signal) {
      const args = ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', '-i', path];
      const options = signal === undefined ? {} : { signal };
      const result = await runTool(deps, { tool: 'ffprobe', args, options });
      if (!result.ok) return result;
      const parsed = parseProbeJson(stdoutText(result.value));
      return parsed.ok ? withPacketCount(deps, parsed.value, { path, signal }) : parsed;
    },
  };
}
