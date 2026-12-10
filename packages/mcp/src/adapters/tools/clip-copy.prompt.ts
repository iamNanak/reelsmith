import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Services } from '../../application/services.js';
import { byRank, type ClipRecord } from '../../domain/clip-record.js';
import { spanText } from './clip-lines.js';

const RULES = [
  'Write publishing copy for each clip below, using only what is said in its transcript span (never invent facts, numbers or names).',
  '- title: at most 60 characters, promises the payoff, numbers as digits, no emoji, not a copy of the first spoken sentence. It becomes the hook card.',
  '- description: one or two plain sentences saying what the viewer gets.',
  '- hashtags: 3 to 5 topic words from the clip; no #viral, #fyp or other generic tags.',
  'If a clip needs earlier context to make sense, or opens weakly, give it a lower rank.',
  'Then save everything in one call: update_clips { analysisId, clips: [{ clipId, title, description, hashtags, rank }] }.',
];

function clipBlock(clip: ClipRecord): string {
  return [
    `## ${clip.id} · ${spanText(clip)} · score ${String(clip.score)}/100 (Hook ${clip.grades.hook.grade}, Flow ${clip.grades.flow.grade}, Value ${clip.grades.value.grade}, Energy ${clip.grades.energy.grade}, Visual ${clip.grades.visual.grade})`,
    clip.text,
  ].join('\n');
}

/** `clip_copy`: titles, descriptions and hashtags for found clips, with their transcript spans. */
export function registerClipCopyPrompt(server: McpServer, services: Services): void {
  server.registerPrompt(
    'clip_copy',
    {
      title: 'Write titles and captions for clips',
      description:
        "Titles, descriptions and hashtags for the clips find_clips saved, with each clip's transcript.",
      argsSchema: {
        analysisId: z.string().describe('analysisId whose clips to write for'),
      },
    },
    async ({ analysisId }) => {
      const clips = [...((await services.clips.loadClips(analysisId))?.clips ?? [])].sort(byRank);
      const body =
        clips.length === 0
          ? `There are no clips for ${analysisId} yet. Call find_clips { analysisId: "${analysisId}" } first.`
          : [`analysisId: ${analysisId}`, ...RULES, '', ...clips.map(clipBlock)].join('\n');
      return { messages: [{ role: 'user', content: { type: 'text', text: body } }] };
    },
  );
}
