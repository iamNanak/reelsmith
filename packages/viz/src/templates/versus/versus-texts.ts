import type { VisualAction } from '../../domain/steps-slot.js';
import type { VersusData } from './slots.schema.js';

export type SideName = 'left' | 'right';

/** A text a slot may show on some frame, and where it came from (for issues). */
export interface SlotText {
  readonly text: string;
  readonly path: string;
}

/** Shown in a value box until its side's `reveal` word. */
export const WAITING_TEXT = '?';

function actionTexts(data: VersusData, keep: (a: VisualAction) => boolean): SlotText[] {
  return (data.actions ?? []).flatMap((action, index) =>
    keep(action) && action.text !== undefined
      ? [{ text: action.text, path: `data.actions[${String(index)}].text` }]
      : [],
  );
}

/** The side has its own `reveal`: it waits for that word (Decision 2). */
export function waitsForReveal(data: VersusData, name: SideName): boolean {
  return (data.actions ?? []).some((a) => a.do === 'reveal' && a.target === name);
}

/**
 * Every text the side's value box may show: its `value`, each `reveal` text aimed at it, and "?"
 * while it waits. Empty means the side has no value box. The box is sized for the widest.
 */
export function valueTexts(data: VersusData, name: SideName): SlotText[] {
  const { value } = data[name];
  const own = value === undefined ? [] : [{ text: value, path: `data.${name}.value` }];
  const texts = [...own, ...actionTexts(data, (a) => a.do === 'reveal' && a.target === name)];
  if (texts.length === 0 || !waitsForReveal(data, name)) return texts;
  return [...texts, { text: WAITING_TEXT, path: `data.${name}.value` }];
}

/** The data's title and every `title` action's text: room is kept for the tallest. */
export function titleTexts(data: VersusData): SlotText[] {
  const own = data.title === undefined ? [] : [{ text: data.title, path: 'data.title' }];
  return [...own, ...actionTexts(data, (a) => a.do === 'title')];
}

/** Every `pill` action's text: room under the cards is kept only when there is one. */
export function pillTexts(data: VersusData): SlotText[] {
  return actionTexts(data, (a) => a.do === 'pill');
}
