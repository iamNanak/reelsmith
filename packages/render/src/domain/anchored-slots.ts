import { buildTimeline, type Analysis, type EditPlan, type PlanIssue } from '@reelsmith/schema';
import { isObject, numberField, stringField } from './lottie-json.js';
import { checkSlotAnchors, type AnchorContext, type AnchoredEntry } from './slot-anchors.js';

/**
 * The anchor rules of `checkSlotAnchors` for every list slot whose entries look like
 * `{ id, anchor: { startWord, endWord } }`, without the style's slots.schema.json: for checkers
 * that have no style folder (the fake engine, the dev viewer). Other entries are skipped; their
 * shape is the slot schema's job.
 */
export function checkAnchoredSlots(slots: unknown, context: AnchorContext): PlanIssue[] {
  if (!isObject(slots)) return [];
  return Object.entries(slots).flatMap(([slot, items]) =>
    Array.isArray(items) ? checkSlotAnchors(anchoredEntries(slot, items), context) : [],
  );
}

function anchoredEntries(slot: string, items: readonly unknown[]): AnchoredEntry[] {
  return items.flatMap((item: unknown, index): AnchoredEntry[] => {
    if (!isObject(item) || !isObject(item.anchor)) return [];
    const id = stringField(item, 'id');
    const startWord = numberField(item.anchor, 'startWord');
    const endWord = numberField(item.anchor, 'endWord');
    if (id === undefined || startWord === undefined || endWord === undefined) return [];
    const path = `style.slots.${slot}[${String(index)}]`;
    return [{ id, anchor: { startWord, endWord }, path }];
  });
}

/** `checkAnchoredSlots` on a plan's style slots, against the plan's timeline. */
export function checkPlanSlotAnchors(plan: EditPlan, analysis: Analysis): PlanIssue[] {
  const timeline = buildTimeline(plan, analysis);
  const context = { timeline, wordCount: analysis.transcript.words.length };
  return checkAnchoredSlots(plan.style.slots, context);
}
