# 0002: Long-running MCP calls (spike D4)

- Status: proposed — design in place and tested against an in-process client; **host measurements
  are TODO for the lead** (they need Claude Desktop, Codex and OpenCode driven by hand)
- Date: 2026-12-07
- Code: `packages/mcp/src/application/job-queue.ts`, `job-book.ts`,
  `packages/mcp/src/adapters/tools/tool-kit.ts` (`waitForJob`, `progressReporter`)

## Context

Analysing or rendering a 30 s clip takes 1–2 minutes on an M1 (brief, D6 estimate). An MCP tool
call is a request the host app waits on, and hosts give up on slow ones:

- The MCP TypeScript SDK client (1.32.2) times a request out after **60 s** by default.
- Progress notifications reset that timer **only if the host opts in** (`resetTimeoutOnProgress`),
  and we cannot know whether a given host does.
- The SDK has an experimental "tasks" API, but hosts have to support it too.

So one long call is not safe. A render must survive the host giving up on the call, and the agent
must be able to find out what happened.

## Decision

**1. Heavy work is a job; tool calls only wait for it, up to a budget.** `analyze` and `render`
queue a job, then wait up to `REELSMITH_WAIT_MS` (default **40 s**, capped at 55 s). If the job
finishes in time the call returns the result directly (most short clips). Otherwise it returns
`{jobId, state, jobsAhead}` and the agent calls `job_status`.

**2. `job_status` is a long-poll.** It waits up to `waitMs` (default and maximum: the same budget)
for the job to end, so an agent calling it in a loop makes one call every ~40 s instead of
hammering the server, and each call stays well under the 60 s default timeout.

**3. The host cancelling a call only ends the wait.** The job keeps running and `job_status`
still finds it. Only `job_status { cancel: true }` aborts the job (AbortController → the
renderer's processes stop; partial `.part` files are removed).

**4. Progress notifications are a bonus, not the mechanism.** When the request carries a
`progressToken`, the server sends `notifications/progress` (percent, stage) at most once a second
plus the final 100 %. Nothing depends on the host honouring them.

**5. Jobs are durable and shared.** Job records are atomic JSON files under
`<REELSMITH_HOME>/.work/jobs/`, so a second host app (a second server process) sees the same jobs
and a machine-wide lock (`.work/engine.lock`, pid inside, stale when that pid is dead) makes heavy
jobs run one at a time across processes. The same planId returns the same job. When a server dies,
the next one to look at its unfinished jobs fails them with `SERVER_RESTARTED` and removes partial
output.

**6. Tasks API only if hosts support it.** Revisit when ≥ 2 of the 3 target hosts advertise
the experimental tasks capability (from the plan's D4 pass mark).

### Why 40 s

It leaves 20 s of headroom under the 60 s SDK default for the reply itself and slow machines,
and is long enough that a typical short render finishes inside the first call. The number is a
setting, so the lead can change it per host once measured.

## Test protocol for hosts (lead, by hand)

Register the server (see `packages/mcp/README.md`), with `REELSMITH_FAKE=1`. A fake render is
20 progress steps of `REELSMITH_FAKE_STEP_MS` each (default 100 ms ≈ 2 s per render), so a
render of N seconds needs `REELSMITH_FAKE_STEP_MS = N × 50`: 30 s → 1500, 60 s → 3000,
120 s → 6000, 300 s → 15000, 600 s → 30000. To test what the host does with one long call
(no jobId), also raise `REELSMITH_WAIT_MS` (max 55000) or drop it to 0 to force jobIds.

For each host (Claude Code, Claude Desktop, Codex, OpenCode), default settings and then with its
timeout raised where the host allows it:

| #   | Step                                                                     | Record                                             |
| --- | ------------------------------------------------------------------------ | -------------------------------------------------- |
| H1  | "analyze ~/Desktop/take1.mov" with `REELSMITH_WAIT_MS=40000`             | did the call return, after how long                |
| H2  | Same with a fake render of 30, 60, 120, 300, 600 s                       | longest call the host waits for; error text if not |
| H3  | Does the host send a `progressToken`? Does progress keep the call alive? | yes/no; shown in the UI?                           |
| H4  | Cancel a call in the host UI mid-render, then ask for `job_status`       | job still running and reachable                    |
| H5  | Agent loop: render → job_status until done, with a 300 s fake render     | number of calls, any host-side give-up             |
| H6  | `look` with 8 frames, size large (≈ 2.5 MB reply)                        | images shown? reply truncated? size limits         |
| H7  | Two hosts at once rendering different plans                              | second one queued, both finish                     |
| H8  | Does the host advertise the experimental tasks capability?               | yes/no                                             |

### Results

| Host           | H1   | H2   | H3   | H4   | H5   | H6   | H7   | H8   |
| -------------- | ---- | ---- | ---- | ---- | ---- | ---- | ---- | ---- |
| Claude Code    | TODO | TODO | TODO | TODO | TODO | TODO | TODO | TODO |
| Claude Desktop | TODO | TODO | TODO | TODO | TODO | TODO | TODO | TODO |
| Codex          | TODO | TODO | TODO | TODO | TODO | TODO | TODO | TODO |
| OpenCode       | TODO | TODO | TODO | TODO | TODO | TODO | TODO | TODO |

What was verified so far (automated, `packages/mcp/test/tools/jobs.test.ts`, SDK `Client` over
`InMemoryTransport`): a call past the budget returns a jobId; `job_status` long-polls to the end;
a client-side abort leaves the job running; `cancel` aborts and cleans up; progress is sent only
with a `progressToken` and at most once a second.

## Consequences

- Agents need two extra lines of instructions ("if you get a jobId, call job_status"); the tool
  descriptions and the server `instructions` say this.
- A crash loses at most the running job; the agent sees `SERVER_RESTARTED` with a hint to retry.
- If a host turns out to wait less than 40 s, lower `REELSMITH_WAIT_MS` for it; nothing else
  changes.
