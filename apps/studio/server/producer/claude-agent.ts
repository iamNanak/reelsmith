// Optional edit agent on the Anthropic API (ANTHROPIC_API_KEY): the comment, the target and the
// plan go to Claude with the revise tool's own description; it answers with revise commands.
// The commands are checked against the op list here and against the revise schema by revise
// itself before anything is applied.
import { spanOf, spanText } from './comment-target.js';
import type { AgentAnswer, Command, CommentContext, EditAgent } from './edit-agent.port.js';
import { checkCommands } from './ops-check.js';

export const DEFAULT_MODEL = 'claude-opus-5-5';

export interface ModelRequest {
  readonly model: string;
  readonly system: string;
  readonly user: string;
  readonly schema: Record<string, unknown>;
}

/** Sends one request; resolves with the model's JSON text, or throws. */
export type ModelSender = (req: ModelRequest) => Promise<{ text: string; refused: boolean }>;

/** A string field keeps the schema strict while each command keeps its own op-specific shape. */
const ANSWER_SCHEMA = {
  type: 'object',
  properties: {
    commands_json: { type: 'string', description: 'JSON array of revise commands, [] if none' },
    reply: { type: 'string', description: 'One short sentence for the person' },
  },
  required: ['commands_json', 'reply'],
  additionalProperties: false,
};

const SYSTEM = `You turn a person's comment on part of their talking-head reel into Reelsmith "revise" commands.
Use only the ops and fields in the revise guide. Word indices and times refer to the transcript given.
Change only what the comment asks for, on the part it points at. If the comment is unclear, return [] and ask one short question in reply.`;

function userPrompt(ctx: CommentContext, guide: string): string {
  const span = spanOf(ctx.target, ctx.words);
  const near =
    span === undefined ? [] : ctx.words.slice(Math.max(0, span.startWord - 30), span.endWord + 31);
  const target = {
    ...ctx.target,
    words: span === undefined ? '' : spanText(span, ctx.words),
    startMs: span?.startMs,
    endMs: span?.endMs,
  };
  return [
    `Revise guide:\n${guide}`,
    `Sound effects (trackId): ${ctx.sounds.map((s) => s.id).join(', ')}`,
    `Caption size today: ${String(ctx.captionSizePx)} px`,
    `Transcript near the target (index, text, startMs-endMs):\n${near.map((w) => `${String(w.i)} ${w.text} ${String(w.range.startMs)}-${String(w.range.endMs)}`).join('\n')}`,
    `Current plan:\n${JSON.stringify(ctx.plan)}`,
    `Comment target: ${JSON.stringify(target)}`,
    `Comment: ${ctx.comment}`,
  ].join('\n\n');
}

function readAnswer(text: string): AgentAnswer {
  const parsed = JSON.parse(text) as { commands_json?: unknown; reply?: unknown };
  const reply = typeof parsed.reply === 'string' ? parsed.reply : '';
  const commands = JSON.parse(
    typeof parsed.commands_json === 'string' ? parsed.commands_json : '[]',
  ) as unknown;
  if (!Array.isArray(commands) || commands.length === 0) {
    return { kind: 'none', message: reply === '' ? 'Claude suggested no change.' : reply };
  }
  const issues = checkCommands(commands);
  if (issues.length > 0)
    return { kind: 'none', message: `Claude's edit was not valid: ${issues[0]?.message ?? ''}` };
  return { kind: 'edit', commands: commands as Command[], source: 'claude', note: reply };
}

export function createClaudeAgent(opts: {
  model: string;
  send: ModelSender;
  reviseGuide: () => Promise<string>;
}): EditAgent {
  return {
    name: 'claude',
    propose: async (ctx) => {
      const user = userPrompt(ctx, await opts.reviseGuide());
      try {
        const answer = await opts.send({
          model: opts.model,
          system: SYSTEM,
          user,
          schema: ANSWER_SCHEMA,
        });
        if (answer.refused) return { kind: 'none', message: 'Claude declined this comment.' };
        return readAnswer(answer.text);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { kind: 'none', message: `Could not ask Claude: ${message}` };
      }
    },
  };
}
