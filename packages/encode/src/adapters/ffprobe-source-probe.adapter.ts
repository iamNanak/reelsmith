import { runTool, stdoutText, type ToolDeps } from '../application/run-tool.js';
import { parseProbeJson } from '../domain/probe-facts.js';
import type { SourceProbe } from '../ports/source-probe.port.js';

/** SourceProbe backed by `ffprobe -show_format -show_streams -of json`. */
export function createFfprobeSourceProbe(deps: ToolDeps): SourceProbe {
  return {
    async probe(path, signal) {
      const args = ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', '-i', path];
      const options = signal === undefined ? {} : { signal };
      const result = await runTool(deps, { tool: 'ffprobe', args, options });
      return result.ok ? parseProbeJson(stdoutText(result.value)) : result;
    },
  };
}
