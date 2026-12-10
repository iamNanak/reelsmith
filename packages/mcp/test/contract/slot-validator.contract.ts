import type { Analysis, EditPlan } from '@reelsmith/schema';
import { beforeAll, describe, expect, it } from 'vitest';
import { SETUP_TIMEOUT_MS } from './timeouts.js';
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
    // The real set-up analyses a clip; on a loaded machine that takes far longer than 10 s.
    beforeAll(async () => {
      s = await setup();
    }, SETUP_TIMEOUT_MS);

    it('finds no errors in a valid plan', async () => {
      const issues = await s.validator.validate(s.plan, s.analysis);
      expect(issues.filter((issue) => issue.severity === 'error')).toEqual([]);
    });

    it('validateBroll finds nothing in the valid plan, which has no B-roll', async () => {
      expect(s.plan.broll).toBeUndefined();
      expect(await s.validator.validateBroll(s.plan, s.analysis, {})).toEqual([]);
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
