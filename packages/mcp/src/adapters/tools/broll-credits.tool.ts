import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { placeResearch, writeCredits } from '../../application/broll-place.js';
import type { Services } from '../../application/services.js';
import type { PlacedWindow } from '../../domain/broll-placement.js';
import type { BrollResearchKit } from '../../ports/broll-research.port.js';
import { resolveUserPath } from '../../domain/resolve-user-path.js';
import { withKit } from './broll-research-text.js';
import { errorResult, textResult } from './tool-kit.js';

const PLACE = `Turn the B-roll windows that passed check_broll_window, and are on disk (downloaded sections or the user's own files), into "video" visuals on their beats' words, played from the picked moment. Wide footage takes the split's top half for now; the crop each one should use (the ~4:3 house crop at 1080 wide on white) comes beside each visual. Also checks the first 5 s carry real footage and counts distinct clips against the goal of 12.
Returns add_visual commands for revise. Then render, and call write_broll_credits with the render's jobId.`;

const CREDITS = `Write the credits file next to a finished render (pass its jobId) or into outDir: every creator handle, the URL and the moments used, and a line saying permission is still needed from the creators before posting. Only windows that passed QC are credited (pass windows to limit it to those placed). Overwrites the same file on a repeat call.`;

export function registerBrollCreditsTools(server: McpServer, services: Services): void {
  server.registerTool(
    'place_broll_windows',
    {
      title: 'Place researched B-roll',
      description: PLACE,
      inputSchema: {
        researchId: z.string().min(1).describe('researchId returned by research_broll'),
        planId: z.string().min(1).optional().describe('planId to add the visuals to with revise'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) => withKit(services, (kit) => place(services, kit, args)),
  );
  registerCreditsTool(server, services);
}

function registerCreditsTool(server: McpServer, services: Services): void {
  server.registerTool(
    'write_broll_credits',
    {
      title: 'Write B-roll credits',
      description: CREDITS,
      inputSchema: {
        researchId: z.string().min(1).describe('researchId returned by research_broll'),
        jobId: z.string().min(1).optional().describe('jobId of the finished render'),
        outDir: z
          .string()
          .min(1)
          .optional()
          .describe('A folder inside the Reelsmith home, instead of a jobId'),
        windows: z
          .array(z.string().min(1).max(8))
          .max(40)
          .optional()
          .describe('Only these window ids'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    (args) =>
      withKit(services, async (kit) => {
        const outDir =
          args.outDir === undefined ? undefined : resolveUserPath(args.outDir, services.homeDir);
        if (outDir !== undefined && !outDir.ok) return errorResult(outDir.error);
        const written = await writeCredits(
          { kit, work: services.work, queue: services.queue },
          { ...args, outDir: outDir?.value },
        );
        if (!written.ok) return errorResult(written.error);
        const lines = [`credits: ${written.value.path}`, '', written.value.text];
        return textResult(lines.join('\n'), { path: written.value.path, text: written.value.text });
      }),
  );
}

async function place(
  services: Services,
  kit: BrollResearchKit,
  args: { researchId: string; planId?: string | undefined },
): Promise<CallToolResult> {
  const deps = { kit, work: services.work, queue: services.queue };
  const placed = await placeResearch(deps, args.researchId);
  if (!placed.ok) return errorResult(placed.error);
  const p = placed.value.placement;
  const commands = p.placed.map((w) => ({ op: 'add_visual', visual: w.visual }));
  const opening = p.openingReal ? 'yes' : 'no';
  const lines = [
    `researchId: ${args.researchId}`,
    `visuals (${String(p.placed.length)}), ${String(p.distinctClips)} distinct clips, real footage in the first 5 s: ${opening}`,
    ...p.placed.map(placedLine),
    ...p.warnings.map((w) => `warning: ${w}`),
    ...(p.missing.length === 0 ? [] : [`not downloaded yet: ${p.missing.join(', ')}`]),
    `next: revise { planId: "${args.planId ?? '<planId>'}", commands } with the add_visual commands in structuredContent, render, then write_broll_credits with the jobId.`,
  ];
  const structured = {
    researchId: args.researchId,
    commands,
    placed: p.placed,
    warnings: p.warnings,
  };
  return textResult(lines.join('\n'), structured);
}

function placedLine(w: PlacedWindow): string {
  const words = `${String(w.visual.anchor.startWord)}–${String(w.visual.anchor.endWord)}`;
  return `${w.window} → words ${words}: ${JSON.stringify(w.visual.data)} crop ${JSON.stringify(w.crop)}`;
}
