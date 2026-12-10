// Rules for comments on words or a span: cut, keep, emphasise, feature, zoom, whoosh, spelling,
// caption size. Each returns revise commands or a plain "why not".
import type { EditPlan } from '@reelsmith/schema';
import { cutWordsEdit, featuredEdit } from '../../src/commands.js';
import { featuredOf, nextId } from '../../src/plan-slots.js';
import { spanText, type Span } from './comment-target.js';
import { edit, none, type AgentAnswer, type CommentContext } from './edit-agent.port.js';

export interface RuleInput {
  readonly ctx: CommentContext;
  readonly span: Span;
  readonly match: RegExpExecArray;
}

const MIN_ZOOM_MS = 1000;
const WHOOSH_LEAD_MS = 150;
const SIZE_STEP = 0.15;

/** Just the word indices: a span's times and kind are not fields a style's slots accept. */
function wordsOf(span: Span): { startWord: number; endWord: number } {
  return { startWord: span.startWord, endWord: span.endWord };
}

function hasWords(span: Span): boolean {
  return span.startWord >= 0;
}

function coveringCut(plan: EditPlan, span: Span) {
  return plan.cuts.find((c) => c.range.startMs <= span.startMs && c.range.endMs >= span.endMs);
}

export function cutRule({ ctx, span }: RuleInput): AgentAnswer {
  if (!hasWords(span)) return none('There are no spoken words there to cut.');
  if (coveringCut(ctx.plan, span) !== undefined) return none('That part is already cut.');
  const cut = cutWordsEdit(ctx.plan, ctx.words, wordsOf(span));
  return cut === undefined ? none('I could not find those words.') : edit(cut.commands);
}

export function keepRule({ ctx, span }: RuleInput): AgentAnswer {
  const cut = coveringCut(ctx.plan, span);
  return cut === undefined
    ? none('That part is not cut, so there is nothing to bring back.')
    : edit([{ op: 'remove_cut', id: cut.id }]);
}

export function emphasisRule({ ctx, span }: RuleInput): AgentAnswer {
  const words: number[] = [];
  for (let i = Math.max(0, span.startWord); i <= span.endWord && words.length < 30; i++) {
    if (!ctx.plan.captions.emphasis.includes(i)) words.push(i);
  }
  if (words.length === 0) return none('Those words are already emphasised.');
  return edit(words.map((word) => ({ op: 'set_caption_emphasis', word, emphasized: true })));
}

export function featureRule({ ctx, span }: RuleInput): AgentAnswer {
  if (!hasWords(span)) return none('Pick the words to feature first.');
  if (featuredOf(ctx.plan).some((f) => f.anchor.startWord === span.startWord)) {
    return none('Those words are already featured.');
  }
  return edit(featuredEdit(ctx.plan, ctx.words, wordsOf(span)).commands);
}

export function zoomRule({ ctx, span, match }: RuleInput): AgentAnswer {
  const moves = ctx.plan.camera?.moves ?? [];
  const range = { startMs: span.startMs, endMs: Math.max(span.endMs, span.startMs + MIN_ZOOM_MS) };
  const clash = moves.find((m) => m.range.startMs < range.endMs && m.range.endMs > range.startMs);
  if (clash !== undefined) return none(`There is already a camera move there (${clash.id}).`);
  const kind = /punch/i.test(match[0]) ? 'punch-in' : 'zoom';
  const id = nextId(
    'cam',
    moves.map((m) => m.id),
  );
  return edit([{ op: 'add_camera_move', move: { id, range, kind } }]);
}

export function soundRule({ ctx, span, match }: RuleInput): AgentAnswer {
  const wanted = (match[1] ?? match[2] ?? '').toLowerCase().replace('swoosh', 'whoosh');
  const sound = ctx.sounds.find(
    (s) => s.id.toLowerCase().includes(wanted) || s.title.toLowerCase().includes(wanted),
  );
  if (sound === undefined) return none(`There is no "${wanted}" sound in the library.`);
  const id = nextId(
    'sfx',
    (ctx.plan.audio.sfx ?? []).map((s) => s.id),
  );
  const atMs = Math.max(0, span.startMs - (wanted === 'whoosh' ? WHOOSH_LEAD_MS : 0));
  return edit([{ op: 'add_sfx', sfx: { id, trackId: sound.id, atMs } }]);
}

function cleanText(raw: string): string {
  return raw
    .trim()
    .replace(/^["“'‘]+|["”'’.!]+$/g, '')
    .trim();
}

export function spellingRule({ ctx, span, match }: RuleInput): AgentAnswer {
  const text = cleanText(match[1] ?? '');
  if (!hasWords(span) || text === '')
    return none('Say the right spelling, e.g. "fix spelling to Reelsmith".');
  if (span.startWord === span.endWord) {
    return edit([{ op: 'set_caption_override', word: span.startWord, text: text.slice(0, 40) }]);
  }
  const from = spanText(span, ctx.words).replace(/[.,!?;:]+$/, '');
  return edit([{ op: 'set_caption_replace', from, to: text.slice(0, 40) }]);
}

// Render's caption size limits on the 1920 px design height: 4 % of it (rounded up) to 160 px.
const CAPTION_MIN_PX = 77;
const CAPTION_MAX_PX = 160;

export function captionSizeRule({ ctx, match }: RuleInput): AgentAnswer {
  const bigger = /bigger|larger|huge|large/i.test(match[0]);
  const current = ctx.plan.captions.tweaks?.sizePx ?? ctx.captionSizePx;
  const sizePx = Math.round(current * (bigger ? 1 + SIZE_STEP : 1 - SIZE_STEP));
  const clamped = Math.min(CAPTION_MAX_PX, Math.max(CAPTION_MIN_PX, sizePx));
  if (clamped === current) return none('The captions are already at that limit.');
  return edit(
    [{ op: 'set_caption_tweaks', tweaks: { sizePx: clamped } }],
    `Captions are one size for the whole reel: ${String(current)} → ${String(clamped)} px.`,
  );
}
