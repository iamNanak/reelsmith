import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { Services } from '../../application/services.js';
import { sourceBroll, type BeatChoice, type SourcedBeat } from '../../application/source-broll.js';
import { withDeadline } from '../broll/deadline.js';
import { sourcedLines } from './broll-director-text.js';
import { errorResult, textResult, type ToolExtra } from './tool-kit.js';

const DESCRIPTION = `Source the B-roll beats the user approved from plan_broll. Graphics (own-graphic) become ready visuals from the speaker's own words; receipt beats fetch the real public post or headline at the url you pass (X, YouTube, Reddit, news and blogs, Threads, LinkedIn; Instagram needs a Meta token; Discord only from a chat the user pastes, names hidden) and become a receipt card with source, date and link, plus a provenance record; picture beats (entity, stock, user-folder) take shots of the long videos in the user's B-roll folder when it has any (a trailer, news footage: cut at scene changes, black, fading, still and title frames left out), cut into 1.5–3 s pieces, a fresh shot each, muted under the voice; otherwise they search the folder's pictures, then CC0 / public-domain photos, and send previews (a contact sheet per beat) to pick from. find_footage lists the shots to swap one.
Returns ready add_visual commands for revise and, for picture beats, picks for get_broll. A failed fetch means the text is unknown: ask the user or skip, never write it yourself. Takes up to about 40 s.`;

const ChoiceSchema = z.strictObject({
  id: z.string().min(1).max(8).describe('Beat id from plan_broll, e.g. "b4"'),
  alt: z
    .number()
    .int()
    .min(1)
    .max(3)
    .optional()
    .describe('Use this alternative from plan_broll instead'),
  query: z
    .string()
    .min(2)
    .max(60)
    .optional()
    .describe('Stricter picture search: the setting and the thing, e.g. "cinema audience seats"'),
  url: z.url().max(500).optional().describe('Public link for a receipt beat (post, story, page)'),
  data: z
    .record(z.string(), z.unknown())
    .optional()
    .describe("Slot data for a graphic beat, from the speaker's words"),
  chat: z
    .strictObject({
      where: z.string().max(40).optional().describe('Channel or server name the user gave'),
      messages: z
        .array(
          z.strictObject({
            author: z.string().max(30).optional(),
            text: z.string().min(1).max(300),
          }),
        )
        .min(1)
        .max(4),
      showNames: z.boolean().optional().describe("Show other people's names (default: hidden)"),
    })
    .optional()
    .describe('A chat the user pasted (Discord), instead of a url'),
});

const DEADLINE_MS = 38_000;

export function registerSourceBrollTool(server: McpServer, services: Services): void {
  server.registerTool(
    'source_broll',
    {
      title: 'Source approved B-roll',
      description: DESCRIPTION,
      inputSchema: {
        planBrollId: z.string().min(1).describe('planBrollId returned by plan_broll'),
        approve: z.array(ChoiceSchema).min(1).max(12).describe('The beats the user approved'),
        perBeat: z.number().int().min(1).max(5).default(3).describe('Pictures per picture beat'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    (args, extra) => run(services, args, extra),
  );
}

function pickOf(beat: SourcedBeat) {
  if (beat.status !== 'pick') return [];
  // A run needs all its pictures on disk; add_broll then takes their paths.
  const count = beat.idea.broll?.pictures ?? 1;
  const layout = beat.idea.treatment === 'cover' ? 'full-screen' : 'split';
  const { startWord, endWord } = beat.idea;
  return (beat.candidates ?? [])
    .slice(0, count)
    .map((c) => ({ id: c.id, startWord, endWord, layout }));
}

/** A beat's visual and, for footage, its later pieces. */
const visualsOf = (b: SourcedBeat) => [
  ...(b.visual === undefined ? [] : [b.visual]),
  ...(b.more ?? []),
];

function images(beats: readonly SourcedBeat[]): CallToolResult['content'] {
  return beats.flatMap((beat) =>
    (beat.thumbnails ?? []).flatMap((thumb, k) => [
      {
        type: 'text' as const,
        text: `${beat.beat.id}${'abcde'[k] ?? ''}. ${beat.candidates?.[k]?.id ?? ''}`,
      },
      {
        type: 'image' as const,
        data: Buffer.from(thumb.data).toString('base64'),
        mimeType: thumb.mimeType,
      },
    ]),
  );
}

interface Args {
  planBrollId: string;
  approve: BeatChoice[];
  perBeat: number;
}

async function run(services: Services, args: Args, extra: ToolExtra): Promise<CallToolResult> {
  const sourced = await withDeadline(extra.signal, DEADLINE_MS, (signal) =>
    sourceBroll(services, { ...args, signal }),
  );
  if (!sourced.ok) return errorResult(sourced.error);
  const { plan, beats } = sourced.value;
  const visuals = beats.flatMap(visualsOf);
  const commands = visuals.map((visual) => ({ op: 'add_visual', visual }));
  const picks = beats.flatMap(pickOf);
  const planId = plan.planId === undefined ? '<planId>' : plan.planId;
  const lines = [
    `planBrollId: ${plan.id}`,
    `beats (${String(beats.length)}):`,
    ...beats.flatMap(sourcedLines),
    ...(picks.length === 0
      ? []
      : [
          `picks for get_broll (first candidate each; look at the previews and change any): ${JSON.stringify(picks)}`,
        ]),
    `next: revise { planId: "${planId}", commands } with the ${String(commands.length)} add_visual commands in structuredContent${picks.length === 0 ? '' : ', get_broll with the picks and add its visuals too'}; then render and call check_broll with the planId and jobId.`,
  ];
  const structured = {
    planBrollId: plan.id,
    visuals,
    commands,
    picks,
    beats: beats.map((b) => ({
      id: b.beat.id,
      route: b.idea.route,
      status: b.status,
      message: b.message,
      receipt: b.receipt,
      candidates: b.candidates,
      shots: b.shots?.map((shot) => shot.id),
    })),
  };
  return textResult(lines.join('\n'), structured, images(beats));
}
