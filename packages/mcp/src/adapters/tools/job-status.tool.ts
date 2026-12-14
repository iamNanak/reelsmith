import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { engineError } from '@reelsmith/schema';
import { z } from 'zod';
import type { Services } from '../../application/services.js';
import { describeJob, errorResult, waitForJob, type ToolExtra } from './tool-kit.js';

/** After a cancel, wait this long for the job's processes to stop before answering. */
const CANCEL_SETTLE_MS = 5_000;

const DESCRIPTION = `State of a render, analyze, export_project, find_clips or download job: queued (with how many jobs are ahead), running (stage and percent), succeeded (output path or analysisId), failed (code, message, hint) or cancelled.
Waits up to waitMs (default and maximum about 40 s) for the job to finish before answering, so calling it in a loop is fine. cancel: true stops the job.`;

interface JobStatusArgs {
  jobId: string;
  waitMs?: number | undefined;
  cancel?: boolean | undefined;
}

export function registerJobStatusTool(server: McpServer, services: Services): void {
  server.registerTool(
    'job_status',
    {
      title: 'Job status',
      description: DESCRIPTION,
      inputSchema: {
        jobId: z
          .string()
          .min(1)
          .describe('jobId returned by render, analyze, export_project, find_clips or download'),
        waitMs: z.number().int().min(0).optional().describe('How long to wait (ms)'),
        cancel: z.boolean().optional().describe('Stop the job'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    (args, extra) => jobStatus(services, { args, extra }),
  );
}

async function jobStatus(
  services: Services,
  req: { args: JobStatusArgs; extra: ToolExtra },
): Promise<CallToolResult> {
  const { args, extra } = req;
  if (args.cancel === true) {
    const cancelled = await services.queue.cancel(args.jobId);
    if (!cancelled.ok) {
      return errorResult(cancelled.error);
    }
    const settled = await waitForJob({
      services,
      job: cancelled.value,
      extra,
      waitMs: CANCEL_SETTLE_MS,
    });
    return describeJob(services, settled);
  }
  const job = await services.queue.get(args.jobId);
  if (job === undefined) {
    return errorResult(
      engineError(
        'JOB_NOT_FOUND',
        `There is no job "${args.jobId}".`,
        'Use the jobId returned by render, analyze, export_project, find_clips or download.',
      ),
    );
  }
  const budget = Math.min(args.waitMs ?? services.config.waitMs, services.config.waitMs);
  return describeJob(services, await waitForJob({ services, job, extra, waitMs: budget }));
}
