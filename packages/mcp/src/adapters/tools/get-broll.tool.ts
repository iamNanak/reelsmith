import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { engineError } from '@reelsmith/schema';
import { z } from 'zod';
import { getBroll } from '../../application/broll.js';
import type { Services } from '../../application/services.js';
import type { BrollPick } from '../../domain/broll-plan.js';
import { pickedLines } from './broll-text.js';
import { withDeadline } from '../broll/deadline.js';
import { errorResult, textResult, type ToolExtra } from './tool-kit.js';

const DESCRIPTION = `Get the B-roll pictures you picked from find_broll onto this computer and turn each into a ready "photo" visual (full-bleed picture with a slow Ken Burns move). Web pictures are checked again for a CC0 or public-domain licence, downloaded (15 MB at most each) into the Reelsmith assets folder with a provenance record (licence, creator, source page, date), and reused after; the user's own pictures stay where they are.
Wide pictures go in the split layout (top half, speaker below), tall ones full-screen; pass layout or move to choose. Returns the visuals and the revise commands that add them. Takes up to about 40 s.`;

const PickSchema = z.strictObject({
  id: z.string().min(1).max(200).describe('A picture id from find_broll (folder:… or openverse:…)'),
  startWord: z.number().int().min(0).describe('First word index the picture covers'),
  endWord: z.number().int().min(0).describe('Last word index the picture covers'),
  layout: z
    .enum(['full-screen', 'split'])
    .optional()
    .describe('Default: split for wide pictures, full-screen for tall'),
  move: z
    .enum(['push-in', 'pull-out', 'pan-left', 'pan-right'])
    .optional()
    .describe('Ken Burns move (default: they take turns)'),
});

const DEADLINE_MS = 38_000;

export function registerGetBrollTool(server: McpServer, services: Services): void {
  server.registerTool(
    'get_broll',
    {
      title: 'Get picked B-roll pictures',
      description: DESCRIPTION,
      inputSchema: {
        picks: z.array(PickSchema).min(1).max(6).describe('The pictures to use, one per line'),
        planId: z
          .string()
          .min(1)
          .optional()
          .describe(
            'planId from plan_edit or revise: pictures slide a few words off its featured words and visuals',
          ),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    ({ picks, planId }, extra) => run(services, { picks, planId }, extra),
  );
}

async function run(
  services: Services,
  req: { picks: BrollPick[]; planId?: string | undefined },
  extra: ToolExtra,
): Promise<CallToolResult> {
  const { picks } = req;
  const fetched = await withDeadline(extra.signal, DEADLINE_MS, (signal) =>
    getBroll(services, { ...req, signal }),
  );
  if (!fetched.ok) return errorResult(fetched.error);
  const got = fetched.value;
  const visuals = got.flatMap((g) => (g.visual === undefined ? [] : [g.visual]));
  if (visuals.length === 0) {
    const first = got[0]?.problem ?? engineError('BROLL_UNKNOWN', 'No picture could be fetched.');
    return errorResult({ ...first, hint: first.hint ?? 'Pick other pictures from find_broll.' });
  }
  const commands = visuals.map((visual) => ({ op: 'add_visual', visual }));
  const lines = [
    `pictures (${String(visuals.length)} of ${String(picks.length)}):`,
    ...got.flatMap(pickedLines),
    `visuals: ${JSON.stringify(visuals)}`,
    'next: add them with revise ({ planId, commands } using the add_visual commands in structuredContent), or put the visuals in your plan and call plan_edit; then render and look at each picture.',
  ];
  const files = got.map((g) => ({
    id: g.pick.id,
    path: g.file?.path,
    record: g.file?.recordPath,
    problem: g.problem,
  }));
  return textResult(lines.join('\n'), { visuals, commands, files });
}
