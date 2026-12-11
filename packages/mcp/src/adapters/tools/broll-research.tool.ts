import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  logCandidates,
  startResearch,
  type ResearchDeps,
} from '../../application/broll-research.js';
import type { Services } from '../../application/services.js';
import type { BrollResearchKit } from '../../ports/broll-research.port.js';
import { beatLine, candidateLine, coverageLine, taskLine, withKit } from './broll-research-text.js';
import { errorResult, textResult } from './tool-kit.js';

const RESEARCH = `Start finding real B-roll for a reel, the proven way. Splits the transcript into beats and says, per beat, what MUST be on screen: the claimed thing itself, the verb being done, and every number (which needs its source). The first 5 s are hook beats and need real, trending footage; claim beats need footage that shows the claim; context beats may only set the scene.
Returns a researchId, the beats and the web searches to run in this order: X/Twitter for clips trending this week, then official YouTube channels and the company's own demo, then creators' clips and comparisons, then news, posts and receipts. You run the searches with your own web tools (no search API keys are needed here), aim for at least 12 distinct real clips, and log what you find with log_broll_candidate. Then: plan_broll_download (proxies) → download_broll → check_broll_window → plan_broll_download (sections) → download_broll → place_broll_windows → render → write_broll_credits. Calling again with the same inputs keeps what was logged.`;

const CANDIDATE = `Log B-roll candidates you found for a research (from research_broll), up to 12 at a time. Give the url (or "folder:<file>" / the full path of a file the user put in their B-roll folder, with platform "file"), platform, creator handle, title, the beat it is for, why it proves the beat, whether you watched it and it shows the claimed effect itself (showsClaim), its published date and the on-screen characters.
Checks each one: footage that does not show the claimed effect is marked scene-only (it can set the scene, never carry the claim); the same video or character on another beat is flagged (no repeats); footage older than 90 days, a hook clip older than 2 weeks, or a missing date is flagged. Returns the candidate ids and how far the log is from the goals.`;

const FixSchema = z.strictObject({
  id: z.string().min(1).max(6).describe('Beat id, e.g. "r3"'),
  thing: z.string().min(1).max(60).optional().describe('The claimed thing, if the rules missed it'),
  verb: z.string().min(1).max(30).optional().describe('The action being spoken'),
  role: z.enum(['hook', 'claim', 'context']).optional(),
});

const CandidateSchema = z.strictObject({
  beat: z.string().min(1).max(6).describe('Beat id from research_broll'),
  platform: z.enum(['x', 'youtube', 'reddit', 'news', 'web', 'file']),
  source: z
    .string()
    .min(3)
    .max(500)
    .describe('Public URL, or folder:<file> / full path for platform "file"'),
  creator: z.string().min(1).max(80).describe('Creator handle or channel, e.g. "@nvidia"'),
  title: z.string().min(1).max(160),
  proves: z.string().min(3).max(240).describe('Why this proves the beat, in plain words'),
  showsClaim: z.boolean().describe('You watched it and it shows the claimed effect itself'),
  publishedAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}/u)
    .optional()
    .describe('ISO date it was posted'),
  durationSec: z
    .number()
    .positive()
    .max(36_000)
    .optional()
    .describe('Length, for the size estimate'),
  characters: z
    .array(z.string().min(1).max(60))
    .max(6)
    .optional()
    .describe('On-screen characters or subjects'),
});

function deps(services: Services, kit: BrollResearchKit): ResearchDeps {
  return { ...services, kit };
}

export function registerBrollResearchTools(server: McpServer, services: Services): void {
  server.registerTool(
    'research_broll',
    {
      title: 'Research real B-roll',
      description: RESEARCH,
      inputSchema: {
        analysisId: z.string().min(1).describe('analysisId returned by analyze'),
        planId: z
          .string()
          .min(1)
          .optional()
          .describe('planId from plan_edit or revise (times after cuts)'),
        topic: z
          .string()
          .min(2)
          .max(120)
          .describe('What the reel is about, e.g. "AI-generated feature film"'),
        subjects: z
          .array(z.string().min(1).max(60))
          .max(6)
          .default([])
          .describe('Named products, companies or works the reel is about'),
        fixes: z
          .array(FixSchema)
          .max(30)
          .optional()
          .describe('Corrections to beats from an earlier call'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    (args) => withKit(services, (kit) => research(deps(services, kit), args)),
  );
  registerCandidateTool(server, services);
}

async function research(
  d: ResearchDeps,
  args: Parameters<typeof startResearch>[1],
): Promise<CallToolResult> {
  const started = await startResearch(d, args);
  if (!started.ok) return errorResult(started.error);
  const r = started.value;
  const lines = [
    `researchId: ${r.id}`,
    `topic: ${r.topic} (${r.day})`,
    `beats (${String(r.beats.length)}):`,
    ...r.beats.map(beatLine),
    `search tasks, run in order (${String(r.tasks.length)}):`,
    ...r.tasks.map(taskLine),
    coverageLine(r),
    'next: run the searches with your own web tools, watch what you find, and log each candidate with log_broll_candidate.',
  ];
  return textResult(lines.join('\n'), { researchId: r.id, beats: r.beats, tasks: r.tasks });
}

function registerCandidateTool(server: McpServer, services: Services): void {
  server.registerTool(
    'log_broll_candidate',
    {
      title: 'Log B-roll candidates',
      description: CANDIDATE,
      inputSchema: {
        researchId: z.string().min(1).describe('researchId returned by research_broll'),
        candidates: z.array(CandidateSchema).min(1).max(12),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    (args) =>
      withKit(services, async (kit): Promise<CallToolResult> => {
        const logged = await logCandidates(deps(services, kit), {
          researchId: args.researchId,
          candidates: args.candidates,
        });
        if (!logged.ok) return errorResult(logged.error);
        const { record, added } = logged.value;
        const lines = [
          `researchId: ${record.id}`,
          `logged (${String(added.length)}):`,
          ...added.map(candidateLine),
          coverageLine(record),
          'next: plan_broll_download with kind "proxy" for the candidates worth a look; show the user the list and wait for their yes before download_broll.',
        ];
        return textResult(lines.join('\n'), { researchId: record.id, candidates: added });
      }),
  );
}
