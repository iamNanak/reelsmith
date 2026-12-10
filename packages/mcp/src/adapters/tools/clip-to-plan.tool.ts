import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { CanvasSchema, type Canvas } from '@reelsmith/schema';
import { z } from 'zod';
import { clipToPlan, type ClipToPlanRequest } from '../../application/clip-to-plan.js';
import type { Services } from '../../application/services.js';
import { formatIssues } from '../../domain/format-issues.js';
import { clock, spanText } from './clip-lines.js';
import { cutStep, type CutDone } from './clip-cut-step.js';
import { errorResult, textResult, type ToolExtra } from './tool-kit.js';

const DESCRIPTION = `Turn a clip from find_clips into a normal, checked edit plan and save it: the whole video stays the source and everything outside the clip is cut (plus analyze's filler and dead-air cuts inside it), so render, look, revise and Studio work on it as on any plan. For a video over 3 minutes the clip (plus a second each side) is first cut into its own file and analysed (a job: you may get a jobId; poll job_status, then call clip_to_plan again with the same arguments); the plan is made on that file. A clip over 3 minutes cannot become a reel.
The clip's title (from update_clips, or title here) becomes the hook card when the style has one; featured words and caption emphasis are pre-filled from the words. canvases picks the platform shapes: "9:16" (Reels, Shorts, TikTok), "1:1", "16:9" (the speaker is followed by auto-reframe). With cover (default on), render also writes "<reel> cover.jpg" beside the reel: the best-face keyframe with the title drawn by the style's hook card.
Returns the planId; next call render with it. Revise the plan like any other to change words, music or camera.`;

interface ClipToPlanArgs {
  analysisId: string;
  clipId: string;
  styleId?: string | undefined;
  canvases: Canvas[];
  reframe?: 'face' | 'center' | undefined;
  title?: string | undefined;
  hook: boolean;
  trimFillers: boolean;
  cover: boolean;
}

const INPUT = {
  analysisId: z.string().min(1).describe('analysisId returned by analyze'),
  clipId: z.string().min(1).describe('A clip id from find_clips, e.g. "c12-87"'),
  styleId: z
    .string()
    .min(1)
    .optional()
    .describe('Style id from list_assets; default the first with a guide'),
  canvases: z
    .array(CanvasSchema)
    .min(1)
    .max(5)
    .default(['9:16'])
    .describe('Shapes to render: "9:16", "1:1", "16:9", "4:5", "4:3"'),
  reframe: z
    .enum(['face', 'center'])
    .optional()
    .describe('Crop: follow the face (default) or centre'),
  title: z.string().min(1).max(60).optional().describe('Hook card title; default the saved title'),
  hook: z.boolean().default(true).describe('Show the title as the hook card'),
  trimFillers: z
    .boolean()
    .default(true)
    .describe("Also cut analyze's fillers and dead air inside the clip"),
  cover: z.boolean().default(true).describe('Write a cover image beside the reel when it renders'),
};

export function registerClipToPlanTool(server: McpServer, services: Services): void {
  server.registerTool(
    'clip_to_plan',
    {
      title: 'Turn a clip into an edit plan',
      description: DESCRIPTION,
      inputSchema: INPUT,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    (args, extra) => clipToPlanTool(services, args, extra),
  );
}

async function clipToPlanTool(
  services: Services,
  args: ClipToPlanArgs,
  extra: ToolExtra,
): Promise<CallToolResult> {
  const step = await cutStep(services, args, extra);
  if (step.kind === 'reply') return step.reply;
  const cut = step.kind === 'cut' ? step.cut : undefined;
  const req: ClipToPlanRequest = { ...args, ...(cut === undefined ? {} : { cut }) };
  const result = await clipToPlan(services, req);
  if (!result.ok) return errorResult(result.error);
  const outcome = result.value;
  if (!outcome.ok) {
    return {
      ...textResult(formatIssues(outcome.issues), { issues: outcome.issues }),
      isError: true,
    };
  }
  const { clip, cover } = outcome;
  const lines = [...planLines(outcome, args), ...cutLines(cut)];
  return textResult(lines.join('\n'), {
    planId: outcome.planId,
    ...(cut === undefined ? {} : { cut }),
    clipId: clip.id,
    styleId: outcome.styleId,
    warnings: outcome.warnings,
    ...(cover === undefined ? {} : { cover }),
  });
}

/** Where a long source's clip went: its own file, which the plan (and its reel) uses. */
function cutLines(cut: CutDone | undefined): string[] {
  if (cut === undefined) return [];
  const how = cut.mode === 'copy' ? 'stream copy, no quality loss' : 're-encoded, frame-exact';
  return [
    `cut: ${cut.path} (${how}); the plan's source is this file (analysisId ${cut.analysisId}), with its own person mask and face track.`,
  ];
}

type PlanMade = Extract<Awaited<ReturnType<typeof clipToPlan>>, { ok: true }>['value'] & {
  ok: true;
};

function planLines(outcome: PlanMade, args: ClipToPlanArgs): string[] {
  const { clip, cover } = outcome;
  const title = cover?.title ?? args.title ?? clip.title ?? '';
  return [
    `planId: ${outcome.planId}`,
    `clip: ${clip.id} ${spanText(clip)}, score ${String(clip.score)}/100, style ${outcome.styleId}, canvases ${args.canvases.join(', ')}`,
    outcome.hookShown
      ? `hook card: "${title}"`
      : 'hook card: none (no title saved, hook off, or the style has none)',
    cover === undefined
      ? 'cover: off'
      : `cover: made after render, keyframe at ${clock(cover.keyframeMs)}`,
    ...(outcome.warnings.length === 0 ? [] : [formatIssues(outcome.warnings)]),
    'next: call render with this planId.',
  ];
}
