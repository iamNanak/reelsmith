import type { EngineError, PlanIssue, Result } from '@reelsmith/schema';

/**
 * Checks `plan.style.slots` against a style's slots.schema.json (JSON Schema 2020-12).
 * Problems in the slots come back as PlanIssues with plan paths ("style.slots.featured[0].id").
 * A broken schema (the style's fault, not the plan's) is an EngineError.
 */
export interface SlotSchemaValidator {
  validate(schema: unknown, slots: unknown): Result<PlanIssue[], EngineError>;
}
