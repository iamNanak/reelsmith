// The deterministic edit agent: common phrasings → revise commands, checked in order (the first
// phrase that matches wins, so "change it to X" is a spelling fix, never a cut).
import { spanOf, type Span } from './comment-target.js';
import {
  edit,
  none,
  type AgentAnswer,
  type CommentContext,
  type EditAgent,
} from './edit-agent.port.js';
import { removeItem, resizeCameraMove } from './item-rules.js';
import {
  captionSizeRule,
  cutRule,
  emphasisRule,
  featureRule,
  keepRule,
  soundRule,
  spellingRule,
  zoomRule,
  type RuleInput,
} from './word-rules.js';

interface Rule {
  readonly pattern: RegExp;
  readonly run: (input: RuleInput) => AgentAnswer;
}

const MUSIC_STEP_DB = 4;

function musicGain(direction: 1 | -1) {
  return ({ ctx }: RuleInput): AgentAnswer => {
    const music = ctx.plan.audio.music;
    if (music === undefined) return none('There is no music in this reel yet.');
    const gainDb = Math.min(0, Math.max(-30, music.gainDb + direction * MUSIC_STEP_DB));
    if (gainDb === music.gainDb) return none('The music is already at its limit.');
    return edit([{ op: 'set_music', music: { ...music, gainDb } }]);
  };
}

function removeOrCut(input: RuleInput): AgentAnswer {
  return removeItem(input.ctx.plan, input.ctx.target) ?? cutRule(input);
}

function resize(input: RuleInput): AgentAnswer {
  const factor = /bigger|larger|huge|large/i.test(input.match[0]) ? 1.1 : 0.9;
  return (
    resizeCameraMove(input.ctx.plan, { target: input.ctx.target, factor }) ?? captionSizeRule(input)
  );
}

const SPELLING =
  /(?:fix(?: the)? spelling(?: to)?|spell(?:ed)?(?: it| this)?(?: as)?|should (?:be|read|say)|(?:change|rename|correct)(?: it| this| the text)? to|replace(?: it| this)? with)\s+(.+)$/i;

const SOUND =
  /\b(?:add|put|insert|play|with)\b.*\b(whoosh|swoosh|pop|ding|click)\b|\b(whoosh|swoosh)\b/i;

export const RULES: readonly Rule[] = [
  { pattern: SPELLING, run: spellingRule },
  {
    pattern: /\b(?:remove|no|kill|drop|mute)\b.*\bmusic\b/i,
    run: () => edit([{ op: 'clear_music' }]),
  },
  {
    pattern: /\b(?:louder|turn (?:it )?up|raise)\b.*\bmusic\b|\bmusic\b.*\b(?:louder|up)\b/i,
    run: musicGain(1),
  },
  {
    pattern:
      /\b(?:quieter|softer|lower|turn (?:it )?down)\b.*\bmusic\b|\bmusic\b.*\b(?:quieter|softer|lower|down)\b/i,
    run: musicGain(-1),
  },
  { pattern: SOUND, run: soundRule },
  { pattern: /\b(?:zoom|punch[- ]?in|push in)\b/i, run: zoomRule },
  { pattern: /\bfeature\b/i, run: featureRule },
  { pattern: /\b(?:emphasi[sz]e|highlight|stress)\b/i, run: emphasisRule },
  { pattern: /\b(?:bigger|larger|huge|smaller|tinier|large|small)\b/i, run: resize },
  { pattern: /\b(?:keep|uncut|un-cut|bring (?:it|this) back)\b/i, run: keepRule },
  { pattern: /\b(?:cut|remove|delete|drop|trim|lose|get rid of)\b/i, run: removeOrCut },
];

export const EXAMPLES =
  'Try: "cut this", "make this bigger", "feature this word", "emphasise", "add zoom", "add a whoosh here", "remove", "music quieter", "fix spelling to Reelsmith".';

export function parseComment(ctx: CommentContext): AgentAnswer {
  const span: Span | undefined = spanOf(ctx.target, ctx.words);
  if (span === undefined) return none('The words this comment points at are not in the clip.');
  const comment = ctx.comment.trim();
  for (const rule of RULES) {
    const match = rule.pattern.exec(comment);
    if (match !== null) return rule.run({ ctx, span, match });
  }
  return none(`I did not catch what to change. ${EXAMPLES}`, true);
}

export function createRuleAgent(): EditAgent {
  return { name: 'rules', propose: (ctx) => Promise.resolve(parseComment(ctx)) };
}
