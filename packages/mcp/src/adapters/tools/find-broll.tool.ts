import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { findBroll, type FindBrollRequest } from '../../application/broll.js';
import type { Services } from '../../application/services.js';
import { momentLines } from './broll-text.js';
import { withDeadline } from '../broll/deadline.js';
import { errorResult, textResult, type ToolExtra } from './tool-kit.js';

const DESCRIPTION = `Find B-roll for a clip: lines that a matching photo or short video would lift (names, places, concrete things; never the hook's first 2 s), and for each up to 5 candidates, the user's own first (pictures and MP4/MOV clips in their B-roll folder, REELSMITH_BROLL_DIR, default ~/Movies/Reelsmith/B-roll, matched by file name and an optional notes .txt), then CC0 or public-domain photos from Openverse. Every picture's licence, creator and source page are listed; nothing else is ever offered. Small previews of the first two per line come back as images.
Call it after analyze (with planId once you have a plan: it skips cut words, featured words and other visuals and uses captions.replace spellings). On a reel over 20 s, add 3–5 pictures that truly show what the words say: pick them here, then call get_broll. Pass searches to replace the found lines with your own words to search for. Takes up to about 40 s.`;

const SearchSchema = z.strictObject({
  startWord: z.number().int().min(0).describe('First word index of the line (from analyze)'),
  endWord: z.number().int().min(0).describe('Last word index of the line'),
  query: z.string().trim().min(2).max(60).describe('Plain words to search for, e.g. "bronze mask"'),
});

const DEADLINE_MS = 38_000;

export function registerFindBrollTool(server: McpServer, services: Services): void {
  server.registerTool(
    'find_broll',
    {
      title: 'Find picture B-roll',
      description: DESCRIPTION,
      inputSchema: {
        analysisId: z.string().min(1).describe('analysisId returned by analyze'),
        planId: z.string().min(1).optional().describe('planId from plan_edit or revise (optional)'),
        max: z.number().int().min(1).max(6).default(5).describe('Lines to find (default 5)'),
        perMoment: z
          .number()
          .int()
          .min(1)
          .max(5)
          .default(3)
          .describe('Pictures per line (default 3)'),
        searches: z
          .array(SearchSchema)
          .min(1)
          .max(6)
          .optional()
          .describe('Your own lines and search words, instead of the found ones'),
        previews: z
          .boolean()
          .default(true)
          .describe('Send small previews of the first two pictures per line'),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    (args, extra) => run(services, args, extra),
  );
}

interface Args {
  analysisId: string;
  planId?: string | undefined;
  max: number;
  perMoment: number;
  searches?: FindBrollRequest['searches'];
  previews: boolean;
}

async function run(services: Services, args: Args, extra: ToolExtra): Promise<CallToolResult> {
  const thumbnails = args.previews ? 10 : 0;
  const found = await withDeadline(extra.signal, DEADLINE_MS, (signal) =>
    findBroll(services, { ...args, thumbnails, signal }),
  );
  if (!found.ok) return errorResult(found.error);
  const { moments } = found.value;
  const lines = [
    `analysisId: ${args.analysisId}`,
    ...(args.planId === undefined ? [] : [`planId: ${args.planId}`]),
    `moments (${String(moments.length)}):`,
    ...moments.flatMap(momentLines),
    moments.length === 0
      ? 'next: no line names a thing to show; pass searches with your own words, or skip B-roll.'
      : 'next: call get_broll with picks [{ id, startWord, endWord }] and the planId for the 3–5 pictures that really show what is said (skip weak matches), then add the visuals it returns.',
  ];
  const images = found.value.thumbnails.flatMap(({ label, thumbnail }) => [
    { type: 'text' as const, text: label },
    {
      type: 'image' as const,
      data: Buffer.from(thumbnail.data).toString('base64'),
      mimeType: thumbnail.mimeType,
    },
  ]);
  return textResult(lines.join('\n'), { analysisId: args.analysisId, moments }, images);
}
