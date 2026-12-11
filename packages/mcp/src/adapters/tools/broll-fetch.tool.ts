import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import {
  planDownload,
  runDownload,
  type DownloadOutcome,
  type PlanDownloadRequest,
} from '../../application/broll-download.js';
import type { BrollResearchKit } from '../../ports/broll-research.port.js';
import type { Services } from '../../application/services.js';
import { approvalLine, megabytes, totalBytes } from '../../domain/broll-approval.js';
import { withDeadline } from '../broll/deadline.js';
import { withKit } from './broll-research-text.js';
import { errorResult, textResult } from './tool-kit.js';

const PLAN = `Build the download list the user must approve before anything is fetched. kind "proxy": whole low-res (360p) copies of the named candidates, to pick moments on. kind "sections": only the seconds of the windows that passed check_broll_window, padded half a second and joined per video, at height (1080, or 2160 for 4K). Files the user put in their B-roll folder are listed as already on disk.
Returns every file name, source and estimated size, the total, and an approval token. Show the whole list to the user and wait for an explicit yes; only then pass the token to download_broll. Nothing is downloaded here.`;

const DOWNLOAD = `Download the list the user approved (from plan_broll_download), with the approval token; refuses without the token of the last list shown. Uses the yt-dlp the user installed themselves (Reelsmith never ships it: its builds carry GPL parts); without it, the error says how to install it, or the user can save the clips into their B-roll folder instead. dryRun: true returns the exact commands and downloads nothing.
Works for about 40 s and reports what is left: call again with the same token to carry on (files already fetched are skipped). Files land in the Reelsmith work folder under broll-research/<researchId>/.`;

const DEADLINE_MS = 38_000;

export function registerBrollFetchTools(server: McpServer, services: Services): void {
  server.registerTool(
    'plan_broll_download',
    {
      title: 'List B-roll to download',
      description: PLAN,
      inputSchema: {
        researchId: z.string().min(1).describe('researchId returned by research_broll'),
        kind: z.enum(['proxy', 'sections']),
        candidates: z
          .array(z.string().min(1).max(8))
          .max(20)
          .optional()
          .describe('Candidate ids for proxies'),
        height: z
          .number()
          .int()
          .min(360)
          .max(2160)
          .default(1080)
          .describe('Section height (1080 or 2160)'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    (args) => withKit(services, (kit) => plan(services, kit, args)),
  );
  registerDownloadTool(server, services);
}

function registerDownloadTool(server: McpServer, services: Services): void {
  server.registerTool(
    'download_broll',
    {
      title: 'Download approved B-roll',
      description: DOWNLOAD,
      inputSchema: {
        researchId: z.string().min(1).describe('researchId returned by research_broll'),
        approvalToken: z
          .string()
          .min(1)
          .max(40)
          .describe('approvalToken from plan_broll_download, after the user said yes'),
        dryRun: z.boolean().default(false).describe('Only list the commands'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    (args, extra) =>
      withKit(services, (kit) => download({ services, kit, args, signal: extra.signal })),
  );
}

async function plan(
  services: Services,
  kit: BrollResearchKit,
  args: PlanDownloadRequest,
): Promise<CallToolResult> {
  const planned = await planDownload({ kit, hasher: services.hasher, clock: services.clock }, args);
  if (!planned.ok) return errorResult(planned.error);
  const { approval } = planned.value;
  const total = megabytes(totalBytes(approval.items));
  const lines = [
    `researchId: ${args.researchId}`,
    `approvalToken: ${approval.token}`,
    `to approve (${String(approval.items.length)} files, ${total} in all, estimated):`,
    ...approval.items.map(approvalLine),
    'next: show this list to the user and ask for a yes; only then call download_broll with the approvalToken (dryRun: true shows the commands first).',
  ];
  return textResult(lines.join('\n'), { researchId: args.researchId, approval });
}

function outcomeLines(args: DownloadArgs, outcome: DownloadOutcome): string[] {
  const { done, left, commands } = outcome;
  const dry = ['dry run: nothing downloaded. Commands:', ...commands.map((c) => c.join(' '))];
  const rest = left.map((i) => i.fileName).join(', ');
  return [
    `researchId: ${args.researchId}`,
    ...(args.dryRun ? dry : []),
    ...done.map((d) => `got ${d.fileName}: ${d.path}`),
    left.length === 0
      ? 'all approved files are on disk.'
      : `left (${String(left.length)}): ${rest}`,
    nextLine(args.dryRun, left.length),
  ];
}

function nextLine(dryRun: boolean, left: number): string {
  if (dryRun)
    return 'next: after the user says yes, call download_broll with the same token and no dryRun.';
  return left === 0
    ? 'next: check_broll_window on the proxies, or place_broll_windows once sections are down.'
    : 'next: call download_broll again with the same token to carry on.';
}

interface DownloadArgs {
  researchId: string;
  approvalToken: string;
  dryRun: boolean;
}

async function download(at: {
  services: Services;
  kit: BrollResearchKit;
  args: DownloadArgs;
  signal: AbortSignal;
}): Promise<CallToolResult> {
  const { args, services } = at;
  const deps = { kit: at.kit, hasher: services.hasher, clock: services.clock };
  const req = { researchId: args.researchId, token: args.approvalToken, dryRun: args.dryRun };
  const got = await withDeadline(at.signal, DEADLINE_MS + 5_000, (signal) =>
    runDownload(deps, { ...req, budgetMs: DEADLINE_MS, signal }),
  );
  if (!got.ok) return errorResult(got.error);
  const { done, left, commands } = got.value;
  const structured = { researchId: args.researchId, done, left, commands };
  return textResult(outcomeLines(args, got.value).join('\n'), structured);
}
