import { describe, expect, it } from 'vitest';
import { billboardExample } from '../../test/fixtures/billboard-example.js';
import { checkAnchoredSlots, checkPlanSlotAnchors } from './anchored-slots.js';

const { plan, timeline, analysis } = billboardExample();
const context = { timeline, wordCount: analysis.transcript.words.length };

describe('checkAnchoredSlots (no slot schema)', () => {
  it('flags a featured anchor past the transcript, as captions.emphasis does', () => {
    const slots = { featured: [{ id: 'f-x', anchor: { startWord: 50, endWord: 50 } }] };
    expect(checkAnchoredSlots(slots, context)).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'SLOT_ANCHOR_UNKNOWN_WORD',
        path: 'style.slots.featured[0].anchor.endWord',
      }),
    ]);
  });

  it('flags a featured id used twice', () => {
    const slots = {
      featured: [
        { id: 'f-nobody', anchor: { startWord: 0, endWord: 0 } },
        { id: 'f-nobody', anchor: { startWord: 7, endWord: 7 } },
      ],
    };
    expect(checkAnchoredSlots(slots, context)).toEqual([
      expect.objectContaining({ code: 'SLOT_ID_DUPLICATE', path: 'style.slots.featured[1].id' }),
    ]);
  });

  it('skips slots and entries that are not anchored lists', () => {
    const slots = { hook: { text: 'Hi', untilWord: 99 }, featured: [{ id: 'f-a' }, 'x'] };
    expect(checkAnchoredSlots(slots, context)).toEqual([]);
    expect(checkAnchoredSlots(undefined, context)).toEqual([]);
  });

  it('accepts the docs/examples plan', () => {
    expect(checkPlanSlotAnchors(plan, analysis)).toEqual([]);
  });
});
