import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { planBroll, type PlanBrollRequest } from '../../application/broll-director.js';
import type { Services } from '../../application/services.js';
import { BROLL_ROUTES } from '../../domain/director-types.js';
import { planStages } from '../../domain/director-stages.js';
import { planLines } from './broll-director-text.js';
import { errorResult, textResult } from './tool-kit.js';

const DESCRIPTION = `Plan B-roll for a clip like a director, before anything is fetched: the transcript in lines, and for each a treatment (speaker; overlay, a small graphic beside the speaker; split; cover, a full-frame graphic or picture that hides the speaker) and a source route (own-graphic: a counter, key word, list, chart or diagram from the speaker's own words and numbers; receipt: the real post or headline behind a named claim; entity: the named person, product or place; stock: a CC0 photo; user-folder: the user's own files). Missing data is never guessed: such beats say what they need. The rhythm follows a reel cadence: speaker first and last, covers 2.5–7 s and never back to back, no speaker-only stretch past 7 s, and within the talking-head limits (at most 3 scenes, covers at most 25 % of the reel); only dense, when the user asks for it, goes past those limits and opens on a split (a striking picture on top that changes by 2 s, the speaker below) when the first line names a thing. A sum worked out aloud gets a math stage; a big count ("1.2 million images") gets a sequence of pictures shown one at a time; split-top runs and sequences are placed with revise add_broll once their pictures are picked. Documentary (asked for: an explainer or news look) cuts the lines into 1.5–3 s beats and gives each beat a picture (landscape on white, get_broll frame wide) or, for a card such as a receipt, number or comparison, a stage (the speaker cut out small on white under it); a beat with nothing to show keeps the full camera frame, never an empty stage. It opens on a split (the strongest picture on top from the first word, get_broll pin, the speaker below, the shot changing by 2 s), and no picture is used twice; source_broll returns each ready card's add_stage with its add_visual, and it needs person masks. With a planId it stays off the plan's visuals and featured cue words. Returns a table (time, words, treatment, route, what is on screen, timing, why) and a planBrollId.
Call it after analyze (with planId once there is a plan: it plans after the cuts, clear of the plan's visuals). Show the table to the user and wait for their approval, then call source_broll with the approved beat ids. AI-generated B-roll is off.`;

const CadenceSchema = z.union([
  z.enum(['calm', 'reel', 'dense', 'documentary']),
  z.strictObject({
    maxSpeakerMs: z
      .number()
      .int()
      .min(3_000)
      .max(20_000)
      .optional()
      .describe('Longest speaker-only stretch'),
    coverMinMs: z.number().int().min(1_500).max(6_000).optional(),
    coverMaxMs: z.number().int().min(3_000).max(12_000).optional(),
    coverage: z.number().min(0.05).max(0.8).optional().describe('Share of the reel under B-roll'),
    maxScenes: z.number().int().min(1).max(20).optional().describe('Most scenes in the reel'),
    maxCoverShare: z.number().min(0).max(1).optional().describe('Most of the reel under covers'),
    openerSplit: z
      .boolean()
      .optional()
      .describe('Open on a split: a striking picture on top, the speaker below (dense: on)'),
  }),
]);

export function registerPlanBrollTool(server: McpServer, services: Services): void {
  server.registerTool(
    'plan_broll',
    {
      title: 'Plan B-roll (director)',
      description: DESCRIPTION,
      inputSchema: {
        analysisId: z.string().min(1).describe('analysisId returned by analyze'),
        planId: z.string().min(1).optional().describe('planId from plan_edit or revise (optional)'),
        cadence: CadenceSchema.optional().describe(
          'calm (~25% B-roll), reel (default: up to 40%, at most 3 scenes, covers ≤ 25%), dense (~55%, past the talking-head limits; only when the user asks), documentary (~90%: pictures and stages every 1.5–3 s; only when the user asks), or numbers to change',
        ),
        routes: z
          .array(z.enum(BROLL_ROUTES as [string, ...string[]]))
          .min(1)
          .max(6)
          .optional()
          .describe('Routes allowed (default all but generate, which is off)'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    (args) => run(services, args as PlanBrollRequest),
  );
}

async function run(services: Services, req: PlanBrollRequest): Promise<CallToolResult> {
  const planned = await planBroll(services, req);
  if (!planned.ok) return errorResult(planned.error);
  const plan = planned.value;
  const ready = plan.beats.filter((b) => b.idea !== undefined).map((b) => b.id);
  const stages = planStages(plan.beats);
  const lines = [...planLines(plan), nextLine(plan.id, ready)];
  return textResult(lines.join('\n'), {
    planBrollId: plan.id,
    ...plan,
    stages,
  });
}

function nextLine(id: string, ready: readonly string[]): string {
  if (ready.length === 0)
    return 'next: nothing in this clip can be shown without guessing; keep it on the speaker, or pass routes/cadence.';
  const approve = ready.map((b) => `{ id: "${b}" }`).join(', ');
  return `next: show this table to the user; once they approve, call source_broll { planBrollId: "${id}", approve: [${approve}] } (add url for receipt beats, data for beats that need it).`;
}
