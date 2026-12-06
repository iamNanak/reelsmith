import {
  closestKey,
  engineError,
  err,
  ok,
  type EngineError,
  type PlanIssue,
  type Result,
} from '@reelsmith/schema';
import { Ajv2020, type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js';
import type { SlotSchemaValidator } from '../ports/slot-schema-validator.port.js';

/** Plan path of the slots object; Ajv instance paths are appended to it. */
const BASE = 'style.slots';

/** "/featured/0/anchor" → "style.slots.featured[0].anchor" (JSON Pointer ~1 and ~0 unescaped). */
function planPath(instancePath: string): string {
  const parts = instancePath.split('/').slice(1);
  return parts.reduce((path, raw) => {
    const part = raw.replaceAll('~1', '/').replaceAll('~0', '~');
    return /^\d+$/.test(part) ? `${path}[${part}]` : `${path}.${part}`;
  }, BASE);
}

function allowedKeys(error: ErrorObject): string[] {
  const parent: unknown = error.parentSchema;
  if (typeof parent !== 'object' || parent === null || !('properties' in parent)) return [];
  const properties: unknown = parent.properties;
  return typeof properties === 'object' && properties !== null ? Object.keys(properties) : [];
}

function unknownKey(error: ErrorObject, key: string): PlanIssue {
  const guess = closestKey(key, allowedKeys(error));
  const issue: PlanIssue = {
    severity: 'error',
    code: 'UNKNOWN_KEY',
    path: `${planPath(error.instancePath)}.${key}`,
    message: `"${key}" is not a field this style accepts.`,
  };
  return guess === undefined ? issue : { ...issue, hint: `Did you mean \`${guess}\`?` };
}

function toIssue(error: ErrorObject): PlanIssue {
  const params = error.params as Record<string, unknown>;
  if (error.keyword === 'additionalProperties') {
    return unknownKey(error, String(params.additionalProperty));
  }
  if (error.keyword === 'required') {
    const key = String(params.missingProperty);
    const path = `${planPath(error.instancePath)}.${key}`;
    return { severity: 'error', code: 'MISSING_KEY', path, message: `"${key}" is required.` };
  }
  const message = `${error.message ?? 'is invalid'} (${error.keyword}).`;
  return { severity: 'error', code: 'SLOT_INVALID', path: planPath(error.instancePath), message };
}

function compile(ajv: Ajv2020, schema: unknown): Result<ValidateFunction, EngineError> {
  try {
    return ok(ajv.compile(schema as object));
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    return err(engineError('SLOT_SCHEMA_INVALID', `slots.schema.json is not valid: ${detail}`));
  }
}

/** Ajv 8 (MIT) with draft 2020-12; `x-reelsmith` is a known annotation keyword. */
export function createAjvSlotValidator(): SlotSchemaValidator {
  const ajv = new Ajv2020({ allErrors: true, verbose: true, strict: true });
  ajv.addKeyword({ keyword: 'x-reelsmith', schemaType: 'object' });
  const cache = new WeakMap<object, ValidateFunction>();
  return {
    validate(schema, slots) {
      const known = typeof schema === 'object' && schema !== null ? cache.get(schema) : undefined;
      const compiled = known === undefined ? compile(ajv, schema) : ok(known);
      if (!compiled.ok) return compiled;
      if (typeof schema === 'object' && schema !== null) cache.set(schema, compiled.value);
      const valid = compiled.value(slots);
      return ok(valid ? [] : (compiled.value.errors ?? []).map(toIssue));
    },
  };
}
