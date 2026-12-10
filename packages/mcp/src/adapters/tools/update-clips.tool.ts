import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { engineError } from '@reelsmith/schema';
import { z } from 'zod';
import type { Services } from '../../application/services.js';
import { applyClipUpdates, byRank, type ClipUpdate } from '../../domain/clip-record.js';
import { clipLines } from './clip-lines.js';
import { errorResult, textResult } from './tool-kit.js';

const DESCRIPTION = `Save what you wrote about clips from find_clips: a title, a description, hashtags, scene notes (what is on screen at a keyframe time, from clip_frames) and your own order (rank 1 = best; it wins over the score). Only the fields you pass change; the scores never change.
Returns the clips in their new order. Titles show as the hook card in clip_to_plan (60 characters at most there).`;

const UpdateSchema = z.strictObject({
  clipId: z.string().min(1).describe('A clip id from find_clips'),
  title: z
    .string()
    .min(1)
    .max(100)
    .optional()
    .describe('Short title; 60 characters fit a hook card'),
  description: z.string().min(1).max(500).optional().describe('One or two plain sentences'),
  hashtags: z.array(z.string().min(1).max(40)).max(10).optional().describe('Topic hashtags'),
  scenes: z
    .array(z.strictObject({ atMs: z.number().min(0), note: z.string().min(1).max(200) }))
    .max(20)
    .optional()
    .describe('What is on screen at a keyframe time (atMs from clip_frames)'),
  rank: z.number().int().min(1).max(100).optional().describe('Your order, 1 = best'),
});

export function registerUpdateClipsTool(server: McpServer, services: Services): void {
  server.registerTool(
    'update_clips',
    {
      title: 'Save titles, scene notes and order for clips',
      description: DESCRIPTION,
      inputSchema: {
        analysisId: z.string().min(1).describe('analysisId returned by analyze'),
        clips: z.array(UpdateSchema).min(1).max(20).describe('One entry per clip to change'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    (args) => updateClips(services, args),
  );
}

async function updateClips(
  services: Services,
  args: { analysisId: string; clips: ClipUpdate[] },
): Promise<CallToolResult> {
  const saved = await services.clips.loadClips(args.analysisId);
  if (saved === undefined) {
    return errorResult(
      engineError(
        'CLIPS_NOT_FOUND',
        `No clips saved for ${args.analysisId}.`,
        'Call find_clips first.',
      ),
    );
  }
  const applied = applyClipUpdates(saved.clips, args.clips);
  if (applied.unknown.length > 0) {
    const known = saved.clips
      .map((c) => c.id)
      .slice(0, 12)
      .join(', ');
    return errorResult(
      engineError(
        'CLIP_ID_UNKNOWN',
        `No clip ${applied.unknown.join(', ')}; nothing was saved.`,
        `Known clips: ${known}.`,
      ),
    );
  }
  await services.clips.saveClips(args.analysisId, { version: 1, clips: applied.clips });
  const changed = new Set(args.clips.map((c) => c.clipId));
  const shown = applied.clips.filter((c) => changed.has(c.id)).sort(byRank);
  const lines = [
    `analysisId: ${args.analysisId}`,
    `updated (${String(shown.length)}):`,
    ...shown.flatMap((clip, i) => clipLines(clip, i + 1)),
    'next: clip_to_plan { analysisId, clipId } turns a clip into an edit plan (the title becomes its hook card).',
  ];
  return textResult(lines.join('\n'), { analysisId: args.analysisId, clips: shown });
}
