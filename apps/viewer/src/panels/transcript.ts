import type { Analysis, EditPlan, TranscriptWord } from '@reelsmith/schema';
import { el, formatMs, panelTitle } from '../dom.js';
import type { Timeline, ViewModel } from '../model.js';

interface WordFlags {
  /** Undefined when there is no timeline (invalid plan), so nothing is marked kept or cut. */
  readonly kept: ReadonlyMap<number, Timeline['words'][number]> | undefined;
  readonly emphasis: ReadonlySet<number>;
  readonly featured: ReadonlySet<number>;
}

function isAnchor(value: unknown): value is { startWord: number; endWord: number } {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'startWord' in value &&
    'endWord' in value &&
    typeof value.startWord === 'number' &&
    typeof value.endWord === 'number'
  );
}

/** style.slots is untyped in schema v1; read only well-formed featured[].anchor entries. */
function featuredWords(plan: EditPlan | undefined): Set<number> {
  const words = new Set<number>();
  const featured = plan?.style.slots['featured'];
  if (!Array.isArray(featured)) return words;
  for (const slot of featured as unknown[]) {
    const anchor =
      typeof slot === 'object' && slot !== null && 'anchor' in slot ? slot.anchor : undefined;
    if (!isAnchor(anchor)) continue;
    for (let i = anchor.startWord; i <= anchor.endWord; i++) words.add(i);
  }
  return words;
}

function flagsFor(model: ViewModel): WordFlags {
  const timeline = model.timeline();
  return {
    kept: timeline && new Map(timeline.words.map((word) => [word.i, word] as const)),
    emphasis: new Set(model.plan?.captions.emphasis ?? []),
    featured: featuredWords(model.plan),
  };
}

function keptClass(word: TranscriptWord, flags: WordFlags): string {
  if (flags.kept === undefined) return 'chip-plain';
  return flags.kept.has(word.i) ? 'chip-kept' : 'chip-cut';
}

function outputText(word: TranscriptWord, flags: WordFlags): string {
  if (flags.kept === undefined) return 'output n/a';
  const kept = flags.kept.get(word.i);
  if (kept === undefined) return 'CUT';
  return `output ${formatMs(kept.output.startMs)} – ${formatMs(kept.output.endMs)}`;
}

function chipClasses(word: TranscriptWord, flags: WordFlags): string[] {
  const classes = ['chip', keptClass(word, flags)];
  if (word.filler) classes.push('chip-filler');
  if (flags.emphasis.has(word.i)) classes.push('chip-emphasis');
  if (flags.featured.has(word.i)) classes.push('chip-featured');
  return classes;
}

function chipTitle(word: TranscriptWord, flags: WordFlags): string {
  const source = `source ${formatMs(word.range.startMs)} – ${formatMs(word.range.endMs)}`;
  const output = outputText(word, flags);
  const tags = chipClasses(word, flags)
    .slice(1)
    .map((cls) => cls.replace('chip-', ''));
  return `#${String(word.i)} ${source} → ${output} [${tags.join(', ')}]`;
}

function chip(word: TranscriptWord, flags: WordFlags): HTMLElement {
  const shown = flags.kept?.get(word.i)?.text ?? word.text;
  return el(
    'span',
    { className: chipClasses(word, flags).join(' '), title: chipTitle(word, flags) },
    [
      el('span', { className: 'chip-index', text: String(word.i) }),
      el('span', { className: 'chip-text', text: shown }),
    ],
  );
}

function legend(): HTMLElement {
  const sample = (cls: string, text: string): HTMLElement =>
    el('span', { className: `chip ${cls}` }, [el('span', { className: 'chip-text', text })]);
  return el('div', { className: 'legend' }, [
    sample('chip-kept', 'kept'),
    sample('chip-cut', 'cut'),
    sample('chip-kept chip-filler', 'filler'),
    sample('chip-kept chip-emphasis', 'emphasis'),
    sample('chip-kept chip-featured', 'featured slot'),
  ]);
}

function words(analysis: Analysis, flags: WordFlags): HTMLElement {
  return el(
    'div',
    { className: 'chips' },
    analysis.transcript.words.map((word) => chip(word, flags)),
  );
}

export function renderTranscript(model: ViewModel): Node[] {
  const head = panelTitle('transcript-title', 'Transcript');
  const note =
    model.plan === undefined
      ? 'Plan invalid: showing the raw transcript.'
      : 'Hover a word for source → output times.';
  return [
    head,
    el('p', { className: 'muted', text: note }),
    legend(),
    words(model.analysis, flagsFor(model)),
  ];
}
