import type { Analysis, EditPlan } from '@reelsmith/schema';
import { beforeAll, describe, expect, it } from 'vitest';
import type { SlotValidator } from '../../src/ports/catalog.port.js';

export interface SlotValidatorSubject {
  readonly validator: SlotValidator;
  /** A plan this validator accepts, and its analysis. */
  readonly plan: EditPlan;
  readonly analysis: Analysis;
}

export function slotValidatorContract(
  name: string,
  setup: () => Promise<SlotValidatorSubject>,
): void {
  describe(`SlotValidator contract: ${name}`, () => {
    let s: SlotValidatorSubject;
    beforeAll(async () => {
      s = await setup();
    });

    it('finds no errors in a valid plan', async () => {
      const issues = await s.validator.validate(s.plan, s.analysis);
      expect(issues.filter((issue) => issue.severity === 'error')).toEqual([]);
    });

    it('reports an unknown style as one STYLE_UNKNOWN error at style.id, with a hint', async () => {
      const plan = { ...s.plan, style: { id: 'no-such-style', slots: {} } };
      const issues = await s.validator.validate(plan, s.analysis);
      expect(issues).toHaveLength(1);
      expect(issues[0]).toMatchObject({
        severity: 'error',
        code: 'STYLE_UNKNOWN',
        path: 'style.id',
      });
      expect(issues[0]?.hint).toBeDefined();
    });
  });
}
