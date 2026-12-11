import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { formatBytes } from '@reelsmith/platform';
import { z } from 'zod';
import { submitInstall } from '../../application/install-assets.js';
import type { Services } from '../../application/services.js';
import { totalDownload, type InstallSelection } from '../../domain/asset-refs.js';
import type { AssetStatus } from '../../ports/asset-installer.port.js';
import { describeJob, errorResult, textResult, waitForJob, type ToolExtra } from './tool-kit.js';

const DESCRIPTION = `Download optional assets onto this computer: font families (font:<name>), models (model:<name>), CC0 music tracks (music:<id>, or kind "music", all: true for every track) and the emoji pack (emoji), as list_assets shows them. Each file comes straight from its open-source source and is checked by sha256; nothing is uploaded.
Tell the user the download size (list_assets shows it) before you call this. Pass ids, or a kind with all: true. Long downloads return a jobId: poll job_status. Interrupted downloads resume.`;

export function registerInstallAssetsTool(server: McpServer, services: Services): void {
  server.registerTool(
    'install_assets',
    {
      title: 'Download fonts, models, music and emoji',
      description: DESCRIPTION,
      inputSchema: {
        ids: z
          .array(z.string().min(1))
          .max(100)
          .optional()
          .describe('Asset ids from list_assets, e.g. ["font:mukta", "model:whisper-base"]'),
        kind: z.string().min(1).optional().describe('font, model, music or emoji (with all: true)'),
        all: z.boolean().optional().describe('Every asset of `kind`, or of every kind'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    (args, extra) => installTool(services, { selection: args, extra }),
  );
}

function header(assets: readonly AssetStatus[]): string {
  const todo = assets.filter((asset) => asset.state === 'available');
  const names = todo.map((asset) => `${asset.id} (${asset.licence})`).join(', ');
  return `downloading ${names}: ${formatBytes(totalDownload(todo))} from their upstream sources, sha256-checked`;
}

async function installTool(
  services: Services,
  args: { selection: InstallSelection; extra: ToolExtra },
): Promise<CallToolResult> {
  const submitted = await submitInstall(services, args.selection);
  if (!submitted.ok) return errorResult(submitted.error);
  const { assets, job } = submitted.value;
  if (job === undefined) {
    const ids = assets.map((asset) => asset.id);
    return textResult(`already installed: ${ids.join(', ')}`, { installed: ids });
  }
  const waited = await waitForJob({
    services,
    job,
    extra: args.extra,
    waitMs: services.config.waitMs,
  });
  const described = describeJob(services, waited);
  const [first, ...rest] = described.content;
  const text = first?.type === 'text' ? `${header(assets)}\n${first.text}` : header(assets);
  return { ...described, content: [{ type: 'text', text }, ...rest] };
}
