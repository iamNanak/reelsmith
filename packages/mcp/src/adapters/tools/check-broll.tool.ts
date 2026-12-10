import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { checkBroll } from '../../application/check-broll.js';
import type { Services } from '../../application/services.js';
import { LOOK_SIZE_PX } from '../../domain/look.js';
import { issueLines, shareLine } from './broll-director-text.js';
import { stillContent } from './stills.js';
import { errorResult, textResult } from './tool-kit.js';

const DESCRIPTION = `Check a plan's B-roll the way an editor would: every cover hides the speaker completely (a full-screen card needs the opaque "cover" theme), overlays stay off the face (render moves them or shows them as a split, and says so), scene changes sit between words, and the rhythm (opens and closes on the speaker, no speaker-only stretch past 7 s, covers 2.5–7 s and never back to back, no sliver of face between scenes). Lists the timeline with what is on screen.
With the jobId of a finished render it adds a contact sheet: one small frame a second, labelled with the time and the scene, to look at for wrong pictures, text that does not fit and flicker. Call it after render; fix with revise and render again. It cannot tell whether a picture shows what is said: look at the sheet.`;

export function registerCheckBrollTool(server: McpServer, services: Services): void {
  server.registerTool(
    'check_broll',
    {
      title: 'Check B-roll',
      description: DESCRIPTION,
      inputSchema: {
        planId: z.string().min(1).describe('planId from plan_edit or revise'),
        jobId: z
          .string()
          .min(1)
          .optional()
          .describe('jobId of a finished render of this plan, for the contact sheet'),
        frames: z
          .number()
          .int()
          .min(4)
          .max(40)
          .default(30)
          .describe('Sheet frames at most (one a second)'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) => run(services, args),
  );
}

type Checked = Extract<Awaited<ReturnType<typeof checkBroll>>, { ok: true }>['value'];

function nextStep(c: Checked): string {
  if (c.issues.length > 0)
    return 'next: fix with revise (move, retime or drop visuals; theme "cover" on full-screen cards), render again and check again. A warning can stand when you have a reason: say it.';
  if (c.sheet.length === 0)
    return 'next: render, then call check_broll with the jobId to look at the contact sheet.';
  return 'next: look at every frame of the sheet: does each picture show what is said, does all text fit? Then deliver.';
}

function bodyLines(c: Checked, sheet: readonly string[]): string[] {
  return [
    ...(c.reelPath === undefined ? [] : [`reel: ${c.reelPath}`]),
    shareLine(c),
    'timeline:',
    ...c.scenes.map(
      (s) =>
        `  ${(s.fromMs / 1000).toFixed(1)}–${(s.toMs / 1000).toFixed(1)} s ${s.kind} ${s.label}`,
    ),
    ...(c.issues.length === 0
      ? ['✓ covers opaque, scene changes between words, rhythm holds']
      : issueLines(c.issues)),
    ...(c.sheet.length === 0
      ? []
      : [`contact sheet: ${String(c.sheet.length)} frames, one a second`, ...sheet]),
    nextStep(c),
  ];
}

async function run(
  services: Services,
  args: { planId: string; jobId?: string | undefined; frames: number },
): Promise<CallToolResult> {
  const checked = await checkBroll(services, {
    ...args,
    framePx: LOOK_SIZE_PX.small,
    maxFrames: args.frames,
  });
  if (!checked.ok) return errorResult(checked.error);
  const c = checked.value;
  const sheet = stillContent(
    c.sheet.map((f) => f.still),
    c.sheet.map((f) => f.label),
  );
  const lines = [`planId: ${args.planId}`, ...bodyLines(c, sheet.notes)];
  return textResult(
    lines.join('\n'),
    {
      planId: args.planId,
      issues: c.issues,
      scenes: c.scenes,
      shares: c.shares,
      frames: c.sheet.map((f) => f.label),
    },
    sheet.content,
  );
}
