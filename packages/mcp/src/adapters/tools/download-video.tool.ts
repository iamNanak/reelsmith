import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { engineError, type PlanIssue } from '@reelsmith/schema';
import { z } from 'zod';
import { submitDownload, type DownloadPlan } from '../../application/download-video.js';
import type { Services } from '../../application/services.js';
import { formatIssues } from '../../domain/format-issues.js';
import type { DownloadJobResult } from '../../domain/job.js';
import { expectedLengthMs } from '../../domain/video-source.js';
import { downloadLines } from './job-result-text.js';
import { describeJob, errorResult, textResult, waitForJob, type ToolExtra } from './tool-kit.js';

const DESCRIPTION = `Download a YouTube video with the user's own yt-dlp so Reelsmith can make reels from it. YouTube links only. The file is saved as <REELSMITH_HOME>/sources/youtube/<videoId>.mp4 (a part as "<videoId> <from>-<to>.mp4"), with a .json file beside it holding the link, title and channel.
Call it when the user gives a YouTube link (youtube.com/watch?v=…, youtu.be/…, /shorts/…) instead of a file. For a long video you may pass from and to (seconds, or "mm:ss" / "h:mm:ss") to fetch only that part. Videos that need sign-in, members-only, private or live videos are refused; Reelsmith never uses browser cookies. A video under Creative Commons Attribution comes with a credit line to keep in the post.
Waits up to about 40 s. If the download is done by then you get the saved path; otherwise a jobId to poll with job_status. Asking for the same video and part again returns the same job, or the saved path at once when it is already there.
Next, call analyze with the returned path; for a video longer than 3 minutes then call find_clips.`;

const TIME = z.union([z.number().min(0), z.string().min(1).max(20)]);

