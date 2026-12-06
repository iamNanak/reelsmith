import { describe, expect, it } from 'vitest';
import {
  BILLBOARD_SLOTS_SCHEMA,
  slotSchemaValidatorContract,
} from '../../test/contract/slot-schema-validator.contract.js';
import { createAjvSlotValidator } from './ajv-slot-validator.adapter.js';

slotSchemaValidatorContract('Ajv 2020', createAjvSlotValidator);

describe('Ajv slot validator', () => {
  it('escapes JSON Pointer segments in plan paths', () => {
    const schema = {
      type: 'object',
      properties: { 'a/b': { type: 'integer' } },
    };
    const result = createAjvSlotValidator().validate(schema, { 'a/b': 'x' });
    expect(result.ok && result.value[0]?.path).toBe('style.slots.a/b');
  });

  it('reuses the compiled schema for the same schema object', () => {
    const validator = createAjvSlotValidator();
    const slots = { featured: [{ id: 'f', anchor: { startWord: 0, endWord: 0 } }] };
    expect(validator.validate(BILLBOARD_SLOTS_SCHEMA, slots)).toEqual({ ok: true, value: [] });
    expect(validator.validate(BILLBOARD_SLOTS_SCHEMA, slots)).toEqual({ ok: true, value: [] });
  });
});
