import { describe, expect, it } from 'vitest';
import { billboardExample } from '../../test/fixtures/billboard-example.js';
import { bindSlots, readBinderConfigs } from './slot-binders.js';

function billboardSchema(annotation: Record<string, unknown>): Record<string, unknown> {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    type: 'object',
    properties: {
      featured: {
        type: 'array',
        'x-reelsmith': annotation,
        items: { type: 'object', properties: { text: { type: 'string', maxLength: 24 } } },
      },
    },
  };
}

describe('readBinderConfigs', () => {
  it('reads the x-reelsmith annotation, taking maxChars from text.maxLength', () => {
    const result = readBinderConfigs(
      billboardSchema({ binder: 'anchored-text', textLayer: 'hero' }),
    );
    expect(result).toEqual({
      ok: true,
      value: [{ binder: 'anchored-text', slot: 'featured', textLayer: 'hero', maxChars: 24 }],
    });
  });

  it('lets the annotation set maxChars', () => {
    const schema = billboardSchema({ binder: 'anchored-text', textLayer: 'hero', maxChars: 12 });
    const result = readBinderConfigs(schema);
    expect(result.ok && result.value[0]).toMatchObject({ maxChars: 12 });
  });

  it('rejects an unknown binder with a did-you-mean hint', () => {
    const result = readBinderConfigs(
      billboardSchema({ binder: 'anchored-txt', textLayer: 'hero' }),
    );
    expect(result.ok ? undefined : result.error).toMatchObject({
      code: 'SLOT_SCHEMA_INVALID',
      hint: expect.stringContaining('anchored-text') as unknown,
    });
  });

  it('rejects an anchored-text binder without a text layer', () => {
    expect(readBinderConfigs(billboardSchema({ binder: 'anchored-text' })).ok).toBe(false);
  });

  it('ignores properties without an annotation', () => {
    expect(readBinderConfigs({ type: 'object', properties: { note: { type: 'string' } } })).toEqual(
      {
        ok: true,
        value: [],
      },
    );
  });
});

describe('bindSlots', () => {
  it('runs every configured binder over the plan slots', () => {
    const { plan, analysis, timeline } = billboardExample();
    const configs = [
      { binder: 'anchored-text', slot: 'featured', textLayer: 'hero', maxChars: 24 },
    ] as const;
    const captionOverrides = plan.captions.overrides;
    const bound = bindSlots(
      { slots: plan.style.slots, timeline, analysis, captionOverrides },
      configs,
    );
    expect(bound.cues.map((cue) => cue.texts.hero)).toEqual(['Nobody', 'store', 'orders']);
    expect(bound.issues).toEqual([]);
  });

  it('reads the optional fit fields and rejects bad ones', () => {
    const note = { binder: 'anchored-text', textLayer: 'hero', fitWidthPx: 820, minSizePx: 90 };
    const result = readBinderConfigs(billboardSchema(note));
    expect(result.ok && result.value[0]?.fit).toEqual({ fitWidthPx: 820, minSizePx: 90 });
    const bad = readBinderConfigs(billboardSchema({ ...note, fitWidthPx: '820' }));
    expect(bad.ok ? undefined : bad.error.code).toBe('SLOT_SCHEMA_INVALID');
    expect(bad.ok ? undefined : bad.error.message).toContain('fitWidthPx');
  });

  it('reads the optional placement field and rejects a bad one', () => {
    const note = { binder: 'anchored-text', textLayer: 'hero' };
    const placed = readBinderConfigs(
      billboardSchema({ ...note, placement: { to: 'head', overlapPx: 60 } }),
    );
    expect(placed.ok && placed.value[0]?.placement).toEqual({ to: 'head', overlapPx: 60 });
    const plain = readBinderConfigs(billboardSchema(note));
    expect(plain.ok && plain.value[0]).not.toHaveProperty('placement');
    const bad = readBinderConfigs(billboardSchema({ ...note, placement: { to: 'feet' } }));
    expect(bad.ok ? undefined : bad.error.code).toBe('SLOT_SCHEMA_INVALID');
  });
});