export function registerDownloadVideoTool(server: McpServer, services: Services): void {
  server.registerTool(
    'download_video',
    {
      title: 'Download a YouTube video',
      description: DESCRIPTION,
      inputSchema: {
        url: z
          .string()
          .min(1)
          .max(2000)
          .describe('A YouTube video link: youtube.com/watch?v=…, youtu.be/…, or /shorts/…'),
        // from and to go through raw: submitDownload parses and checks them (parseTimestamp, checkRange).
        from: TIME.optional().describe(
          'Only download this part (for a long video): start, as seconds or "mm:ss" / "h:mm:ss"',
        ),
        to: TIME.optional().describe(
          'Only download this part (for a long video): end, as seconds or "mm:ss" / "h:mm:ss"',
        ),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    (args, extra) => downloadTool(services, { args, extra }),
  );
}

function clock(sec: number): string {
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${String(h)}:${String(m).padStart(2, '0')}:${ss}` : `${String(m)}:${ss}`;
}

/** What the job's own text lacks: range, licence, and warnings it did not already list. */
function extraLines(plan: DownloadPlan, known: readonly PlanIssue[]): string[] {
  const lines: string[] = [];
  if (plan.range !== undefined) {
    lines.push(`range: ${clock(plan.range.fromSec)} to ${clock(plan.range.toSec)}`);
  }
  if (plan.info.licence !== undefined) lines.push(`licence: ${plan.info.licence}`);
  const codes = new Set(known.map((issue) => issue.code));
  const fresh = plan.warnings.filter((issue) => !codes.has(issue.code));
  if (fresh.length > 0) lines.push(`warnings: ${formatIssues(fresh)}`);
  return lines;
}

/** Puts `extra` just before the closing `next:` line (or at the end when there is none). */
function withExtra(text: string, extra: readonly string[]): string {
  const lines = text.split('\n');
  const at = lines.findLastIndex((line) => line.startsWith('next:'));
  lines.splice(at < 0 ? lines.length : at, 0, ...extra);
  return lines.join('\n');
}

function lengthMs(plan: DownloadPlan): number {
  return expectedLengthMs(plan.info.durationSec, plan.range);
}

function alreadySaved(plan: DownloadPlan, path: string): DownloadJobResult {
  const { info, range } = plan;
  return {
    path,
    videoId: info.videoId,
    title: info.title,
    channel: info.channel,
    durationMs: lengthMs(plan),
    lowQuality: false,
    ...(info.licence === undefined ? {} : { licence: info.licence }),
    ...(range === undefined ? {} : { range }),
  };
}

function flatFields(plan: DownloadPlan, saved?: DownloadJobResult): Record<string, unknown> {
  const { info, range } = plan;
  return {
    ...(saved === undefined ? {} : { path: saved.path }),
    videoId: info.videoId,
    title: info.title,
    channel: info.channel,
    durationMs: saved?.durationMs ?? lengthMs(plan),
    ...(range === undefined ? {} : { range }),
    ...(info.licence === undefined ? {} : { licence: info.licence }),
  };
}

function mergeWarnings(...lists: readonly (readonly PlanIssue[] | undefined)[]): PlanIssue[] {
  const seen = new Set<string>();
  return lists
    .flatMap((list) => list ?? [])
    .filter((issue) => {
      if (seen.has(issue.code)) return false;
      seen.add(issue.code);
      return true;
    });
}

/** The video is already in sources: no job, the path first. */
function savedReply(plan: DownloadPlan, saved: DownloadJobResult): CallToolResult {
  const lines = [`path: ${saved.path}`, 'state: succeeded', ...downloadLines(saved).slice(1)];
  const structured = { state: 'succeeded', ...flatFields(plan, saved), warnings: plan.warnings };
  return textResult(withExtra(lines.join('\n'), extraLines(plan, [])), structured);
}

async function jobReply(
  services: Services,
  req: {
    plan: DownloadPlan;
    job: NonNullable<DownloadPlan['job']>;
    extra: ToolExtra;
    startedAt: number;
  },
): Promise<CallToolResult> {
  const { plan } = req;
  // The checks and the probe already used part of the call's wait.
  const spent = services.clock.now() - req.startedAt;
  const waited = await waitForJob({
    services,
    job: req.job,
    extra: req.extra,
    waitMs: Math.max(0, services.config.waitMs - spent),
  });
  const described = describeJob(services, waited);
  const known = waited.result?.warnings;
  const [first, ...rest] = described.content;
  const text = first?.type === 'text' ? withExtra(first.text, extraLines(plan, known ?? [])) : '';
  const base = { ...described.structuredContent };
  delete base['download'];
  delete base['warnings'];
  const structured = {
    ...base,
    ...flatFields(plan, waited.result?.download),
    warnings: mergeWarnings(known, plan.warnings),
  };
  return {
    ...described,
    content: [{ type: 'text', text }, ...rest],
    structuredContent: structured,
  };
}

async function downloadTool(
  services: Services,
  req: {
    args: { url: string; from?: string | number | undefined; to?: string | number | undefined };
    extra: ToolExtra;
  },
): Promise<CallToolResult> {
  const startedAt = services.clock.now();
  const submitted = await submitDownload(
    {
      fetcher: services.videoFetcher,
      store: services.sourceStore,
      files: services.files,
      queue: services.queue,
    },
    {
      url: req.args.url,
      signal: req.extra.signal,
      ...(req.args.from === undefined ? {} : { from: req.args.from }),
      ...(req.args.to === undefined ? {} : { to: req.args.to }),
    },
  );
  if (!submitted.ok) return errorResult(submitted.error);
  const plan = submitted.value;
  if (plan.existing !== undefined) return savedReply(plan, alreadySaved(plan, plan.existing.path));
  if (plan.job === undefined) return errorResult(noJob());
  return jobReply(services, { plan, job: plan.job, extra: req.extra, startedAt });
}

function noJob() {
  return engineError('INTERNAL', 'The download was neither queued nor already saved.');
}
