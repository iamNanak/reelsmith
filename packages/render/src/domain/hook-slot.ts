import type { PlanIssue } from '@reelsmith/schema';
import { emojiCode } from '@reelsmith/viz';
import type { HookCount } from './hook-count.js';
import type { HookCaptions, HookImage } from './hook-cue.js';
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
  readonly image?: HookImage;
  readonly count?: HookCount;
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

/** A leading "/" or a Windows drive ("C:\\" or "C:/") is absolute; no node:path in the domain. */
function isAbsolutePath(value: string): boolean {
  return value.startsWith('/') || /^[A-Za-z]:[\\/]/u.test(value);
}

/** An emoji (or its Noto code), else an absolute .png/.jpg/.jpeg/.webp path, else undefined. */
function readImage(value: string): HookImage | undefined {
  if (isAbsolutePath(value) && /\.(png|jpe?g|webp)$/iu.test(value)) {
    return { kind: 'file', path: value };
  }
  const code = emojiCode(value);
  return code === undefined ? undefined : { kind: 'emoji', code };
}

function imageProblems(json: JsonObject, base: string): PlanIssue[] {
  const image = json.image;
  if (image === undefined) return [];
  if (typeof image === 'string' && readImage(image) !== undefined) return [];
  return [
    slotInvalid(
      `${base}.image`,
      '"image" must be an emoji or an absolute path to a PNG, JPG or WebP file.',
    ),
  ];
}

const GROUPINGS = ['western', 'indian', 'none'];
const COUNT_LIMIT = 1e12;

function countProblems(json: JsonObject, base: string): PlanIssue[] {
  const count = json.count;
  if (count === undefined) return [];
  const at = `${base}.count`;
  if (!isObject(count)) return [slotInvalid(at, '"count" must be an object with a "to" number.')];
  return [...toProblems(count, at), ...extrasProblems(count, at)];
}

function toProblems(count: JsonObject, at: string): PlanIssue[] {
  const { to } = count;
  if (typeof to !== 'number' || !Number.isFinite(to)) {
    return [slotInvalid(`${at}.to`, '"to" must be a finite number.')];
  }
  return Math.abs(to) >= COUNT_LIMIT
    ? [slotInvalid(`${at}.to`, '"to" is too long for the card.')]
    : [];
}

function fromProblems(count: JsonObject, at: string): PlanIssue[] {
  const { from } = count;
  if (from === undefined) return [];
  if (typeof from !== 'number' || !Number.isFinite(from)) {
    return [slotInvalid(`${at}.from`, '"from" must be a finite number.')];
  }
  return Math.abs(from) >= COUNT_LIMIT
    ? [slotInvalid(`${at}.from`, '"from" is too long for the card.')]
    : [];
}

function extrasProblems(count: JsonObject, at: string): PlanIssue[] {
  const problems = fromProblems(count, at);
  const { prefix, suffix, grouping } = count;
  for (const [name, value] of [
    ['prefix', prefix],
    ['suffix', suffix],
  ] as const) {
    if (value !== undefined && typeof value !== 'string') {
      problems.push(slotInvalid(`${at}.${name}`, `"${name}" must be text.`));
    }
  }
  if (grouping !== undefined && !GROUPINGS.includes(grouping as string)) {
    problems.push(slotInvalid(`${at}.grouping`, '"grouping" must be western, indian or none.'));
  }
  return problems;
}

function toCount(count: JsonObject): HookCount {
  return {
    from: typeof count.from === 'number' ? count.from : 0,
    to: count.to as number,
    ...(typeof count.prefix === 'string' ? { prefix: count.prefix } : {}),
    ...(typeof count.suffix === 'string' ? { suffix: count.suffix } : {}),
    grouping: (count.grouping as HookCount['grouping'] | undefined) ?? 'western',
  };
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
  problems.push(...imageProblems(json, base), ...countProblems(json, base));
  return problems;
}

function toSlot(json: JsonObject): HookSlot {
  const optional: Partial<Record<keyof HookSlot, unknown>> = {};
  for (const field of [...NAME_FIELDS, 'untilWord', 'captions'] as const) {
    if (json[field] !== undefined) optional[field] = json[field];
  }
  const image = typeof json.image === 'string' ? readImage(json.image) : undefined;
  return {
    text: json.text as string,
    ...(optional as Omit<HookSlot, 'text'>),
    ...(image === undefined ? {} : { image }),
    ...(isObject(json.count) ? { count: toCount(json.count) } : {}),
  };
}

export function readHookSlot(slots: unknown, slot: string): HookSlotRead {
  const base = `style.slots.${slot}`;
  const value = isObject(slots) ? slots[slot] : undefined;
  if (value === undefined) return { issues: [] };
  if (!isObject(value)) return { issues: [slotInvalid(base, `"${slot}" must be an object.`)] };
  const issues = fieldProblems(value, base);
  return issues.length > 0 ? { issues } : { hook: toSlot(value), issues: [] };
}
