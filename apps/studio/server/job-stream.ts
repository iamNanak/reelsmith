// Job progress as Server-Sent Events: polls job_status (which itself waits up to waitMs) and
// sends each new state, stage or percent, then the final answer.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isTerminalState, outcomeBody, type ToolCaller } from './tool-port.js';

export interface JobStatus extends Record<string, unknown> {
  readonly state?: unknown;
  readonly stage?: unknown;
  readonly percent?: unknown;
}

export interface PollRequest {
  readonly tools: ToolCaller;
  readonly jobId: string;
  /** job_status waits this long for the job to end before answering: the poll interval. */
  readonly waitMs: number;
  readonly signal: AbortSignal;
  readonly onStatus: (status: JobStatus, final: boolean) => void;
  /** Safety stop; a 30 s clip renders in minutes, never hours. */
  readonly maxPolls?: number;
}

/** Calls onStatus for every change; resolves with the last status (final, or the abort point). */
export async function pollJob(req: PollRequest): Promise<JobStatus | undefined> {
  let last = '';
  let status: JobStatus | undefined;
  const maxPolls = req.maxPolls ?? 20_000;
  for (let i = 0; i < maxPolls && !req.signal.aborted; i++) {
    const outcome = await req.tools.call('job_status', { jobId: req.jobId, waitMs: req.waitMs });
    status = outcomeBody(outcome);
    const final = outcome.isError || isTerminalState(status.state);
    const key = `${String(status.state)}|${String(status.stage)}|${String(status.percent)}`;
    if (final || key !== last) req.onStatus(status, final);
    last = key;
    if (final) return status;
  }
  return status;
}

export async function streamJob(
  http: { req: IncomingMessage; res: ServerResponse },
  job: { tools: ToolCaller; jobId: string; waitMs: number },
): Promise<void> {
  const { req, res } = http;
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
  });
  const aborter = new AbortController();
  req.on('close', () => {
    aborter.abort();
  });
  const send = (event: string, data: unknown): void => {
    if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  try {
    await pollJob({
      ...job,
      signal: aborter.signal,
      onStatus: (status, final) => {
        send(final ? 'done' : 'progress', status);
      },
    });
  } catch (error) {
    send('error', { message: error instanceof Error ? error.message : String(error) });
  }
  res.end();
}
