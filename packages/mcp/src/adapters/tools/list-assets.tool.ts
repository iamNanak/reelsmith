import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { Services } from '../../application/services.js';
import type { AssetInfo } from '../../ports/catalog.port.js';
import { textResult } from './tool-kit.js';

const CANVASES = ['9:16', '16:9', '1:1', '4:5', '4:3'] as const;

const DESCRIPTION = `List every id a plan can name: styles (style.id), data-visual templates (visuals[].template, with layouts and example data), colour LUTs (grade.lutId), sound effects (audio.sfx[].trackId), music tracks (audio.music.trackId), saved style profiles (style.profileId, from clone_style) and canvases. Call it before writing a plan that uses any of them.`;

export function registerListAssetsTool(server: McpServer, services: Services): void {
  server.registerTool(
    'list_assets',
    {
      title: 'List styles, templates, looks and sounds',
      description: DESCRIPTION,
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => listAssets(services),
  );
}

async function listAssets(services: Services): Promise<CallToolResult> {
  const [styles, luts, sounds, tracks, profiles] = await Promise.all([
    services.styles.listStyles(),
    services.assets.listLuts(),
    services.assets.listSounds(),
    services.music.listTrackIds(),
    services.work.listStyleProfileIds(),
  ]);
  const templates = services.visuals.listTemplates();
  const lines = [
    `styles (style.id): ${idList(styles.map((s) => ({ id: s.id, title: s.title })))}`,
    'visual templates (visuals[].template):',
    ...templates.map(
      (t) =>
        `  ${t.id} (layouts: ${t.layouts.join(', ')}): ${t.summary} Example data: ${JSON.stringify(t.example)}`,
    ),
    `colour LUTs (grade.lutId): ${idList(luts)}`,
    `sound effects (audio.sfx[].trackId): ${idList(sounds)}`,
    `music tracks (audio.music.trackId): ${tracks.length === 0 ? 'none installed' : tracks.join(', ')}`,
    `style profiles (style.profileId): ${profiles.length === 0 ? 'none yet (make one with clone_style)' : profiles.join(', ')}`,
    `canvases: ${CANVASES.join(', ')}`,
  ];
  return textResult(lines.join('\n'), {
    styles: styles.map((s) => ({ id: s.id, title: s.title })),
    templates,
    luts,
    sounds,
    musicTracks: tracks,
    profiles,
    canvases: CANVASES,
  });
}

function idList(items: readonly AssetInfo[]): string {
  return items.length === 0 ? 'none' : items.map((item) => `${item.id} (${item.title})`).join(', ');
}
