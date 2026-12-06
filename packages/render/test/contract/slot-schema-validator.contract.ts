import { describe, expect, it } from 'vitest';
import type { SlotSchemaValidator } from '../../src/ports/slot-schema-validator.port.js';

/** The Billboard slot schema from docs/styles/slot-contract.md, with its binder annotation. */
export const BILLBOARD_SLOTS_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  additionalProperties: false,
  required: ['featured'],
  properties: {
    featured: {
      type: 'array',
      minItems: 1,
      maxItems: 12,
      'x-reelsmith': { binder: 'anchored-text', textLayer: 'hero' },
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'anchor'],
        properties: {
          id: { type: 'string', pattern: '^[a-z0-9-]{1,40}$' },
          anchor: {
            type: 'object',
            additionalProperties: false,
            required: ['startWord', 'endWord'],
            properties: {
              startWord: { type: 'integer', minimum: 0 },
              endWord: { type: 'integer', minimum: 0 },
            },
          },
          text: { type: 'string', minLength: 1, maxLength: 24 },
        },
      },
    },
  },
};

function issuesOf(validator: SlotSchemaValidator, slots: unknown) {
  const result = validator.validate(BILLBOARD_SLOTS_SCHEMA, slots);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

/** Every SlotSchemaValidator adapter must pass these. */
export function slotSchemaValidatorContract(name: string, create: () => SlotSchemaValidator) {
  describe(`SlotSchemaValidator contract: ${name}`, () => {
    const validator = create();
    const entry = { id: 'f-store', anchor: { startWord: 7, endWord: 7 } };

    it('accepts valid slots', () => {
      expect(issuesOf(validator, { featured: [entry] })).toEqual([]);
    });

    it('maps additionalProperties to UNKNOWN_KEY with a plan path and did-you-mean', () => {
      const issues = issuesOf(validator, { featured: [{ ...entry, txt: 'x' }] });
      expect(issues).toEqual([
        expect.objectContaining({
          code: 'UNKNOWN_KEY',
          path: 'style.slots.featured[0].txt',
          hint: 'Did you mean `text`?',
        }),
      ]);
    });

    it('maps required to MISSING_KEY at the missing field', () => {
      const issues = issuesOf(validator, { featured: [{ id: 'f-a' }] });
      expect(issues).toEqual([
        expect.objectContaining({ code: 'MISSING_KEY', path: 'style.slots.featured[0].anchor' }),
      ]);
    });

    it('maps any other failure to SLOT_INVALID', () => {
      const issues = issuesOf(validator, { featured: [{ ...entry, text: 'x'.repeat(25) }] });
      expect(issues).toEqual([
        expect.objectContaining({ code: 'SLOT_INVALID', path: 'style.slots.featured[0].text' }),
      ]);
    });

    it('reports every problem at once', () => {
      const codes = issuesOf(validator, { featured: [{ id: 'BAD' }], extra: 1 }).map((i) => i.code);
      expect(codes.sort()).toEqual(['MISSING_KEY', 'SLOT_INVALID', 'UNKNOWN_KEY']);
    });

    it('returns SLOT_SCHEMA_INVALID for a broken schema', () => {
      const result = validator.validate({ type: 'nope' }, {});
      expect(result.ok ? undefined : result.error.code).toBe('SLOT_SCHEMA_INVALID');
    });
  });
}
