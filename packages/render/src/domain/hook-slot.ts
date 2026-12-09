import type { PlanIssue } from '@reelsmith/schema';
import type { HookCaptions } from './hook-cue.js';
import { isObject, type JsonObject } from './lottie-json.js';

/**
 * Reads the plan's `style.slots.<slot>` hook object (decision 0013). The style's slot schema
 * checks the shape first (plan_edit and render); this is the binder's own defensive read, so a
 * malformed value is SLOT_INVALID here too rather than a crash.
 */
export interface HookSlot {
  readonly text: string;
  readonly preset?: string;
  readonly palette?: string;
  readonly position?: string;
  readonly untilWord?: number;
  readonly captions?: HookCaptions;
}

export interface HookSlotRead {
  /** Undefined when the slot is absent (no hook, no issue) or malformed (see `issues`). */
  readonly hook?: HookSlot;
  readonly issues: readonly PlanIssue[];
}

const NAME_FIELDS = ['preset', 'palette', 'position'] as const;

function slotInvalid(path: string, message: string): PlanIssue {
  return { severity: 'error', code: 'SLOT_INVALID', path, message };
}

function nameProblems(json: JsonObject, base: string): PlanIssue[] {
  return NAME_FIELDS.flatMap((field) => {
    const value = json[field];
    if (value === undefined || (typeof value === 'string' && value !== '')) return [];
    return [slotInvalid(`${base}.${field}`, `"${field}" must be a non-empty name.`)];
  });
}

function fieldProblems(json: JsonObject, base: string): PlanIssue[] {
  const problems = nameProblems(json, base);
  if (typeof json.text !== 'string' || json.text.trim() === '') {
    problems.push(slotInvalid(`${base}.text`, '"text" must be a non-empty string.'));
  }
  const until = json.untilWord;
  if (until !== undefined && !(Number.isInteger(until) && (until as number) >= 0)) {
    problems.push(
      slotInvalid(`${base}.untilWord`, '"untilWord" must be a word index (0 or more).'),
    );
  }
  const captions = json.captions;
  if (captions !== undefined && captions !== 'hide' && captions !== 'show') {
    problems.push(slotInvalid(`${base}.captions`, '"captions" must be "hide" or "show".'));
  }
  return problems;
}

function toSlot(json: JsonObject): HookSlot {
  const optional: Partial<Record<keyof HookSlot, unknown>> = {};
  for (const field of [...NAME_FIELDS, 'untilWord', 'captions'] as const) {
    if (json[field] !== undefined) optional[field] = json[field];
  }
  return { text: json.text as string, ...(optional as Omit<HookSlot, 'text'>) };
}

export function readHookSlot(slots: unknown, slot: string): HookSlotRead {
  const base = `style.slots.${slot}`;
  const value = isObject(slots) ? slots[slot] : undefined;
  if (value === undefined) return { issues: [] };
  if (!isObject(value)) return { issues: [slotInvalid(base, `"${slot}" must be an object.`)] };
  const issues = fieldProblems(value, base);
  return issues.length > 0 ? { issues } : { hook: toSlot(value), issues: [] };
}
