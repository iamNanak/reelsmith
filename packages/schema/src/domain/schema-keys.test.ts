import { describe, expect, it } from 'vitest';
import { EditPlanSchema } from './edit-plan.js';
import { collectSchemaKeys } from './schema-keys.js';

describe('collectSchemaKeys', () => {
  it('reaches keys nested inside defaults, arrays and optionals', () => {
    const keys = collectSchemaKeys(EditPlanSchema);

    for (const key of ['version', 'range', 'startMs', 'trackId', 'overrides', 'analysisId']) {
      expect(keys).toContain(key);
    }
  });

  it('returns nothing for a value that is not a zod schema', () => {
    expect(collectSchemaKeys({ shape: { a: 1 } }).size).toBe(0);
  });
});
