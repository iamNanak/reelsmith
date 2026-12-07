import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { IdSchema, type PlanIssue } from '@reelsmith/schema';
import { z } from 'zod';
import { submitClone } from '../../application/clone-style.js';
import type { Services } from '../../application/services.js';
import { formatIssues } from '../../domain/format-issues.js';
import type { LearnedStyleResult } from '../../ports/style-learner.port.js';
import { describeJob, errorResult, textResult, waitForJob, type ToolExtra } from './tool-kit.js';

const DESCRIPTION = `Learn a creator's editing style from 3–5 of their reels that are already on this computer: cut pace (cuts per minute, median shot), caption position and case, and music tempo. Nothing is downloaded or uploaded: links are refused; pass local file paths the user gave you.
Saves a style profile under profileId (from name unless given). Put it in a plan as style.profileId and follow its numbers when you choose cuts and captions. Long runs return a jobId: poll job_status, then call clone_style again with the same files (instant once done).`;

interface CloneArgs {
  files: string[];
  name: string;
  profileId?: string | undefined;
  extra: ToolExtra;
}

export function registerCloneStyleTool(server: McpServer, services: Services): void {
  server.registerTool(
    'clone_style',
    {
      title: 'Learn a style from reels',
      description: DESCRIPTION,
      inputSchema: {
        files: z
          .array(z.string().min(1))
          .min(1)
          .max(10)
          .describe('3–5 absolute paths of the creator’s reels on this computer'),
        name: z.string().min(1).max(80).describe('A name for the style, e.g. "Ali’s reels"'),
        profileId: IdSchema.optional().describe(
          'Id to save it under (lowercase, digits, dashes); made from name when omitted',
        ),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    (args, extra) => cloneTool(services, { ...args, extra }),
  );
}

async function cloneTool(services: Services, args: CloneArgs): Promise<CallToolResult> {
  const submitted = await submitClone(services, args);
  if (!submitted.ok) {
    return errorResult(submitted.error);
  }
  const job = await waitForJob({
    services,
    job: submitted.value,
    extra: args.extra,
    waitMs: services.config.waitMs,
  });
  const profileId = job.result?.profileId;
  if (job.state !== 'succeeded' || profileId === undefined) {
    return describeJob(services, job);
  }
  const learned = await services.work.loadStyleProfile(profileId);
  return learned.ok ? profileSummary(learned.value) : errorResult(learned.error);
}

function profileSummary(learned: LearnedStyleResult): CallToolResult {
  const { profile, reels, warnings } = learned;
  const lines = [
    `profileId: ${profile.id} ("${profile.name}", from ${String(profile.reels)} reels)`,
    `cuts: ${profile.cuts.perMinute.toFixed(1)} per minute, median shot ${(profile.cuts.medianShotMs / 1000).toFixed(1)} s`,
    `captions: ${captionText(profile.captions)}`,
    `music: ${profile.music.present ? `yes${profile.music.bpm === undefined ? '' : `, about ${String(Math.round(profile.music.bpm))} bpm`}` : 'none'}`,
    'reels:',
    ...reels.map(
      (reel) =>
        `  ${reel.path}: ${(reel.durationMs / 1000).toFixed(1)} s, ${String(reel.cuts)} cuts (${reel.cutsPerMinute.toFixed(1)}/min)`,
    ),
    ...warningLines(warnings),
    `next: write the plan with style.profileId "${profile.id}" and cuts and captions that follow these numbers.`,
  ];
  return textResult(lines.join('\n'), { profile, reels, warnings });
}

function captionText(captions: LearnedStyleResult['profile']['captions']): string {
  const place = `${String(Math.round(captions.yFraction * 100))}% down the frame`;
  const words =
    captions.wordsPerLine === undefined ? '' : `, ${String(captions.wordsPerLine)} words a line`;
  return `${place}, ${captions.case} case${words}`;
}

function warningLines(warnings: readonly PlanIssue[]): string[] {
  return warnings.length === 0 ? [] : [`warnings: ${formatIssues(warnings)}`];
}
