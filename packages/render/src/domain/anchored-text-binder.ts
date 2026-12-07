import {
  engineError,
  err,
  ok,
  resolveAnchor,
  type PlanIssue,
  type TimelineWord,
  type WordAnchor,
} from '@reelsmith/schema';
import type { BindInput, BindResult, BinderConfig, BoundCue, SlotBinder } from './binder.js';
import { isObject, numberField, stringField, type JsonObject } from './lottie-json.js';
import { graphemeCount } from './scripts.js';
import { checkSlotAnchors, type AnchoredEntry } from './slot-anchors.js';

/**
 * The Billboard binder: each slot entry `{ id, anchor, text? }` becomes one cue that shows a
 * word (or `text`) in the template's `slot:<textLayer>` while those words are spoken.
 */
export interface AnchoredTextConfig extends BinderConfig {
  readonly binder: 'anchored-text';
  readonly maxChars: number;
}

interface Entry extends AnchoredEntry {
  readonly text: string | undefined;
}

function slotInvalid(path: string, message: string): PlanIssue {
  return { severity: 'error', code: 'SLOT_INVALID', path, message };
}

function readEntry(item: unknown, path: string): Entry | undefined {
  if (!isObject(item) || !isObject(item.anchor)) return undefined;
  const id = stringField(item, 'id');
  const startWord = numberField(item.anchor, 'startWord');
  const endWord = numberField(item.anchor, 'endWord');
  if (id === undefined || startWord === undefined || endWord === undefined) return undefined;
  return { id, anchor: { startWord, endWord }, path, text: stringField(item, 'text') };
}

function readEntries(input: BindInput, slot: string): { entries: Entry[]; issues: PlanIssue[] } {
  const base = `style.slots.${slot}`;
  const items = isObject(input.slots) ? input.slots[slot] : undefined;
  if (!Array.isArray(items)) {
    return { entries: [], issues: [slotInvalid(base, `"${slot}" must be a list.`)] };
  }
  const entries: Entry[] = [];
  const issues: PlanIssue[] = [];
  items.forEach((item: unknown, index) => {
    const path = `${base}[${String(index)}]`;
    const entry = readEntry(item, path);
    if (entry === undefined) issues.push(slotInvalid(path, 'Needs an id and an anchor.'));
    else entries.push(entry);
  });
  return { entries, issues };
}

/** Clause punctuation at word edges ("store." → "store"); apostrophes inside stay. */
const EDGE_PUNCTUATION = /^[.,!?;:…"'“”‘’()[\]।॥-]+|[.,!?;:…"'“”‘’()[\]।॥-]+$/gu;

/**
 * What one kept word says in featured text: the transcript word, with `captions.replace` fixes
 * (held by the timeline text) but without per-word overrides (often digits, e.g. "100").
 */
function spokenWord(input: BindInput, word: TimelineWord): string {
  const overridden = input.captionOverrides.some((override) => override.word === word.i);
  const spoken = overridden ? input.analysis.transcript.words[word.i]?.text : undefined;
  return spoken ?? word.text;
}

/**
 * The spoken text of the kept words in the anchor. A word joined to a replaced span adds
 * nothing; when the anchor starts inside a span, the span's text shows once.
 */
function spokenText(input: BindInput, anchor: WordAnchor): string {
  const { words } = input.timeline;
  const inside = words.filter((word) => word.i >= anchor.startWord && word.i <= anchor.endWord);
  const shown = inside.flatMap((word, index) => {
    if (word.joinedTo === undefined) return [word];
    if (index > 0) return [];
    const head = words.find((candidate) => candidate.i === word.joinedTo);
    return head === undefined ? [word] : [head];
  });
  const spoken = shown.map((word) => spokenWord(input, word));
  return spoken.map((text) => text.replace(EDGE_PUNCTUATION, '')).join(' ');
}

function tooLong(entry: Entry, text: string, maxChars: number): PlanIssue {
  return {
    severity: 'error',
    code: 'FEATURED_TEXT_TOO_LONG',
    path: entry.path,
    message: `"${text}" is ${String(graphemeCount(text))} characters; this style fits ${String(maxChars)}.`,
    hint: `Set \`text\` to a shorter word (at most ${String(maxChars)} characters), or anchor fewer words.`,
  };
}

function hasError(issues: readonly PlanIssue[], path: string): boolean {
  return issues.some(
    (issue) =>
      issue.severity === 'error' && (issue.path === path || issue.path.startsWith(`${path}.`)),
  );
}

function toCue(entry: Entry, input: BindInput, config: AnchoredTextConfig) {
  const anchor = resolveAnchor(input.timeline, entry.anchor);
  if (anchor === undefined) return undefined;
  const text = entry.text ?? spokenText(input, entry.anchor);
  if (graphemeCount(text) > config.maxChars) return tooLong(entry, text, config.maxChars);
  const cue: BoundCue = {
    id: entry.id,
    slot: config.slot,
    anchor,
    texts: { [config.textLayer]: text },
  };
  return cue;
}

export function bindAnchoredText(input: BindInput, config: AnchoredTextConfig): BindResult {
  const { entries, issues: shapeIssues } = readEntries(input, config.slot);
  const context = { timeline: input.timeline, wordCount: input.analysis.transcript.words.length };
  const issues = [...shapeIssues, ...checkSlotAnchors(entries, context)];
  const cues: BoundCue[] = [];
  for (const entry of entries.filter((item) => !hasError(issues, item.path))) {
    const result = toCue(entry, input, config);
    if (result !== undefined && 'texts' in result) cues.push(result);
    else if (result !== undefined) issues.push(result);
  }
  return { cues, issues };
}

function textMaxLength(property: JsonObject): number | undefined {
  const items = isObject(property.items) ? property.items : undefined;
  const properties = items !== undefined && isObject(items.properties) ? items.properties : {};
  const text = isObject(properties.text) ? properties.text : undefined;
  return text === undefined ? undefined : numberField(text, 'maxLength');
}

function readAnchoredText(slot: string, property: JsonObject, note: JsonObject) {
  const textLayer = stringField(note, 'textLayer');
  const maxChars = numberField(note, 'maxChars') ?? textMaxLength(property);
  if (textLayer === undefined || maxChars === undefined) {
    return err(
      engineError(
        'SLOT_SCHEMA_INVALID',
        `Slot "${slot}" (anchored-text) needs textLayer and maxChars (or text.maxLength).`,
      ),
    );
  }
  return ok<AnchoredTextConfig>({ binder: 'anchored-text', slot, textLayer, maxChars });
}

export const ANCHORED_TEXT_BINDER: SlotBinder<AnchoredTextConfig> = {
  name: 'anchored-text',
  readConfig: readAnchoredText,
  bind: bindAnchoredText,
};
