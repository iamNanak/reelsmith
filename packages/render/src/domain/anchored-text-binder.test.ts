import { buildTimeline } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { billboardExample } from '../../test/fixtures/billboard-example.js';
import { bindAnchoredText } from './anchored-text-binder.js';

const example = billboardExample();
const CONFIG = {
  binder: 'anchored-text',
  slot: 'featured',
  textLayer: 'hero',
  maxChars: 24,
} as const;

function bind(slots: unknown) {
  const { timeline, analysis } = example;
  return bindAnchoredText({ slots, timeline, analysis }, CONFIG);
}

describe('bindAnchoredText on docs/examples/billboard-plan.json', () => {
  it('makes one cue per featured word, in output time after cuts', () => {
    const bound = bind(example.plan.style.slots);
    expect(bound.issues).toEqual([]);
    expect(bound.cues).toEqual([
      {
        id: 'f-nobody',
        slot: 'featured',
        anchor: { startMs: 400, endMs: 750 },
        texts: { hero: 'Nobody' },
      },
      {
        id: 'f-store',
        slot: 'featured',
        anchor: { startMs: 2350, endMs: 2750 },
        texts: { hero: 'store' },
      },
      // "orders" is 4550–5000 in the source; cut-um removed 550 ms before it.
      {
        id: 'f-orders',
        slot: 'featured',
        anchor: { startMs: 4000, endMs: 4450 },
        texts: { hero: 'orders' },
      },
    ]);
  });

  it('uses the spoken words, not the caption override (word 11 is captioned "100")', () => {
    const bound = bind({ featured: [{ id: 'f-100', anchor: { startWord: 10, endWord: 12 } }] });
    expect(bound.cues[0]?.texts).toEqual({ hero: 'first hundred orders' });
  });

  it('uses `text` when the plan sets it', () => {
    const slots = {
      featured: [{ id: 'f-100', anchor: { startWord: 11, endWord: 11 }, text: '100' }],
    };
    expect(bind(slots).cues[0]?.texts).toEqual({ hero: '100' });
  });

  it('rejects spoken text longer than maxChars and asks for `text`', () => {
    const slots = { featured: [{ id: 'f-long', anchor: { startWord: 13, endWord: 19 } }] };
    const bound = bind(slots);
    expect(bound.cues).toEqual([]);
    expect(bound.issues).toEqual([
      expect.objectContaining({
        severity: 'error',
        code: 'FEATURED_TEXT_TOO_LONG',
        path: 'style.slots.featured[0]',
        hint: expect.stringContaining('`text`') as unknown,
      }),
    ]);
  });

  it('drops cut entries with FEATURED_WORD_CUT and keeps the rest', () => {
    const slots = {
      featured: [
        { id: 'f-um', anchor: { startWord: 8, endWord: 8 } },
        { id: 'f-store', anchor: { startWord: 7, endWord: 7 } },
      ],
    };
    const bound = bind(slots);
    expect(bound.cues.map((cue) => cue.id)).toEqual(['f-store']);
    expect(bound.issues.map((issue) => issue.code)).toEqual(['FEATURED_WORD_CUT']);
  });

  it('plays over kept words only when an anchor spans a cut (warning, cue kept)', () => {
    const bound = bind({ featured: [{ id: 'f-span', anchor: { startWord: 7, endWord: 9 } }] });
    expect(bound.issues.map((issue) => issue.code)).toEqual(['FEATURED_SPANS_CUT']);
    expect(bound.cues[0]).toMatchObject({
      anchor: { startMs: 2350, endMs: 3250 },
      texts: { hero: 'store your' },
    });
  });

  it('reports a missing or malformed slot array as SLOT_INVALID', () => {
    expect(bind({}).issues.map((issue) => issue.code)).toEqual(['SLOT_INVALID']);
    expect(bind({ featured: [{ id: 3 }] }).issues[0]).toMatchObject({
      code: 'SLOT_INVALID',
      path: 'style.slots.featured[0]',
    });
  });

  it('fails every entry when no words are kept', () => {
    const allCut = {
      ...example.plan,
      cuts: [{ id: 'cut-all', range: { startMs: 0, endMs: 8999 }, reason: 'manual' as const }],
    };
    const timeline = buildTimeline(allCut, example.analysis);
    const bound = bindAnchoredText(
      { slots: example.plan.style.slots, timeline, analysis: example.analysis },
      CONFIG,
    );
    expect(bound.cues).toEqual([]);
    expect(bound.issues.map((issue) => issue.code)).toEqual(Array(3).fill('FEATURED_WORD_CUT'));
  });
});
