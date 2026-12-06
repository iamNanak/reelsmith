import type { EngineError, Result } from '@reelsmith/schema';
import { parseToolchain, type ToolchainInfo } from '../domain/toolchain.js';
import { runTool, stdoutText, type ToolDeps } from './run-tool.js';

/** Confirms ffmpeg is installed and has VideoToolbox, aac_at and every filter we use. */
export async function checkToolchain(
  deps: ToolDeps,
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
  return parseToolchain({ version, encoders, filters });
}
